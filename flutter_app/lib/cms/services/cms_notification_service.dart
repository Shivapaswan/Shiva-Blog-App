import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../../services/secure_storage_service.dart';
import '../models/cms_models.dart';

/// Handles all 7 CMS notification triggers:
/// submitted, approved, rejected, published, needs_revision, editorial_comment, and draft_reminder.
class CmsNotificationService {
  static const String _shivaCms = 'https://www.shivapaswan.com.np/wp-json/shiva-cms/v1';
  static const String _localReadIdsKey = 'shiva_cms_local_read_notifications_v1';

  final SecureStorageService _secureStorage;
  CmsNotificationService(this._secureStorage);

  void _assertHttps(Uri uri) {
    if (uri.scheme.toLowerCase() != 'https') {
      throw Exception('Security violation: HTTPS is mandatory.');
    }
  }

  Future<Set<String>> _readLocalDismissedIds() async {
    final prefs = await SharedPreferences.getInstance();
    return (prefs.getStringList(_localReadIdsKey) ?? const []).toSet();
  }

  Future<void> _markLocalIdRead(String id) async {
    final prefs = await SharedPreferences.getInstance();
    final current = (prefs.getStringList(_localReadIdsKey) ?? const []).toSet();
    current.add(id);
    await prefs.setStringList(_localReadIdsKey, current.take(200).toList());
  }

  Future<List<CmsNotificationItem>> _buildLocalStaleDraftReminders(
    List<CmsArticle> localDrafts,
  ) async {
    final readIds = await _readLocalDismissedIds();
    final now = DateTime.now();
    final reminders = <CmsNotificationItem>[];
    for (final draft in localDrafts) {
      if (draft.status != CmsArticleStatus.draft) continue;
      final parsed = DateTime.tryParse(draft.updatedAt);
      if (parsed == null) continue;
      final hours = now.difference(parsed).inHours;
      if (hours >= 24) {
        final id = 'local_rem_${draft.localId}';
        reminders.add(
          CmsNotificationItem(
            id: id,
            type: CmsNotificationType.draftReminder,
            title: 'Offline Draft Waiting ($hours hrs)',
            message:
                '"${draft.title.isEmpty ? "Untitled Draft" : draft.title}" has unsaved/offline edits older than 24 hours. Review and submit when ready.',
            articleId: draft.wpPostId,
            articleTitle: draft.title.isEmpty ? 'Untitled Draft' : draft.title,
            actorName: 'Local Draft Assistant',
            read: readIds.contains(id),
            createdAt: draft.updatedAt,
            isLocalReminder: true,
          ),
        );
      }
    }
    return reminders;
  }

  Future<List<CmsNotificationItem>> fetchNotifications({
    List<CmsArticle> localDrafts = const [],
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    final localReminders = await _buildLocalStaleDraftReminders(localDrafts);
    if (session.authHeader == null) {
      return localReminders;
    }

    final items = <CmsNotificationItem>[];
    try {
      final uri = Uri.parse('$_shivaCms/notifications');
      _assertHttps(uri);
      final res = await http
          .get(
            uri,
            headers: {
              'Authorization': session.authHeader!,
              'Accept': 'application/json',
            },
          )
          .timeout(const Duration(seconds: 12));

      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body) as Map<String, dynamic>;
        final rawList = (decoded['notifications'] as List<dynamic>? ?? []);
        items.addAll(
          rawList
              .whereType<Map<String, dynamic>>()
              .map(CmsNotificationItem.fromJson)
              .where((n) => n.id.isNotEmpty),
        );
      }
    } catch (_) {
      // Offline or fallback: still surface local SQLite draft reminders cleanly.
    }

    final seenKeys = <String>{
      for (final item in items)
        if (item.type == CmsNotificationType.draftReminder && item.articleId != null)
          'rem_${item.articleId}',
    };

    for (final rem in localReminders) {
      if (rem.articleId != null && seenKeys.contains('rem_${rem.articleId}')) {
        continue;
      }
      items.add(rem);
    }

    items.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return items;
  }

  Future<List<CmsNotificationItem>> scanDraftReminders({
    List<CmsArticle> localDrafts = const [],
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader != null) {
      try {
        final uri = Uri.parse('$_shivaCms/notifications/draft-reminders');
        _assertHttps(uri);
        await http
            .post(
              uri,
              headers: {
                'Authorization': session.authHeader!,
                'Accept': 'application/json',
              },
            )
            .timeout(const Duration(seconds: 12));
      } catch (_) {}
    }
    return fetchNotifications(localDrafts: localDrafts);
  }

  Future<void> markAsRead(CmsNotificationItem item) async {
    if (item.isLocalReminder || item.id.startsWith('local_rem_')) {
      await _markLocalIdRead(item.id);
      return;
    }

    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) return;
    final uri = Uri.parse('$_shivaCms/notifications/${Uri.encodeComponent(item.id)}/read');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: {
            'Authorization': session.authHeader!,
            'Accept': 'application/json',
          },
        )
        .timeout(const Duration(seconds: 10));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception('Unable to mark notification as read (HTTP ${res.statusCode}).');
    }
  }
}
