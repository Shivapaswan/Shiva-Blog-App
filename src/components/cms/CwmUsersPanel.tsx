import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  PenSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CmsArticle,
  CmsMediaItem,
  CmsRole,
  CmsRoleAssignment,
  CwmActiveSession,
  CwmUserRecord,
  WpConnectorStatus,
} from '../../types/cms';
import { authorizedServerFetch } from '../../lib/firebase';
import {
  buildCombinedAuthorMedia,
  formatCmsRoleLabel,
  getArticleMediaUrls,
  getCmsAuthorKey,
} from '../../lib/cmsFirebase';
import { formatNepaliFriendlyDate } from '../ArticleCard';

interface CwmUsersPanelProps {
  actor: CmsRoleAssignment;
  wpStatus: WpConnectorStatus;
  isOffline: boolean;
  articles?: CmsArticle[];
  mediaItems?: CmsMediaItem[];
  onOpenSyncTab: () => void;
  onEditArticle?: (article: CmsArticle) => void;
  onOpenAuthorTab?: (authorKey: string, tab: 'articles' | 'media', wpAuthorId?: number) => void;
}

type CwmFilter = 'all' | 'online' | 'pending' | 'writers' | 'managers' | 'subscribers' | 'suspended';

function formatSessionTimestamp(raw?: string | null): string {
  if (!raw) return 'Never';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return raw;
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return parsed.toLocaleString();
}

export function CwmUsersPanel({
  actor,
  wpStatus,
  isOffline,
  articles = [],
  mediaItems = [],
  onOpenSyncTab,
  onEditArticle,
  onOpenAuthorTab,
}: CwmUsersPanelProps) {
  const [users, setUsers] = useState<CwmUserRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [filter, setFilter] = useState<CwmFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [expandedUserId, setExpandedUserId] = useState<number | null>(null);
  const [sessionsUserId, setSessionsUserId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CwmUserRecord | null>(null);
  const [rejectType, setRejectType] = useState<'temporary' | 'permanent'>('temporary');
  const [rejectDays, setRejectDays] = useState(30);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectNote, setRejectNote] = useState('');

  // Writer Portfolio Drawer state (shows all content + all media for any selected writer/author)
  const [portfolioUser, setPortfolioUser] = useState<CwmUserRecord | null>(null);
  const [portfolioTab, setPortfolioTab] = useState<'articles' | 'media'>('articles');
  const [portfolioLoading, setPortfolioLoading] = useState(false);
  const [portfolioArticles, setPortfolioArticles] = useState<CmsArticle[]>([]);
  const [portfolioMedia, setPortfolioMedia] = useState<CmsMediaItem[]>([]);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);

  const actorIsWpAdmin =
    wpStatus.wpRole === 'administrator' || Boolean(wpStatus.capabilities?.canManageOptions);

  const loadUsers = useCallback(async () => {
    if (!wpStatus.connected || isOffline) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authorizedServerFetch('/api/cms/wp/cwm/users');
      const json = (await res.json().catch(() => ({}))) as {
        users?: CwmUserRecord[];
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || json.message || `Failed to load CWM users (HTTP ${res.status})`);
      }
      setUsers(Array.isArray(json.users) ? json.users : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch Content Writer Manager users.');
    } finally {
      setLoading(false);
    }
  }, [wpStatus.connected, isOffline]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const loadedCountsByWpId = useMemo(() => {
    const postMap = new Map<number, number>();
    const mediaMap = new Map<number, number>();
    for (const art of articles) {
      const id =
        art.wpAuthorId ||
        (art.ownerId.startsWith('wp_author_')
          ? Number(art.ownerId.replace('wp_author_', ''))
          : art.ownerId === actor.uid
            ? wpStatus.wpUserId || 0
            : 0);
      if (id > 0) postMap.set(id, (postMap.get(id) || 0) + 1);
    }
    for (const m of mediaItems) {
      const id =
        m.wpAuthorId ||
        (m.ownerId.startsWith('wp_author_')
          ? Number(m.ownerId.replace('wp_author_', ''))
          : m.ownerId === actor.uid
            ? wpStatus.wpUserId || 0
            : 0);
      if (id > 0) mediaMap.set(id, (mediaMap.get(id) || 0) + 1);
    }
    return { postMap, mediaMap };
  }, [articles, mediaItems, actor.uid, wpStatus.wpUserId]);

  async function openWriterPortfolio(user: CwmUserRecord, initialTab: 'articles' | 'media' = 'articles') {
    setPortfolioUser(user);
    setPortfolioTab(initialTab);
    setPortfolioError(null);

    const authorKey = `wp_${user.id}`;
    const localMatchingArticles = articles.filter(
      (a) => getCmsAuthorKey(a, actor.uid, wpStatus.wpUserId) === authorKey
    );
    const localMatchingMedia = mediaItems.filter(
      (m) => getCmsAuthorKey(m, actor.uid, wpStatus.wpUserId) === authorKey
    );
    setPortfolioArticles(localMatchingArticles);
    setPortfolioMedia(
      buildCombinedAuthorMedia(localMatchingMedia, localMatchingArticles, actor.uid, wpStatus.wpUserId)
    );

    if (isOffline || !wpStatus.connected) return;

    setPortfolioLoading(true);
    try {
      const [artRes, mediaRes] = await Promise.all([
        authorizedServerFetch(`/api/cms/wp/articles?author=${user.id}&per_page=100`).catch(() => null),
        authorizedServerFetch(`/api/cms/wp/media?author=${user.id}&per_page=100`).catch(() => null),
      ]);

      const artJson =
        artRes && artRes.ok
          ? ((await artRes.json().catch(() => ({}))) as { articles?: CmsArticle[] })
          : null;
      const medJson =
        mediaRes && mediaRes.ok
          ? ((await mediaRes.json().catch(() => ({}))) as { media?: CmsMediaItem[] })
          : null;

      const artMap = new Map<string, CmsArticle>();
      for (const a of [...(artJson?.articles || []), ...localMatchingArticles]) {
        if (!artMap.has(a.id)) artMap.set(a.id, a);
      }
      const mergedArts = Array.from(artMap.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );

      const medMap = new Map<string, CmsMediaItem>();
      for (const m of [...(medJson?.media || []), ...localMatchingMedia]) {
        const key = m.url || m.id;
        if (!medMap.has(key)) medMap.set(key, m);
      }
      const mergedMed = buildCombinedAuthorMedia(
        Array.from(medMap.values()),
        mergedArts,
        actor.uid,
        wpStatus.wpUserId
      );

      setPortfolioArticles(mergedArts);
      setPortfolioMedia(mergedMed);
    } catch (err) {
      setPortfolioError(
        err instanceof Error ? err.message : 'Unable to load author content and media from server.'
      );
    } finally {
      setPortfolioLoading(false);
    }
  }

  async function runAction(
    target: CwmUserRecord,
    action: string,
    extra: Record<string, unknown> = {}
  ) {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyUserId(target.id);
    try {
      const res = await authorizedServerFetch(`/api/cms/wp/cwm/users/${target.id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        updated?: boolean;
        role?: CmsRole;
        wpRoleRaw?: string;
        wpRoleLabel?: string;
        cwmWriterStatus?: string;
        cwmUserStatus?: string;
        isOnline?: boolean;
        loginStatus?: string;
        lastLoginAt?: string | null;
        lastActivityAt?: string | null;
        activeSessionsCount?: number;
        activeSessions?: CwmActiveSession[];
        error?: string;
        message?: string;
      };
      if (!res.ok || !json.updated) {
        throw new Error(json.error || json.message || `Action failed (HTTP ${res.status})`);
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === target.id
            ? {
                ...u,
                role: json.role || u.role,
                wpRoleRaw: json.wpRoleRaw || u.wpRoleRaw,
                wpRoleLabel: json.wpRoleLabel || u.wpRoleLabel,
                cwmWriterStatus: json.cwmWriterStatus || u.cwmWriterStatus,
                cwmUserStatus: json.cwmUserStatus || u.cwmUserStatus,
                isOnline: typeof json.isOnline === 'boolean' ? json.isOnline : u.isOnline,
                loginStatus: json.loginStatus ?? u.loginStatus,
                lastLoginAt: json.lastLoginAt !== undefined ? json.lastLoginAt : u.lastLoginAt,
                lastActivityAt:
                  json.lastActivityAt !== undefined ? json.lastActivityAt : u.lastActivityAt,
                activeSessionsCount:
                  typeof json.activeSessionsCount === 'number'
                    ? json.activeSessionsCount
                    : u.activeSessionsCount,
                activeSessions: Array.isArray(json.activeSessions)
                  ? json.activeSessions
                  : u.activeSessions,
              }
            : u
        )
      );

      if (action === 'force_logout_user') {
        setSuccessMsg(`Signed out all active sessions for ${target.displayName}.`);
      } else if (action === 'terminate_session') {
        setSuccessMsg(`Terminated device session for ${target.displayName}.`);
      } else {
        setSuccessMsg(
          `Updated ${target.displayName} (${target.email}) -> ${json.wpRoleLabel || formatCmsRoleLabel(json.role || target.role)}.`
        );
      }
      if (rejectTarget?.id === target.id) {
        setRejectTarget(null);
        setRejectReason('');
        setRejectNote('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete CWM user action.');
    } finally {
      setBusyUserId(null);
    }
  }

  function mapRoleToAction(nextRole: string): string {
    switch (nextRole) {
      case 'content_writer_manager':
        return 'make_content_writer_manager';
      case 'editor':
        return 'make_editor';
      case 'author':
        return 'make_writer';
      case 'content_writer':
        return 'make_content_writer';
      case 'contributor':
        return 'make_contributor';
      default:
        return 'make_subscriber';
    }
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'online' && !u.isOnline && u.loginStatus !== 'online') return false;
      if (filter === 'pending' && u.cwmWriterStatus !== 'pending') return false;
      if (
        filter === 'writers' &&
        !['content_writer', 'author', 'contributor'].includes(u.role)
      ) {
        return false;
      }
      if (
        filter === 'managers' &&
        !['administrator', 'content_writer_manager', 'editor'].includes(u.role)
      ) {
        return false;
      }
      if (filter === 'subscribers' && u.role !== 'subscriber') return false;
      if (filter === 'suspended' && u.cwmUserStatus !== 'suspended') return false;

      if (q) {
        const hay = `${u.displayName} ${u.username} ${u.email} ${u.wpRoleLabel} ${u.fullName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, filter, searchQuery]);

  if (!wpStatus.connected) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <KeyRound className="w-6 h-6 text-[#d1881f] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
              Content Writer Manager User Control
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Connect your Administrator or Content Writer Manager account in Sync &amp; Alerts to approve writer applications, view every writer&apos;s articles &amp; media, assign roles, and manage suspensions.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSyncTab}
          className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
        >
          <KeyRound className="w-4 h-4" />
          <span>Connect Account</span>
        </button>
      </div>
    );
  }

  const pendingCount = users.filter((u) => u.cwmWriterStatus === 'pending').length;
  const onlineCount = users.filter((u) => u.isOnline || u.loginStatus === 'online').length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
            <Users className="w-4 h-4" />
            <span>Content Writer Manager ({onlineCount} Online)</span>
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-50">
            Writers, Login Status, Sessions &amp; Role Control
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Monitor live online/offline status, last login times, and active device sessions, inspect writer content &amp; media, approve applications, or suspend accounts.
          </p>
        </div>

        <button
          type="button"
          onClick={loadUsers}
          disabled={loading || isOffline}
          className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Users</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by display name, username, email, or role..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: `All Users (${users.length})` },
              { id: 'online', label: `Online Now (${onlineCount})` },
              { id: 'pending', label: `Pending Applications (${pendingCount})` },
              { id: 'writers', label: 'Writers & Authors' },
              { id: 'managers', label: 'Editors & Managers' },
              { id: 'subscribers', label: 'Subscribers' },
              { id: 'suspended', label: 'Suspended' },
            ] as Array<{ id: CwmFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold transition-colors ${
                filter === f.id
                  ? 'bg-[#d1881f] text-slate-950'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#d1881f]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          {successMsg}
        </div>
      )}

      {loading && users.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#d1881f]" />
          <span>Loading users and CWM applications...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No users match the selected Content Writer Manager filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((user) => {
            const isTargetAdmin = user.role === 'administrator';
            const isSelf = wpStatus.wpUserId === user.id;
            const lockedForActor = isTargetAdmin && !actorIsWpAdmin;
            const isSuspended = user.cwmUserStatus === 'suspended';
            const isBusy = busyUserId === user.id;
            const isExpanded = expandedUserId === user.id;
            const showSessions = sessionsUserId === user.id;
            const isOnline = Boolean(user.isOnline || user.loginStatus === 'online');
            const activeSessions = Array.isArray(user.activeSessions) ? user.activeSessions : [];
            const activeSessionsCount =
              typeof user.activeSessionsCount === 'number'
                ? user.activeSessionsCount
                : activeSessions.length;
            const hasApplication = Boolean(user.fullName || user.experience || user.applicationDate);
            const postCount =
              typeof user.postCount === 'number'
                ? user.postCount
                : loadedCountsByWpId.postMap.get(user.id) || 0;
            const mediaCount =
              typeof user.mediaCount === 'number'
                ? user.mediaCount
                : loadedCountsByWpId.mediaMap.get(user.id) || 0;

            return (
              <div
                key={user.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className={`inline-flex items-center gap-1.5 font-bold ${
                          isOnline
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        <span>{isOnline ? 'Online' : 'Offline'}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                        {formatCmsRoleLabel(user.role, user.wpRoleLabel)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>User #{user.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Writer: {user.cwmWriterStatus || 'none'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200 font-mono-num">
                        {postCount} posts · {mediaCount} media
                      </span>
                      {isSuspended && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-bold text-red-600 dark:text-red-400 uppercase">
                            Suspended
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {user.displayName} {isSelf ? '(You)' : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{user.username} · {user.email}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>Last login: {formatSessionTimestamp(user.lastLoginAt)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Last active: {formatSessionTimestamp(user.lastActivityAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {activeSessionsCount} active {activeSessionsCount === 1 ? 'session' : 'sessions'}
                      </span>
                    </div>
                  </div>

                  {/* Role, Portfolio, Sessions & Suspension Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openWriterPortfolio(user, 'articles')}
                      className="min-h-[38px] px-3 rounded-xl border border-orange-300 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-[#d1881f] hover:border-[#d1881f] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Content &amp; Media</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSessionsUserId(showSessions ? null : user.id)}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                        showSessions
                          ? 'border-[#d1881f] bg-[#d1881f]/10 text-orange-800 dark:text-[#d1881f]'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Laptop className="w-3.5 h-3.5" />
                      <span>Sessions ({activeSessionsCount})</span>
                    </button>

                    {hasApplication && (
                      <button
                        type="button"
                        onClick={() => setExpandedUserId(isExpanded ? null : user.id)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        {isExpanded ? 'Hide Application' : 'View Application'}
                      </button>
                    )}

                    {!isTargetAdmin && !lockedForActor && (
                      <select
                        aria-label={`Change role for ${user.username}`}
                        value={user.role}
                        disabled={isBusy || isSelf || isSuspended}
                        onChange={(e) => runAction(user, mapRoleToAction(e.target.value))}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-slate-100 disabled:opacity-50"
                      >
                        <option value="subscriber">Subscriber</option>
                        <option value="contributor">Contributor</option>
                        <option value="content_writer">Content Writer</option>
                        <option value="author">Author</option>
                        <option value="editor">Editor</option>
                        <option value="content_writer_manager">Content Writer Manager</option>
                      </select>
                    )}

                    {!isTargetAdmin && !isSelf && !lockedForActor && (
                      isSuspended ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(user, 'unsuspend_user')}
                          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Unsuspend</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(user, 'suspend_user')}
                          className="min-h-[38px] px-3.5 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </button>
                      )
                    )}

                    {lockedForActor && (
                      <span className="text-[11px] font-semibold text-slate-400 inline-flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Protected Admin</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Pending Application Quick Actions */}
                {user.cwmWriterStatus === 'pending' && !lockedForActor && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Pending Writer Application — choose CWM action:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runAction(user, 'approve_writer', { target_role: 'content_writer' })
                        }
                        className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve as Content Writer</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runAction(user, 'approve_writer', { target_role: 'author' })
                        }
                        className="min-h-[36px] px-3.5 rounded-lg bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve as Author</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectTarget(user);
                          setRejectType('temporary');
                          setRejectDays(30);
                          setRejectReason('');
                          setRejectNote('');
                        }}
                        className="min-h-[36px] px-3.5 rounded-lg border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Rejection Modal Form */}
                {rejectTarget?.id === user.id && (
                  <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 p-4 space-y-3">
                    <p className="text-xs font-bold text-red-800 dark:text-red-200">
                      Reject Writer Application for {user.displayName}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={rejectType}
                        onChange={(e) => setRejectType(e.target.value as 'temporary' | 'permanent')}
                        className="min-h-[38px] px-3 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 text-xs font-semibold"
                      >
                        <option value="temporary">Temporary Rejection (Cooldown)</option>
                        <option value="permanent">Permanent Rejection</option>
                      </select>

                      {rejectType === 'temporary' && (
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={rejectDays}
                          onChange={(e) => setRejectDays(Math.max(1, Math.min(365, Number(e.target.value) || 30)))}
                          placeholder="Cooldown days (1-365)"
                          className="min-h-[38px] px-3 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 text-xs font-semibold"
                        />
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Rejection reason visible to applicant..."
                      className="w-full p-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runAction(user, 'reject_writer', {
                            rejection_type: rejectType,
                            rejection_days: rejectDays,
                            reason: rejectReason,
                            note: rejectNote,
                          })
                        }
                        className="min-h-[36px] px-4 rounded-lg bg-red-600 text-white text-xs font-bold"
                      >
                        Confirm Rejection
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectTarget(null)}
                        className="min-h-[36px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Expanded Active Sessions & Login Monitor */}
                {showSessions && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs space-y-0.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          Active Sessions ({activeSessionsCount}) · Status:{' '}
                          <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Last login: {formatSessionTimestamp(user.lastLoginAt)} · Last activity:{' '}
                          {formatSessionTimestamp(user.lastActivityAt)}
                        </p>
                      </div>
                      {!isSelf && !lockedForActor && activeSessionsCount > 0 && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(user, 'force_logout_user')}
                          className="min-h-[34px] px-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Force Logout All Devices</span>
                        </button>
                      )}
                    </div>

                    {activeSessions.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No active device sessions for this user.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {activeSessions.map((sess) => {
                          const isMobile = /android|ios|mobile/i.test(sess.platform || '');
                          return (
                            <li
                              key={sess.sid}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isMobile ? (
                                  <Smartphone className="w-4 h-4 text-[#d1881f] shrink-0" />
                                ) : (
                                  <Laptop className="w-4 h-4 text-[#d1881f] shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {sess.deviceName || 'Device Session'}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {sess.platform || 'unknown'} · {sess.authMethod || 'password'}
                                    {sess.ipMasked ? ` · ${sess.ipMasked}` : ''}
                                    {` · Last active ${formatSessionTimestamp(sess.lastActiveAt)}`}
                                  </p>
                                </div>
                              </div>
                              {!isSelf && !lockedForActor && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    runAction(user, 'terminate_session', { sid: sess.sid })
                                  }
                                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-red-400 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 disabled:opacity-50"
                                >
                                  Sign Out
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {/* Expanded CWM Application Details */}
                {isExpanded && hasApplication && (
                  <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    {user.fullName && <p><strong>Full Name:</strong> {user.fullName}</p>}
                    {user.phone && <p><strong>Phone:</strong> {user.phone}</p>}
                    {user.location && <p><strong>Location:</strong> {user.location}</p>}
                    {user.articlesPerWeek && (
                      <p><strong>Capacity:</strong> {user.articlesPerWeek}/wk · {user.workingHours} ({user.employmentType})</p>
                    )}
                    {user.applicationDate && <p><strong>Applied:</strong> {user.applicationDate}</p>}
                    {user.experience && <p className="sm:col-span-2"><strong>Experience:</strong> {user.experience}</p>}
                    {user.samples && <p className="sm:col-span-2"><strong>Samples:</strong> {user.samples}</p>}
                    {user.rejectionReason && (
                      <p className="sm:col-span-2 text-red-700 dark:text-red-300">
                        <strong>Last Rejection ({user.rejectionType || 'temp'}):</strong> {user.rejectionReason}
                      </p>
                    )}
                    {user.role !== 'subscriber' && !isTargetAdmin && !isSelf && !lockedForActor && (
                      <div className="sm:col-span-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(user, 'remove_writer_role')}
                          className="min-h-[34px] px-3 rounded-lg border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-bold"
                        >
                          Remove Writer Role (Reset to Subscriber)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Writer Content & Media Portfolio Modal */}
      {portfolioUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setPortfolioUser(null)}
        >
          <div
            className="max-w-4xl w-full max-h-[88vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
                  {formatCmsRoleLabel(portfolioUser.role, portfolioUser.wpRoleLabel)} · User #{portfolioUser.id}
                </p>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-50 truncate">
                  {portfolioUser.displayName} — Written Content & Media
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPortfolioUser(null)}
                aria-label="Close writer portfolio"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Sub-Tabs & Quick Tab Jump */}
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPortfolioTab('articles')}
                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                    portfolioTab === 'articles'
                      ? 'bg-[#d1881f] text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Articles ({portfolioArticles.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPortfolioTab('media')}
                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                    portfolioTab === 'media'
                      ? 'bg-[#d1881f] text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Media ({portfolioMedia.length})</span>
                </button>
                {portfolioLoading && (
                  <span className="text-xs text-slate-500 inline-flex items-center gap-1.5 ml-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d1881f]" />
                    <span>Syncing...</span>
                  </span>
                )}
              </div>

              {onOpenAuthorTab && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = portfolioUser.id;
                      setPortfolioUser(null);
                      onOpenAuthorTab(`wp_${targetId}`, 'articles', targetId);
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Open in Articles Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = portfolioUser.id;
                      setPortfolioUser(null);
                      onOpenAuthorTab(`wp_${targetId}`, 'media', targetId);
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Open in Media Tab
                  </button>
                </div>
              )}
            </div>

            {/* Modal Content */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {portfolioError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
                  {portfolioError}
                </div>
              )}

              {portfolioTab === 'articles' ? (
                portfolioArticles.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    {portfolioLoading
                      ? 'Loading articles written by this author...'
                      : 'No articles found for this user yet.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {portfolioArticles.map((art) => {
                      const artImgs = getArticleMediaUrls(art);
                      return (
                        <div
                          key={art.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                                  {art.status}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">
                                  {formatNepaliFriendlyDate(art.updatedAt)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">{art.wordCount} words</span>
                                {artImgs.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                                      {artImgs.length} media
                                    </span>
                                  </>
                                )}
                              </div>
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-50">
                                {art.title}
                              </p>
                              {art.excerpt && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                                  {art.excerpt}
                                </p>
                              )}
                            </div>

                            {onEditArticle && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPortfolioUser(null);
                                  onEditArticle(art);
                                }}
                                className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 self-start"
                              >
                                <PenSquare className="w-3.5 h-3.5" />
                                <span>Open Editor</span>
                              </button>
                            )}
                          </div>

                          {artImgs.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {artImgs.slice(0, 6).map((url) => (
                                <a
                                  key={url}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-16 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-800 shrink-0"
                                >
                                  <img
                                    src={url}
                                    alt={art.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : portfolioMedia.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  {portfolioLoading
                    ? 'Loading media uploaded or used by this author...'
                    : 'No uploaded media or article images found for this user yet.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {portfolioMedia.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden flex flex-col"
                    >
                      <div className="aspect-video bg-slate-100 dark:bg-slate-800 relative overflow-hidden">
                        <img
                          src={m.url}
                          alt={m.altText || m.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/75 text-[10px] font-bold text-white">
                          {m.source === 'article' ? 'In Article' : 'Media Library'}
                        </span>
                      </div>
                      <div className="p-3 space-y-1 flex-1 flex flex-col justify-between text-xs">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                            {m.title}
                          </p>
                          {m.postTitle && (
                            <p className="text-slate-500 dark:text-slate-400 line-clamp-1">
                              Article: {m.postTitle}
                            </p>
                          )}
                        </div>
                        <a
                          href={m.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 font-bold text-orange-700 dark:text-[#d1881f] hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open Full Image</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
