import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';
import '../models/article.dart';

class LocalDatabaseService {
  static Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbDir = await getDatabasesPath();
    final dbPath = p.join(dbDir, 'shiva_blog.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE cached_articles (
            id INTEGER PRIMARY KEY,
            title TEXT NOT NULL,
            excerpt TEXT NOT NULL,
            content_html TEXT NOT NULL,
            published_date TEXT NOT NULL,
            link TEXT NOT NULL,
            author_name TEXT NOT NULL,
            featured_image_url TEXT NOT NULL,
            local_image_path TEXT,
            categories_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');

        await db.execute('''
          CREATE TABLE bookmarks (
            id INTEGER PRIMARY KEY,
            title TEXT NOT NULL,
            excerpt TEXT NOT NULL,
            content_html TEXT NOT NULL,
            published_date TEXT NOT NULL,
            link TEXT NOT NULL,
            author_name TEXT NOT NULL,
            featured_image_url TEXT NOT NULL,
            local_image_path TEXT,
            categories_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');

        await db.execute('''
          CREATE TABLE notification_history (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            topic TEXT NOT NULL,
            post_id INTEGER,
            received_at TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0
          )
        ''');

        await db.execute('''
          CREATE TABLE pending_sync (
            post_id INTEGER PRIMARY KEY,
            action TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  Future<void> cacheArticles(List<BlogArticle> articles) async {
    final db = await database;
    final batch = db.batch();
    for (final article in articles) {
      batch.insert(
        'cached_articles',
        article.toSqliteMap(),
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    }
    await batch.commit(noResult: true);
  }

  Future<List<BlogArticle>> getCachedArticles() async {
    final db = await database;
    final rows = await db.query('cached_articles', orderBy: 'published_date DESC', limit: 60);
    return rows.map(BlogArticle.fromSqliteMap).toList();
  }

  Future<String?> _downloadImageForOffline(int postId, String imageUrl) async {
    if (!imageUrl.startsWith('https://')) return null;
    try {
      final response = await http.get(Uri.parse(imageUrl)).timeout(const Duration(seconds: 10));
      if (response.statusCode != 200) return null;
      final dir = await getApplicationDocumentsDirectory();
      final folder = Directory(p.join(dir.path, 'offline_images'));
      if (!await folder.exists()) {
        await folder.create(recursive: true);
      }
      final file = File(p.join(folder.path, 'post_$postId.jpg'));
      await file.writeAsBytes(response.bodyBytes);
      return file.path;
    } catch (_) {
      return null;
    }
  }

  Future<void> saveBookmark(BlogArticle article) async {
    final db = await database;
    final localImg = await _downloadImageForOffline(article.id, article.featuredImageUrl);
    final map = article.toSqliteMap();
    map['local_image_path'] = localImg;
    await db.insert('bookmarks', map, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<void> removeBookmark(int postId) async {
    final db = await database;
    await db.delete('bookmarks', where: 'id = ?', whereArgs: [postId]);
  }

  Future<List<BlogArticle>> getBookmarks() async {
    final db = await database;
    final rows = await db.query('bookmarks', orderBy: 'updated_at DESC');
    return rows.map(BlogArticle.fromSqliteMap).toList();
  }

  Future<void> queuePendingSync(int postId, String action) async {
    final db = await database;
    await db.insert(
      'pending_sync',
      {'post_id': postId, 'action': action},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<Map<String, dynamic>>> getPendingSync() async {
    final db = await database;
    return db.query('pending_sync');
  }

  Future<void> clearPendingSync() async {
    final db = await database;
    await db.delete('pending_sync');
  }

  Future<void> recordNotification({
    required String id,
    required String title,
    required String body,
    required String topic,
    int? postId,
  }) async {
    final db = await database;
    await db.insert(
      'notification_history',
      {
        'id': id,
        'title': title,
        'body': body,
        'topic': topic,
        'post_id': postId,
        'received_at': DateTime.now().toIso8601String(),
        'is_read': 0,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }
}
