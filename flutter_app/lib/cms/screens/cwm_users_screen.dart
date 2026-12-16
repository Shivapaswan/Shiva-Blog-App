import 'package:flutter/material.dart';
import '../models/cms_models.dart';
import '../services/cms_api_service.dart';

class CwmUsersTabView extends StatefulWidget {
  final CmsApiService cmsApi;
  final CmsRole currentUserRole;
  final void Function(int wpAuthorId, String authorName, String targetTab)? onInspectAuthor;

  const CwmUsersTabView({
    super.key,
    required this.cmsApi,
    required this.currentUserRole,
    this.onInspectAuthor,
  });

  @override
  State<CwmUsersTabView> createState() => _CwmUsersTabViewState();
}

class _CwmUsersTabViewState extends State<CwmUsersTabView> {
  bool _loading = true;
  bool _busy = false;
  String? _error;
  List<CwmUserRecord> _users = [];
  String _search = '';
  String _statusFilter = 'all';

  @override
  void initState() {
    super.initState();
    _loadUsers();
  }

  Future<void> _loadUsers() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.cmsApi.fetchCwmUsers();
      if (mounted) setState(() => _users = list);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _runAction({
    required CwmUserRecord user,
    required String action,
    String? targetRole,
    String? customNote,
    String? reason,
    String? rejectionType,
    int? rejectionDays,
    String? sid,
  }) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.cmsApi.performCwmUserAction(
        userId: user.id,
        action: action,
        targetRole: targetRole,
        customNote: customNote,
        reason: reason,
        rejectionType: rejectionType,
        rejectionDays: rejectionDays,
        sid: sid,
      );
      await _loadUsers();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Updated ${user.displayName} via Content Writer Manager.')),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _formatSessionTime(String? raw) {
    if (raw == null || raw.trim().isEmpty) return 'Never';
    final normalized = raw.contains('T') ? raw : '${raw.replaceFirst(' ', 'T')}Z';
    final parsed = DateTime.tryParse(normalized);
    if (parsed == null) return raw;
    final diff = DateTime.now().toUtc().difference(parsed.toUtc());
    if (diff.inSeconds < 60) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    return parsed.toLocal().toString().substring(0, 16);
  }

  Future<void> _showRejectDialog(CwmUserRecord user) async {
    String rejectionType = 'temporary';
    int rejectionDays = 30;
    final reasonCtrl = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Reject ${user.displayName}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'temporary', label: Text('Temporary')),
                    ButtonSegment(value: 'permanent', label: Text('Permanent')),
                  ],
                  selected: {rejectionType},
                  onSelectionChanged: (v) => setDialogState(() => rejectionType = v.first),
                ),
                const SizedBox(height: 12),
                if (rejectionType == 'temporary')
                  DropdownButtonFormField<int>(
                    value: rejectionDays,
                    decoration: const InputDecoration(labelText: 'Cooldown Days', border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 7, child: Text('7 days')),
                      DropdownMenuItem(value: 14, child: Text('14 days')),
                      DropdownMenuItem(value: 30, child: Text('30 days')),
                      DropdownMenuItem(value: 90, child: Text('90 days')),
                    ],
                    onChanged: (v) => setDialogState(() => rejectionDays = v ?? 30),
                  ),
                const SizedBox(height: 12),
                TextField(
                  controller: reasonCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Rejection Reason',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Confirm Reject'),
            ),
          ],
        ),
      ),
    );

    if (confirmed == true) {
      await _runAction(
        user: user,
        action: 'reject_writer',
        rejectionType: rejectionType,
        rejectionDays: rejectionType == 'temporary' ? rejectionDays : 0,
        reason: reasonCtrl.text.trim(),
      );
    }
    reasonCtrl.dispose();
  }

  void _openWriterPortfolio(CwmUserRecord user) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => _WriterPortfolioSheet(
        cmsApi: widget.cmsApi,
        user: user,
        onJumpToTab: widget.onInspectAuthor == null
            ? null
            : (tab) {
                Navigator.pop(ctx);
                widget.onInspectAuthor!(
                  user.id,
                  user.displayName.isEmpty ? user.username : user.displayName,
                  tab,
                );
              },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    final onlineCount = _users.where((u) => u.isOnline).length;
    final filtered = _users.where((u) {
      if (_statusFilter == 'online' && !u.isOnline) return false;
      if (_statusFilter == 'suspended' && u.cwmUserStatus != 'suspended') return false;
      if (_statusFilter != 'all' &&
          _statusFilter != 'online' &&
          _statusFilter != 'suspended' &&
          u.cwmWriterStatus != _statusFilter) {
        return false;
      }
      if (_search.trim().isNotEmpty) {
        final q = _search.toLowerCase();
        return u.displayName.toLowerCase().contains(q) ||
            u.username.toLowerCase().contains(q) ||
            u.email.toLowerCase().contains(q);
      }
      return true;
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search users...',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _search = v),
                ),
              ),
              const SizedBox(width: 8),
              DropdownButton<String>(
                value: _statusFilter,
                items: [
                  DropdownMenuItem(value: 'all', child: Text('All (${_users.length})')),
                  DropdownMenuItem(value: 'online', child: Text('Online ($onlineCount)')),
                  const DropdownMenuItem(value: 'pending', child: Text('Pending')),
                  const DropdownMenuItem(value: 'approved', child: Text('Approved')),
                  const DropdownMenuItem(value: 'rejected', child: Text('Rejected')),
                  const DropdownMenuItem(value: 'suspended', child: Text('Suspended')),
                ],
                onChanged: (v) => setState(() => _statusFilter = v ?? 'all'),
              ),
            ],
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Card(
              color: Colors.red.shade50,
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
              ),
            ),
          ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _loadUsers,
            child: ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: filtered.length,
              itemBuilder: (_, i) {
                final u = filtered[i];
                final isProtectedAdmin =
                    u.role == CmsRole.administrator && widget.currentUserRole != CmsRole.administrator;

                return Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ExpansionTile(
                    title: Row(
                      children: [
                        Container(
                          width: 9,
                          height: 9,
                          margin: const EdgeInsets.only(right: 8),
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: u.isOnline ? Colors.green.shade600 : Colors.grey.shade400,
                          ),
                        ),
                        Expanded(
                          child: Text(
                            u.displayName.isEmpty ? u.username : u.displayName,
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                        ),
                      ],
                    ),
                    subtitle: Text(
                      '${u.isOnline ? 'Online' : 'Offline'} · ${u.wpRoleLabel} · ${u.activeSessionsCount} ${u.activeSessionsCount == 1 ? 'session' : 'sessions'}\n'
                      '${u.email} · Last login: ${_formatSessionTime(u.lastLoginAt)}\n'
                      'Posts: ${u.postCount} · Media: ${u.mediaCount} · Writer: ${u.cwmWriterStatus}',
                    ),
                    childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                    children: [
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              FilledButton.tonalIcon(
                                onPressed: () => _openWriterPortfolio(u),
                                icon: const Icon(Icons.folder_copy_outlined, size: 18),
                                label: Text('Content & Media (${u.postCount} posts · ${u.mediaCount} media)'),
                              ),
                              if (!isProtectedAdmin && u.activeSessionsCount > 0)
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () => _runAction(user: u, action: 'force_logout_user'),
                                  icon: const Icon(Icons.logout, size: 17),
                                  label: Text('Force Logout All (${u.activeSessionsCount})'),
                                ),
                            ],
                          ),
                        ),
                      ),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        margin: const EdgeInsets.only(bottom: 10),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.04),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Login Status: ${u.isOnline ? 'Online' : 'Offline'} · Active Sessions: ${u.activeSessionsCount}',
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                color: u.isOnline ? Colors.green.shade700 : Colors.grey.shade700,
                              ),
                            ),
                            Text(
                              'Last Login: ${_formatSessionTime(u.lastLoginAt)} · Last Active: ${_formatSessionTime(u.lastActivityAt)}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            if (u.activeSessions.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              ...u.activeSessions.map(
                                (sess) => Padding(
                                  padding: const EdgeInsets.only(bottom: 6),
                                  child: Row(
                                    children: [
                                      Icon(
                                        sess.platform.toLowerCase().contains('web')
                                            ? Icons.computer
                                            : Icons.smartphone,
                                        size: 16,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          '${sess.deviceName} (${sess.authMethod}${sess.ipMasked.isNotEmpty ? ' · ${sess.ipMasked}' : ''})\nActive ${_formatSessionTime(sess.lastActiveAt)}',
                                          style: const TextStyle(fontSize: 11.5),
                                        ),
                                      ),
                                      if (!isProtectedAdmin)
                                        TextButton(
                                          onPressed: _busy
                                              ? null
                                              : () => _runAction(
                                                    user: u,
                                                    action: 'terminate_session',
                                                    sid: sess.sid,
                                                  ),
                                          child: const Text('Sign Out'),
                                        ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      if (u.fullName.isNotEmpty || u.experience.isNotEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          margin: const EdgeInsets.only(bottom: 10),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.04),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (u.fullName.isNotEmpty) Text('Applicant: ${u.fullName}'),
                              if (u.phone.isNotEmpty || u.location.isNotEmpty)
                                Text('Contact: ${u.phone} · ${u.location}'),
                              if (u.articlesPerWeek.isNotEmpty)
                                Text('Output: ${u.articlesPerWeek}/wk · ${u.workingHours} · ${u.employmentType}'),
                              if (u.experience.isNotEmpty) Text('Experience: ${u.experience}'),
                            ],
                          ),
                        ),
                      if (isProtectedAdmin)
                        const Text(
                          'Administrator accounts can only be modified by an Administrator.',
                          style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic),
                        )
                      else
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (u.cwmWriterStatus == 'pending' || u.role == CmsRole.subscriber) ...[
                              FilledButton(
                                onPressed: _busy
                                    ? null
                                    : () => _runAction(
                                          user: u,
                                          action: 'approve_writer',
                                          targetRole: 'content_writer',
                                        ),
                                child: const Text('Approve Writer'),
                              ),
                              OutlinedButton(
                                onPressed: _busy
                                    ? null
                                    : () => _runAction(
                                          user: u,
                                          action: 'approve_writer',
                                          targetRole: 'author',
                                        ),
                                child: const Text('Approve Author'),
                              ),
                              OutlinedButton(
                                onPressed: _busy ? null : () => _showRejectDialog(u),
                                child: const Text('Reject'),
                              ),
                            ],
                            PopupMenuButton<String>(
                              enabled: !_busy,
                              onSelected: (action) => _runAction(user: u, action: action),
                              itemBuilder: (_) => const [
                                PopupMenuItem(value: 'make_content_writer', child: Text('Set Role: Content Writer')),
                                PopupMenuItem(value: 'make_writer', child: Text('Set Role: Author')),
                                PopupMenuItem(value: 'make_contributor', child: Text('Set Role: Contributor')),
                                PopupMenuItem(value: 'make_editor', child: Text('Set Role: Editor')),
                                PopupMenuItem(
                                  value: 'make_content_writer_manager',
                                  child: Text('Set Role: Content Writer Manager'),
                                ),
                                PopupMenuItem(value: 'make_subscriber', child: Text('Set Role: Subscriber')),
                                PopupMenuItem(value: 'remove_writer_role', child: Text('Remove Writer Role')),
                              ],
                              child: Chip(
                                avatar: const Icon(Icons.manage_accounts, size: 18),
                                label: Text('Role: ${u.wpRoleLabel}'),
                              ),
                            ),
                            OutlinedButton(
                              onPressed: _busy
                                  ? null
                                  : () => _runAction(
                                        user: u,
                                        action: u.cwmUserStatus == 'suspended' ? 'unsuspend_user' : 'suspend_user',
                                      ),
                              child: Text(u.cwmUserStatus == 'suspended' ? 'Unsuspend User' : 'Suspend User'),
                            ),
                          ],
                        ),
                    ],
                  ),
                );
              },
            ),
          ),
        ),
      ],
    );
  }
}

class _WriterPortfolioSheet extends StatefulWidget {
  final CmsApiService cmsApi;
  final CwmUserRecord user;
  final void Function(String targetTab)? onJumpToTab;

  const _WriterPortfolioSheet({
    required this.cmsApi,
    required this.user,
    this.onJumpToTab,
  });

  @override
  State<_WriterPortfolioSheet> createState() => _WriterPortfolioSheetState();
}

class _WriterPortfolioSheetState extends State<_WriterPortfolioSheet> {
  bool _loading = true;
  String? _error;
  List<CmsArticle> _articles = [];
  List<CmsMediaItem> _media = [];
  int _activeView = 0; // 0 = Articles, 1 = Media

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.cmsApi.fetchManagedArticles(page: 1, perPage: 100, authorId: widget.user.id),
        widget.cmsApi.fetchManagedMedia(page: 1, perPage: 100, authorId: widget.user.id),
      ]);
      final artRes = results[0] as ({List<CmsArticle> articles, int total, int totalPages});
      final mediaRes = results[1] as ({List<CmsMediaItem> media, int total, int totalPages});
      final combined = combineAuthorMedia(libraryMedia: mediaRes.media, articles: artRes.articles);
      if (mounted) {
        setState(() {
          _articles = artRes.articles;
          _media = combined;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _previewImage(CmsMediaItem item) {
    showDialog<void>(
      context: context,
      builder: (ctx) => Dialog(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AspectRatio(
              aspectRatio: 16 / 10,
              child: Image.network(
                item.url,
                fit: BoxFit.contain,
                errorBuilder: (_, __, ___) => const Center(child: Icon(Icons.broken_image, size: 48)),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(item.title, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  if ((item.postTitle ?? '').isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text('Article: ${item.postTitle}', style: const TextStyle(fontSize: 12)),
                  ],
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: () => Navigator.pop(ctx),
                      child: const Text('Close'),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final name = widget.user.displayName.isEmpty ? widget.user.username : widget.user.displayName;
    return DraggableScrollableSheet(
      initialChildSize: 0.85,
      minChildSize: 0.5,
      maxChildSize: 0.96,
      expand: false,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 10, 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                      Text(
                        '${widget.user.wpRoleLabel} · ${_articles.length} articles · ${_media.length} media assets',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh',
                  icon: const Icon(Icons.refresh),
                  onPressed: _loading ? null : _load,
                ),
                IconButton(
                  tooltip: 'Close',
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<int>(
                    segments: [
                      ButtonSegment(value: 0, label: Text('Articles (${_articles.length})')),
                      ButtonSegment(value: 1, label: Text('Media (${_media.length})')),
                    ],
                    selected: {_activeView},
                    onSelectionChanged: (v) => setState(() => _activeView = v.first),
                  ),
                ),
                if (widget.onJumpToTab != null) ...[
                  const SizedBox(width: 8),
                  IconButton.filledTonal(
                    tooltip: _activeView == 0 ? 'Open in Articles Tab' : 'Open in Media Tab',
                    icon: const Icon(Icons.open_in_new),
                    onPressed: () => widget.onJumpToTab!(_activeView == 0 ? 'articles' : 'media'),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 10),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Text(_error!, style: TextStyle(color: Colors.red.shade800)),
                        ),
                      )
                    : _activeView == 0
                        ? _articles.isEmpty
                            ? const Center(child: Text('No articles written by this user yet.'))
                            : ListView.builder(
                                controller: scrollCtrl,
                                padding: const EdgeInsets.all(12),
                                itemCount: _articles.length,
                                itemBuilder: (_, i) {
                                  final art = _articles[i];
                                  final thumbs = art.mediaUrls;
                                  return Card(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    child: Padding(
                                      padding: const EdgeInsets.all(12),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            art.title.isEmpty ? '(Untitled)' : art.title,
                                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            '${art.status.name.toUpperCase()} · ${art.wordCount} words · ${thumbs.length} media',
                                            style: const TextStyle(fontSize: 12),
                                          ),
                                          if (thumbs.isNotEmpty) ...[
                                            const SizedBox(height: 8),
                                            SizedBox(
                                              height: 60,
                                              child: ListView.separated(
                                                scrollDirection: Axis.horizontal,
                                                itemCount: thumbs.length,
                                                separatorBuilder: (_, __) => const SizedBox(width: 8),
                                                itemBuilder: (_, idx) => GestureDetector(
                                                  onTap: () => _previewImage(
                                                    CmsMediaItem(
                                                      id: -(i + 1) * 100 - idx,
                                                      url: thumbs[idx],
                                                      title: art.title,
                                                      postTitle: art.title,
                                                      isFromArticle: true,
                                                    ),
                                                  ),
                                                  child: ClipRRect(
                                                    borderRadius: BorderRadius.circular(8),
                                                    child: Image.network(
                                                      thumbs[idx],
                                                      width: 80,
                                                      height: 60,
                                                      fit: BoxFit.cover,
                                                      errorBuilder: (_, __, ___) => Container(
                                                        width: 80,
                                                        height: 60,
                                                        color: Colors.grey.shade200,
                                                        child: const Icon(Icons.broken_image, size: 20),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              )
                        : _media.isEmpty
                            ? const Center(child: Text('No media uploaded or embedded by this user yet.'))
                            : GridView.builder(
                                controller: scrollCtrl,
                                padding: const EdgeInsets.all(12),
                                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                                  crossAxisCount: 2,
                                  crossAxisSpacing: 10,
                                  mainAxisSpacing: 10,
                                  childAspectRatio: 0.9,
                                ),
                                itemCount: _media.length,
                                itemBuilder: (_, i) {
                                  final item = _media[i];
                                  return Card(
                                    clipBehavior: Clip.antiAlias,
                                    child: InkWell(
                                      onTap: () => _previewImage(item),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.stretch,
                                        children: [
                                          Expanded(
                                            child: Image.network(
                                              item.url,
                                              fit: BoxFit.cover,
                                              errorBuilder: (_, __, ___) => Container(
                                                color: Colors.grey.shade200,
                                                child: const Icon(Icons.broken_image),
                                              ),
                                            ),
                                          ),
                                          Padding(
                                            padding: const EdgeInsets.all(8),
                                            child: Column(
                                              crossAxisAlignment: CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  item.title,
                                                  maxLines: 1,
                                                  overflow: TextOverflow.ellipsis,
                                                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                                                ),
                                                Text(
                                                  item.isFromArticle ? 'Article Image' : 'Media Library',
                                                  style: const TextStyle(fontSize: 11),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              ),
          ),
        ],
      ),
    );
  }
}
