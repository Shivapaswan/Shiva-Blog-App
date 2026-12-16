export interface WpCategory {
  id: number;
  name: string;
  slug: string;
  count: number;
  description?: string;
}

export interface VacancyDetails {
  organization: string;
  deadline: string;
  qualification: string;
  postsCount?: string;
  officialLinks: { label: string; url: string }[];
}

export interface ResultNoticeDetails {
  board: 'SEE' | 'NEB' | 'Lok Sewa' | 'General';
  supportsSymbolLookup: boolean;
  officialPortals: { label: string; url: string }[];
  instructions: string[];
}

export interface BlogArticle {
  id: number;
  date: string;
  modified: string;
  slug: string;
  link: string;
  title: string;
  excerpt: string;
  contentHtml: string;
  plainText: string;
  featuredImage: string;
  authorName: string;
  readingTimeMinutes: number;
  categories: { id: number; name: string; slug: string }[];
  isFeatured: boolean;
  isTrending: boolean;
  vacancy?: VacancyDetails;
  resultInfo?: ResultNoticeDetails;
}

export interface ArticlesResponse {
  articles: BlogArticle[];
  total: number;
  totalPages: number;
  page: number;
  source: 'live' | 'cache';
  fetchedAt: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface NotificationPreferences {
  notifyNewPosts: boolean;
  notifyVacancies: boolean;
  notifyResults: boolean;
  notifyExamRoutines: boolean;
}

export interface NotificationItem {
  id: string;
  postId: number;
  type: 'post' | 'vacancy' | 'result' | 'routine';
  title: string;
  summary: string;
  timestamp: string;
  read: boolean;
  link: string;
}

export interface CachedArticleRecord extends BlogArticle {
  cachedAt: string;
  cachedImageDataUrl?: string;
}

export interface DeviceSessionInfo {
  sid: string;
  deviceName: string;
  platform: string;
  source?: 'app' | 'web';
  authMethod: string;
  ipMasked: string;
  createdAt: number;
  lastActiveAt: number;
  isCurrent: boolean;
}

export interface LoginHistoryEntry {
  time: string;
  timeLabel?: string;
  device: string;
  platform: string;
  source: 'app' | 'web';
  authMethod: string;
  ipMasked: string;
  newDevice: boolean;
  status: string;
}

export interface TwoFactorStatus {
  enabled: boolean;
  hasPendingSetup: boolean;
  pendingMethod?: 'totp' | 'email' | null;
  method?: 'totp' | 'email';
  availableMethods?: Array<'totp' | 'email'>;
  emailMasked?: string;
  hasLocalPassword: boolean;
  googleSkipsTwoFactor: boolean;
}

export interface TwoFactorSetupData {
  method?: 'totp' | 'email';
  secret?: string;
  otpauthUrl?: string;
  issuer?: string;
  accountEmail?: string;
  enabled?: boolean;
  sent?: boolean;
  emailMasked?: string;
  message?: string;
}

export interface TwoFactorChallenge {
  challengeToken: string;
  email: string;
  emailMasked?: string;
  method: string;
  message: string;
}

export interface UserProfileData {
  uid: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  bio?: string;
  email: string;
  photoURL?: string;
  wpUserId?: number;
  wpUsername?: string;
  wpRole?: string;
  wpRoleLabel?: string;
  cwmUserStatus?: string;
  wpCreated?: boolean;
  currentSid?: string;
  activeDevicesCount?: number;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'totp' | 'email';
  hasLocalPassword?: boolean;
  authSource?: 'account' | 'wordpress' | 'google' | 'firebase';
  themePreference: ThemeMode;
  notifyNewPosts: boolean;
  notifyVacancies: boolean;
  notifyResults: boolean;
  notifyExamRoutines: boolean;
}

export interface ArticleComment {
  id: number;
  postId: number;
  parentId: number;
  authorId?: number;
  authorName: string;
  authorAvatarUrl?: string;
  authorRoleLabel?: string;
  content: string;
  date: string;
  status: 'approved' | 'pending';
}

export interface DeliverableFile {
  path: string;
  content: string;
  category: 'dart' | 'config' | 'android' | 'ios' | 'docs' | 'server' | 'wordpress';
}
