import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/article.dart';

class InterestProfile {
  final Map<int, int> categoryCounts;
  final List<String> keywords;
  final List<int> recentIds;

  const InterestProfile({
    this.categoryCounts = const {},
    this.keywords = const [],
    this.recentIds = const [],
  });
}

class InterestService {
  static const String _storageKey = 'shiva_blog_reading_interests_v1';

  static final RegExp _tokenRegex = RegExp(r'[a-zA-Z0-9\u0900-\u097F]{3,}');
  static const Set<String> _stopWords = {
    'the',
    'and',
    'for',
    'with',
    'from',
    'that',
    'this',
    'are',
    'was',
    'have',
    'your',
    'about',
    'nepal',
    '2024',
    '2025',
    '2026',
    '2081',
    '2082',
    '2083',
  };

  static List<String> extractKeywords(String text) {
    final matches = _tokenRegex.allMatches(text.toLowerCase());
    final result = <String>[];
    final seen = <String>{};
    for (final m in matches) {
      final word = (m.group(0) ?? '').trim();
      if (word.length < 3 || _stopWords.contains(word) || seen.contains(word)) continue;
      seen.add(word);
      result.add(word);
      if (result.length >= 16) break;
    }
    return result;
  }

  Future<InterestProfile> loadProfile() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_storageKey);
      if (raw == null || raw.isEmpty) return const InterestProfile();
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return const InterestProfile();

      final catRaw = decoded['categories'];
      final categoryCounts = <int, int>{};
      if (catRaw is Map) {
        catRaw.forEach((k, v) {
          final id = int.tryParse(k.toString());
          final count = v is num ? v.toInt() : int.tryParse(v.toString());
          if (id != null && count != null && count > 0) {
            categoryCounts[id] = count;
          }
        });
      }

      final keywords = (decoded['keywords'] as List<dynamic>? ?? [])
          .map((e) => e.toString().trim().toLowerCase())
          .where((e) => e.isNotEmpty)
          .toList();

      final recentIds = (decoded['recentIds'] as List<dynamic>? ?? [])
          .map((e) => (e as num?)?.toInt())
          .whereType<int>()
          .toList();

      return InterestProfile(
        categoryCounts: categoryCounts,
        keywords: keywords,
        recentIds: recentIds,
      );
    } catch (_) {
      return const InterestProfile();
    }
  }

  Future<void> recordInterest(BlogArticle article, {int weight = 1}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final existing = await loadProfile();

      final nextCats = Map<int, int>.from(existing.categoryCounts);
      for (final c in article.categories) {
        nextCats[c.id] = (nextCats[c.id] ?? 0) + weight;
      }

      final artKeywords = extractKeywords('${article.title} ${article.excerpt}');
      final nextKeywords = <String>[
        ...artKeywords,
        ...existing.keywords.where((k) => !artKeywords.contains(k)),
      ].take(40).toList();

      final nextRecent = <int>[
        article.id,
        ...existing.recentIds.where((id) => id != article.id),
      ].take(30).toList();

      await prefs.setString(
        _storageKey,
        jsonEncode({
          'categories': nextCats.map((k, v) => MapEntry(k.toString(), v)),
          'keywords': nextKeywords,
          'recentIds': nextRecent,
          'updatedAt': DateTime.now().millisecondsSinceEpoch,
        }),
      );
    } catch (_) {
      // Ignore storage errors silently
    }
  }

  List<BlogArticle> rankRelated({
    required BlogArticle target,
    required List<BlogArticle> candidates,
    required InterestProfile profile,
  }) {
    final targetCatIds = target.categories.map((c) => c.id).toSet();
    final targetWords = extractKeywords('${target.title} ${target.excerpt}').toSet();
    final profileWords = profile.keywords.toSet();

    final seenIds = <int>{target.id};
    final unique = <BlogArticle>[];
    for (final c in candidates) {
      if (seenIds.contains(c.id)) continue;
      seenIds.add(c.id);
      unique.add(c);
    }

    int scoreOf(BlogArticle a) {
      var score = 0;
      for (final c in a.categories) {
        if (targetCatIds.contains(c.id)) {
          score += 50;
        }
        final prefCount = profile.categoryCounts[c.id] ?? 0;
        if (prefCount > 0) {
          score += (prefCount.clamp(1, 6)) * 8;
        }
      }
      final candWords = extractKeywords('${a.title} ${a.excerpt}');
      for (final w in candWords) {
        if (targetWords.contains(w)) score += 9;
        if (profileWords.contains(w)) score += 3;
      }
      return score;
    }

    final scored = unique
        .map((a) => (article: a, score: scoreOf(a)))
        .toList()
      ..sort((x, y) {
        final cmp = y.score.compareTo(x.score);
        if (cmp != 0) return cmp;
        return y.article.publishedDate.compareTo(x.article.publishedDate);
      });

    return scored.map((e) => e.article).toList();
  }
}
