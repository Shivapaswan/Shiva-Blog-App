import 'dart:async';
import 'dart:io';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_html/flutter_html.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:image_picker/image_picker.dart';
import '../../services/secure_storage_service.dart';
import '../models/cms_models.dart';
import '../services/cms_api_service.dart';
import '../services/cms_draft_sync_service.dart';
import '../services/cms_notification_service.dart';
import '../widgets/article_preview_dialog.dart';
import '../widgets/cms_notifications_tab.dart';
import '../widgets/conflict_resolution_dialog.dart';
import '../widgets/submission_history_sheet.dart';
import 'cwm_users_screen.dart';
import 'writer_apply_screen.dart';

class CmsHubScreen extends StatefulWidget {
  const CmsHubScreen({super.key});

  @override
  State<CmsHubScreen> createState() => _CmsHubScreenState();
}

class _CmsHubScreenState extends State<CmsHubScreen> {
  final SecureStorageService _secureStorage = SecureStorageService();
  late final CmsApiService _cmsApi = CmsApiService(_secureStorage);
  late final CmsNotificationService _notificationService = CmsNotificationService(_secureStorage);
  final CmsDraftSyncService _draftSync = CmsDraftSyncService();
  StreamSubscription<List<ConnectivityResult>>? _connectivitySub;

  bool _connected = false;
  bool _loading = true;
  bool _isOffline = false;
  bool _loadingMore = false;
  bool _loadingMoreMedia = false;
  int _wpPage = 1;
  int _wpTotal = 0;
  int _wpTotalPages = 1;
  int _mediaPage = 1;
  int _mediaTotal = 0;
  int _mediaTotalPages = 1;

  CmsRole _role = CmsRole.subscriber;
  CmsUserProfile? _profile;
  String _displayName = '';
  List<CmsArticle> _articles = [];
  List<CmsMediaItem> _wpMediaItems = [];
  List<WpCategoryItem> _categories = [];
  List<CmsNotificationItem> _notifications = [];
  bool _notificationsLoading = false;
  String? _loadError;
  String _statusFilter = 'all';
  int? _categoryFilterId;
  String _sortBy = 'date_desc';
  int _articlesUiPage = 1;
  static const int _articlesPageSize = 15;
  String _searchQuery = '';
  String _selectedAuthorKey = 'all';
  String _mediaSearchQuery = '';
  String _mediaSourceFilter = 'all';
  final Map<String, String> _knownAuthorNames = {};

  int _authMode = 0; // 0 = Email Login, 1 = Register (Subscriber)
  TwoFactorChallengeException? _twoFactorChallenge;
  bool _resendingTwoFactorCode = false;
  final TextEditingController _twoFactorCodeCtrl = TextEditingController();
  final TextEditingController _wpUserCtrl = TextEditingController();
  final TextEditingController _wpEmailCtrl = TextEditingController();
  final TextEditingController _wpPassCtrl = TextEditingController();

  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _excerptCtrl = TextEditingController();
  final TextEditingController _contentCtrl = TextEditingController();
  final TextEditingController _seoTitleCtrl = TextEditingController();
  final TextEditingController _seoDescCtrl = TextEditingController();
  final TextEditingController _focusKwCtrl = TextEditingController();
  final TextEditingController _tagCtrl = TextEditingController();
  List<({int id, String name, int count})> _popularTags = [];
  List<int> _selectedCategoryIds = [];
  List<String> _selectedTags = [];
  String _autoSaveBadge = 'Auto-save ready';
  bool _hasUnsavedChanges = false;
  bool _previewMode = false;
  CmsArticle? _editing;

  @override
  void initState() {
    super.initState();
    _bootstrapSession();
    _connectivitySub = Connectivity().onConnectivityChanged.listen((results) async {
      final offline = results.every((r) => r == ConnectivityResult.none);
      if (mounted) {
        setState(() => _isOffline = offline);
      }
      if (!offline && _connected) {
        final synced = await _draftSync.syncPendingDrafts(_cmsApi);
        if (synced > 0 && mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Synced $synced offline draft(s).')),
          );
        }
        if (mounted) {
          await _loadData();
        }
      }
    });
  }

  Future<void> _bootstrapSession() async {
    try {
      final session = await _secureStorage.readWpCmsSession();
      if (session.authHeader != null) {
        await _refreshLiveRoleAndData();
      } else {
        final fbUser = FirebaseAuth.instance.currentUser;
        if (fbUser != null && !fbUser.isAnonymous) {
          final token = await fbUser.getIdToken();
          if (token != null && token.isNotEmpty) {
            final prof = await _cmsApi.syncGoogleOrFirebaseUser(token);
            _applyProfile(prof);
            await _loadData();
          }
        }
      }
    } catch (e) {
      final errMsg = e.toString().replaceFirst('Exception: ', '');
      if (errMsg.toLowerCase().contains('suspend')) {
        await _secureStorage.clearWpCmsSession();
        try {
          await GoogleSignIn().signOut();
        } catch (_) {}
        await FirebaseAuth.instance.signOut().catchError((_) {});
        _connected = false;
        _profile = null;
        _role = CmsRole.subscriber;
        _articles = [];
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(errMsg)),
          );
        }
        return;
      }
      final session = await _secureStorage.readWpCmsSession();
      if (session.authHeader != null) {
        _connected = true;
        _role = parseCmsRole(session.role);
        _displayName = session.displayName ?? 'User';
      } else {
        _role = CmsRole.subscriber;
      }
      _articles = isApprovedCmsUserRole(
        _role,
        capabilities: _profile?.capabilities,
        cwmWriterStatus: _profile?.cwmWriterStatus,
        cwmUserStatus: _profile?.cwmUserStatus,
      )
          ? await _draftSync.getLocalDrafts()
          : [];
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _applyProfile(CmsUserProfile prof) {
    _connected = true;
    _profile = prof;
    _role = prof.role;
    _displayName = prof.displayName;
  }

  Future<void> _refreshLiveRoleAndData() async {
    final prof = await _cmsApi.fetchCurrentUserProfile();
    if (!mounted) return;
    setState(() => _applyProfile(prof));
    await _loadData();
  }

  List<CmsArticle> _mergeLocalAndRemoteArticles(List<CmsArticle> local, List<CmsArticle> remote) {
    final remoteWpIds = remote.where((a) => a.wpPostId != null).map((a) => a.wpPostId!).toSet();
    final remoteLocalIds = remote.map((a) => a.localId).toSet();
    final filteredLocal = local.where((d) {
      if (remoteLocalIds.contains(d.localId)) return false;
      if (d.wpPostId != null && remoteWpIds.contains(d.wpPostId)) return false;
      return true;
    }).toList();
    return [...filteredLocal, ...remote];
  }

  Future<void> _loadData() async {
    if (!isApprovedCmsUserRole(
      _role,
      capabilities: _profile?.capabilities,
      cwmWriterStatus: _profile?.cwmWriterStatus,
      cwmUserStatus: _profile?.cwmUserStatus,
    )) {
      if (mounted) {
        setState(() {
          _articles = [];
          _wpMediaItems = [];
          _loadError = null;
        });
      }
      return;
    }
    if (mounted && _loadError != null) {
      setState(() => _loadError = null);
    }
    try {
      await _draftSync.syncPendingDrafts(_cmsApi);
      final localBefore = await _draftSync.getLocalDrafts();
      final results = await Future.wait([
        _cmsApi.fetchManagedArticles(page: 1, perPage: 100),
        _cmsApi
            .fetchManagedMedia(page: 1, perPage: 100)
            .catchError((_) => (media: <CmsMediaItem>[], total: 0, totalPages: 1)),
        _cmsApi
            .fetchPopularTags()
            .catchError((_) => <({int id, String name, int count})>[]),
        _cmsApi.fetchCategories().catchError((_) => <WpCategoryItem>[]),
        _notificationService
            .fetchNotifications(localDrafts: localBefore)
            .catchError((_) => <CmsNotificationItem>[]),
      ]);
      final remoteRes = results[0] as ({List<CmsArticle> articles, int total, int totalPages});
      final mediaRes = results[1] as ({List<CmsMediaItem> media, int total, int totalPages});
      final tagsRes = results[2] as List<({int id, String name, int count})>;
      final categoriesRes = results[3] as List<WpCategoryItem>;
      final notificationsRes = results[4] as List<CmsNotificationItem>;
      final local = await _draftSync.getLocalDrafts();
      if (mounted) {
        setState(() {
          _wpPage = 1;
          _wpTotal = remoteRes.total;
          _wpTotalPages = remoteRes.totalPages;
          _articles = _mergeLocalAndRemoteArticles(local, remoteRes.articles);
          _mediaPage = 1;
          _mediaTotal = mediaRes.total;
          _mediaTotalPages = mediaRes.totalPages;
          _wpMediaItems = mediaRes.media;
          _loadError = null;
          if (tagsRes.isNotEmpty) {
            _popularTags = tagsRes;
          }
          if (categoriesRes.isNotEmpty) {
            _categories = categoriesRes;
          }
          _notifications = notificationsRes;
        });
      }
    } catch (e) {
      final local = await _draftSync.getLocalDrafts();
      final notificationsFallback = await _notificationService
          .fetchNotifications(localDrafts: local)
          .catchError((_) => <CmsNotificationItem>[]);
      if (mounted) {
        setState(() {
          _articles = local;
          _notifications = notificationsFallback;
          _loadError = e.toString().replaceFirst('Exception: ', '');
        });
      }
    }
  }

  Future<void> _loadMoreArticles() async {
    if (_loadingMore || _wpPage >= _wpTotalPages || !canAuthorRole(_role)) return;
    setState(() => _loadingMore = true);
    try {
      final nextPage = _wpPage + 1;
      final remoteRes = await _cmsApi.fetchManagedArticles(page: nextPage, perPage: 100);
      if (mounted) {
        setState(() {
          _wpPage = nextPage;
          _wpTotal = remoteRes.total;
          _wpTotalPages = remoteRes.totalPages;
          final existingIds = _articles.map((a) => a.localId).toSet();
          _articles = [
            ..._articles,
            ...remoteRes.articles.where((a) => !existingIds.contains(a.localId)),
          ];
        });
      }
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _loadMoreMedia() async {
    if (_loadingMoreMedia || _mediaPage >= _mediaTotalPages || !canAuthorRole(_role)) return;
    setState(() => _loadingMoreMedia = true);
    try {
      final nextPage = _mediaPage + 1;
      final mediaRes = await _cmsApi.fetchManagedMedia(page: nextPage, perPage: 100);
      if (mounted) {
        setState(() {
          _mediaPage = nextPage;
          _mediaTotal = mediaRes.total;
          _mediaTotalPages = mediaRes.totalPages;
          final existingUrls = _wpMediaItems.map((m) => m.url).toSet();
          _wpMediaItems = [
            ..._wpMediaItems,
            ...mediaRes.media.where((m) => !existingUrls.contains(m.url)),
          ];
        });
      }
    } finally {
      if (mounted) setState(() => _loadingMoreMedia = false);
    }
  }

  Future<void> _syncAuthorPortfolio(int authorId) async {
    if (authorId <= 0) return;
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        _cmsApi.fetchManagedArticles(page: 1, perPage: 100, authorId: authorId),
        _cmsApi
            .fetchManagedMedia(page: 1, perPage: 100, authorId: authorId)
            .catchError((_) => (media: <CmsMediaItem>[], total: 0, totalPages: 1)),
      ]);
      final remoteRes = results[0] as ({List<CmsArticle> articles, int total, int totalPages});
      final mediaRes = results[1] as ({List<CmsMediaItem> media, int total, int totalPages});
      if (mounted) {
        setState(() {
          final byLocalId = {for (final a in _articles) a.localId: a};
          for (final a in remoteRes.articles) {
            byLocalId[a.localId] = a;
          }
          _articles = byLocalId.values.toList();

          final byUrl = {for (final m in _wpMediaItems) m.url: m};
          for (final m in mediaRes.media) {
            byUrl[m.url] = m;
          }
          _wpMediaItems = byUrl.values.toList();
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _articleAuthorKey(CmsArticle art) {
    if (art.authorId != null && art.authorId! > 0) return 'id:${art.authorId}';
    final name = (art.authorName ?? '').trim();
    if (name.isNotEmpty) return 'name:${name.toLowerCase()}';
    return 'self';
  }

  String _mediaAuthorKey(CmsMediaItem item) {
    if (item.authorId != null && item.authorId! > 0) return 'id:${item.authorId}';
    final name = (item.authorName ?? '').trim();
    if (name.isNotEmpty) return 'name:${name.toLowerCase()}';
    return 'self';
  }

  List<({String key, String name, int? wpAuthorId, int articleCount, int mediaCount})> _buildAuthorDirectory() {
    final combinedMedia = combineAuthorMedia(libraryMedia: _wpMediaItems, articles: _articles);
    final names = <String, String>{..._knownAuthorNames};
    final ids = <String, int?>{};
    final articleCounts = <String, int>{};
    final mediaCounts = <String, int>{};

    for (final a in _articles) {
      final k = _articleAuthorKey(a);
      articleCounts[k] = (articleCounts[k] ?? 0) + 1;
      if (a.authorId != null && a.authorId! > 0) ids[k] = a.authorId;
      final label = (a.authorName ?? '').trim();
      if (label.isNotEmpty) {
        names[k] = label;
      } else {
        names.putIfAbsent(k, () => _displayName.isNotEmpty ? _displayName : 'Writer');
      }
    }

    for (final m in combinedMedia) {
      final k = _mediaAuthorKey(m);
      mediaCounts[k] = (mediaCounts[k] ?? 0) + 1;
      if (m.authorId != null && m.authorId! > 0) ids[k] = m.authorId;
      final label = (m.authorName ?? '').trim();
      if (label.isNotEmpty) {
        names[k] = label;
      } else {
        names.putIfAbsent(k, () => _displayName.isNotEmpty ? _displayName : 'Writer');
      }
    }

    final keys = {...articleCounts.keys, ...mediaCounts.keys, ..._knownAuthorNames.keys}.toList();
    keys.sort((a, b) => (articleCounts[b] ?? 0).compareTo(articleCounts[a] ?? 0));

    return keys
        .map(
          (k) => (
            key: k,
            name: names[k] ?? k,
            wpAuthorId: ids[k] ?? (k.startsWith('id:') ? int.tryParse(k.substring(3)) : null),
            articleCount: articleCounts[k] ?? 0,
            mediaCount: mediaCounts[k] ?? 0,
          ),
        )
        .toList();
  }

  Future<void> _connectAccount() async {
    setState(() => _loading = true);
    try {
      CmsUserProfile prof;
      if (_twoFactorChallenge != null) {
        prof = await _cmsApi.verifyTwoFactorLogin(
          challengeToken: _twoFactorChallenge!.challengeToken,
          code: _twoFactorCodeCtrl.text.trim(),
        );
        _twoFactorChallenge = null;
        _twoFactorCodeCtrl.clear();
      } else if (_authMode == 0) {
        prof = await _cmsApi.loginWithEmailPassword(
          email: _wpEmailCtrl.text.trim().toLowerCase(),
          password: _wpPassCtrl.text,
        );
      } else {
        prof = await _cmsApi.registerSubscriberAccount(
          username: _wpUserCtrl.text.trim(),
          email: _wpEmailCtrl.text.trim().toLowerCase(),
          password: _wpPassCtrl.text,
        );
      }
      _wpPassCtrl.clear();
      _applyProfile(prof);
      await _loadData();
    } on TwoFactorChallengeException catch (challenge) {
      if (mounted) {
        setState(() {
          _twoFactorChallenge = challenge;
          _twoFactorCodeCtrl.clear();
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(challenge.message)),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resendCmsTwoFactorCode() async {
    final challenge = _twoFactorChallenge;
    if (challenge == null || _resendingTwoFactorCode) return;
    setState(() => _resendingTwoFactorCode = true);
    try {
      final res = await _cmsApi.sendTwoFactorCode(
        challengeToken: challenge.challengeToken,
        purpose: 'login',
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(res.message)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _resendingTwoFactorCode = false);
    }
  }

  Future<void> _forgotPassword() async {
    final email = _wpEmailCtrl.text.trim().toLowerCase();
    if (!email.contains('@') || !email.contains('.')) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter your email address first.')),
      );
      return;
    }
    setState(() => _loading = true);
    try {
      final msg = await _cmsApi.forgotPassword(email);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _insertFormattingTag(String startTag, String endTag) {
    final sel = _contentCtrl.selection;
    final text = _contentCtrl.text;
    if (!sel.isValid) {
      _contentCtrl.text = '$text$startTag$endTag';
    } else {
      final selected = text.substring(sel.start, sel.end);
      final next = text.replaceRange(sel.start, sel.end, '$startTag${selected.isEmpty ? "Text" : selected}$endTag');
      _contentCtrl.text = next;
    }
    _triggerAutoSave();
  }

  void _populateEditorFromArticle(CmsArticle art) {
    _editing = art;
    _titleCtrl.text = art.title;
    _excerptCtrl.text = art.excerpt;
    _contentCtrl.text = art.contentHtml;
    _seoTitleCtrl.text = art.seoTitle;
    _seoDescCtrl.text = art.seoDescription;
    _focusKwCtrl.text = art.focusKeyword;
    setState(() {
      _selectedCategoryIds = List<int>.from(art.categoryIds);
      _selectedTags = List<String>.from(art.tagNames);
      _hasUnsavedChanges = false;
      _autoSaveBadge = art.pendingSync
          ? 'Queued offline for sync'
          : 'Loaded v${art.revision} (${art.updatedAt.split(".").first})';
    });
  }

  void _resetEditorDraft() {
    _editing = null;
    _titleCtrl.clear();
    _excerptCtrl.clear();
    _contentCtrl.clear();
    _seoTitleCtrl.clear();
    _seoDescCtrl.clear();
    _focusKwCtrl.clear();
    _tagCtrl.clear();
    setState(() {
      _selectedCategoryIds = [];
      _selectedTags = [];
      _hasUnsavedChanges = false;
      _autoSaveBadge = 'Auto-save ready';
    });
  }

  Future<void> _confirmExitWithUnsavedChanges() async {
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Unsaved Changes'),
        content: const Text(
          'You have edits that have not been saved to the server yet. Save a local offline draft before leaving?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop('stay'),
            child: const Text('Keep Editing'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop('discard'),
            child: const Text('Discard & Leave'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop('save_leave'),
            child: const Text('Save Draft & Leave'),
          ),
        ],
      ),
    );
    if (!mounted || choice == null || choice == 'stay') return;
    if (choice == 'save_leave') {
      final draft = _buildDraftFromFields(CmsArticleStatus.draft);
      await _draftSync.saveLocalDraft(draft.copyWith(pendingSync: true));
    }
    if (mounted) {
      setState(() => _hasUnsavedChanges = false);
      Navigator.of(context).pop();
    }
  }

  void _triggerAutoSave() {
    if (!isApprovedCmsUserRole(
      _role,
      capabilities: _profile?.capabilities,
      cwmWriterStatus: _profile?.cwmWriterStatus,
      cwmUserStatus: _profile?.cwmUserStatus,
    )) {
      return;
    }
    _hasUnsavedChanges = true;
    final current = _buildDraftFromFields(CmsArticleStatus.draft);
    _draftSync.scheduleAutoSave(current, onSaved: (_) {
      if (mounted) {
        setState(() {
          _autoSaveBadge = 'Auto-saved offline (${TimeOfDay.now().format(context)})';
        });
      }
    });
  }

  CmsArticle _buildDraftFromFields(CmsArticleStatus targetStatus) {
    final nowIso = DateTime.now().toIso8601String();
    final draft = (_editing ??
            CmsArticle(
              localId: 'draft_${DateTime.now().millisecondsSinceEpoch}',
              title: '',
              contentHtml: '',
              createdAt: nowIso,
              updatedAt: nowIso,
            ))
        .copyWith(
      title: _titleCtrl.text.trim(),
      excerpt: _excerptCtrl.text.trim(),
      contentHtml: _contentCtrl.text,
      seoTitle: _seoTitleCtrl.text.trim(),
      seoDescription: _seoDescCtrl.text.trim(),
      focusKeyword: _focusKwCtrl.text.trim(),
      categoryIds: _selectedCategoryIds,
      tagNames: _selectedTags,
      status: targetStatus,
      updatedAt: nowIso,
    );
    _editing = draft;
    return draft;
  }

  Future<void> _saveArticle(
    CmsArticleStatus targetStatus, {
    bool forceOverwrite = false,
  }) async {
    if (!isApprovedCmsUserRole(
      _role,
      capabilities: _profile?.capabilities,
      cwmWriterStatus: _profile?.cwmWriterStatus,
      cwmUserStatus: _profile?.cwmUserStatus,
    )) {
      return;
    }
    final article = _buildDraftFromFields(targetStatus);
    if (article.title.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter an article title first.')),
      );
      return;
    }
    setState(() => _loading = true);
    try {
      final saved = await _cmsApi.saveOrSubmitArticle(
        article,
        forceOverwrite: forceOverwrite,
      );
      await _draftSync.deleteLocalDraft(article.localId);
      if (saved.localId != article.localId) {
        await _draftSync.deleteLocalDraft(saved.localId);
      }
      await _loadData();
      if (mounted) {
        setState(() {
          _editing = saved;
          _hasUnsavedChanges = false;
          _autoSaveBadge = 'Last saved ${TimeOfDay.now().format(context)} (${saved.status.name})';
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Article synced (${saved.status.name.toUpperCase()}).')),
        );
      }
    } on CmsConflictException catch (conflict) {
      await _draftSync.saveLocalDraft(article.copyWith(pendingSync: true));
      if (!mounted) return;
      setState(() => _loading = false);
      final resolution = await showDialog<ConflictResolutionChoice>(
        context: context,
        builder: (_) => ConflictResolutionDialog(
          localArticle: article,
          serverArticle: conflict.serverArticle,
          message: conflict.message,
        ),
      );
      if (!mounted) return;
      if (resolution == ConflictResolutionChoice.keepLocalOverwrite) {
        await _saveArticle(targetStatus, forceOverwrite: true);
      } else if (resolution == ConflictResolutionChoice.loadServer &&
          conflict.serverArticle != null) {
        await _draftSync.deleteLocalDraft(article.localId);
        _populateEditorFromArticle(conflict.serverArticle!);
        await _loadData();
      }
    } catch (e) {
      await _draftSync.saveLocalDraft(article.copyWith(pendingSync: true));
      if (mounted) {
        setState(() => _autoSaveBadge = 'Saved offline · pending sync');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Saved offline for sync: ${e.toString().replaceFirst('Exception: ', '')}')),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickAndUploadImage() async {
    if (!canUploadMediaRole(_role)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Your current role does not allow media uploads.')),
      );
      return;
    }
    final picker = ImagePicker();
    final picked = await picker.pickImage(source: ImageSource.gallery);
    if (picked == null) return;
    setState(() => _loading = true);
    try {
      final media = await _cmsApi.uploadCompressedImage(
        file: File(picked.path),
        title: _titleCtrl.text.isEmpty ? 'Shiva Blog Image' : _titleCtrl.text,
        altText: _titleCtrl.text,
        caption: '',
      );
      final safeAlt = media.altText.replaceAll('"', '&quot;');
      final wpClass = media.id > 0 ? ' class="wp-image-${media.id}" data-wp-media-id="${media.id}"' : '';
      final blockHtml = '<figure class="wp-block-image size-large"><img src="${media.url}" alt="$safeAlt"$wpClass /></figure>';
      final sel = _contentCtrl.selection;
      final text = _contentCtrl.text;
      if (!sel.isValid) {
        _contentCtrl.text = text.isEmpty ? blockHtml : '$text\n$blockHtml';
      } else {
        _contentCtrl.text = text.replaceRange(sel.start, sel.end, '\n$blockHtml\n');
      }
      _triggerAutoSave();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _rejectWithReason(CmsArticle item) async {
    if (item.wpPostId == null) return;
    final reasonCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reject Submission'),
        content: TextField(
          controller: reasonCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Rejection Reason (shown to author)',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Reject')),
        ],
      ),
    );
    final reason = reasonCtrl.text.trim();
    reasonCtrl.dispose();
    if (ok != true) return;
    await _cmsApi.reviewArticle(
      wpPostId: item.wpPostId!,
      decision: 'reject',
      reason: reason.isEmpty ? 'Please expand content and verify sources.' : reason,
    );
    await _loadData();
  }

  @override
  void dispose() {
    _connectivitySub?.cancel();
    _draftSync.dispose();
    _twoFactorCodeCtrl.dispose();
    _wpUserCtrl.dispose();
    _wpEmailCtrl.dispose();
    _wpPassCtrl.dispose();
    _titleCtrl.dispose();
    _excerptCtrl.dispose();
    _contentCtrl.dispose();
    _seoTitleCtrl.dispose();
    _seoDescCtrl.dispose();
    _focusKwCtrl.dispose();
    _tagCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const brandGold = Color(0xFFD1881F);

    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    if (!_connected) {
      return Scaffold(
        appBar: AppBar(title: const Text('Shiva Blog CMS Studio')),
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const Text(
              'Account & Content Writer Manager Auth',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            const Text(
              'Sign in over HTTPS to load your live role (Subscriber, Content Writer, Author, Editor, Content Writer Manager, or Administrator).',
            ),
            const SizedBox(height: 16),
            if (_twoFactorChallenge != null) ...[
              Text(
                _twoFactorChallenge!.method == 'email'
                    ? 'Enter the 6-digit verification code sent to ${_twoFactorChallenge!.emailMasked ?? _twoFactorChallenge!.email}:'
                    : 'Enter the 6-digit verification code from your authenticator app for ${_twoFactorChallenge!.email}:',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _twoFactorCodeCtrl,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: InputDecoration(
                  labelText: _twoFactorChallenge!.method == 'email'
                      ? '6-digit Email Verification Code'
                      : '6-digit Verification Code',
                  border: const OutlineInputBorder(),
                ),
              ),
              if (_twoFactorChallenge!.method == 'email')
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton.icon(
                    onPressed: _resendingTwoFactorCode ? null : _resendCmsTwoFactorCode,
                    icon: const Icon(Icons.refresh, size: 16),
                    label: Text(_resendingTwoFactorCode ? 'Sending...' : 'Resend Email Code'),
                  ),
                ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _connectAccount,
                style: FilledButton.styleFrom(
                  backgroundColor: brandGold,
                  foregroundColor: const Color(0xFF0F172A),
                  minimumSize: const Size.fromHeight(48),
                ),
                child: const Text('Verify & Login', style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              TextButton(
                onPressed: () => setState(() {
                  _twoFactorChallenge = null;
                  _twoFactorCodeCtrl.clear();
                }),
                child: const Text('Back to Login'),
              ),
            ] else ...[
              SegmentedButton<int>(
                segments: const [
                  ButtonSegment(value: 0, label: Text('Login')),
                  ButtonSegment(value: 1, label: Text('Register')),
                ],
                selected: {_authMode == 1 ? 1 : 0},
                onSelectionChanged: (v) => setState(() => _authMode = v.first),
              ),
              const SizedBox(height: 16),
              if (_authMode == 1) ...[
                TextField(
                  controller: _wpUserCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Username',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              TextField(
                controller: _wpEmailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: InputDecoration(
                  labelText: _authMode == 1 ? 'Email Address (Starts as Subscriber)' : 'Email Address',
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _wpPassCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Password',
                  border: OutlineInputBorder(),
                ),
              ),
              if (_authMode == 0)
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: _forgotPassword,
                    child: const Text('Forgot password?'),
                  ),
                )
              else
                const SizedBox(height: 14),
              FilledButton(
                onPressed: _connectAccount,
                style: FilledButton.styleFrom(
                  backgroundColor: brandGold,
                  foregroundColor: const Color(0xFF0F172A),
                  minimumSize: const Size.fromHeight(48),
                ),
                child: Text(
                  _authMode == 1 ? 'Register as Subscriber' : 'Login Securely',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ],
        ),
      );
    }

    final isSuspended = _profile?.isSuspended ?? false;
    final caps = _profile?.capabilities;
    final isApprovedCmsUser = isApprovedCmsUserRole(
      _role,
      capabilities: caps,
      cwmWriterStatus: _profile?.cwmWriterStatus,
      cwmUserStatus: _profile?.cwmUserStatus,
    );

    final scheme = Theme.of(context).colorScheme;

    if (isSuspended) {
      return Scaffold(
        appBar: AppBar(
          title: const Text('Account Suspended'),
          actions: [
            IconButton(
              tooltip: 'Refresh Status',
              icon: const Icon(Icons.sync),
              onPressed: () async {
                setState(() => _loading = true);
                try {
                  await _refreshLiveRoleAndData();
                } finally {
                  if (mounted) setState(() => _loading = false);
                }
              },
            ),
            IconButton(
              tooltip: 'Sign Out',
              icon: const Icon(Icons.logout),
              onPressed: () async {
                await _cmsApi.signOutWordPress();
                if (mounted) {
                  setState(() {
                    _connected = false;
                    _profile = null;
                    _role = CmsRole.subscriber;
                  });
                }
              },
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              color: scheme.errorContainer,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  'Your account is suspended under Content Writer Manager rules and cannot access Shiva Blog Content Management System.',
                  style: TextStyle(color: scheme.onErrorContainer, fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ],
        ),
      );
    }

    // Subscribers and unapproved users cannot open Shiva Blog Content Management System;
    // immediately open the Apply to Become a Content Writer form instead.
    if (!isApprovedCmsUser) {
      return Scaffold(
        appBar: AppBar(
          title: const Text('Apply to Become a Content Writer'),
          actions: [
            IconButton(
              tooltip: 'Check Approval Status',
              icon: const Icon(Icons.sync),
              onPressed: () async {
                setState(() => _loading = true);
                try {
                  await _refreshLiveRoleAndData();
                } finally {
                  if (mounted) setState(() => _loading = false);
                }
              },
            ),
            IconButton(
              tooltip: 'Sign Out',
              icon: const Icon(Icons.logout),
              onPressed: () async {
                await _cmsApi.signOutWordPress();
                if (mounted) {
                  setState(() {
                    _connected = false;
                    _profile = null;
                    _role = CmsRole.subscriber;
                  });
                }
              },
            ),
          ],
        ),
        body: Column(
          children: [
            Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: scheme.secondaryContainer,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: scheme.outlineVariant),
              ),
              child: Text(
                'Shiva Blog Content Management System is only available for approved Content Writers and editorial staff. Submit your application below.',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: scheme.onSecondaryContainer,
                ),
              ),
            ),
            Expanded(
              child: WriterApplyTabView(
                cmsApi: _cmsApi,
                onRoleChanged: _refreshLiveRoleAndData,
              ),
            ),
          ],
        ),
      );
    }

    final canAuthor = true;
    final canPublishDirectly = !isSuspended && (caps?.canPublishPosts ?? canPublishDirectlyRole(_role));
    final isReviewer = !isSuspended && ((caps?.canEditOthersPosts ?? false) || isReviewerRole(_role));
    final isCwmManager = !isSuspended && ((caps?.canManageWriters ?? false) || isCwmManagerRole(_role));
    final canUpload = !isSuspended && (caps?.canUploadFiles ?? canUploadMediaRole(_role));
    final canDeletePublished =
        !isSuspended && ((caps?.canDeletePublishedPosts ?? false) || isReviewer || _role == CmsRole.author);
    final showWriterApply =
        !isSuspended && ((caps?.canApplyWriter ?? false) || canApplyWriterRole(_role)) && canApplyWriterRole(_role);

    final combinedMedia = combineAuthorMedia(libraryMedia: _wpMediaItems, articles: _articles);
    final authorDirectory = _buildAuthorDirectory();
    final activeAuthorKey = _selectedAuthorKey == 'all' ||
            authorDirectory.any((entry) => entry.key == _selectedAuthorKey)
        ? _selectedAuthorKey
        : 'all';

    final filtered = _articles.where((a) {
      if (activeAuthorKey != 'all' && _articleAuthorKey(a) != activeAuthorKey) return false;
      if (_statusFilter != 'all' && statusToWire(a.status) != _statusFilter) return false;
      if (_categoryFilterId != null && !a.categoryIds.contains(_categoryFilterId)) return false;
      if (_searchQuery.trim().isNotEmpty) {
        final q = _searchQuery.trim().toLowerCase();
        final inTitle = a.title.toLowerCase().contains(q);
        final inExcerpt = a.excerpt.toLowerCase().contains(q);
        final inTags = a.tagNames.any((t) => t.toLowerCase().contains(q));
        if (!inTitle && !inExcerpt && !inTags) return false;
      }
      return true;
    }).toList();

    filtered.sort((a, b) {
      switch (_sortBy) {
        case 'date_asc':
          return a.updatedAt.compareTo(b.updatedAt);
        case 'title_asc':
          return a.title.toLowerCase().compareTo(b.title.toLowerCase());
        case 'title_desc':
          return b.title.toLowerCase().compareTo(a.title.toLowerCase());
        case 'date_desc':
        default:
          return b.updatedAt.compareTo(a.updatedAt);
      }
    });

    final filteredMedia = combinedMedia.where((m) {
      if (activeAuthorKey != 'all' && _mediaAuthorKey(m) != activeAuthorKey) return false;
      if (_mediaSourceFilter == 'library' && m.isFromArticle) return false;
      if (_mediaSourceFilter == 'article' && !m.isFromArticle) return false;
      if (_mediaSearchQuery.trim().isNotEmpty) {
        final q = _mediaSearchQuery.toLowerCase();
        return m.title.toLowerCase().contains(q) ||
            (m.authorName ?? '').toLowerCase().contains(q) ||
            (m.postTitle ?? '').toLowerCase().contains(q);
      }
      return true;
    }).toList();

    final unreadAlertCount = _notifications.where((n) => !n.read).length;

    final tabNames = <String>[
      'dashboard',
      if (showWriterApply) 'writer_apply',
      if (canAuthor) 'editor',
      if (canAuthor) 'articles',
      if (canAuthor) 'media',
      'alerts',
      if (isReviewer) 'review',
      if (isCwmManager) 'cwm_users',
    ];

    final tabs = <Tab>[
      const Tab(text: 'Dashboard'),
      if (showWriterApply) const Tab(text: 'Writer Apply'),
      if (canAuthor) const Tab(text: 'Editor'),
      if (canAuthor) const Tab(text: 'Articles'),
      if (canAuthor) const Tab(text: 'Media'),
      Tab(text: unreadAlertCount > 0 ? 'Alerts ($unreadAlertCount)' : 'Alerts'),
      if (isReviewer) const Tab(text: 'Review Queue'),
      if (isCwmManager) const Tab(text: 'CWM Users'),
    ];

    final roleBadge = _profile?.wpRoleLabel ?? formatCmsRoleLabel(_role);

    return PopScope(
      canPop: !_hasUnsavedChanges,
      onPopInvoked: (didPop) async {
        if (didPop) return;
        await _confirmExitWithUnsavedChanges();
      },
      child: DefaultTabController(
        key: ValueKey('${_role.name}_${tabs.length}_$isSuspended'),
        length: tabs.length,
        child: Builder(
          builder: (tabCtx) {
            void jumpToTab(String name) {
              final idx = tabNames.indexOf(name);
              if (idx >= 0) {
                DefaultTabController.of(tabCtx).animateTo(idx);
              }
            }

            final views = <Widget>[
              _buildDashboardTab(
                isSuspended: isSuspended,
                showWriterApply: showWriterApply,
                isCwmManager: isCwmManager,
                isReviewer: isReviewer,
                combinedMediaCount: combinedMedia.length,
                authorDirectory: authorDirectory,
                onInspectAuthor: (key, wpId, name, targetTab) {
                  setState(() {
                    _selectedAuthorKey = key;
                    _knownAuthorNames[key] = name;
                    _articlesUiPage = 1;
                  });
                  if (wpId != null && wpId > 0) {
                    _syncAuthorPortfolio(wpId);
                  }
                  jumpToTab(targetTab);
                },
              ),
              if (showWriterApply)
                WriterApplyTabView(
                  cmsApi: _cmsApi,
                  onRoleChanged: _refreshLiveRoleAndData,
                ),
              if (canAuthor) _buildEditorTab(canPublishDirectly, canUpload),
              if (canAuthor)
                _buildArticlesTab(
                  tabCtx,
                  filtered,
                  authorDirectory: authorDirectory,
                  activeAuthorKey: activeAuthorKey,
                  isReviewer: isReviewer,
                  canPublishDirectly: canPublishDirectly,
                  canDeletePublished: canDeletePublished,
                  onJumpToEditor: () => jumpToTab('editor'),
                ),
              if (canAuthor)
                _buildMediaTab(
                  filteredMedia,
                  authorDirectory: authorDirectory,
                  activeAuthorKey: activeAuthorKey,
                  isReviewer: isReviewer,
                  canUpload: canUpload,
                ),
              CmsNotificationsTab(
                notifications: _notifications,
                loading: _notificationsLoading,
                onRefresh: _refreshNotificationsOnly,
                onCheckDraftReminders: _checkDraftRemindersNow,
                onMarkRead: _markNotificationAsRead,
                onOpenArticle: (item) {
                  if (item.articleId == null) return;
                  final match = _articles.where((a) => a.wpPostId == item.articleId).firstOrNull;
                  if (match != null) {
                    _openArticlePreview(match, onJumpToEditor: () => jumpToTab('editor'));
                  }
                },
              ),
              if (isReviewer) _buildReviewQueueTab(() => jumpToTab('editor')),
              if (isCwmManager)
                CwmUsersTabView(
                  cmsApi: _cmsApi,
                  currentUserRole: _role,
                  onInspectAuthor: (wpAuthorId, authorName, targetTab) {
                    final key = 'id:$wpAuthorId';
                    setState(() {
                      _selectedAuthorKey = key;
                      _knownAuthorNames[key] = authorName;
                      _articlesUiPage = 1;
                    });
                    _syncAuthorPortfolio(wpAuthorId);
                    jumpToTab(targetTab);
                  },
                ),
            ];

            return Scaffold(
              appBar: AppBar(
                title: Text('Shiva Blog CMS · $roleBadge', overflow: TextOverflow.ellipsis),
                actions: [
                  if (_isOffline)
                    const Padding(
                      padding: EdgeInsets.only(right: 6),
                      child: Icon(Icons.cloud_off, size: 20),
                    ),
                  IconButton(
                    tooltip: 'Sync Account Role',
                    icon: const Icon(Icons.sync),
                    onPressed: () async {
                      setState(() => _loading = true);
                      try {
                        await _refreshLiveRoleAndData();
                      } finally {
                        if (mounted) setState(() => _loading = false);
                      }
                    },
                  ),
                  IconButton(
                    tooltip: 'Sign Out',
                    icon: const Icon(Icons.logout),
                    onPressed: () async {
                      await _cmsApi.signOutWordPress();
                      if (mounted) {
                        setState(() {
                          _connected = false;
                          _profile = null;
                          _role = CmsRole.subscriber;
                          _hasUnsavedChanges = false;
                        });
                      }
                    },
                  ),
                ],
                bottom: TabBar(
                  isScrollable: tabs.length > 3,
                  tabs: tabs,
                ),
              ),
              body: TabBarView(children: views),
            );
          },
        ),
      ),
    );
  }

  Future<void> _refreshNotificationsOnly() async {
    setState(() => _notificationsLoading = true);
    try {
      final local = await _draftSync.getLocalDrafts();
      final list = await _notificationService.fetchNotifications(localDrafts: local);
      if (mounted) setState(() => _notifications = list);
    } finally {
      if (mounted) setState(() => _notificationsLoading = false);
    }
  }

  Future<void> _checkDraftRemindersNow() async {
    setState(() => _notificationsLoading = true);
    try {
      final local = await _draftSync.getLocalDrafts();
      final list = await _notificationService.scanDraftReminders(localDrafts: local);
      if (mounted) {
        setState(() => _notifications = list);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Checked drafts older than 24 hours.')),
        );
      }
    } finally {
      if (mounted) setState(() => _notificationsLoading = false);
    }
  }

  Future<void> _markNotificationAsRead(CmsNotificationItem item) async {
    setState(() {
      _notifications = _notifications
          .map((n) => n.id == item.id ? n.copyWith(read: true) : n)
          .toList();
    });
    try {
      await _notificationService.markAsRead(item);
    } catch (_) {}
  }

  void _openArticlePreview(CmsArticle art, {required VoidCallback onJumpToEditor}) {
    final canEdit = !(_role == CmsRole.contentWriter && art.status == CmsArticleStatus.published);
    showDialog<void>(
      context: context,
      builder: (_) => ArticlePreviewDialog(
        article: art,
        categories: _categories,
        onEdit: canEdit
            ? () {
                _populateEditorFromArticle(art);
                onJumpToEditor();
              }
            : null,
      ),
    );
  }

  void _openSubmissionHistory(CmsArticle art) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => SubmissionHistorySheet(
        article: art,
        onSubmitComment: art.wpPostId == null
            ? null
            : (msg) async {
                final res = await _cmsApi.postEditorialComment(art.wpPostId!, msg);
                if (mounted) {
                  setState(() {
                    _articles = _articles
                        .map(
                          (a) => a.localId == art.localId
                              ? a.copyWith(
                                  editorialComments: res.comments,
                                  submissionHistory: res.history.isNotEmpty
                                      ? res.history
                                      : a.submissionHistory,
                                )
                              : a,
                        )
                        .toList();
                  });
                }
                return (comments: res.comments, history: res.history);
              },
      ),
    );
  }

  Widget _buildDashboardTab({
    required bool isSuspended,
    required bool showWriterApply,
    required bool isCwmManager,
    required bool isReviewer,
    required int combinedMediaCount,
    required List<({String key, String name, int? wpAuthorId, int articleCount, int mediaCount})> authorDirectory,
    required void Function(String key, int? wpId, String name, String targetTab) onInspectAuthor,
  }) {
    final scheme = Theme.of(context).colorScheme;
    final published = _articles.where((a) => a.status == CmsArticleStatus.published).length;
    final pending = _articles.where((a) => a.status == CmsArticleStatus.pending).length;
    final drafts = _articles.where((a) => a.status == CmsArticleStatus.draft).length;
    final rejected = _articles.where((a) => a.status == CmsArticleStatus.rejected).length;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (isSuspended)
          Card(
            color: scheme.errorContainer,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                'Your account is suspended under Content Writer Manager rules. Contact an Administrator or Content Writer Manager.',
                style: TextStyle(color: scheme.onErrorContainer, fontWeight: FontWeight.w700),
              ),
            ),
          )
        else if (!canAuthorRole(_role))
          Card(
            color: scheme.secondaryContainer,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Subscriber Access Active',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: scheme.onSecondaryContainer,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Per Content Writer Manager rules, Subscribers cannot create or publish articles yet. Open the Writer Apply tab above to apply for Content Writer status.',
                    style: TextStyle(color: scheme.onSecondaryContainer),
                  ),
                ],
              ),
            ),
          )
        else ...[
          if (_loadError != null) ...[
            Card(
              color: scheme.errorContainer,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    Icon(Icons.error_outline, color: scheme.onErrorContainer),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _loadError!,
                        style: TextStyle(color: scheme.onErrorContainer, fontSize: 13),
                      ),
                    ),
                    TextButton(
                      onPressed: () async {
                        setState(() => _loading = true);
                        try {
                          await _refreshLiveRoleAndData();
                        } finally {
                          if (mounted) setState(() => _loading = false);
                        }
                      },
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              _statTile('Articles', _articles.length),
              _statTile('Media Assets', combinedMediaCount),
              _statTile('Published', published),
              _statTile('Pending', pending),
              _statTile('Drafts', drafts),
              _statTile('Rejected', rejected),
            ],
          ),
          if (isReviewer && authorDirectory.isNotEmpty) ...[
            const SizedBox(height: 16),
            const Text(
              'Writers & Authors — Content & Media',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...authorDirectory.take(10).map(
                  (entry) => Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text(entry.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text('${entry.articleCount} articles · ${entry.mediaCount} media assets'),
                      trailing: Wrap(
                        spacing: 6,
                        children: [
                          OutlinedButton(
                            onPressed: () => onInspectAuthor(entry.key, entry.wpAuthorId, entry.name, 'articles'),
                            child: const Text('Articles'),
                          ),
                          FilledButton.tonal(
                            onPressed: () => onInspectAuthor(entry.key, entry.wpAuthorId, entry.name, 'media'),
                            child: const Text('Media'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
          ],
          if (showWriterApply) ...[
            const SizedBox(height: 14),
            const Card(
              child: Padding(
                padding: EdgeInsets.all(14),
                child: Text('Need Content Writer permissions? Open the Writer Apply tab to submit an application.'),
              ),
            ),
          ],
          if (isCwmManager) ...[
            const SizedBox(height: 14),
            const Card(
              child: Padding(
                padding: EdgeInsets.all(14),
                child: Text(
                  'Content Writer Manager Control Active: Use the CWM Users tab to approve/reject writer applications, assign roles, inspect each writer\'s content & media, or suspend accounts directly.',
                ),
              ),
            ),
          ],
        ],
      ],
    );
  }

  Widget _statTile(String label, int value) {
    return Card(
      child: SizedBox(
        width: 150,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(fontSize: 12)),
              const SizedBox(height: 4),
              Text('$value', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
            ],
          ),
        ),
      ),
    );
  }

  void _addTag(String raw) {
    final clean = raw.trim();
    if (clean.isEmpty) return;
    if (_selectedTags.any((t) => t.toLowerCase() == clean.toLowerCase())) return;
    setState(() {
      _selectedTags = [..._selectedTags, clean];
    });
    _triggerAutoSave();
  }

  Widget _buildEditorTab(bool canPublishDirectly, bool canUpload) {
    final scheme = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (_editing != null || _hasUnsavedChanges)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    _editing?.wpPostId != null
                        ? 'Editing Post #${_editing!.wpPostId} (v${_editing!.revision})'
                        : 'New Local Draft',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: scheme.primary,
                    ),
                  ),
                ),
                TextButton.icon(
                  onPressed: _resetEditorDraft,
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('New Draft'),
                ),
              ],
            ),
          ),
        TextField(
          controller: _titleCtrl,
          onChanged: (_) => _triggerAutoSave(),
          decoration: const InputDecoration(labelText: 'Title', border: OutlineInputBorder()),
        ),
        const SizedBox(height: 12),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              IconButton(tooltip: 'Paragraph', icon: const Icon(Icons.notes), onPressed: () => _insertFormattingTag('<p>', '</p>')),
              IconButton(tooltip: 'Heading', icon: const Icon(Icons.title), onPressed: () => _insertFormattingTag('<h2>', '</h2>')),
              IconButton(tooltip: 'Bold', icon: const Icon(Icons.format_bold), onPressed: () => _insertFormattingTag('<strong>', '</strong>')),
              IconButton(tooltip: 'Italic', icon: const Icon(Icons.format_italic), onPressed: () => _insertFormattingTag('<em>', '</em>')),
              IconButton(tooltip: 'List Block', icon: const Icon(Icons.format_list_bulleted), onPressed: () => _insertFormattingTag('<ul><li>', '</li></ul>')),
              IconButton(tooltip: 'Quote Block', icon: const Icon(Icons.format_quote), onPressed: () => _insertFormattingTag('<blockquote><p>', '</p></blockquote>')),
              IconButton(
                tooltip: 'Separator Block',
                icon: const Icon(Icons.horizontal_rule),
                onPressed: () {
                  _contentCtrl.text = '${_contentCtrl.text}\n<hr />\n';
                  _triggerAutoSave();
                },
              ),
              if (canUpload)
                IconButton(tooltip: 'Image Block', icon: const Icon(Icons.image_outlined), onPressed: _pickAndUploadImage),
              IconButton(
                tooltip: _previewMode ? 'Edit Blocks' : 'Preview',
                icon: Icon(_previewMode ? Icons.edit : Icons.visibility),
                onPressed: () => setState(() => _previewMode = !_previewMode),
              ),
            ],
          ),
        ),
        if (_previewMode)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Html(data: sanitizeClientHtml(_contentCtrl.text)),
            ),
          )
        else
          TextField(
            controller: _contentCtrl,
            maxLines: 10,
            onChanged: (_) => _triggerAutoSave(),
            decoration: const InputDecoration(labelText: 'Article Content (Block Editor)', border: OutlineInputBorder()),
          ),
        const SizedBox(height: 8),
        Text(
          _autoSaveBadge,
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: scheme.onSurfaceVariant),
        ),
        if (_categories.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('Categories', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: _categories.map((cat) {
              final selected = _selectedCategoryIds.contains(cat.id);
              return FilterChip(
                label: Text(cat.name),
                selected: selected,
                onSelected: (checked) {
                  setState(() {
                    if (checked) {
                      if (!_selectedCategoryIds.contains(cat.id)) {
                        _selectedCategoryIds = [..._selectedCategoryIds, cat.id];
                      }
                    } else {
                      _selectedCategoryIds = _selectedCategoryIds.where((id) => id != cat.id).toList();
                    }
                  });
                  _triggerAutoSave();
                },
              );
            }).toList(),
          ),
        ],
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _tagCtrl,
                decoration: const InputDecoration(labelText: 'Add Tag', border: OutlineInputBorder()),
                onSubmitted: (v) {
                  _addTag(v);
                  _tagCtrl.clear();
                },
              ),
            ),
            const SizedBox(width: 8),
            FilledButton.tonal(
              onPressed: () {
                _addTag(_tagCtrl.text);
                _tagCtrl.clear();
              },
              child: const Text('Add'),
            ),
          ],
        ),
        if (_selectedTags.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: _selectedTags
                .map(
                  (t) => InputChip(
                    label: Text(t),
                    onDeleted: () {
                      setState(() => _selectedTags = _selectedTags.where((x) => x != t).toList());
                      _triggerAutoSave();
                    },
                  ),
                )
                .toList(),
          ),
        ],
        if (_popularTags.isNotEmpty) ...[
          const SizedBox(height: 10),
          const Text('Popular Tags', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: _popularTags
                .map(
                  (t) => ActionChip(
                    label: Text('#${t.name}'),
                    onPressed: () => _addTag(t.name),
                  ),
                )
                .toList(),
          ),
        ],
        const SizedBox(height: 16),
        TextField(
          controller: _seoTitleCtrl,
          onChanged: (_) => _triggerAutoSave(),
          decoration: const InputDecoration(labelText: 'SEO Title', border: OutlineInputBorder()),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _focusKwCtrl,
          onChanged: (_) => _triggerAutoSave(),
          decoration: const InputDecoration(labelText: 'Focus Keyword', border: OutlineInputBorder()),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _seoDescCtrl,
          maxLines: 2,
          onChanged: (_) => _triggerAutoSave(),
          decoration: const InputDecoration(labelText: 'Meta Description', border: OutlineInputBorder()),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () => _saveArticle(CmsArticleStatus.draft),
                child: const Text('Save Draft'),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                onPressed: () => _saveArticle(
                  canPublishDirectly ? CmsArticleStatus.published : CmsArticleStatus.pending,
                ),
                child: Text(canPublishDirectly ? 'Publish Live' : 'Submit for Review'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  void _previewMediaDialog(String url, String title, {String? subtitle}) {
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
                url,
                fit: BoxFit.contain,
                errorBuilder: (_, __, ___) => const Center(child: Icon(Icons.broken_image, size: 48)),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  if ((subtitle ?? '').isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(subtitle!, style: const TextStyle(fontSize: 12)),
                  ],
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildArticlesTab(
    BuildContext tabCtx,
    List<CmsArticle> filtered, {
    required List<({String key, String name, int? wpAuthorId, int articleCount, int mediaCount})> authorDirectory,
    required String activeAuthorKey,
    required bool isReviewer,
    required bool canPublishDirectly,
    required bool canDeletePublished,
    required VoidCallback onJumpToEditor,
  }) {
    final scheme = Theme.of(context).colorScheme;
    final selectedAuthorEntry = authorDirectory.where((e) => e.key == activeAuthorKey).firstOrNull;
    final totalUiPages = filtered.isEmpty ? 1 : (filtered.length / _articlesPageSize).ceil();
    final currentUiPage = _articlesUiPage.clamp(1, totalUiPages);
    final startIdx = (currentUiPage - 1) * _articlesPageSize;
    final endIdx = (startIdx + _articlesPageSize).clamp(0, filtered.length);
    final pageItems = filtered.sublist(startIdx, endIdx);

    return Column(
      children: [
        if (_loadError != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
            child: Card(
              color: scheme.errorContainer,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                child: Row(
                  children: [
                    Icon(Icons.error_outline, color: scheme.onErrorContainer),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _loadError!,
                        style: TextStyle(color: scheme.onErrorContainer, fontSize: 12),
                      ),
                    ),
                    TextButton(
                      onPressed: () async {
                        setState(() => _loading = true);
                        try {
                          await _refreshLiveRoleAndData();
                        } finally {
                          if (mounted) setState(() => _loading = false);
                        }
                      },
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search articles...',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  onChanged: (v) => setState(() {
                    _searchQuery = v;
                    _articlesUiPage = 1;
                  }),
                ),
              ),
              const SizedBox(width: 8),
              DropdownButton<String>(
                value: _statusFilter,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('All Status')),
                  DropdownMenuItem(value: 'draft', child: Text('Draft')),
                  DropdownMenuItem(value: 'pending', child: Text('Pending')),
                  DropdownMenuItem(value: 'published', child: Text('Published')),
                  DropdownMenuItem(value: 'rejected', child: Text('Rejected')),
                ],
                onChanged: (v) => setState(() {
                  _statusFilter = v ?? 'all';
                  _articlesUiPage = 1;
                }),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
          child: Row(
            children: [
              if (_categories.isNotEmpty) ...[
                Expanded(
                  child: DropdownButtonFormField<int?>(
                    value: _categories.any((c) => c.id == _categoryFilterId) ? _categoryFilterId : null,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Category',
                      border: OutlineInputBorder(),
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    ),
                    items: [
                      const DropdownMenuItem<int?>(value: null, child: Text('All Categories')),
                      ..._categories.map(
                        (cat) => DropdownMenuItem<int?>(
                          value: cat.id,
                          child: Text(cat.name, overflow: TextOverflow.ellipsis),
                        ),
                      ),
                    ],
                    onChanged: (v) => setState(() {
                      _categoryFilterId = v;
                      _articlesUiPage = 1;
                    }),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _sortBy,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Sort By',
                    border: OutlineInputBorder(),
                    isDense: true,
                    contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  ),
                  items: const [
                    DropdownMenuItem(value: 'date_desc', child: Text('Date (Newest)')),
                    DropdownMenuItem(value: 'date_asc', child: Text('Date (Oldest)')),
                    DropdownMenuItem(value: 'title_asc', child: Text('Title (A–Z)')),
                    DropdownMenuItem(value: 'title_desc', child: Text('Title (Z–A)')),
                  ],
                  onChanged: (v) => setState(() {
                    _sortBy = v ?? 'date_desc';
                    _articlesUiPage = 1;
                  }),
                ),
              ),
            ],
          ),
        ),
        if (isReviewer && authorDirectory.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
            child: Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: activeAuthorKey,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Filter by Writer / Author',
                      border: OutlineInputBorder(),
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    ),
                    items: [
                      DropdownMenuItem(
                        value: 'all',
                        child: Text('All Writers (${_articles.length} articles)'),
                      ),
                      ...authorDirectory.map(
                        (entry) => DropdownMenuItem(
                          value: entry.key,
                          child: Text(
                            '${entry.name} (${entry.articleCount} articles · ${entry.mediaCount} media)',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ],
                    onChanged: (v) => setState(() {
                      _selectedAuthorKey = v ?? 'all';
                      _articlesUiPage = 1;
                    }),
                  ),
                ),
                if (selectedAuthorEntry?.wpAuthorId != null) ...[
                  const SizedBox(width: 8),
                  IconButton.filledTonal(
                    tooltip: 'Sync Author Content & Media',
                    icon: const Icon(Icons.cloud_download_outlined),
                    onPressed: () => _syncAuthorPortfolio(selectedAuthorEntry!.wpAuthorId!),
                  ),
                ],
              ],
            ),
          ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '${filtered.length} matching · Page $currentUiPage/$totalUiPages${_wpTotal > 0 ? " (Loaded: ${_articles.length}/$_wpTotal)" : ""}',
                style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
              ),
              if (_wpPage < _wpTotalPages)
                TextButton(
                  onPressed: _loadingMore ? null : _loadMoreArticles,
                  child: Text(_loadingMore ? 'Loading...' : 'Load Next 100'),
                ),
            ],
          ),
        ),
        Expanded(
          child: pageItems.isEmpty
              ? const Center(child: Text('No matching articles found.'))
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  itemCount: pageItems.length,
                  itemBuilder: (_, i) {
                    final art = pageItems[i];
                    final lockedPublished =
                        !isReviewer && !canPublishDirectly && art.status == CmsArticleStatus.published;
                    final canTrash = art.wpPostId != null &&
                        (isCwmManagerRole(_role) ||
                            art.status != CmsArticleStatus.published ||
                            canDeletePublished);
                    final thumbs = art.mediaUrls;

                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        art.title.isEmpty ? '(Untitled Draft)' : art.title,
                                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                                      ),
                                      const SizedBox(height: 4),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 4,
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          Text(
                                            '${art.status.name.toUpperCase()} · ${art.wordCount} words',
                                            style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                                          ),
                                          if ((art.authorName ?? '').isNotEmpty)
                                            InkWell(
                                              onTap: isReviewer
                                                  ? () => setState(() => _selectedAuthorKey = _articleAuthorKey(art))
                                                  : null,
                                              child: Text(
                                                'By ${art.authorName}',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w700,
                                                  color: isReviewer ? scheme.primary : scheme.onSurface,
                                                ),
                                              ),
                                            ),
                                          if (thumbs.isNotEmpty)
                                            Text(
                                              '· ${thumbs.length} media',
                                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                                            ),
                                          if (art.pendingSync)
                                            Text(
                                              '· Offline Pending',
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w700,
                                                color: scheme.primary,
                                              ),
                                            ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Preview Article',
                                  icon: const Icon(Icons.visibility_outlined),
                                  onPressed: () => _openArticlePreview(art, onJumpToEditor: onJumpToEditor),
                                ),
                                IconButton(
                                  tooltip: 'Submission History & Comments',
                                  icon: const Icon(Icons.history),
                                  onPressed: () => _openSubmissionHistory(art),
                                ),
                                if (!lockedPublished)
                                  IconButton(
                                    tooltip: art.status == CmsArticleStatus.rejected ? 'Edit & Resubmit' : 'Edit',
                                    icon: const Icon(Icons.edit_outlined),
                                    onPressed: () {
                                      _populateEditorFromArticle(art);
                                      onJumpToEditor();
                                    },
                                  ),
                                if (canTrash)
                                  IconButton(
                                    tooltip: 'Move to Trash',
                                    icon: Icon(Icons.delete_outline, color: scheme.error),
                                    onPressed: () async {
                                      try {
                                        await _cmsApi.trashArticle(art.wpPostId!, statusToWire(art.status));
                                        await _loadData();
                                      } catch (e) {
                                        if (mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(
                                            SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
                                          );
                                        }
                                      }
                                    },
                                  ),
                              ],
                            ),
                            if (art.status == CmsArticleStatus.rejected && (art.rejectionReason?.isNotEmpty ?? false))
                              Padding(
                                padding: const EdgeInsets.only(top: 6),
                                child: Text(
                                  'Reason: ${art.rejectionReason}',
                                  style: TextStyle(color: scheme.error, fontSize: 12),
                                ),
                              ),
                            if (thumbs.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              SizedBox(
                                height: 64,
                                child: ListView.separated(
                                  scrollDirection: Axis.horizontal,
                                  itemCount: thumbs.length,
                                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                                  itemBuilder: (_, idx) => GestureDetector(
                                    onTap: () => _previewMediaDialog(
                                      thumbs[idx],
                                      art.title.isEmpty ? 'Article Image' : art.title,
                                      subtitle: (art.authorName ?? '').isNotEmpty ? 'By ${art.authorName}' : null,
                                    ),
                                    child: ClipRRect(
                                      borderRadius: BorderRadius.circular(8),
                                      child: Image.network(
                                        thumbs[idx],
                                        width: 84,
                                        height: 64,
                                        fit: BoxFit.cover,
                                        errorBuilder: (_, __, ___) => Container(
                                          width: 84,
                                          height: 64,
                                          color: scheme.surfaceContainerHighest,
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
                ),
        ),
        if (totalUiPages > 1)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 10),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                OutlinedButton(
                  onPressed: currentUiPage > 1 ? () => setState(() => _articlesUiPage = currentUiPage - 1) : null,
                  child: const Text('Previous'),
                ),
                Text('Page $currentUiPage of $totalUiPages', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                OutlinedButton(
                  onPressed: currentUiPage < totalUiPages
                      ? () => setState(() => _articlesUiPage = currentUiPage + 1)
                      : null,
                  child: const Text('Next'),
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _buildMediaTab(
    List<CmsMediaItem> filteredMedia, {
    required List<({String key, String name, int? wpAuthorId, int articleCount, int mediaCount})> authorDirectory,
    required String activeAuthorKey,
    required bool isReviewer,
    required bool canUpload,
  }) {
    final scheme = Theme.of(context).colorScheme;
    final selectedAuthorEntry = authorDirectory.where((e) => e.key == activeAuthorKey).firstOrNull;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search media, author, or article...',
                    prefixIcon: Icon(Icons.search),
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  onChanged: (v) => setState(() => _mediaSearchQuery = v),
                ),
              ),
              const SizedBox(width: 8),
              DropdownButton<String>(
                value: _mediaSourceFilter,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('All')),
                  DropdownMenuItem(value: 'library', child: Text('Library')),
                  DropdownMenuItem(value: 'article', child: Text('Articles')),
                ],
                onChanged: (v) => setState(() => _mediaSourceFilter = v ?? 'all'),
              ),
            ],
          ),
        ),
        if (isReviewer && authorDirectory.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
            child: Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: activeAuthorKey,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Writer / Author Media',
                      border: OutlineInputBorder(),
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    ),
                    items: [
                      DropdownMenuItem(
                        value: 'all',
                        child: Text('All Writers (${_wpMediaItems.length} library + article media)'),
                      ),
                      ...authorDirectory.map(
                        (entry) => DropdownMenuItem(
                          value: entry.key,
                          child: Text(
                            '${entry.name} (${entry.mediaCount} media)',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ],
                    onChanged: (v) => setState(() => _selectedAuthorKey = v ?? 'all'),
                  ),
                ),
                if (selectedAuthorEntry?.wpAuthorId != null) ...[
                  const SizedBox(width: 8),
                  IconButton.filledTonal(
                    tooltip: 'Sync Author Media',
                    icon: const Icon(Icons.cloud_download_outlined),
                    onPressed: () => _syncAuthorPortfolio(selectedAuthorEntry!.wpAuthorId!),
                  ),
                ],
              ],
            ),
          ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '${filteredMedia.length} items${_mediaTotal > 0 ? " (Library: ${_wpMediaItems.length}/$_mediaTotal)" : ""}',
                style: const TextStyle(fontSize: 12),
              ),
              Row(
                children: [
                  if (_mediaPage < _mediaTotalPages)
                    TextButton(
                      onPressed: _loadingMoreMedia ? null : _loadMoreMedia,
                      child: Text(_loadingMoreMedia ? 'Loading...' : 'Load More Media'),
                    ),
                  if (canUpload)
                    FilledButton.tonalIcon(
                      onPressed: _pickAndUploadImage,
                      icon: const Icon(Icons.upload, size: 16),
                      label: const Text('Upload'),
                    ),
                ],
              ),
            ],
          ),
        ),
        Expanded(
          child: filteredMedia.isEmpty
              ? const Center(child: Text('No media found for the selected filter.'))
              : GridView.builder(
                  padding: const EdgeInsets.all(12),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    crossAxisSpacing: 10,
                    mainAxisSpacing: 10,
                    childAspectRatio: 0.85,
                  ),
                  itemCount: filteredMedia.length,
                  itemBuilder: (_, i) {
                    final item = filteredMedia[i];
                    return Card(
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () => _previewMediaDialog(
                          item.url,
                          item.title,
                          subtitle: [
                            if ((item.authorName ?? '').isNotEmpty) 'Author: ${item.authorName}',
                            if ((item.postTitle ?? '').isNotEmpty) 'Article: ${item.postTitle}',
                            item.isFromArticle ? 'Embedded / Featured in Article' : 'Media Library',
                          ].join(' · '),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Expanded(
                              child: Image.network(
                                item.url,
                                fit: BoxFit.cover,
                                errorBuilder: (_, __, ___) => Container(
                                  color: scheme.surfaceContainerHighest,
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
                                  const SizedBox(height: 2),
                                  Text(
                                    '${(item.authorName ?? "").isNotEmpty ? item.authorName : "Author"} · ${item.isFromArticle ? "Article" : "Library"}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 11),
                                  ),
                                  if ((item.postTitle ?? '').isNotEmpty)
                                    Text(
                                      item.postTitle!,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(fontSize: 10, color: scheme.onSurfaceVariant),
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
    );
  }

  int showWriterApplyTabIndex() {
    final isSuspended = _profile?.isSuspended ?? false;
    final showApply = !isSuspended && canApplyWriterRole(_role);
    return showApply ? 2 : 1;
  }

  Widget _buildReviewQueueTab(VoidCallback onJumpToEditor) {
    final scheme = Theme.of(context).colorScheme;
    final pending = _articles.where((a) => a.status == CmsArticleStatus.pending).toList();
    if (pending.isEmpty) {
      return const Center(child: Text('No pending submissions in review queue.'));
    }
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: pending.length,
      itemBuilder: (_, i) {
        final item = pending[i];
        return Card(
          margin: const EdgeInsets.only(bottom: 12),
          child: ListTile(
            title: Text(item.title, style: const TextStyle(fontWeight: FontWeight.bold)),
            subtitle: Text('${item.wordCount} words · Pending Review'),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                IconButton(
                  tooltip: 'Preview',
                  icon: const Icon(Icons.visibility_outlined),
                  onPressed: () => _openArticlePreview(item, onJumpToEditor: onJumpToEditor),
                ),
                IconButton(
                  tooltip: 'History & Comments',
                  icon: const Icon(Icons.history),
                  onPressed: () => _openSubmissionHistory(item),
                ),
                IconButton(
                  tooltip: 'Approve & Publish',
                  icon: Icon(Icons.check_circle, color: scheme.primary),
                  onPressed: item.wpPostId == null
                      ? null
                      : () async {
                          await _cmsApi.reviewArticle(wpPostId: item.wpPostId!, decision: 'approve');
                          await _loadData();
                        },
                ),
                IconButton(
                  tooltip: 'Reject',
                  icon: Icon(Icons.cancel, color: scheme.error),
                  onPressed: item.wpPostId == null ? null : () => _rejectWithReason(item),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
