import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'models/article.dart';
import 'cms/models/cms_models.dart';
import 'cms/screens/cms_hub_screen.dart';
import 'screens/article_detail_screen.dart';
import 'screens/auth_screen.dart';
import 'services/local_database_service.dart';
import 'services/notification_service.dart';
import 'services/secure_storage_service.dart';
import 'services/wordpress_api_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  final localDb = LocalDatabaseService();
  final notifications = NotificationService(localDb);
  await notifications.initialize(onDeepLink: (_) {});
  runApp(ShivaBlogApp(localDb: localDb));
}

class ShivaBlogApp extends StatefulWidget {
  final LocalDatabaseService localDb;
  const ShivaBlogApp({super.key, required this.localDb});

  @override
  State<ShivaBlogApp> createState() => _ShivaBlogAppState();
}

class _ShivaBlogAppState extends State<ShivaBlogApp> {
  ThemeMode _themeMode = ThemeMode.system;

  @override
  void initState() {
    super.initState();
    _loadTheme();
  }

  Future<void> _loadTheme() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('theme_mode') ?? 'system';
    setState(() {
      _themeMode = switch (saved) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      };
    });
  }

  Future<void> _updateTheme(ThemeMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('theme_mode', mode.name);
    setState(() => _themeMode = mode);
  }

  @override
  Widget build(BuildContext context) {
    const brandGold = Color(0xFFD1881F);

    return MaterialApp(
      title: 'Shiva Blog',
      debugShowCheckedModeBanner: false,
      themeMode: _themeMode,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: brandGold,
          primary: brandGold,
          onPrimary: const Color(0xFF0F172A),
          brightness: Brightness.light,
          surface: Colors.white,
        ),
      ),
      darkTheme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: brandGold,
          primary: brandGold,
          onPrimary: const Color(0xFF0F172A),
          brightness: Brightness.dark,
        ),
      ),
      home: ShivaBlogShell(
        localDb: widget.localDb,
        themeMode: _themeMode,
        onThemeChanged: _updateTheme,
      ),
    );
  }
}

class ShivaBlogShell extends StatefulWidget {
  final LocalDatabaseService localDb;
  final ThemeMode themeMode;
  final ValueChanged<ThemeMode> onThemeChanged;

  const ShivaBlogShell({
    super.key,
    required this.localDb,
    required this.themeMode,
    required this.onThemeChanged,
  });

  @override
  State<ShivaBlogShell> createState() => _ShivaBlogShellState();
}

class _ShivaBlogShellState extends State<ShivaBlogShell> {
  final WordPressApiService _api = WordPressApiService();
  final SecureStorageService _secureStorage = SecureStorageService();
  int _tabIndex = 0;
  int? _selectedCategoryId;
  bool _loading = true;
  bool _offline = false;
  List<BlogArticle> _articles = [];
  List<BlogArticle> _bookmarks = [];
  String? _wpDisplayName;
  String? _wpEmail;
  String? _wpRoleLabel;
  CmsRole? _wpRole;
  String? _wpPhotoUrl;
  final TextEditingController _symbolController = TextEditingController();
  String _selectedBoard = 'SEE';

  static const List<({int? id, String label})> _categories = [
    (id: null, label: 'All News'),
    (id: 8, label: 'Lok Sewa'),
    (id: 4, label: 'Bank Jobs'),
    (id: 12, label: 'Nepal Govt Jobs'),
    (id: 505, label: 'NEB'),
    (id: 564, label: 'SEE'),
    (id: 513, label: 'Education News'),
    (id: 7, label: 'Exam Notices'),
    (id: 331, label: 'Career Guidance'),
  ];

  @override
  void initState() {
    super.initState();
    _refreshFeed();
    _loadBookmarks();
    _loadWpSessionSummary();
    Connectivity().onConnectivityChanged.listen((results) {
      final isNowOffline = results.every((r) => r == ConnectivityResult.none);
      if (mounted) setState(() => _offline = isNowOffline);
      if (!isNowOffline) _refreshFeed();
    });
  }

  Future<void> _loadWpSessionSummary() async {
    final session = await _secureStorage.readWpCmsSession();
    if (!mounted) return;
    setState(() {
      if (session.authHeader != null) {
        final parsedRole = parseCmsRole(session.role);
        _wpDisplayName = session.displayName;
        _wpEmail = session.email;
        _wpRole = parsedRole;
        _wpRoleLabel = formatCmsRoleLabel(parsedRole);
        _wpPhotoUrl = session.photoUrl;
      } else {
        _wpDisplayName = null;
        _wpEmail = null;
        _wpRole = null;
        _wpRoleLabel = null;
        _wpPhotoUrl = null;
      }
    });
  }

  Future<void> _loadBookmarks() async {
    final saved = await widget.localDb.getBookmarks();
    if (mounted) setState(() => _bookmarks = saved);
  }

  Future<void> _refreshFeed() async {
    setState(() => _loading = true);
    try {
      final posts = await _api.fetchPosts(categoryId: _selectedCategoryId);
      await widget.localDb.cacheArticles(posts);
      if (mounted) {
        setState(() {
          _articles = posts;
          _offline = false;
        });
      }
    } catch (_) {
      final cached = await widget.localDb.getCachedArticles();
      if (mounted) {
        setState(() {
          _articles = cached;
          _offline = true;
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleBookmark(BlogArticle article) async {
    final exists = _bookmarks.any((b) => b.id == article.id);
    if (exists) {
      await widget.localDb.removeBookmark(article.id);
    } else {
      await widget.localDb.saveBookmark(article);
    }
    await _loadBookmarks();
  }

  @override
  Widget build(BuildContext context) {
    final screens = [
      _buildHomeTab(),
      _buildJobsTab(),
      _buildResultsTab(),
      _buildBookmarksTab(),
      _buildProfileTab(),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Shiva Blog', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            icon: const Icon(Icons.search),
            onPressed: () => _openSearchDialog(context),
          ),
        ],
      ),
      body: screens[_tabIndex],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.work_outline), selectedIcon: Icon(Icons.work), label: 'Jobs'),
          NavigationDestination(icon: Icon(Icons.school_outlined), selectedIcon: Icon(Icons.school), label: 'Results'),
          NavigationDestination(icon: Icon(Icons.bookmark_outline), selectedIcon: Icon(Icons.bookmark), label: 'Saved'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }

  Widget _buildHomeTab() {
    return Column(
      children: [
        if (_offline)
          Container(
            width: double.infinity,
            color: Colors.amber.shade100,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: const Text('Offline mode: showing locally cached SQLite articles.'),
          ),
        SizedBox(
          height: 52,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            itemCount: _categories.length,
            separatorBuilder: (_, __) => const SizedBox(width: 8),
            itemBuilder: (context, index) {
              final cat = _categories[index];
              final selected = _selectedCategoryId == cat.id;
              return ChoiceChip(
                label: Text(cat.label),
                selected: selected,
                onSelected: (_) {
                  setState(() => _selectedCategoryId = cat.id);
                  _refreshFeed();
                },
              );
            },
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _refreshFeed,
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: _articles.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (context, index) {
                      final article = _articles[index];
                      final saved = _bookmarks.any((b) => b.id == article.id);
                      return Card(
                        clipBehavior: Clip.antiAlias,
                        child: ListTile(
                          contentPadding: const EdgeInsets.all(14),
                          title: Text(
                            article.title,
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                          subtitle: Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Text(
                              '${article.categories.isNotEmpty ? article.categories.first.name : "News"} · ${article.publishedDate.split("T").first}',
                            ),
                          ),
                          trailing: IconButton(
                            icon: Icon(saved ? Icons.bookmark : Icons.bookmark_border),
                            onPressed: () => _toggleBookmark(article),
                          ),
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => ArticleDetailScreen(
                                article: article,
                                isBookmarked: saved,
                                onToggleBookmark: () => _toggleBookmark(article),
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ),
      ],
    );
  }

  Widget _buildJobsTab() {
    final jobArticles = _articles
        .where((a) => a.categories.any((c) => const [8, 4, 12, 9, 3].contains(c.id)))
        .toList();
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: jobArticles.length,
      itemBuilder: (context, index) {
        final job = jobArticles[index];
        return Card(
          margin: const EdgeInsets.only(bottom: 12),
          child: ListTile(
            title: Text(job.title, style: const TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text(job.excerpt, maxLines: 2, overflow: TextOverflow.ellipsis),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => ArticleDetailScreen(
                  article: job,
                  isBookmarked: _bookmarks.any((b) => b.id == job.id),
                  onToggleBookmark: () => _toggleBookmark(job),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildResultsTab() {
    final portalUrl = _selectedBoard == 'SEE'
        ? 'https://see.ntc.net.np'
        : 'https://neb.ntc.net.np';

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('SEE & NEB Official Result Lookup',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'SEE', label: Text('SEE (Class 10)')),
                    ButtonSegment(value: 'NEB', label: Text('NEB (Class 11/12)')),
                  ],
                  selected: {_selectedBoard},
                  onSelectionChanged: (v) => setState(() => _selectedBoard = v.first),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _symbolController,
                  decoration: const InputDecoration(
                    labelText: 'Symbol Number',
                    hintText: 'e.g. 02104512A',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: () => launchUrl(Uri.parse(portalUrl), mode: LaunchMode.externalApplication),
                  icon: const Icon(Icons.open_in_new),
                  label: Text('Open Official $_selectedBoard Portal'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildBookmarksTab() {
    if (_bookmarks.isEmpty) {
      return const Center(child: Text('No saved offline articles yet.'));
    }
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: _bookmarks.length,
      itemBuilder: (context, index) {
        final item = _bookmarks[index];
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            title: Text(item.title, style: const TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text('Saved offline · ${item.publishedDate.split("T").first}'),
            trailing: IconButton(
              icon: const Icon(Icons.delete_outline),
              onPressed: () => _toggleBookmark(item),
            ),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => ArticleDetailScreen(
                  article: item,
                  isBookmarked: true,
                  onToggleBookmark: () => _toggleBookmark(item),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildProfileTab() {
    final user = FirebaseAuth.instance.currentUser;
    final hasSession = (user != null && !user.isAnonymous) || _wpRoleLabel != null;
    final displayTitle = (_wpDisplayName?.isNotEmpty == true)
        ? _wpDisplayName!
        : (user?.displayName?.isNotEmpty == true ? user!.displayName! : 'Guest Reader Mode');
    final displayEmail = (_wpEmail?.isNotEmpty == true)
        ? _wpEmail!
        : (user?.email ?? 'Sign in to sync account role & bookmarks');
    final activePhoto = (_wpPhotoUrl != null && _wpPhotoUrl!.startsWith('https://'))
        ? _wpPhotoUrl!
        : (user?.photoURL ?? '');

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            leading: CircleAvatar(
              backgroundImage:
                  activePhoto.startsWith('https://') ? NetworkImage(activePhoto) : null,
              child: activePhoto.startsWith('https://') ? null : const Icon(Icons.person),
            ),
            title: Text(displayTitle),
            subtitle: Text(
              _wpRoleLabel != null ? '$displayEmail · $_wpRoleLabel' : displayEmail,
            ),
            trailing: FilledButton(
              onPressed: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const AuthScreen()),
                );
                await _loadWpSessionSummary();
                if (mounted) setState(() {});
              },
              child: Text(hasSession ? 'Manage Account' : 'Login / Register'),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: ListTile(
            leading: const CircleAvatar(
              backgroundColor: Color(0xFFD1881F),
              child: Icon(Icons.edit_note, color: Color(0xFF0F172A)),
            ),
            title: Text(
              (_wpRole != null && !isApprovedCmsUserRole(_wpRole!))
                  ? 'CMS Studio (Apply to Become a Content Writer)'
                  : 'Shiva Blog CMS Studio',
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            subtitle: Text(
              (_wpRole != null && !isApprovedCmsUserRole(_wpRole!))
                  ? 'Apply as a Content Writer · Shiva Blog CMS opens after approval'
                  : 'Write, edit, upload media, SEO & review submissions',
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              await Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const CmsHubScreen()),
              );
              await _loadWpSessionSummary();
            },
          ),
        ),
        const SizedBox(height: 16),
        const Text('Theme Preference', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        SegmentedButton<ThemeMode>(
          segments: const [
            ButtonSegment(value: ThemeMode.light, label: Text('Light')),
            ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
            ButtonSegment(value: ThemeMode.system, label: Text('System')),
          ],
          selected: {widget.themeMode},
          onSelectionChanged: (v) => widget.onThemeChanged(v.first),
        ),
      ],
    );
  }

  void _openSearchDialog(BuildContext context) {
    showSearch(
      context: context,
      delegate: _ArticleSearchDelegate(_api, _bookmarks, _toggleBookmark),
    );
  }
}

class _ArticleSearchDelegate extends SearchDelegate<void> {
  final WordPressApiService api;
  final List<BlogArticle> bookmarks;
  final Future<void> Function(BlogArticle) onToggleBookmark;

  _ArticleSearchDelegate(this.api, this.bookmarks, this.onToggleBookmark);

  @override
  List<Widget>? buildActions(BuildContext context) => [
        IconButton(icon: const Icon(Icons.clear), onPressed: () => query = ''),
      ];

  @override
  Widget? buildLeading(BuildContext context) =>
      IconButton(icon: const Icon(Icons.arrow_back), onPressed: () => close(context, null));

  @override
  Widget buildResults(BuildContext context) {
    return FutureBuilder<List<BlogArticle>>(
      future: api.fetchPosts(search: query),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator());
        }
        final items = snapshot.data ?? [];
        if (items.isEmpty) {
          return const Center(child: Text('No matching articles found.'));
        }
        return ListView.builder(
          itemCount: items.length,
          itemBuilder: (context, index) {
            final item = items[index];
            return ListTile(
              title: Text(item.title),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => ArticleDetailScreen(
                    article: item,
                    isBookmarked: bookmarks.any((b) => b.id == item.id),
                    onToggleBookmark: () => onToggleBookmark(item),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }

  @override
  Widget buildSuggestions(BuildContext context) => const SizedBox.shrink();
}
