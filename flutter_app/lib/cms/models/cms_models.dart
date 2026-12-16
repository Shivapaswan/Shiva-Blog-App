import 'dart:convert';
import 'package:flutter/widgets.dart';

enum CmsRole {
  administrator,
  contentWriterManager,
  editor,
  author,
  contentWriter,
  contributor,
  subscriber,
}

enum CmsArticleStatus { draft, pending, published, rejected, scheduled, privateStatus }

String _normalizeRoleSlug(String raw) {
  return raw.trim().toLowerCase().replaceAll(RegExp(r'[\s-]+'), '_');
}

CmsRole parseCmsRole(String raw) {
  switch (_normalizeRoleSlug(raw)) {
    case 'administrator':
      return CmsRole.administrator;
    case 'content_writer_manager':
    case 'contentwritermanager':
    case 'cwm_manager':
    case 'writer_manager':
    case 'content_manager':
    case 'cwm_admin':
      return CmsRole.contentWriterManager;
    case 'editor':
      return CmsRole.editor;
    case 'author':
      return CmsRole.author;
    case 'content_writer':
    case 'contentwriter':
    case 'cwm_writer':
    case 'cwm_content_writer':
    case 'writer':
      return CmsRole.contentWriter;
    case 'contributor':
      return CmsRole.contributor;
    case 'subscriber':
    default:
      return CmsRole.subscriber;
  }
}

String cmsRoleToWire(CmsRole role) {
  switch (role) {
    case CmsRole.administrator:
      return 'administrator';
    case CmsRole.contentWriterManager:
      return 'content_writer_manager';
    case CmsRole.editor:
      return 'editor';
    case CmsRole.author:
      return 'author';
    case CmsRole.contentWriter:
      return 'content_writer';
    case CmsRole.contributor:
      return 'contributor';
    case CmsRole.subscriber:
      return 'subscriber';
  }
}

String formatCmsRoleLabel(CmsRole role) {
  switch (role) {
    case CmsRole.administrator:
      return 'Administrator';
    case CmsRole.contentWriterManager:
      return 'Content Writer Manager';
    case CmsRole.editor:
      return 'Editor';
    case CmsRole.author:
      return 'Author';
    case CmsRole.contentWriter:
      return 'Content Writer';
    case CmsRole.contributor:
      return 'Contributor';
    case CmsRole.subscriber:
      return 'Subscriber';
  }
}

bool isReviewerRole(CmsRole role) =>
    role == CmsRole.administrator ||
    role == CmsRole.contentWriterManager ||
    role == CmsRole.editor;

bool isCwmManagerRole(CmsRole role) =>
    role == CmsRole.administrator || role == CmsRole.contentWriterManager;

bool canAuthorRole(CmsRole role) => role != CmsRole.subscriber;

bool canPublishDirectlyRole(CmsRole role) =>
    role == CmsRole.administrator ||
    role == CmsRole.contentWriterManager ||
    role == CmsRole.editor ||
    role == CmsRole.author;

bool canUploadMediaRole(CmsRole role) =>
    role != CmsRole.subscriber && role != CmsRole.contributor;

bool canApplyWriterRole(CmsRole role) =>
    role == CmsRole.subscriber || role == CmsRole.contributor;

bool isApprovedCmsUserRole(
  CmsRole role, {
  WpCapabilities? capabilities,
  String? cwmWriterStatus,
  String? cwmUserStatus,
}) {
  if (cwmUserStatus == 'suspended') return false;
  final isWriterRole = role == CmsRole.administrator ||
      role == CmsRole.contentWriterManager ||
      role == CmsRole.editor ||
      role == CmsRole.author ||
      role == CmsRole.contentWriter;
  if (cwmWriterStatus == 'approved') {
    return isWriterRole || role == CmsRole.contributor || (capabilities?.canEditPosts ?? false);
  }
  if (isWriterRole) return true;
  return (capabilities?.canEditPosts ?? canAuthorRole(role)) && role != CmsRole.subscriber;
}

String statusToWire(CmsArticleStatus status) {
  switch (status) {
    case CmsArticleStatus.privateStatus:
      return 'private';
    default:
      return status.name;
  }
}

CmsArticleStatus parseArticleStatus(String raw) {
  switch (raw.toLowerCase()) {
    case 'pending':
      return CmsArticleStatus.pending;
    case 'publish':
    case 'published':
      return CmsArticleStatus.published;
    case 'rejected':
      return CmsArticleStatus.rejected;
    case 'future':
    case 'scheduled':
      return CmsArticleStatus.scheduled;
    case 'private':
      return CmsArticleStatus.privateStatus;
    default:
      return CmsArticleStatus.draft;
  }
}

class WpCapabilities {
  final bool canApplyWriter;
  final bool canEditPosts;
  final bool canUploadFiles;
  final bool canPublishPosts;
  final bool canEditOthersPosts;
  final bool canPublishOthersPosts;
  final bool canDeletePublishedPosts;
  final bool canManageOptions;
  final bool canManageWriters;

  const WpCapabilities({
    this.canApplyWriter = false,
    this.canEditPosts = false,
    this.canUploadFiles = false,
    this.canPublishPosts = false,
    this.canEditOthersPosts = false,
    this.canPublishOthersPosts = false,
    this.canDeletePublishedPosts = false,
    this.canManageOptions = false,
    this.canManageWriters = false,
  });

  factory WpCapabilities.fromRole(CmsRole role) {
    return WpCapabilities(
      canApplyWriter: canApplyWriterRole(role),
      canEditPosts: canAuthorRole(role),
      canUploadFiles: canUploadMediaRole(role),
      canPublishPosts: canPublishDirectlyRole(role),
      canEditOthersPosts: isReviewerRole(role),
      canPublishOthersPosts: isReviewerRole(role),
      canDeletePublishedPosts: isReviewerRole(role) || role == CmsRole.author,
      canManageOptions: role == CmsRole.administrator,
      canManageWriters: isCwmManagerRole(role),
    );
  }

  factory WpCapabilities.fromJson(Map<String, dynamic>? json, CmsRole fallbackRole) {
    if (json == null) return WpCapabilities.fromRole(fallbackRole);
    return WpCapabilities(
      canApplyWriter: json['canApplyWriter'] == true,
      canEditPosts: json['canEditPosts'] == true,
      canUploadFiles: json['canUploadFiles'] == true,
      canPublishPosts: (json['canPublishPosts'] ?? json['canPublish']) == true,
      canEditOthersPosts: (json['canEditOthersPosts'] ?? json['canEditOthers']) == true,
      canPublishOthersPosts: json['canPublishOthersPosts'] == true,
      canDeletePublishedPosts: json['canDeletePublishedPosts'] == true,
      canManageOptions: json['canManageOptions'] == true,
      canManageWriters: json['canManageWriters'] == true,
    );
  }
}

class CmsUserProfile {
  final int id;
  final String username;
  final String displayName;
  final String firstName;
  final String lastName;
  final String bio;
  final String photoUrl;
  final String email;
  final CmsRole role;
  final String wpRoleRaw;
  final String wpRoleLabel;
  final WpCapabilities capabilities;
  final String cwmWriterStatus;
  final String cwmUserStatus;
  final String? cwmRejectionType;
  final int? cwmRejectionDays;
  final int? cwmRejectionExpires;
  final String? cwmRejectionReason;
  final String? cwmApprovalNote;
  final String? currentSid;
  final int activeDevicesCount;
  final bool twoFactorEnabled;
  final String twoFactorMethod;
  final bool hasLocalPassword;

  const CmsUserProfile({
    required this.id,
    required this.username,
    required this.displayName,
    this.firstName = '',
    this.lastName = '',
    this.bio = '',
    this.photoUrl = '',
    required this.email,
    required this.role,
    required this.wpRoleRaw,
    required this.wpRoleLabel,
    required this.capabilities,
    required this.cwmWriterStatus,
    required this.cwmUserStatus,
    this.cwmRejectionType,
    this.cwmRejectionDays,
    this.cwmRejectionExpires,
    this.cwmRejectionReason,
    this.cwmApprovalNote,
    this.currentSid,
    this.activeDevicesCount = 0,
    this.twoFactorEnabled = false,
    this.twoFactorMethod = 'totp',
    this.hasLocalPassword = true,
  });

  bool get isSuspended => cwmUserStatus == 'suspended';

  factory CmsUserProfile.fromJson(Map<String, dynamic> json) {
    final role = parseCmsRole((json['role'] ?? 'subscriber').toString());
    final rawMethod = (json['twoFactorMethod'] ?? 'totp').toString().toLowerCase();
    return CmsUserProfile(
      id: (json['id'] as num?)?.toInt() ?? 0,
      username: (json['username'] ?? '').toString(),
      displayName: (json['displayName'] ?? json['name'] ?? 'Shiva Blog User').toString(),
      firstName: (json['firstName'] ?? json['first_name'] ?? '').toString(),
      lastName: (json['lastName'] ?? json['last_name'] ?? '').toString(),
      bio: (json['bio'] ?? json['description'] ?? '').toString(),
      photoUrl: (json['photoURL'] ?? json['avatarUrl'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: role,
      wpRoleRaw: (json['wpRoleRaw'] ?? cmsRoleToWire(role)).toString(),
      wpRoleLabel: (json['wpRoleLabel'] ?? formatCmsRoleLabel(role)).toString(),
      capabilities: WpCapabilities.fromJson(
        json['capabilities'] is Map<String, dynamic>
            ? json['capabilities'] as Map<String, dynamic>
            : null,
        role,
      ),
      cwmWriterStatus: (json['cwmWriterStatus'] ?? 'none').toString(),
      cwmUserStatus: (json['cwmUserStatus'] ?? 'active').toString(),
      cwmRejectionType: json['cwmRejectionType']?.toString(),
      cwmRejectionDays: (json['cwmRejectionDays'] as num?)?.toInt(),
      cwmRejectionExpires: (json['cwmRejectionExpires'] as num?)?.toInt(),
      cwmRejectionReason: json['cwmRejectionReason']?.toString(),
      cwmApprovalNote: json['cwmApprovalNote']?.toString(),
      currentSid: json['currentSid']?.toString(),
      activeDevicesCount: (json['activeDevicesCount'] as num?)?.toInt() ?? 0,
      twoFactorEnabled: json['twoFactorEnabled'] == true,
      twoFactorMethod: rawMethod == 'email' ? 'email' : 'totp',
      hasLocalPassword: json['hasLocalPassword'] != false,
    );
  }
}

class DeviceSessionInfo {
  final String sid;
  final String deviceName;
  final String platform;
  final String source;
  final String authMethod;
  final String ipMasked;
  final String createdAt;
  final String lastActiveAt;
  final bool isCurrent;

  const DeviceSessionInfo({
    required this.sid,
    required this.deviceName,
    required this.platform,
    this.source = 'app',
    required this.authMethod,
    required this.ipMasked,
    required this.createdAt,
    required this.lastActiveAt,
    required this.isCurrent,
  });

  factory DeviceSessionInfo.fromJson(Map<String, dynamic> json) {
    final rawPlatform = (json['platform'] ?? 'unknown').toString();
    final rawSource = (json['source'] ?? '').toString().toLowerCase();
    final resolvedSource = rawSource == 'web' || rawSource == 'app'
        ? rawSource
        : (rawPlatform.toLowerCase() == 'web' ? 'web' : 'app');
    return DeviceSessionInfo(
      sid: (json['sid'] ?? '').toString(),
      deviceName: (json['deviceName'] ?? 'Device').toString(),
      platform: rawPlatform,
      source: resolvedSource,
      authMethod: (json['authMethod'] ?? 'email_password').toString(),
      ipMasked: (json['ipMasked'] ?? 'Unknown').toString(),
      createdAt: (json['createdAt'] ?? '').toString(),
      lastActiveAt: (json['lastActiveAt'] ?? '').toString(),
      isCurrent: json['isCurrent'] == true,
    );
  }
}

class LoginHistoryEntry {
  final int time;
  final String timeLabel;
  final String device;
  final String platform;
  final String source;
  final String authMethod;
  final String ipMasked;
  final bool newDevice;
  final String status;

  const LoginHistoryEntry({
    required this.time,
    required this.timeLabel,
    required this.device,
    this.platform = '',
    this.source = 'app',
    this.authMethod = 'email_password',
    this.ipMasked = 'Unknown',
    this.newDevice = false,
    this.status = 'success',
  });

  factory LoginHistoryEntry.fromJson(Map<String, dynamic> json) {
    final rawSource = (json['source'] ?? 'app').toString().toLowerCase();
    return LoginHistoryEntry(
      time: (json['time'] as num?)?.toInt() ?? 0,
      timeLabel: (json['timeLabel'] ?? '').toString(),
      device: (json['device'] ?? 'Device').toString(),
      platform: (json['platform'] ?? '').toString(),
      source: rawSource == 'web' ? 'web' : 'app',
      authMethod: (json['authMethod'] ?? 'email_password').toString(),
      ipMasked: (json['ipMasked'] ?? 'Unknown').toString(),
      newDevice: json['newDevice'] == true,
      status: (json['status'] ?? 'success').toString(),
    );
  }
}

class TwoFactorStatus {
  final bool enabled;
  final String method;
  final bool pendingSetup;
  final String? pendingMethod;
  final String? emailMasked;
  final bool googleBypass;

  const TwoFactorStatus({
    required this.enabled,
    this.method = 'totp',
    this.pendingSetup = false,
    this.pendingMethod,
    this.emailMasked,
    this.googleBypass = true,
  });

  factory TwoFactorStatus.fromJson(Map<String, dynamic> json) {
    final rawMethod = (json['method'] ?? 'totp').toString().toLowerCase();
    final rawPendingMethod = json['pendingMethod']?.toString().toLowerCase();
    return TwoFactorStatus(
      enabled: json['enabled'] == true,
      method: rawMethod == 'email' ? 'email' : 'totp',
      pendingSetup: (json['pendingSetup'] ?? json['hasPendingSetup']) == true,
      pendingMethod: rawPendingMethod == 'email' || rawPendingMethod == 'totp'
          ? rawPendingMethod
          : null,
      emailMasked: json['emailMasked']?.toString(),
      googleBypass: json['googleBypass'] != false && json['googleSkipsTwoFactor'] != false,
    );
  }
}

class TwoFactorSetupInfo {
  final String method;
  final String secret;
  final String otpauthUrl;
  final String issuer;
  final String account;
  final bool sent;
  final String? emailMasked;
  final String message;

  const TwoFactorSetupInfo({
    this.method = 'totp',
    this.secret = '',
    this.otpauthUrl = '',
    this.issuer = 'Shiva Blog',
    this.account = '',
    this.sent = false,
    this.emailMasked,
    this.message = '',
  });

  factory TwoFactorSetupInfo.fromJson(Map<String, dynamic> json) {
    final rawMethod = (json['method'] ?? 'totp').toString().toLowerCase();
    return TwoFactorSetupInfo(
      method: rawMethod == 'email' ? 'email' : 'totp',
      secret: (json['secret'] ?? '').toString(),
      otpauthUrl: (json['otpauthUrl'] ?? '').toString(),
      issuer: (json['issuer'] ?? 'Shiva Blog').toString(),
      account: (json['account'] ?? json['accountEmail'] ?? '').toString(),
      sent: json['sent'] == true,
      emailMasked: json['emailMasked']?.toString(),
      message: (json['message'] ?? '').toString(),
    );
  }
}

class TwoFactorChallengeException implements Exception {
  final String challengeToken;
  final String email;
  final String method;
  final String? emailMasked;
  final String message;

  const TwoFactorChallengeException({
    required this.challengeToken,
    required this.email,
    this.method = 'totp',
    this.emailMasked,
    required this.message,
  });

  @override
  String toString() => message;
}

class ArticleComment {
  final int id;
  final int postId;
  final int parentId;
  final String authorName;
  final String authorAvatarUrl;
  final String? authorRoleLabel;
  final String content;
  final String date;

  const ArticleComment({
    required this.id,
    required this.postId,
    this.parentId = 0,
    required this.authorName,
    this.authorAvatarUrl = '',
    this.authorRoleLabel,
    required this.content,
    required this.date,
  });

  static String _stripHtml(String raw) {
    return raw
        .replaceAll(RegExp(r'<[^>]*>'), ' ')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&amp;', '&')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&#039;', "'")
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  factory ArticleComment.fromJson(Map<String, dynamic> json, {int fallbackPostId = 0}) {
    final rawContent = json['content'] is Map
        ? (json['content']['rendered'] ?? '').toString()
        : (json['content'] ?? '').toString();
    final avatarUrls = json['author_avatar_urls'];
    String avatar = (json['authorAvatarUrl'] ?? '').toString();
    if (avatar.isEmpty && avatarUrls is Map) {
      avatar = (avatarUrls['96'] ?? avatarUrls['48'] ?? '').toString();
    }
    return ArticleComment(
      id: (json['id'] as num?)?.toInt() ?? 0,
      postId: (json['postId'] as num?)?.toInt() ??
          (json['post'] as num?)?.toInt() ??
          fallbackPostId,
      parentId: (json['parentId'] as num?)?.toInt() ?? (json['parent'] as num?)?.toInt() ?? 0,
      authorName: _stripHtml((json['authorName'] ?? json['author_name'] ?? 'Reader').toString()),
      authorAvatarUrl: avatar.startsWith('https://') ? avatar : '',
      authorRoleLabel: json['authorRoleLabel']?.toString(),
      content: _stripHtml(rawContent),
      date: (json['date'] ?? json['date_gmt'] ?? '').toString(),
    );
  }
}

class WriterApplicationState {
  final CmsRole role;
  final String cwmWriterStatus;
  final String cwmUserStatus;
  final bool canApply;
  final String? rejectionType;
  final int? rejectionDays;
  final int? rejectionExpires;
  final String? rejectionReason;
  final String? approvalNote;
  final Map<String, String> application;

  const WriterApplicationState({
    required this.role,
    required this.cwmWriterStatus,
    required this.cwmUserStatus,
    required this.canApply,
    this.rejectionType,
    this.rejectionDays,
    this.rejectionExpires,
    this.rejectionReason,
    this.approvalNote,
    this.application = const {},
  });

  factory WriterApplicationState.fromJson(Map<String, dynamic> json) {
    final rawApp = json['application'] is Map<String, dynamic>
        ? (json['application'] as Map<String, dynamic>)
            .map((k, v) => MapEntry(k, (v ?? '').toString()))
        : <String, String>{};

    return WriterApplicationState(
      role: parseCmsRole((json['role'] ?? 'subscriber').toString()),
      cwmWriterStatus: (json['cwmWriterStatus'] ?? 'none').toString(),
      cwmUserStatus: (json['cwmUserStatus'] ?? 'active').toString(),
      canApply: json['canApply'] == true,
      rejectionType: json['rejectionType']?.toString(),
      rejectionDays: (json['rejectionDays'] as num?)?.toInt(),
      rejectionExpires: (json['rejectionExpires'] as num?)?.toInt(),
      rejectionReason: json['rejectionReason']?.toString(),
      approvalNote: json['approvalNote']?.toString(),
      application: rawApp,
    );
  }
}

class CwmActiveSession {
  final String sid;
  final String deviceName;
  final String platform;
  final String authMethod;
  final String ipMasked;
  final String createdAt;
  final String lastActiveAt;
  final String source;

  const CwmActiveSession({
    required this.sid,
    required this.deviceName,
    this.platform = '',
    this.authMethod = '',
    this.ipMasked = '',
    this.createdAt = '',
    this.lastActiveAt = '',
    this.source = 'app',
  });

  factory CwmActiveSession.fromJson(Map<String, dynamic> json) {
    return CwmActiveSession(
      sid: (json['sid'] ?? '').toString(),
      deviceName: (json['deviceName'] ?? 'Device Session').toString(),
      platform: (json['platform'] ?? '').toString(),
      authMethod: (json['authMethod'] ?? '').toString(),
      ipMasked: (json['ipMasked'] ?? '').toString(),
      createdAt: (json['createdAt'] ?? '').toString(),
      lastActiveAt: (json['lastActiveAt'] ?? '').toString(),
      source: (json['source'] ?? 'app').toString(),
    );
  }
}

class CwmUserRecord {
  final int id;
  final String username;
  final String displayName;
  final String email;
  final CmsRole role;
  final String wpRoleRaw;
  final String wpRoleLabel;
  final String cwmWriterStatus;
  final String cwmUserStatus;
  final int postCount;
  final int mediaCount;
  final bool isOnline;
  final String loginStatus;
  final String? lastLoginAt;
  final String? lastActivityAt;
  final int activeSessionsCount;
  final List<CwmActiveSession> activeSessions;
  final String fullName;
  final String phone;
  final String location;
  final String articlesPerWeek;
  final String workingHours;
  final String employmentType;
  final String experience;
  final String samples;
  final String applicationDate;
  final String? rejectionType;
  final int? rejectionDays;
  final String? rejectionReason;

  const CwmUserRecord({
    required this.id,
    required this.username,
    required this.displayName,
    required this.email,
    required this.role,
    required this.wpRoleRaw,
    required this.wpRoleLabel,
    required this.cwmWriterStatus,
    required this.cwmUserStatus,
    this.postCount = 0,
    this.mediaCount = 0,
    this.isOnline = false,
    this.loginStatus = 'offline',
    this.lastLoginAt,
    this.lastActivityAt,
    this.activeSessionsCount = 0,
    this.activeSessions = const [],
    this.fullName = '',
    this.phone = '',
    this.location = '',
    this.articlesPerWeek = '',
    this.workingHours = '',
    this.employmentType = '',
    this.experience = '',
    this.samples = '',
    this.applicationDate = '',
    this.rejectionType,
    this.rejectionDays,
    this.rejectionReason,
  });

  factory CwmUserRecord.fromJson(Map<String, dynamic> json) {
    final role = parseCmsRole((json['role'] ?? 'subscriber').toString());
    final rawSessions = (json['activeSessions'] as List<dynamic>? ?? []);
    final sessions = rawSessions
        .whereType<Map<String, dynamic>>()
        .map(CwmActiveSession.fromJson)
        .toList();
    final onlineFlag = json['isOnline'] == true ||
        (json['loginStatus'] ?? '').toString().toLowerCase() == 'online';
    return CwmUserRecord(
      id: (json['id'] as num?)?.toInt() ?? 0,
      username: (json['username'] ?? '').toString(),
      displayName: (json['displayName'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: role,
      wpRoleRaw: (json['wpRoleRaw'] ?? cmsRoleToWire(role)).toString(),
      wpRoleLabel: (json['wpRoleLabel'] ?? formatCmsRoleLabel(role)).toString(),
      cwmWriterStatus: (json['cwmWriterStatus'] ?? 'none').toString(),
      cwmUserStatus: (json['cwmUserStatus'] ?? 'active').toString(),
      postCount: (json['postCount'] as num?)?.toInt() ?? 0,
      mediaCount: (json['mediaCount'] as num?)?.toInt() ?? 0,
      isOnline: onlineFlag,
      loginStatus: (json['loginStatus'] ?? (onlineFlag ? 'online' : 'offline')).toString(),
      lastLoginAt: json['lastLoginAt']?.toString(),
      lastActivityAt: json['lastActivityAt']?.toString(),
      activeSessionsCount:
          (json['activeSessionsCount'] as num?)?.toInt() ?? sessions.length,
      activeSessions: sessions,
      fullName: (json['fullName'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      location: (json['location'] ?? '').toString(),
      articlesPerWeek: (json['articlesPerWeek'] ?? '').toString(),
      workingHours: (json['workingHours'] ?? '').toString(),
      employmentType: (json['employmentType'] ?? '').toString(),
      experience: (json['experience'] ?? '').toString(),
      samples: (json['samples'] ?? '').toString(),
      applicationDate: (json['applicationDate'] ?? '').toString(),
      rejectionType: json['rejectionType']?.toString(),
      rejectionDays: (json['rejectionDays'] as num?)?.toInt(),
      rejectionReason: json['rejectionReason']?.toString(),
    );
  }
}

enum CmsNotificationType {
  submitted,
  approved,
  rejected,
  published,
  needsRevision,
  editorialComment,
  draftReminder,
}

CmsNotificationType parseCmsNotificationType(String raw) {
  switch (raw.trim().toLowerCase()) {
    case 'submitted':
      return CmsNotificationType.submitted;
    case 'approved':
      return CmsNotificationType.approved;
    case 'rejected':
      return CmsNotificationType.rejected;
    case 'published':
      return CmsNotificationType.published;
    case 'needs_revision':
    case 'needsrevision':
      return CmsNotificationType.needsRevision;
    case 'editorial_comment':
    case 'editorialcomment':
      return CmsNotificationType.editorialComment;
    case 'draft_reminder':
    case 'draftreminder':
      return CmsNotificationType.draftReminder;
    default:
      return CmsNotificationType.submitted;
  }
}

String cmsNotificationTypeToWire(CmsNotificationType type) {
  switch (type) {
    case CmsNotificationType.submitted:
      return 'submitted';
    case CmsNotificationType.approved:
      return 'approved';
    case CmsNotificationType.rejected:
      return 'rejected';
    case CmsNotificationType.published:
      return 'published';
    case CmsNotificationType.needsRevision:
      return 'needs_revision';
    case CmsNotificationType.editorialComment:
      return 'editorial_comment';
    case CmsNotificationType.draftReminder:
      return 'draft_reminder';
  }
}

String formatCmsNotificationTypeLabel(CmsNotificationType type) {
  switch (type) {
    case CmsNotificationType.submitted:
      return 'Article Submitted';
    case CmsNotificationType.approved:
      return 'Article Approved';
    case CmsNotificationType.rejected:
      return 'Article Rejected';
    case CmsNotificationType.published:
      return 'Article Published';
    case CmsNotificationType.needsRevision:
      return 'Needs Revision';
    case CmsNotificationType.editorialComment:
      return 'Editorial Comment';
    case CmsNotificationType.draftReminder:
      return 'Draft Reminder';
  }
}

class CmsNotificationItem {
  final String id;
  final CmsNotificationType type;
  final String title;
  final String message;
  final int? articleId;
  final String? articleTitle;
  final String actorName;
  final bool read;
  final String createdAt;
  final bool isLocalReminder;

  const CmsNotificationItem({
    required this.id,
    required this.type,
    required this.title,
    required this.message,
    this.articleId,
    this.articleTitle,
    this.actorName = 'Shiva Blog CMS',
    this.read = false,
    required this.createdAt,
    this.isLocalReminder = false,
  });

  CmsNotificationItem copyWith({bool? read}) {
    return CmsNotificationItem(
      id: id,
      type: type,
      title: title,
      message: message,
      articleId: articleId,
      articleTitle: articleTitle,
      actorName: actorName,
      read: read ?? this.read,
      createdAt: createdAt,
      isLocalReminder: isLocalReminder,
    );
  }

  factory CmsNotificationItem.fromJson(Map<String, dynamic> json) {
    return CmsNotificationItem(
      id: (json['id'] ?? '').toString(),
      type: parseCmsNotificationType((json['type'] ?? 'submitted').toString()),
      title: (json['title'] ?? 'CMS Notification').toString(),
      message: (json['message'] ?? '').toString(),
      articleId: (json['articleId'] as num?)?.toInt(),
      articleTitle: json['articleTitle']?.toString(),
      actorName: (json['actorName'] ?? 'Editorial Team').toString(),
      read: json['read'] == true,
      createdAt: (json['createdAt'] ?? DateTime.now().toIso8601String()).toString(),
      isLocalReminder: json['isLocalReminder'] == true,
    );
  }
}

class WpCategoryItem {
  final int id;
  final String name;
  final String slug;
  final int count;

  const WpCategoryItem({
    required this.id,
    required this.name,
    this.slug = '',
    this.count = 0,
  });

  factory WpCategoryItem.fromJson(Map<String, dynamic> json) {
    return WpCategoryItem(
      id: (json['id'] as num?)?.toInt() ?? 0,
      name: (json['name'] ?? '').toString().trim(),
      slug: (json['slug'] ?? '').toString(),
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

class SubmissionHistoryEvent {
  final String id;
  final String type;
  final String actorName;
  final String actorRole;
  final String note;
  final String statusAfter;
  final String createdAt;

  const SubmissionHistoryEvent({
    required this.id,
    required this.type,
    required this.actorName,
    required this.actorRole,
    required this.note,
    required this.statusAfter,
    required this.createdAt,
  });

  factory SubmissionHistoryEvent.fromJson(Map<String, dynamic> json) {
    return SubmissionHistoryEvent(
      id: (json['id'] ?? '').toString(),
      type: (json['type'] ?? 'submitted').toString(),
      actorName: (json['actorName'] ?? 'Author').toString(),
      actorRole: (json['actorRole'] ?? 'writer').toString(),
      note: (json['note'] ?? '').toString(),
      statusAfter: (json['statusAfter'] ?? 'draft').toString(),
      createdAt: (json['createdAt'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'type': type,
        'actorName': actorName,
        'actorRole': actorRole,
        'note': note,
        'statusAfter': statusAfter,
        'createdAt': createdAt,
      };
}

class CmsConflictException implements Exception {
  final String message;
  final CmsArticle? serverArticle;

  const CmsConflictException(this.message, [this.serverArticle]);

  @override
  String toString() => message;
}

String sanitizeClientHtml(String rawHtml) {
  if (rawHtml.trim().isEmpty) return '';
  var cleaned = rawHtml
      .replaceAll(RegExp(r'<script\b[^>]*>[\s\S]*?<\/script>', caseSensitive: false), '')
      .replaceAll(RegExp(r'<iframe\b[^>]*>[\s\S]*?<\/iframe>', caseSensitive: false), '')
      .replaceAll(RegExp(r'<object\b[^>]*>[\s\S]*?<\/object>', caseSensitive: false), '')
      .replaceAll(RegExp(r'<embed\b[^>]*\/?>', caseSensitive: false), '')
      .replaceAll(RegExp(r'\s+on[a-z]+\s*=\s*(?:"[^"]*"|\x27[^\x27]*\x27|[^\s>]+)', caseSensitive: false), '')
      .replaceAll(RegExp(r'javascript\s*:', caseSensitive: false), '');
  return cleaned;
}

class EditorialComment {
  final String id;
  final String authorName;
  final String authorRole;
  final String message;
  final String createdAt;

  EditorialComment({
    required this.id,
    required this.authorName,
    required this.authorRole,
    required this.message,
    required this.createdAt,
  });

  factory EditorialComment.fromJson(Map<String, dynamic> json) {
    return EditorialComment(
      id: (json['id'] ?? '').toString(),
      authorName: (json['authorName'] ?? 'Reviewer').toString(),
      authorRole: (json['authorRole'] ?? 'editor').toString(),
      message: (json['message'] ?? '').toString(),
      createdAt: (json['createdAt'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'authorName': authorName,
        'authorRole': authorRole,
        'message': message,
        'createdAt': createdAt,
      };
}

List<String> extractImageUrlsFromHtml(String html) {
  if (html.trim().isEmpty) return const [];
  final regex = RegExp(r'<img[^>]+src=["\x27]([^"\x27]+)["\x27]', caseSensitive: false);
  final seen = <String>{};
  final urls = <String>[];
  for (final m in regex.allMatches(html)) {
    final url = (m.group(1) ?? '').trim();
    if (url.isNotEmpty && !seen.contains(url)) {
      seen.add(url);
      urls.add(url);
    }
  }
  return urls;
}

class CmsArticle {
  final String localId;
  final int? wpPostId;
  final int? authorId;
  final String? authorName;
  final String title;
  final String contentHtml;
  final String excerpt;
  final CmsArticleStatus status;
  final String? scheduledAt;
  final int? featuredMediaId;
  final String? featuredImageUrl;
  final List<int> categoryIds;
  final List<String> tagNames;
  final String seoTitle;
  final String seoDescription;
  final String focusKeyword;
  final String canonicalUrl;
  final String ogTitle;
  final String ogDescription;
  final String ogImageUrl;
  final String? rejectionReason;
  final List<EditorialComment> editorialComments;
  final List<SubmissionHistoryEvent> submissionHistory;
  final int revision;
  final int baseRevision;
  final bool pendingSync;
  final String createdAt;
  final String updatedAt;

  CmsArticle({
    required this.localId,
    this.wpPostId,
    this.authorId,
    this.authorName,
    required this.title,
    required this.contentHtml,
    this.excerpt = '',
    this.status = CmsArticleStatus.draft,
    this.scheduledAt,
    this.featuredMediaId,
    this.featuredImageUrl,
    this.categoryIds = const [],
    this.tagNames = const [],
    this.seoTitle = '',
    this.seoDescription = '',
    this.focusKeyword = '',
    this.canonicalUrl = '',
    this.ogTitle = '',
    this.ogDescription = '',
    this.ogImageUrl = '',
    this.rejectionReason,
    this.editorialComments = const [],
    this.submissionHistory = const [],
    this.revision = 1,
    this.baseRevision = 0,
    this.pendingSync = false,
    this.createdAt = '',
    required this.updatedAt,
  });

  List<String> get mediaUrls {
    final seen = <String>{};
    final result = <String>[];
    void addIfValid(String? raw) {
      final clean = (raw ?? '').trim();
      if (clean.isNotEmpty && !seen.contains(clean)) {
        seen.add(clean);
        result.add(clean);
      }
    }

    addIfValid(featuredImageUrl);
    for (final url in extractImageUrlsFromHtml(contentHtml)) {
      addIfValid(url);
    }
    addIfValid(ogImageUrl);
    return result;
  }

  int get wordCount {
    final plain = contentHtml.replaceAll(RegExp(r'<[^>]*>'), ' ').trim();
    if (plain.isEmpty) return 0;
    return plain.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).length;
  }

  int get charCount {
    final plain = contentHtml.replaceAll(RegExp(r'<[^>]*>'), ' ').trim();
    return plain.characters.length;
  }

  List<SubmissionHistoryEvent> deriveSubmissionHistory() {
    if (submissionHistory.isNotEmpty) {
      return List<SubmissionHistoryEvent>.from(submissionHistory);
    }
    final events = <SubmissionHistoryEvent>[];
    final created = createdAt.isNotEmpty ? createdAt : updatedAt;
    events.add(
      SubmissionHistoryEvent(
        id: 'evt_created_$localId',
        type: 'created',
        actorName: (authorName ?? '').isNotEmpty ? authorName! : 'Writer',
        actorRole: 'writer',
        note: 'Draft initialized',
        statusAfter: 'draft',
        createdAt: created,
      ),
    );
    if (status == CmsArticleStatus.pending) {
      events.add(
        SubmissionHistoryEvent(
          id: 'evt_pending_$localId',
          type: 'submitted',
          actorName: (authorName ?? '').isNotEmpty ? authorName! : 'Writer',
          actorRole: 'writer',
          note: 'Submitted for editorial review',
          statusAfter: 'pending',
          createdAt: updatedAt,
        ),
      );
    } else if (status == CmsArticleStatus.published) {
      events.add(
        SubmissionHistoryEvent(
          id: 'evt_pub_$localId',
          type: 'published',
          actorName: (authorName ?? '').isNotEmpty ? authorName! : 'Editorial Team',
          actorRole: 'editor',
          note: 'Published to Shiva Blog',
          statusAfter: 'published',
          createdAt: updatedAt,
        ),
      );
    } else if (status == CmsArticleStatus.rejected) {
      events.add(
        SubmissionHistoryEvent(
          id: 'evt_rej_$localId',
          type: 'rejected',
          actorName: 'Editorial Reviewer',
          actorRole: 'editor',
          note: (rejectionReason ?? '').isNotEmpty ? rejectionReason! : 'Returned by reviewer',
          statusAfter: 'rejected',
          createdAt: updatedAt,
        ),
      );
    }
    for (final c in editorialComments) {
      events.add(
        SubmissionHistoryEvent(
          id: 'evt_cmt_${c.id}',
          type: 'editorial_comment',
          actorName: c.authorName,
          actorRole: c.authorRole,
          note: c.message,
          statusAfter: statusToWire(status),
          createdAt: c.createdAt,
        ),
      );
    }
    events.sort((a, b) => a.createdAt.compareTo(b.createdAt));
    return events;
  }

  CmsArticle copyWith({
    int? wpPostId,
    int? authorId,
    String? authorName,
    String? title,
    String? contentHtml,
    String? excerpt,
    CmsArticleStatus? status,
    String? scheduledAt,
    int? featuredMediaId,
    String? featuredImageUrl,
    List<int>? categoryIds,
    List<String>? tagNames,
    String? seoTitle,
    String? seoDescription,
    String? focusKeyword,
    String? canonicalUrl,
    String? ogTitle,
    String? ogDescription,
    String? ogImageUrl,
    String? rejectionReason,
    List<EditorialComment>? editorialComments,
    List<SubmissionHistoryEvent>? submissionHistory,
    int? revision,
    int? baseRevision,
    bool? pendingSync,
    String? createdAt,
    String? updatedAt,
  }) {
    return CmsArticle(
      localId: localId,
      wpPostId: wpPostId ?? this.wpPostId,
      authorId: authorId ?? this.authorId,
      authorName: authorName ?? this.authorName,
      title: title ?? this.title,
      contentHtml: contentHtml ?? this.contentHtml,
      excerpt: excerpt ?? this.excerpt,
      status: status ?? this.status,
      scheduledAt: scheduledAt ?? this.scheduledAt,
      featuredMediaId: featuredMediaId ?? this.featuredMediaId,
      featuredImageUrl: featuredImageUrl ?? this.featuredImageUrl,
      categoryIds: categoryIds ?? this.categoryIds,
      tagNames: tagNames ?? this.tagNames,
      seoTitle: seoTitle ?? this.seoTitle,
      seoDescription: seoDescription ?? this.seoDescription,
      focusKeyword: focusKeyword ?? this.focusKeyword,
      canonicalUrl: canonicalUrl ?? this.canonicalUrl,
      ogTitle: ogTitle ?? this.ogTitle,
      ogDescription: ogDescription ?? this.ogDescription,
      ogImageUrl: ogImageUrl ?? this.ogImageUrl,
      rejectionReason: rejectionReason ?? this.rejectionReason,
      editorialComments: editorialComments ?? this.editorialComments,
      submissionHistory: submissionHistory ?? this.submissionHistory,
      revision: revision ?? this.revision,
      baseRevision: baseRevision ?? this.baseRevision,
      pendingSync: pendingSync ?? this.pendingSync,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  Map<String, dynamic> toSqliteMap() => {
        'local_id': localId,
        'wp_post_id': wpPostId,
        'title': title,
        'content_html': contentHtml,
        'excerpt': excerpt,
        'status': statusToWire(status),
        'payload_json': jsonEncode({
          'authorId': authorId,
          'authorName': authorName,
          'scheduledAt': scheduledAt,
          'featuredMediaId': featuredMediaId,
          'featuredImageUrl': featuredImageUrl,
          'categoryIds': categoryIds,
          'tagNames': tagNames,
          'seoTitle': seoTitle,
          'seoDescription': seoDescription,
          'focusKeyword': focusKeyword,
          'canonicalUrl': canonicalUrl,
          'ogTitle': ogTitle,
          'ogDescription': ogDescription,
          'ogImageUrl': ogImageUrl,
          'rejectionReason': rejectionReason,
          'editorialComments': editorialComments.map((c) => c.toJson()).toList(),
          'submissionHistory': submissionHistory.map((h) => h.toJson()).toList(),
          'createdAt': createdAt,
        }),
        'revision': revision,
        'base_revision': baseRevision,
        'pending_sync': pendingSync ? 1 : 0,
        'updated_at': updatedAt,
      };

  factory CmsArticle.fromSqliteMap(Map<String, dynamic> row) {
    final extra = jsonDecode((row['payload_json'] ?? '{}') as String) as Map<String, dynamic>;
    final rawComments = (extra['editorialComments'] as List<dynamic>? ?? []);
    final rawHistory = (extra['submissionHistory'] as List<dynamic>? ?? []);
    return CmsArticle(
      localId: row['local_id'] as String,
      wpPostId: row['wp_post_id'] as int?,
      authorId: (extra['authorId'] as num?)?.toInt(),
      authorName: extra['authorName'] as String?,
      title: row['title'] as String,
      contentHtml: row['content_html'] as String,
      excerpt: (row['excerpt'] ?? '') as String,
      status: parseArticleStatus(row['status'] as String),
      scheduledAt: extra['scheduledAt'] as String?,
      featuredMediaId: extra['featuredMediaId'] as int?,
      featuredImageUrl: extra['featuredImageUrl'] as String?,
      categoryIds: (extra['categoryIds'] as List<dynamic>? ?? []).map((e) => (e as num).toInt()).toList(),
      tagNames: (extra['tagNames'] as List<dynamic>? ?? []).map((e) => e.toString()).toList(),
      seoTitle: (extra['seoTitle'] ?? '') as String,
      seoDescription: (extra['seoDescription'] ?? '') as String,
      focusKeyword: (extra['focusKeyword'] ?? '') as String,
      canonicalUrl: (extra['canonicalUrl'] ?? '') as String,
      ogTitle: (extra['ogTitle'] ?? '') as String,
      ogDescription: (extra['ogDescription'] ?? '') as String,
      ogImageUrl: (extra['ogImageUrl'] ?? '') as String,
      rejectionReason: extra['rejectionReason'] as String?,
      editorialComments: rawComments
          .whereType<Map<String, dynamic>>()
          .map(EditorialComment.fromJson)
          .toList(),
      submissionHistory: rawHistory
          .whereType<Map<String, dynamic>>()
          .map(SubmissionHistoryEvent.fromJson)
          .toList(),
      revision: (row['revision'] ?? 1) as int,
      baseRevision: (row['base_revision'] ?? 0) as int,
      pendingSync: ((row['pending_sync'] ?? 0) as int) == 1,
      createdAt: (extra['createdAt'] ?? row['updated_at'] ?? '').toString(),
      updatedAt: row['updated_at'] as String,
    );
  }
}

class CmsMediaItem {
  final int id;
  final int? authorId;
  final String? authorName;
  final int? postId;
  final String? postTitle;
  final String url;
  final String title;
  final String altText;
  final String caption;
  final String mimeType;
  final int? sizeBytes;
  final String createdAt;
  final bool isFromArticle;

  CmsMediaItem({
    required this.id,
    this.authorId,
    this.authorName,
    this.postId,
    this.postTitle,
    required this.url,
    required this.title,
    this.altText = '',
    this.caption = '',
    this.mimeType = 'image/jpeg',
    this.sizeBytes,
    this.createdAt = '',
    this.isFromArticle = false,
  });

  factory CmsMediaItem.fromJson(Map<String, dynamic> json) {
    final embedded = json['_embedded'] is Map<String, dynamic>
        ? json['_embedded'] as Map<String, dynamic>
        : null;
    final embeddedAuthorList = embedded?['author'] as List<dynamic>?;
    final embeddedAuthor = (embeddedAuthorList != null &&
            embeddedAuthorList.isNotEmpty &&
            embeddedAuthorList.first is Map<String, dynamic>)
        ? embeddedAuthorList.first as Map<String, dynamic>
        : null;

    final rawTitle = json['title'];
    final resolvedTitle = rawTitle is Map
        ? (rawTitle['rendered'] ?? '').toString()
        : (rawTitle ?? '').toString();

    final rawCaption = json['caption'];
    final resolvedCaption = rawCaption is Map
        ? (rawCaption['rendered'] ?? '').toString().replaceAll(RegExp(r'<[^>]*>'), '').trim()
        : (rawCaption ?? '').toString();

    return CmsMediaItem(
      id: (json['wpMediaId'] as num?)?.toInt() ?? (json['id'] as num?)?.toInt() ?? 0,
      authorId: (json['authorId'] as num?)?.toInt() ?? (json['author'] as num?)?.toInt(),
      authorName: (json['authorName'] ?? embeddedAuthor?['name'])?.toString(),
      postId: (json['wpPostId'] as num?)?.toInt() ?? (json['post'] as num?)?.toInt(),
      postTitle: json['postTitle']?.toString(),
      url: (json['url'] ?? json['source_url'] ?? '').toString(),
      title: resolvedTitle.isEmpty ? 'Media Asset' : resolvedTitle,
      altText: (json['altText'] ?? json['alt_text'] ?? '').toString(),
      caption: resolvedCaption,
      mimeType: (json['mimeType'] ?? json['mime_type'] ?? 'image/jpeg').toString(),
      sizeBytes: (json['sizeBytes'] as num?)?.toInt(),
      createdAt: (json['createdAt'] ?? json['date_gmt'] ?? '').toString(),
      isFromArticle: false,
    );
  }
}

List<CmsMediaItem> combineAuthorMedia({
  required List<CmsMediaItem> libraryMedia,
  required List<CmsArticle> articles,
}) {
  final seenUrls = <String>{};
  final combined = <CmsMediaItem>[];

  for (final item in libraryMedia) {
    final cleanUrl = item.url.trim();
    if (cleanUrl.isEmpty || seenUrls.contains(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    combined.add(item);
  }

  for (final art in articles) {
    final urls = art.mediaUrls;
    for (int i = 0; i < urls.length; i++) {
      final url = urls[i];
      if (seenUrls.contains(url)) continue;
      seenUrls.add(url);
      combined.add(
        CmsMediaItem(
          id: -(art.wpPostId ?? art.localId.hashCode.abs()) * 100 - (i + 1),
          authorId: art.authorId,
          authorName: art.authorName,
          postId: art.wpPostId,
          postTitle: art.title.isEmpty ? 'Untitled Article' : art.title,
          url: url,
          title: art.title.isEmpty ? 'Article Media' : '${art.title} (${i == 0 && art.featuredImageUrl == url ? "Featured" : "Inline"})',
          altText: art.title,
          createdAt: art.updatedAt,
          isFromArticle: true,
        ),
      );
    }
  }

  return combined;
}

