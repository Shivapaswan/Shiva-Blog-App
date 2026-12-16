import 'dart:convert';

class BlogCategory {
  final int id;
  final String name;
  final String slug;
  final int count;

  const BlogCategory({
    required this.id,
    required this.name,
    required this.slug,
    this.count = 0,
  });

  factory BlogCategory.fromJson(Map<String, dynamic> json) {
    return BlogCategory(
      id: (json['id'] as num?)?.toInt() ?? 0,
      name: (json['name'] as String?) ?? 'News',
      slug: (json['slug'] as String?) ?? 'news',
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'slug': slug,
        'count': count,
      };
}

class BlogArticle {
  final int id;
  final String title;
  final String excerpt;
  final String contentHtml;
  final String publishedDate;
  final String link;
  final String authorName;
  final String featuredImageUrl;
  final String? localImagePath;
  final List<BlogCategory> categories;

  const BlogArticle({
    required this.id,
    required this.title,
    required this.excerpt,
    required this.contentHtml,
    required this.publishedDate,
    required this.link,
    required this.authorName,
    required this.featuredImageUrl,
    this.localImagePath,
    required this.categories,
  });

  factory BlogArticle.fromWordPressJson(Map<String, dynamic> json) {
    final link = (json['link'] as String? ?? '').replaceFirst('http://', 'https://');
    if (!link.startsWith('https://')) {
      throw const FormatException('Rejected non-HTTPS article link');
    }

    final embedded = json['_embedded'] as Map<String, dynamic>? ?? {};
    final mediaList = embedded['wp:featuredmedia'] as List<dynamic>? ?? [];
    final rawImg = mediaList.isNotEmpty
        ? ((mediaList.first as Map<String, dynamic>)['source_url'] as String? ?? '')
        : '';
    final imgUrl = rawImg.replaceFirst('http://', 'https://');

    final authorList = embedded['author'] as List<dynamic>? ?? [];
    final author = authorList.isNotEmpty
        ? ((authorList.first as Map<String, dynamic>)['name'] as String? ?? 'Shiva Paswan')
        : 'Shiva Paswan';

    final termGroups = embedded['wp:term'] as List<dynamic>? ?? [];
    final rawCats = termGroups.isNotEmpty ? (termGroups.first as List<dynamic>) : [];
    final cats = rawCats
        .whereType<Map<String, dynamic>>()
        .map(BlogCategory.fromJson)
        .toList();

    return BlogArticle(
      id: (json['id'] as num).toInt(),
      title: _stripHtml((json['title']?['rendered'] as String?) ?? 'Untitled Notice'),
      excerpt: _stripHtml((json['excerpt']?['rendered'] as String?) ?? ''),
      contentHtml: _sanitizeHtml((json['content']?['rendered'] as String?) ?? ''),
      publishedDate: (json['date'] as String?) ?? '',
      link: link,
      authorName: author,
      featuredImageUrl: imgUrl,
      categories: cats,
    );
  }

  factory BlogArticle.fromSqliteMap(Map<String, dynamic> row) {
    final rawCats = jsonDecode((row['categories_json'] as String?) ?? '[]') as List<dynamic>;
    return BlogArticle(
      id: row['id'] as int,
      title: row['title'] as String,
      excerpt: row['excerpt'] as String,
      contentHtml: row['content_html'] as String,
      publishedDate: row['published_date'] as String,
      link: row['link'] as String,
      authorName: row['author_name'] as String,
      featuredImageUrl: row['featured_image_url'] as String,
      localImagePath: row['local_image_path'] as String?,
      categories: rawCats
          .whereType<Map<String, dynamic>>()
          .map(BlogCategory.fromJson)
          .toList(),
    );
  }

  Map<String, dynamic> toSqliteMap() => {
        'id': id,
        'title': title,
        'excerpt': excerpt,
        'content_html': contentHtml,
        'published_date': publishedDate,
        'link': link,
        'author_name': authorName,
        'featured_image_url': featuredImageUrl,
        'local_image_path': localImagePath,
        'categories_json': jsonEncode(categories.map((c) => c.toJson()).toList()),
        'updated_at': DateTime.now().toIso8601String(),
      };

  static String _stripHtml(String input) {
    var clean = input;
    var prev = '';
    while (clean != prev) {
      prev = clean;
      clean = clean.replaceAll(RegExp(r'<[^>]*>'), ' ');
    }
    return clean
        .replaceAll('&amp;', '&')
        .replaceAll('&#8211;', '–')
        .replaceAll('&nbsp;', ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  static String _sanitizeHtml(String html) {
    var clean = html;
    var prev = '';
    while (clean != prev) {
      prev = clean;
      clean = clean
          .replaceAll(RegExp(r'<script[\s\S]*?</script>', caseSensitive: false), '')
          .replaceAll(RegExp(r'<iframe[\s\S]*?</iframe>', caseSensitive: false), '')
          .replaceAll(RegExp(r'<svg[\s\S]*?</svg>', caseSensitive: false), '')
          .replaceAll(RegExp(r'<style[\s\S]*?</style>', caseSensitive: false), '');
    }
    return clean
        .replaceAll(RegExp(r'''\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)''', caseSensitive: false), '')
        .replaceAll(RegExp(r'(javascript|vbscript|data):', caseSensitive: false), '#blocked:');
  }
}
