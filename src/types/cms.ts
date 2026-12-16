export type CmsRole =
  | 'administrator'
  | 'content_writer_manager'
  | 'editor'
  | 'author'
  | 'content_writer'
  | 'contributor'
  | 'subscriber';

export type CmsArticleStatus =
  | 'draft'
  | 'pending'
  | 'published'
  | 'rejected'
  | 'scheduled'
  | 'private';

export interface EditorialComment {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: CmsRole;
  message: string;
  createdAt: string;
}

export interface SubmissionHistoryEvent {
  id: string;
  type: string;
  actorId?: number;
  actorName: string;
  actorRole: string;
  summary: string;
  status?: string;
  revision?: number;
  createdAt: string;
}

export interface CmsArticle {
  id: string;
  ownerId: string;
  wpAuthorId?: number;
  authorName: string;
  authorEmail: string;
  wpPostId?: number;
  title: string;
  contentHtml: string;
  excerpt: string;
  status: CmsArticleStatus;
  scheduledAt?: string;
  featuredMediaId?: string;
  featuredImageUrl?: string;
  categoryIds: number[];
  tagNames: string[];
  seoTitle?: string;
  seoDescription?: string;
  focusKeyword?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string;
  rejectionReason?: string;
  editorialComments?: EditorialComment[];
  submissionHistory?: SubmissionHistoryEvent[];
  reviewerId?: string;
  revision: number;
  wordCount: number;
  charCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CmsLocalDraft {
  id: string;
  baseRevision: number;
  article: CmsArticle;
  pendingSync: boolean;
  lastSavedAt: string;
  conflictDetected?: boolean;
}

export interface CmsMediaItem {
  id: string;
  ownerId: string;
  wpAuthorId?: number;
  authorName?: string;
  wpMediaId?: number;
  wpPostId?: number;
  postTitle?: string;
  source?: 'library' | 'article';
  url: string;
  title: string;
  altText: string;
  caption: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  sizeBytes: number;
  createdAt: string;
}

export interface CmsRoleAssignment {
  uid: string;
  email: string;
  displayName: string;
  role: CmsRole;
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CmsNotificationType =
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'needs_revision'
  | 'editorial_comment'
  | 'draft_reminder';

export interface CmsNotification {
  id: string;
  recipientUid: string;
  targetRole: 'author' | 'reviewer';
  type: CmsNotificationType;
  articleId: string;
  articleTitle: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface CmsAuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: CmsRole;
  action: string;
  targetType: 'article' | 'media' | 'role' | 'wp_connection' | 'notification';
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface WpTag {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export interface WpCapabilities {
  canApplyWriter: boolean;
  canEditPosts: boolean;
  canUploadFiles: boolean;
  canPublishPosts: boolean;
  canEditOthersPosts: boolean;
  canPublishOthersPosts: boolean;
  canDeletePublishedPosts: boolean;
  canManageOptions: boolean;
  canManageWriters: boolean;
  canPublish: boolean;
  canEditOthers: boolean;
  canDeleteOthers: boolean;
  canManageTax: boolean;
}

export interface WpConnectorStatus {
  connected: boolean;
  wpUserId?: number;
  wpUsername?: string;
  wpDisplayName?: string;
  wpEmail?: string;
  wpRole?: CmsRole;
  wpRoleRaw?: string;
  wpRoleLabel?: string;
  wpRoles?: string[];
  capabilities?: WpCapabilities;
  cwmWriterStatus?: 'none' | 'pending' | 'approved' | 'rejected' | 'removed' | string;
  cwmUserStatus?: 'active' | 'suspended' | string;
  cwmRejectionType?: 'temporary' | 'permanent' | string | null;
  cwmRejectionDays?: number | null;
  cwmRejectionExpires?: number | null;
  cwmRejectionReason?: string | null;
  cwmApprovalNote?: string | null;
  currentSid?: string;
  activeDevicesCount?: number;
  twoFactorEnabled?: boolean;
  hasLocalPassword?: boolean;
  seoPluginDetected?: 'rank_math' | 'standard';
  customPluginActive?: boolean;
  xmlRpcDisabled?: boolean;
}

export interface WriterApplicationDetails {
  full_name: string;
  phone: string;
  location: string;
  articles_per_week: string;
  working_hours: string;
  employment_type: string;
  experience: string;
  samples: string;
  application_date: string;
}

export interface WriterApplicationState {
  role: CmsRole;
  cwmWriterStatus: 'none' | 'pending' | 'approved' | 'rejected' | 'removed' | string;
  cwmUserStatus: 'active' | 'suspended' | string;
  canApply: boolean;
  rejectionType?: 'temporary' | 'permanent' | string | null;
  rejectionDays?: number | null;
  rejectionExpires?: number | null;
  rejectionReason?: string | null;
  approvalNote?: string | null;
  application?: WriterApplicationDetails;
}

export interface CwmActiveSession {
  sid: string;
  deviceName: string;
  platform: string;
  authMethod: string;
  ipMasked: string;
  createdAt: string;
  lastActiveAt: string;
  source?: string;
}

export interface CwmUserRecord {
  id: number;
  username: string;
  displayName: string;
  email: string;
  role: CmsRole;
  wpRoleRaw: string;
  wpRoleLabel: string;
  wpRoles: string[];
  cwmWriterStatus: 'none' | 'pending' | 'approved' | 'rejected' | 'removed' | string;
  cwmUserStatus: 'active' | 'suspended' | string;
  postCount?: number;
  mediaCount?: number;
  isOnline?: boolean;
  loginStatus?: 'online' | 'offline' | string;
  lastLoginAt?: string | null;
  lastActivityAt?: string | null;
  activeSessionsCount?: number;
  activeSessions?: CwmActiveSession[];
  fullName?: string;
  phone?: string;
  location?: string;
  articlesPerWeek?: string;
  workingHours?: string;
  employmentType?: string;
  experience?: string;
  samples?: string;
  applicationDate?: string;
  rejectionType?: 'temporary' | 'permanent' | string | null;
  rejectionDays?: number | null;
  rejectionReason?: string | null;
}
