import 'dart:io';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_html/flutter_html.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import '../cms/models/cms_models.dart';
import '../models/article.dart';
import '../services/interest_service.dart';
import '../services/secure_storage_service.dart';
import '../services/wordpress_api_service.dart';
import 'auth_screen.dart';

class ArticleDetailScreen extends StatefulWidget {
  final BlogArticle article;
  final bool isBookmarked;
  final VoidCallback onToggleBookmark;

  const ArticleDetailScreen({
    super.key,
    required this.article,
    required this.isBookmarked,
    required this.onToggleBookmark,
  });

  @override
  State<ArticleDetailScreen> createState() => _ArticleDetailScreenState();
}

class _ArticleDetailScreenState extends State<ArticleDetailScreen> {
  final WordPressApiService _api = WordPressApiService();
  final SecureStorageService _secureStorage = SecureStorageService();
  final InterestService _interestService = InterestService();
  final TextEditingController _commentController = TextEditingController();

  List<ArticleComment> _comments = [];
  bool _loadingComments = true;
  String? _commentsError;

  String? _wpAuthHeader;
  String? _currentUserName;
  String? _currentUserRole;
  String? _currentUserPhoto;

  ArticleComment? _replyingTo;
  bool _submittingComment = false;
  String? _commentFeedback;
  String? _commentSubmitError;

  List<BlogArticle> _relatedPool = [];
  int _visibleRelatedCount = 4;
  int _relatedPage = 1;
  bool _loadingRelated = true;
  bool _loadingMoreRelated = false;
  bool _hasMoreRelated = true;
  InterestProfile _interestProfile = const InterestProfile();

  @override
  void initState() {
    super.initState();
    _loadSessionAndComments();
    _initRelatedAndInterests();
  }

  Future<void> _initRelatedAndInterests() async {
    await _interestService.recordInterest(widget.article, weight: 1);
    final profile = await _interestService.loadProfile();
    if (mounted) {
      setState(() => _interestProfile = profile);
    }
    await _loadRelatedArticles(profile);
  }

  Future<void> _loadRelatedArticles(InterestProfile profile) async {
    setState(() => _loadingRelated = true);
    try {
      final catId = widget.article.categories.isNotEmpty
          ? widget.article.categories.first.id
          : null;
      final fetched = await _api.fetchPosts(categoryId: catId, page: 1, perPage: 10);
      List<BlogArticle> combined = [...fetched];
      if (combined.where((a) => a.id != widget.article.id).length < 4 && catId != null) {
        final extra = await _api.fetchPosts(page: 1, perPage: 10);
        combined.addAll(extra);
      }
      final ranked = _interestService.rankRelated(
        target: widget.article,
        candidates: combined,
        profile: profile,
      );
      if (mounted) {
        setState(() {
          _relatedPool = ranked;
          _relatedPage = 1;
          _hasMoreRelated = fetched.length >= 10 || ranked.length > _visibleRelatedCount;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _hasMoreRelated = false);
    } finally {
      if (mounted) setState(() => _loadingRelated = false);
    }
  }

  Future<void> _loadMoreRelated() async {
    if (_loadingMoreRelated) return;
    if (_visibleRelatedCount < _relatedPool.length) {
      setState(() => _visibleRelatedCount += 4);
      return;
    }
    if (!_hasMoreRelated) return;
    setState(() => _loadingMoreRelated = true);
    try {
      final nextPage = _relatedPage + 1;
      final catId = widget.article.categories.isNotEmpty
          ? widget.article.categories.first.id
          : null;
      final fetched = await _api.fetchPosts(categoryId: catId, page: nextPage, perPage: 10);
      final fallback = fetched.isEmpty && catId != null
          ? await _api.fetchPosts(page: nextPage, perPage: 10)
          : <BlogArticle>[];
      final incoming = [...fetched, ...fallback];
      if (incoming.isEmpty) {
        if (mounted) setState(() => _hasMoreRelated = false);
      } else {
        final ranked = _interestService.rankRelated(
          target: widget.article,
          candidates: [..._relatedPool, ...incoming],
          profile: _interestProfile,
        );
        if (mounted) {
          setState(() {
            _relatedPool = ranked;
            _relatedPage = nextPage;
            _visibleRelatedCount += 4;
            _hasMoreRelated = incoming.length >= 10 || _visibleRelatedCount < ranked.length;
          });
        }
      }
    } catch (_) {
      if (mounted) setState(() => _hasMoreRelated = false);
    } finally {
      if (mounted) setState(() => _loadingMoreRelated = false);
    }
  }

  @override
  void dispose() {
    _commentController.dispose();
    super.dispose();
  }

  Future<void> _loadSessionAndComments() async {
    await Future.wait([
      _loadSession(),
      _loadComments(),
    ]);
  }

  Future<void> _loadSession() async {
    final session = await _secureStorage.readWpCmsSession();
    if (!mounted) return;
    setState(() {
      _wpAuthHeader = session.authHeader;
      _currentUserName = session.displayName ?? session.username;
      _currentUserRole = session.authHeader != null
          ? formatCmsRoleLabel(parseCmsRole(session.role))
          : null;
      _currentUserPhoto = session.photoUrl;
    });
  }

  Future<void> _loadComments() async {
    setState(() {
      _loadingComments = true;
      _commentsError = null;
    });
    try {
      final list = await _api.fetchPostComments(widget.article.id);
      if (mounted) setState(() => _comments = list);
    } catch (e) {
      if (mounted) {
        setState(() => _commentsError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loadingComments = false);
    }
  }

  Future<void> _submitComment() async {
    final authHeader = _wpAuthHeader;
    if (authHeader == null || authHeader.isEmpty) {
      await _openLoginScreen();
      return;
    }

    final clean = _commentController.text.trim();
    if (clean.length < 2 || clean.length > 2000) {
      setState(() => _commentSubmitError = 'Comment must be between 2 and 2000 characters.');
      return;
    }

    setState(() {
      _submittingComment = true;
      _commentSubmitError = null;
      _commentFeedback = null;
    });
    try {
      final posted = await _api.postArticleComment(
        postId: widget.article.id,
        content: clean,
        authHeader: authHeader,
        parentId: _replyingTo?.id ?? 0,
      );
      if (mounted) {
        setState(() {
          _comments = [posted, ..._comments];
          _commentController.clear();
          _replyingTo = null;
          _commentFeedback = 'Comment published.';
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _commentSubmitError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _submittingComment = false);
    }
  }

  Future<void> _openLoginScreen() async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const AuthScreen()),
    );
    await _loadSession();
  }

  @override
  Widget build(BuildContext context) {
    final article = widget.article;
    final localImg = article.localImagePath;
    final isLoggedIn = _wpAuthHeader != null && _wpAuthHeader!.isNotEmpty;
    const brandGold = Color(0xFFD1881F);

    return Scaffold(
      appBar: AppBar(
        title: Text(
          article.categories.isNotEmpty ? article.categories.first.name : 'Article',
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          IconButton(
            icon: Icon(widget.isBookmarked ? Icons.bookmark : Icons.bookmark_border),
            onPressed: () {
              if (!widget.isBookmarked) {
                _interestService.recordInterest(widget.article, weight: 3);
              }
              widget.onToggleBookmark();
            },
          ),
          IconButton(
            icon: const Icon(Icons.share),
            onPressed: () => Share.share('${article.title}\n${article.link}'),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              article.title,
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Text(
              'Published ${article.publishedDate.split("T").first} · By ${article.authorName}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 16),
            if (localImg != null && File(localImg).existsSync())
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Image.file(File(localImg), width: double.infinity, fit: BoxFit.cover),
              )
            else if (article.featuredImageUrl.isNotEmpty)
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: CachedNetworkImage(
                  imageUrl: article.featuredImageUrl,
                  width: double.infinity,
                  fit: BoxFit.cover,
                ),
              ),
            const SizedBox(height: 16),
            Html(
              data: article.contentHtml,
              onLinkTap: (url, _, __) {
                if (url != null && url.startsWith('https://')) {
                  launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
                }
              },
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () => launchUrl(
                  Uri.parse(article.link),
                  mode: LaunchMode.externalApplication,
                ),
                icon: const Icon(Icons.open_in_browser),
                label: const Text('Open Original Website'),
              ),
            ),
            const SizedBox(height: 28),
            const Divider(),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Comments (${_comments.length})',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
                ),
                IconButton(
                  tooltip: 'Refresh comments',
                  onPressed: _loadingComments ? null : _loadComments,
                  icon: const Icon(Icons.refresh),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (!isLoggedIn)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'Sign in required to post a comment',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Only logged-in users can comment on articles.',
                        style: TextStyle(fontSize: 12.5, color: Colors.grey.shade600),
                      ),
                      const SizedBox(height: 12),
                      FilledButton.icon(
                        onPressed: _openLoginScreen,
                        style: FilledButton.styleFrom(
                          backgroundColor: brandGold,
                          foregroundColor: const Color(0xFF0F172A),
                        ),
                        icon: const Icon(Icons.login),
                        label: const Text('Login / Register to Comment'),
                      ),
                    ],
                  ),
                ),
              )
            else
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          CircleAvatar(
                            radius: 16,
                            backgroundColor: brandGold,
                            backgroundImage: (_currentUserPhoto != null &&
                                    _currentUserPhoto!.startsWith('https://'))
                                ? CachedNetworkImageProvider(_currentUserPhoto!)
                                : null,
                            child: (_currentUserPhoto != null &&
                                    _currentUserPhoto!.startsWith('https://'))
                                ? null
                                : const Icon(Icons.person, size: 18, color: Color(0xFF0F172A)),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              '${_currentUserName ?? 'Member'}${_currentUserRole != null ? ' · $_currentUserRole' : ''}',
                              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                            ),
                          ),
                        ],
                      ),
                      if (_replyingTo != null) ...[
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Replying to ${_replyingTo!.authorName}',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                              ),
                            ),
                            IconButton(
                              visualDensity: VisualDensity.compact,
                              icon: const Icon(Icons.close, size: 18),
                              onPressed: () => setState(() => _replyingTo = null),
                            ),
                          ],
                        ),
                      ],
                      const SizedBox(height: 10),
                      TextField(
                        controller: _commentController,
                        maxLines: 3,
                        maxLength: 2000,
                        decoration: const InputDecoration(
                          hintText: 'Write a comment...',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      if (_commentSubmitError != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(
                            _commentSubmitError!,
                            style: TextStyle(color: Colors.red.shade700, fontSize: 12),
                          ),
                        ),
                      if (_commentFeedback != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(
                            _commentFeedback!,
                            style: TextStyle(color: Colors.green.shade700, fontSize: 12),
                          ),
                        ),
                      FilledButton.icon(
                        onPressed: _submittingComment ? null : _submitComment,
                        style: FilledButton.styleFrom(
                          backgroundColor: brandGold,
                          foregroundColor: const Color(0xFF0F172A),
                        ),
                        icon: _submittingComment
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.send),
                        label: Text(
                          _submittingComment
                              ? 'Posting...'
                              : (_replyingTo != null ? 'Post Reply' : 'Post Comment'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 12),
            if (_loadingComments)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_commentsError != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(_commentsError!, style: TextStyle(color: Colors.red.shade700)),
              )
            else if (_comments.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text('No comments yet.'),
              )
            else
              ..._comments.map((c) => Card(
                    margin: EdgeInsets.only(bottom: 10, left: c.parentId > 0 ? 18 : 0),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              CircleAvatar(
                                radius: 15,
                                backgroundImage: c.authorAvatarUrl.startsWith('https://')
                                    ? CachedNetworkImageProvider(c.authorAvatarUrl)
                                    : null,
                                child: c.authorAvatarUrl.startsWith('https://')
                                    ? null
                                    : const Icon(Icons.person, size: 16),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      c.authorName,
                                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                                    ),
                                    Text(
                                      '${c.authorRoleLabel != null && c.authorRoleLabel!.isNotEmpty ? '${c.authorRoleLabel} · ' : ''}${c.date.split("T").first}',
                                      style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
                                    ),
                                  ],
                                ),
                              ),
                              if (isLoggedIn)
                                TextButton(
                                  onPressed: () => setState(() => _replyingTo = c),
                                  child: const Text('Reply'),
                                ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(c.content, style: const TextStyle(height: 1.4)),
                        ],
                      ),
                    ),
                  )),
            if (_loadingRelated || _relatedPool.isNotEmpty) ...[
              const SizedBox(height: 24),
              const Divider(),
              const SizedBox(height: 12),
              Text(
                'Related Content',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 10),
              if (_loadingRelated)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Center(child: CircularProgressIndicator()),
                )
              else ...[
                ..._relatedPool.take(_visibleRelatedCount).map(
                  (rel) => Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      contentPadding: const EdgeInsets.all(12),
                      leading: rel.featuredImageUrl.startsWith('https://')
                          ? ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: CachedNetworkImage(
                                imageUrl: rel.featuredImageUrl,
                                width: 64,
                                height: 64,
                                fit: BoxFit.cover,
                              ),
                            )
                          : null,
                      title: Text(
                        rel.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                      ),
                      subtitle: Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          '${rel.categories.isNotEmpty ? rel.categories.first.name : "News"} · ${rel.publishedDate.split("T").first}',
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => ArticleDetailScreen(
                            article: rel,
                            isBookmarked: false,
                            onToggleBookmark: widget.onToggleBookmark,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                if (_visibleRelatedCount < _relatedPool.length || _hasMoreRelated)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Center(
                      child: OutlinedButton.icon(
                        onPressed: _loadingMoreRelated ? null : _loadMoreRelated,
                        icon: _loadingMoreRelated
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.expand_more),
                        label: Text(_loadingMoreRelated ? 'Loading...' : 'Load More'),
                      ),
                    ),
                  ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
