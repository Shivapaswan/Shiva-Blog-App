import 'dart:async';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import '../models/cms_models.dart';
import 'cms_api_service.dart';

/// SQLite offline draft store with 2.5s auto-save debounce and automatic
/// background synchronization when connectivity returns.
class CmsDraftSyncService {
  static Database? _db;
  Timer? _autoSaveTimer;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbDir = await getDatabasesPath();
    _db = await openDatabase(
      p.join(dbDir, 'shiva_blog_cms_drafts.db'),
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE cms_drafts (
            local_id TEXT PRIMARY KEY,
            wp_post_id INTEGER,
            title TEXT NOT NULL,
            content_html TEXT NOT NULL,
            excerpt TEXT NOT NULL,
            status TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 1,
            base_revision INTEGER NOT NULL DEFAULT 0,
            pending_sync INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  void scheduleAutoSave(CmsArticle article, {void Function(String savedAt)? onSaved}) {
    _autoSaveTimer?.cancel();
    _autoSaveTimer = Timer(const Duration(milliseconds: 2500), () async {
      await saveLocalDraft(article.copyWith(pendingSync: true));
      onSaved?.call(DateTime.now().toIso8601String());
    });
  }

  Future<void> saveLocalDraft(CmsArticle article) async {
    final db = await database;
    await db.insert(
      'cms_drafts',
      article.toSqliteMap(),
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<CmsArticle>> getLocalDrafts() async {
    final db = await database;
    final rows = await db.query('cms_drafts', orderBy: 'updated_at DESC');
    return rows.map(CmsArticle.fromSqliteMap).toList();
  }

  Future<void> deleteLocalDraft(String localId) async {
    final db = await database;
    await db.delete('cms_drafts', where: 'local_id = ?', whereArgs: [localId]);
  }

  Future<int> syncPendingDrafts(CmsApiService api) async {
    final drafts = await getLocalDrafts();
    int synced = 0;
    for (final draft in drafts.where((d) => d.pendingSync)) {
      try {
        await api.saveOrSubmitArticle(draft);
        await deleteLocalDraft(draft.localId);
        synced++;
      } catch (_) {
        // Keep queued in SQLite until conflict resolved or network stabilizes
      }
    }
    return synced;
  }

  void dispose() {
    _autoSaveTimer?.cancel();
  }
}
