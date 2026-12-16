import 'dart:convert';
import 'package:http/http.dart' as http;
import '../cms/models/cms_models.dart';
import '../models/article.dart';

/// HTTPS-only WordPress REST API v2 Client.
/// XML-RPC is strictly disabled and never invoked.
/// No WordPress administrator credentials are ever stored in the app.
class WordPressApiService {
  static const String _baseUrl = 'https://www.shivapaswan.com.np/wp-json/wp/v2';
  static const String _shivaCmsUrl = 'https://www.shivapaswan.com.np/wp-json/shiva-cms/v1';
  static const Duration _timeout = Duration(seconds: 12);

  final http.Client _client;

  WordPressApiService({http.Client? client}) : _client = client ?? http.Client();

  Future<List<BlogCategory>> fetchCategories() async {
    final uri = Uri.parse('$_baseUrl/categories?per_page=100&orderby=count&order=desc');
    assert(uri.scheme == 'https', 'Only HTTPS WordPress REST API calls are allowed');
    final response = await _client.get(
      uri,
      headers: const {'Accept': 'application/json', 'User-Agent': 'ShivaBlogFlutter/1.0'},
    ).timeout(_timeout);

    if (response.statusCode != 200) {
      throw Exception('Categories API returned HTTP ${response.statusCode}');
    }
    final decoded = jsonDecode(response.body);
    if (decoded is! List) {
      throw const FormatException('Expected JSON array from /categories');
    }
    return decoded
        .whereType<Map<String, dynamic>>()
        .map(BlogCategory.fromJson)
        .where((c) => c.count > 0)
        .toList();
  }

  Future<List<BlogArticle>> fetchPosts({
    int page = 1,
    int perPage = 15,
    int? categoryId,
    List<int>? categoryIds,
    String? search,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'per_page': perPage.toString(),
      '_embed': '1',
    };

    if (categoryIds != null && categoryIds.isNotEmpty) {
      query['categories'] = categoryIds.join(',');
    } else if (categoryId != null) {
      query['categories'] = categoryId.toString();
    }

    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }

    final uri = Uri.parse('$_baseUrl/posts').replace(queryParameters: query);
    assert(uri.scheme == 'https', 'Only HTTPS WordPress REST API calls are allowed');

    final response = await _client.get(
      uri,
      headers: const {
        'Accept': 'application/json',
        'User-Agent': 'ShivaBlogFlutter/1.0',
      },
    ).timeout(_timeout);

    if (response.statusCode != 200) {
      throw Exception('Content API returned HTTP ${response.statusCode}');
    }

    final decoded = jsonDecode(response.body);
    if (decoded is! List) {
      throw const FormatException('Expected JSON array from /posts');
    }

    return decoded
        .whereType<Map<String, dynamic>>()
        .map(BlogArticle.fromWordPressJson)
        .toList();
  }

  Future<BlogArticle> fetchPostById(int postId) async {
    final uri = Uri.parse('$_baseUrl/posts/$postId?_embed=1');
    final response = await _client.get(uri).timeout(_timeout);
    if (response.statusCode != 200) {
      throw Exception('Failed to load post $postId (HTTP ${response.statusCode})');
    }
    final decoded = jsonDecode(response.body);
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('Expected JSON object from /posts/:id');
    }
    return BlogArticle.fromWordPressJson(decoded);
  }

  Future<List<ArticleComment>> fetchPostComments(int postId) async {
    final pluginUri = Uri.parse('$_shivaCmsUrl/posts/$postId/comments');
    try {
      final pluginRes = await _client.get(
        pluginUri,
        headers: const {'Accept': 'application/json', 'User-Agent': 'ShivaBlogFlutter/1.0'},
      ).timeout(_timeout);
      if (pluginRes.statusCode == 200) {
        final decoded = jsonDecode(pluginRes.body);
        if (decoded is Map<String, dynamic>) {
          final rows = decoded['comments'] as List<dynamic>? ?? [];
          return rows
              .whereType<Map<String, dynamic>>()
              .map((row) => ArticleComment.fromJson(row, fallbackPostId: postId))
              .toList();
        }
      }
    } catch (_) {}

    final v2Uri = Uri.parse('$_baseUrl/comments?post=$postId&per_page=50&orderby=date_gmt&order=desc');
    final res = await _client.get(
      v2Uri,
      headers: const {'Accept': 'application/json', 'User-Agent': 'ShivaBlogFlutter/1.0'},
    ).timeout(_timeout);
    if (res.statusCode != 200) {
      throw Exception('Unable to load comments (HTTP ${res.statusCode})');
    }
    final decoded = jsonDecode(res.body);
    if (decoded is! List) return const [];
    return decoded
        .whereType<Map<String, dynamic>>()
        .map((row) => ArticleComment.fromJson(row, fallbackPostId: postId))
        .toList();
  }

  Future<ArticleComment> postArticleComment({
    required int postId,
    required String content,
    required String authHeader,
    int parentId = 0,
  }) async {
    final clean = content.trim();
    if (clean.length < 2 || clean.length > 2000) {
      throw Exception('Comment must be between 2 and 2000 characters.');
    }

    final pluginRes = await _client
        .post(
          Uri.parse('$_shivaCmsUrl/posts/$postId/comments'),
          headers: {
            'Authorization': authHeader,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'content': clean,
            if (parentId > 0) 'parentId': parentId,
          }),
        )
        .timeout(_timeout);

    if (pluginRes.statusCode >= 200 && pluginRes.statusCode < 300) {
      final decoded = jsonDecode(pluginRes.body) as Map<String, dynamic>;
      final row = decoded['comment'] is Map<String, dynamic>
          ? decoded['comment'] as Map<String, dynamic>
          : decoded;
      return ArticleComment.fromJson(row, fallbackPostId: postId);
    }

    if (pluginRes.statusCode != 404) {
      String msg = 'Unable to submit comment (HTTP ${pluginRes.statusCode}).';
      try {
        final decoded = jsonDecode(pluginRes.body);
        if (decoded is Map && decoded['message'] != null) {
          msg = decoded['message'].toString();
        }
      } catch (_) {}
      throw Exception(msg);
    }

    final fallbackRes = await _client
        .post(
          Uri.parse('$_baseUrl/comments'),
          headers: {
            'Authorization': authHeader,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'post': postId,
            'content': clean,
            if (parentId > 0) 'parent': parentId,
          }),
        )
        .timeout(_timeout);

    if (fallbackRes.statusCode < 200 || fallbackRes.statusCode >= 300) {
      throw Exception('Server rejected comment (HTTP ${fallbackRes.statusCode}).');
    }
    final decoded = jsonDecode(fallbackRes.body) as Map<String, dynamic>;
    return ArticleComment.fromJson(decoded, fallbackPostId: postId);
  }
}
