import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckSquare,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  LogIn,
  PenSquare,
  PenTool,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { UserProfileData, WpCategory } from '../../types/blog';
import type {
  CmsArticle,
  CmsMediaItem,
  CmsNotification,
  CmsRole,
  CmsRoleAssignment,
  WpConnectorStatus,
  WpTag,
} from '../../types/cms';
import { auth, authorizedServerFetch, getWpAppBearerToken } from '../../lib/firebase';
import {
  buildCombinedAuthorMedia,
  canApplyWriterRole,
  canAuthorRole,
  createCmsNotification,
  ensureCmsRoleAssignment,
  fetchCmsArticles,
  fetchCmsMedia,
  fetchCmsNotifications,
  fetchWpCmsNotifications,
  formatCmsRoleLabel,
  isApprovedCmsUserRole,
  isCwmManagerRole,
  isOwnCmsArticle,
  isReviewerRole,
  saveCloudCmsArticle,
  scanWpDraftReminders,
} from '../../lib/cmsFirebase';
import {
  cacheWpTags,
  deleteLocalCmsDraft,
  getAllLocalCmsDrafts,
  getCachedWpTags,
  getPendingSyncCmsDrafts,
} from '../../lib/cmsOfflineDb';
import { CmsDashboard } from './CmsDashboard';
import { CmsArticleEditor } from './CmsArticleEditor';
import { CmsArticlesManager } from './CmsArticlesManager';
import { CmsReviewQueue } from './CmsReviewQueue';
import { CmsMediaLibrary } from './CmsMediaLibrary';
import { CmsAuditAndSync } from './CmsAuditAndSync';
import { WriterApplyPanel } from './WriterApplyPanel';
import { CwmUsersPanel } from './CwmUsersPanel';

export type CmsTab =
  | 'dashboard'
  | 'editor'
  | 'articles'
  | 'review'
  | 'media'
  | 'writer_apply'
  | 'cwm_users'
  | 'sync';

interface CmsPortalProps {
  userProfile: UserProfileData | null;
  categories: WpCategory[];
  isOffline: boolean;
  onBack: () => void;
  onOpenAuth: () => void;
  onAccountSuspended?: (message: string) => void;
  onWpSessionSynced?: (status: WpConnectorStatus) => void;
}

function mergeArticleLists(
  wpPosts: CmsArticle[],
  cloudArticles: CmsArticle[],
  localArticles: CmsArticle[],
  pendingDraftIds?: Set<string>
): CmsArticle[] {
  const byKey = new Map<string, CmsArticle>();
  const wpIdToKey = new Map<number, string>();

  const combineNonDestructive = (base: CmsArticle | undefined, incoming: CmsArticle, key: string, forceIncomingText: boolean): CmsArticle => {
    if (!base) return { ...incoming, id: key };
    const baseTime = new Date(base.updatedAt).getTime() || 0;
    const incomingTime = new Date(incoming.updatedAt).getTime() || 0;
    const preferIncoming = forceIncomingText || incomingTime >= baseTime;
    const primary = preferIncoming ? incoming : base;
    const secondary = preferIncoming ? base : incoming;
    return {
      ...secondary,
      ...primary,
      id: key,
      ownerId: base.ownerId || incoming.ownerId,
      wpAuthorId: base.wpAuthorId || incoming.wpAuthorId,
      wpPostId: base.wpPostId || incoming.wpPostId,
      authorName: primary.authorName || secondary.authorName || 'Author',
      authorEmail: primary.authorEmail || secondary.authorEmail || '',
      featuredMediaId: primary.featuredMediaId || secondary.featuredMediaId,
      featuredImageUrl: primary.featuredImageUrl || secondary.featuredImageUrl,
      seoTitle: primary.seoTitle || secondary.seoTitle,
      seoDescription: primary.seoDescription || secondary.seoDescription,
      focusKeyword: primary.focusKeyword || secondary.focusKeyword,
      canonicalUrl: primary.canonicalUrl || secondary.canonicalUrl,
      ogTitle: primary.ogTitle || secondary.ogTitle,
      ogDescription: primary.ogDescription || secondary.ogDescription,
      ogImageUrl: primary.ogImageUrl || secondary.ogImageUrl,
      categoryIds: primary.categoryIds?.length ? primary.categoryIds : secondary.categoryIds || [],
      tagNames: primary.tagNames?.length ? primary.tagNames : secondary.tagNames || [],
    };
  };

  const put = (art: CmsArticle, forceIncomingText = false) => {
    const existingKeyByWpId =
      typeof art.wpPostId === 'number' && art.wpPostId > 0
        ? wpIdToKey.get(art.wpPostId)
        : undefined;
    const key = existingKeyByWpId || art.id;
    const prev = byKey.get(key);
    const merged = combineNonDestructive(prev, art, key, forceIncomingText);
    byKey.set(key, merged);
    if (typeof merged.wpPostId === 'number' && merged.wpPostId > 0) {
      wpIdToKey.set(merged.wpPostId, key);
    }
  };

  for (const w of wpPosts) put(w, false);
  for (const c of cloudArticles) put(c, false);
  for (const l of localArticles) {
    put(l, Boolean(pendingDraftIds?.has(l.id)));
  }

  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function CmsPortal({
  userProfile,
  categories,
  isOffline,
  onBack,
  onOpenAuth,
  onAccountSuspended,
  onWpSessionSynced,
}: CmsPortalProps) {
  const [activeTab, setActiveTab] = useState<CmsTab>('dashboard');
  const onWpSessionSyncedRef = useRef(onWpSessionSynced);
  onWpSessionSyncedRef.current = onWpSessionSynced;
  const onAccountSuspendedRef = useRef(onAccountSuspended);
  onAccountSuspendedRef.current = onAccountSuspended;
  const [actor, setActor] = useState<CmsRoleAssignment | null>(null);
  const [loadingCms, setLoadingCms] = useState(false);
  const [cmsError, setCmsError] = useState<string | null>(null);

  const [articles, setArticles] = useState<CmsArticle[]>([]);
  const [wpPostsCache, setWpPostsCache] = useState<CmsArticle[]>([]);
  const [cloudCache, setCloudCache] = useState<CmsArticle[]>([]);
  const [localCache, setLocalCache] = useState<CmsArticle[]>([]);

  const [wpTotalPosts, setWpTotalPosts] = useState(0);
  const [wpLoadedPages, setWpLoadedPages] = useState(0);
  const [wpTotalPages, setWpTotalPages] = useState(1);
  const [wpPublicOnly, setWpPublicOnly] = useState(true);
  const [loadingMoreWp, setLoadingMoreWp] = useState(false);

  const [editingArticle, setEditingArticle] = useState<CmsArticle | null>(null);
  const [selectedAuthorKey, setSelectedAuthorKey] = useState<string>('all');
  const [mediaItems, setMediaItems] = useState<CmsMediaItem[]>([]);
  const [wpMediaTotal, setWpMediaTotal] = useState(0);
  const [wpMediaLoadedPages, setWpMediaLoadedPages] = useState(0);
  const [wpMediaTotalPages, setWpMediaTotalPages] = useState(1);
  const [loadingMoreMedia, setLoadingMoreMedia] = useState(false);

  const [notifications, setNotifications] = useState<CmsNotification[]>([]);
  const [tags, setTags] = useState<WpTag[]>([]);
  const [wpStatus, setWpStatus] = useState<WpConnectorStatus>({
    connected: false,
    xmlRpcDisabled: true,
  });
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const fetchWpPage = useCallback(async (pageNum: number, search = '', authorId?: number) => {
    const params = new URLSearchParams({
      page: String(pageNum),
      per_page: '100',
    });
    if (search.trim()) params.set('search', search.trim());
    if (authorId && authorId > 0) params.set('author', String(authorId));
    const res = await authorizedServerFetch(`/api/cms/wp/articles?${params.toString()}`);
    const data = (await res.json().catch(() => ({}))) as {
      articles?: CmsArticle[];
      total?: number;
      totalPages?: number;
      page?: number;
      publicOnly?: boolean;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || `Failed to load CMS articles (HTTP ${res.status}).`);
    }
    return data;
  }, []);

  const fetchWpMediaPage = useCallback(async (pageNum: number, search = '', authorId?: number) => {
    const params = new URLSearchParams({
      page: String(pageNum),
      per_page: '100',
    });
    if (search.trim()) params.set('search', search.trim());
    if (authorId && authorId > 0) params.set('author', String(authorId));
    const res = await authorizedServerFetch(`/api/cms/wp/media?${params.toString()}`);
    if (!res.ok) return null;
    return (await res.json()) as {
      media?: CmsMediaItem[];
      total?: number;
      totalPages?: number;
      page?: number;
    };
  }, []);

  const loadCmsWorkspace = useCallback(async () => {
    const firebaseUser = auth.currentUser;
    const hasWpToken = Boolean(getWpAppBearerToken());
    if (!firebaseUser && !hasWpToken && !userProfile) return;
    setLoadingCms(true);
    setCmsError(null);
    try {
      const nowIso = new Date().toISOString();
      const roleRec: CmsRoleAssignment = firebaseUser
        ? await ensureCmsRoleAssignment(firebaseUser)
        : {
            uid: userProfile?.uid || 'wp_user',
            email: userProfile?.email || '',
            displayName: userProfile?.displayName || 'Shiva Blog User',
            role: ((userProfile?.wpRole as CmsRole) || 'subscriber'),
            assignedBy: 'wordpress',
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      const [localDrafts, cachedTags] = await Promise.all([
        getAllLocalCmsDrafts(),
        getCachedWpTags(),
      ]);
      const localList = localDrafts.map((d) => d.article);
      setLocalCache(localList);
      setPendingOfflineCount(localDrafts.filter((d) => d.pendingSync).length);
      if (cachedTags.length > 0) setTags(cachedTags);

      if (!isOffline) {
        // Resolve live WordPress & Content Writer Manager role FIRST so the app always matches WordPress
        let resolvedWp: WpConnectorStatus = { connected: false, xmlRpcDisabled: true };
        let suspendedError: string | null = null;

        const handleSuspended = (msg?: string) => {
          const clean =
            msg || 'This account is suspended under Content Writer Manager rules.';
          setWpStatus({ connected: false, xmlRpcDisabled: true, cwmUserStatus: 'suspended' });
          setActor(null);
          setArticles([]);
          setMediaItems([]);
          setCmsError(clean);
          onAccountSuspendedRef.current?.(clean);
        };

        const sessionRes = await authorizedServerFetch('/api/auth/wp/session').catch(() => null);
        if (sessionRes) {
          const sessionJson = (await sessionRes.json().catch(() => ({}))) as {
            connected?: boolean;
            error?: string;
            cwmUserStatus?: string;
            wpSession?: WpConnectorStatus;
          };
          if (
            sessionRes.status === 403 ||
            sessionJson.cwmUserStatus === 'suspended' ||
            sessionJson.wpSession?.cwmUserStatus === 'suspended'
          ) {
            handleSuspended(sessionJson.error);
            return;
          }
          if (sessionRes.ok && sessionJson.connected && sessionJson.wpSession) {
            resolvedWp = sessionJson.wpSession;
          }
        }
        if (!resolvedWp.connected) {
          const meRes = await authorizedServerFetch('/api/cms/wp/me').catch(() => null);
          if (meRes) {
            const meJson = (await meRes.json().catch(() => ({}))) as WpConnectorStatus & {
              error?: string;
            };
            if (meRes.status === 403 || meJson.cwmUserStatus === 'suspended') {
              handleSuspended(meJson.error);
              return;
            }
            if (meRes.ok) {
              resolvedWp = meJson;
            }
          }
        }
        if (!resolvedWp.connected && firebaseUser) {
          const idToken = await firebaseUser.getIdToken().catch(() => '');
          if (idToken) {
            const syncRes = await authorizedServerFetch('/api/auth/wp/google', {
              method: 'POST',
              body: JSON.stringify({ idToken }),
            }).catch(() => null);
            if (syncRes) {
              const syncJson = (await syncRes.json().catch(() => ({}))) as WpConnectorStatus & {
                error?: string;
              };
              if (
                syncRes.status === 403 ||
                syncJson.cwmUserStatus === 'suspended' ||
                String(syncJson.error || '').toLowerCase().includes('suspend')
              ) {
                suspendedError = syncJson.error || null;
                handleSuspended(suspendedError || undefined);
                return;
              }
              if (syncRes.ok) {
                resolvedWp = syncJson;
              }
            }
          }
        }
        setWpStatus(resolvedWp);
        onWpSessionSyncedRef.current?.(resolvedWp);

        // Strictly derive CMS role from live WordPress + Content Writer Manager status; default to 'subscriber' if disconnected
        const effectiveRole: CmsRole =
          resolvedWp.connected && resolvedWp.wpRole ? resolvedWp.wpRole : 'subscriber';
        const effectiveActor: CmsRoleAssignment = {
          ...roleRec,
          role: effectiveRole,
          displayName:
            resolvedWp.connected && resolvedWp.wpDisplayName
              ? resolvedWp.wpDisplayName
              : roleRec.displayName,
        };
        setActor(effectiveActor);

        const isApproved = isApprovedCmsUserRole(
          effectiveRole,
          resolvedWp.capabilities,
          resolvedWp.cwmWriterStatus,
          resolvedWp.cwmUserStatus
        );

        if (isApproved) {
          const pendingIds = new Set(localDrafts.filter((d) => d.pendingSync).map((d) => d.id));
          let wpArticlesError: string | null = null;

          const [cloudArticles, cloudMedia, cloudNotifs, wpFirstPage, wpMediaFirstPage] = await Promise.all([
            fetchCmsArticles(effectiveRole, effectiveActor.uid).catch(() => []),
            fetchCmsMedia(effectiveRole, effectiveActor.uid).catch(() => []),
            fetchCmsNotifications(effectiveRole, effectiveActor.uid).catch(() => []),
            fetchWpPage(1).catch((err) => {
              wpArticlesError = err instanceof Error ? err.message : 'Unable to load articles.';
              return null;
            }),
            resolvedWp.connected
              ? fetchWpMediaPage(1).catch(() => null)
              : Promise.resolve(null),
          ]);

          if (wpArticlesError) {
            setCmsError(wpArticlesError);
          }

          const wpMediaList = Array.isArray(wpMediaFirstPage?.media) ? wpMediaFirstPage.media : [];
          const mergedMediaMap = new Map<string, CmsMediaItem>();
          for (const item of [...wpMediaList, ...cloudMedia]) {
            const dedupeKey = item.wpMediaId ? `wp_${item.wpMediaId}` : item.id;
            if (!mergedMediaMap.has(dedupeKey)) {
              mergedMediaMap.set(dedupeKey, item);
            }
          }

          const wpArticles = wpFirstPage?.articles || [];
          const mergedAllArticles = mergeArticleLists(wpArticles, cloudArticles, localList, pendingIds);
          setCloudCache(cloudArticles);
          setWpPostsCache(wpArticles);
          setWpTotalPosts(Number(wpFirstPage?.total || wpArticles.length));
          setWpTotalPages(Number(wpFirstPage?.totalPages || 1));
          setWpLoadedPages(wpFirstPage ? 1 : 0);
          setWpPublicOnly(Boolean(wpFirstPage?.publicOnly ?? false));

          setWpMediaTotal(Number(wpMediaFirstPage?.total || wpMediaList.length));
          setWpMediaTotalPages(Number(wpMediaFirstPage?.totalPages || 1));
          setWpMediaLoadedPages(wpMediaFirstPage ? 1 : 0);

          setArticles(mergedAllArticles);
          setMediaItems(Array.from(mergedMediaMap.values()));

          // Check stale drafts (>24h untouched) and merge WordPress + Firebase notifications
          const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
          const staleDrafts = mergedAllArticles.filter(
            (a) =>
              a.status === 'draft' &&
              isOwnCmsArticle(a, effectiveActor, resolvedWp.wpUserId) &&
              new Date(a.updatedAt).getTime() < cutoffMs
          );
          if (resolvedWp.connected) {
            await scanWpDraftReminders().catch(() => 0);
          } else if (firebaseUser && staleDrafts.length > 0) {
            for (const draft of staleDrafts.slice(0, 3)) {
              const lsKey = `shiva_cms_draft_rem_${draft.id}`;
              const lastSent = Number(window.localStorage.getItem(lsKey) || 0);
              if (Date.now() - lastSent > 24 * 60 * 60 * 1000) {
                await createCmsNotification({
                  recipientUid: effectiveActor.uid,
                  targetRole: 'author',
                  type: 'draft_reminder',
                  articleId: draft.id,
                  articleTitle: draft.title || 'Untitled Draft',
                  message: `Draft "${(draft.title || 'Untitled').slice(0, 70)}" has not been updated in over 24 hours.`,
                }).catch(() => {});
                window.localStorage.setItem(lsKey, String(Date.now()));
              }
            }
          }

          const wpNotifs = resolvedWp.connected ? await fetchWpCmsNotifications().catch(() => []) : [];
          const notifMap = new Map<string, CmsNotification>();
          for (const n of [...wpNotifs, ...cloudNotifs]) {
            if (!n.id) continue;
            if (!notifMap.has(n.id)) {
              notifMap.set(n.id, n);
            }
          }
          setNotifications(
            Array.from(notifMap.values()).sort(
              (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            )
          );

          fetch('/api/wp/tags')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (Array.isArray(d?.tags)) {
                setTags(d.tags);
                cacheWpTags(d.tags);
              }
            })
            .catch(() => {});
        } else {
          setCloudCache([]);
          setWpPostsCache([]);
          setWpTotalPosts(0);
          setWpTotalPages(1);
          setWpLoadedPages(0);
          setWpMediaTotal(0);
          setWpMediaTotalPages(1);
          setWpMediaLoadedPages(0);
          setArticles([]);
          setMediaItems([]);
          setNotifications([]);
        }
      } else {
        const offlineRole: CmsRole =
          (userProfile?.authSource === 'account' || userProfile?.authSource === 'wordpress') && userProfile.wpRole
            ? (userProfile.wpRole as CmsRole)
            : 'subscriber';
        setActor({ ...roleRec, role: offlineRole });
        setArticles(isApprovedCmsUserRole(offlineRole, undefined, undefined, userProfile?.cwmUserStatus) ? localList : []);
      }
    } catch (err) {
      setCmsError(err instanceof Error ? err.message : 'Unable to initialize CMS workspace.');
    } finally {
      setLoadingCms(false);
    }
  }, [isOffline, fetchWpPage, fetchWpMediaPage, userProfile]);

  useEffect(() => {
    if (userProfile) {
      loadCmsWorkspace();
    } else {
      setActor(null);
      setWpStatus({ connected: false, xmlRpcDisabled: true });
    }
  }, [userProfile, loadCmsWorkspace]);

  const caps = wpStatus.capabilities;
  const effectiveRole: CmsRole = actor?.role || 'subscriber';
  const isSuspended = wpStatus.cwmUserStatus === 'suspended';
  const isApprovedCmsUser = isApprovedCmsUserRole(
    effectiveRole,
    caps,
    wpStatus.cwmWriterStatus,
    wpStatus.cwmUserStatus
  );
  const canAuthor =
    isApprovedCmsUser &&
    canAuthorRole(effectiveRole, caps, wpStatus.cwmUserStatus, wpStatus.cwmWriterStatus);
  const isReviewer = isApprovedCmsUser && isReviewerRole(effectiveRole, caps);
  const isCwmManager = isApprovedCmsUser && isCwmManagerRole(effectiveRole, caps);
  const showWriterApply = canApplyWriterRole(
    effectiveRole,
    caps,
    wpStatus.cwmWriterStatus,
    wpStatus.cwmUserStatus
  );

  const combinedMediaItems = useMemo(
    () => buildCombinedAuthorMedia(mediaItems, articles, actor?.uid, wpStatus.wpUserId),
    [mediaItems, articles, actor?.uid, wpStatus.wpUserId]
  );

  // Guard against staying on a tab the user's live WordPress role doesn't permit
  useEffect(() => {
    if (!actor) return;
    if (
      (activeTab === 'editor' && !canAuthor) ||
      (activeTab === 'articles' && !canAuthor) ||
      (activeTab === 'review' && !canAuthor) ||
      (activeTab === 'media' && !canAuthor) ||
      (activeTab === 'cwm_users' && !isCwmManager) ||
      (activeTab === 'writer_apply' && !showWriterApply && !wpStatus.cwmWriterStatus)
    ) {
      setActiveTab('dashboard');
    }
  }, [actor, activeTab, canAuthor, isCwmManager, showWriterApply, wpStatus.cwmWriterStatus]);

  async function handleLoadNextWpPage() {
    if (isOffline || loadingMoreWp || wpLoadedPages >= wpTotalPages) return;
    setLoadingMoreWp(true);
    try {
      const nextPage = wpLoadedPages + 1;
      const data = await fetchWpPage(nextPage);
      if (data?.articles) {
        const nextWp = [...wpPostsCache, ...data.articles];
        setWpPostsCache(nextWp);
        setWpLoadedPages(nextPage);
        setWpTotalPosts(Number(data.total || nextWp.length));
        setWpTotalPages(Number(data.totalPages || wpTotalPages));
        setArticles(mergeArticleLists(nextWp, cloudCache, localCache));
      }
    } finally {
      setLoadingMoreWp(false);
    }
  }

  async function handleLoadAllWpPosts() {
    if (isOffline || loadingMoreWp || wpLoadedPages >= wpTotalPages) return;
    setLoadingMoreWp(true);
    try {
      let accumulated = [...wpPostsCache];
      let current = wpLoadedPages;
      while (current < wpTotalPages) {
        const batchNums: number[] = [];
        for (let i = 0; i < 3 && current + 1 <= wpTotalPages; i++) {
          current += 1;
          batchNums.push(current);
        }
        const results = await Promise.all(batchNums.map((p) => fetchWpPage(p).catch(() => null)));
        for (const r of results) {
          if (r?.articles) accumulated = [...accumulated, ...r.articles];
        }
        setWpPostsCache(accumulated);
        setWpLoadedPages(current);
        setArticles(mergeArticleLists(accumulated, cloudCache, localCache));
      }
    } finally {
      setLoadingMoreWp(false);
    }
  }

  async function handleSearchWpServer(searchTerm: string) {
    if (isOffline || !searchTerm.trim()) return;
    setLoadingMoreWp(true);
    try {
      const data = await fetchWpPage(1, searchTerm);
      if (data?.articles) {
        const seen = new Set(wpPostsCache.map((p) => p.id));
        const nextWp = [...wpPostsCache, ...data.articles.filter((a) => !seen.has(a.id))];
        setWpPostsCache(nextWp);
        setArticles(mergeArticleLists(nextWp, cloudCache, localCache));
      }
    } finally {
      setLoadingMoreWp(false);
    }
  }

  async function handleLoadNextWpMediaPage() {
    if (isOffline || loadingMoreMedia || wpMediaLoadedPages >= wpMediaTotalPages) return;
    setLoadingMoreMedia(true);
    try {
      const nextPage = wpMediaLoadedPages + 1;
      const data = await fetchWpMediaPage(nextPage);
      if (data?.media) {
        setMediaItems((prev) => {
          const map = new Map<string, CmsMediaItem>();
          for (const item of [...prev, ...(data.media || [])]) {
            const key = item.wpMediaId ? `wp_${item.wpMediaId}` : item.id;
            if (!map.has(key)) map.set(key, item);
          }
          return Array.from(map.values());
        });
        setWpMediaLoadedPages(nextPage);
        setWpMediaTotal(Number(data.total || wpMediaTotal));
        setWpMediaTotalPages(Number(data.totalPages || wpMediaTotalPages));
      }
    } finally {
      setLoadingMoreMedia(false);
    }
  }

  async function handleLoadAuthorFromWp(wpAuthorId: number) {
    if (isOffline || !wpStatus.connected || wpAuthorId <= 0) return;
    const [artData, mediaData] = await Promise.all([
      fetchWpPage(1, '', wpAuthorId).catch(() => null),
      fetchWpMediaPage(1, '', wpAuthorId).catch(() => null),
    ]);
    if (artData?.articles && artData.articles.length > 0) {
      const seen = new Set(wpPostsCache.map((p) => p.id));
      const nextWp = [...wpPostsCache, ...artData.articles.filter((a) => !seen.has(a.id))];
      setWpPostsCache(nextWp);
      setArticles(mergeArticleLists(nextWp, cloudCache, localCache));
    }
    if (mediaData?.media && mediaData.media.length > 0) {
      setMediaItems((prev) => {
        const map = new Map<string, CmsMediaItem>();
        for (const item of [...prev, ...(mediaData.media || [])]) {
          const key = item.wpMediaId ? `wp_${item.wpMediaId}` : item.id;
          if (!map.has(key)) map.set(key, item);
        }
        return Array.from(map.values());
      });
    }
  }

  function handleInspectAuthor(
    authorKey: string,
    tab: 'articles' | 'media',
    wpAuthorId?: number
  ) {
    setSelectedAuthorKey(authorKey);
    setActiveTab(tab);
    if (wpAuthorId && wpAuthorId > 0) {
      handleLoadAuthorFromWp(wpAuthorId).catch(() => {});
    }
  }

  const syncPendingOfflineDrafts = useCallback(async () => {
    if (isOffline || !actor || !canAuthor) return;
    const pending = await getPendingSyncCmsDrafts();
    if (pending.length === 0) return;
    setSyncingOffline(true);
    try {
      for (const draftRec of pending) {
        const res = await saveCloudCmsArticle(
          draftRec.article,
          actor,
          draftRec.baseRevision > 0 ? draftRec.baseRevision : undefined,
          false
        );
        if (res.saved) {
          await deleteLocalCmsDraft(draftRec.id);
        }
      }
      await loadCmsWorkspace();
    } catch {
      // keep remaining pending drafts in IndexedDB
    } finally {
      setSyncingOffline(false);
    }
  }, [actor, canAuthor, isOffline, loadCmsWorkspace]);

  useEffect(() => {
    if (!isOffline && actor && canAuthor && pendingOfflineCount > 0) {
      syncPendingOfflineDrafts();
    }
  }, [isOffline, actor, canAuthor, pendingOfflineCount, syncPendingOfflineDrafts]);

  if (!userProfile || isSuspended) {
    return (
      <section className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="max-w-xl mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-[#d1881f] flex items-center justify-center">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            {isSuspended ? 'Account Suspended' : 'Shiva Blog CMS Studio'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isSuspended
              ? cmsError ||
                'This account is suspended under Content Writer Manager rules.'
              : 'Sign in with your account to check your role, apply as a Content Writer, write Nepali & English articles, manage SEO metadata, or control Content Writer Manager users.'}
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-sm font-bold inline-flex items-center gap-2"
          >
            <LogIn className="w-4 h-4" />
            <span>{isSuspended ? 'Switch Account' : 'Sign In to Open CMS'}</span>
          </button>
        </div>
      </section>
    );
  }

  if (!actor) {
    return (
      <section className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Profile Hub</span>
        </button>

        {cmsError ? (
          <div className="max-w-xl mx-auto rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">{cmsError}</p>
            <button
              type="button"
              onClick={loadCmsWorkspace}
              className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Status Check</span>
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-[#d1881f]" />
            <span>Checking your account role &amp; writer approval status...</span>
          </div>
        )}
      </section>
    );
  }

  // Strictly block Subscribers and unapproved users from Shiva Blog Content Management System
  // and open the Apply to Become a Content Writer form immediately instead.
  if (!isApprovedCmsUser) {
    return (
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[36px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Profile Hub</span>
            </button>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              Apply to Become a Content Writer
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active Role:{' '}
              <strong className="text-orange-700 dark:text-[#d1881f]">
                {formatCmsRoleLabel(effectiveRole, wpStatus.wpRoleLabel)}
              </strong>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>
                Shiva Blog Content Management System opens automatically once your writer application is approved.
              </span>
            </p>
          </div>

          <button
            type="button"
            disabled={loadingCms}
            onClick={loadCmsWorkspace}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingCms ? 'animate-spin' : ''}`} />
            <span>Refresh Approval Status</span>
          </button>
        </div>

        {cmsError && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
            {cmsError}
          </div>
        )}

        <WriterApplyPanel
          actor={actor}
          wpStatus={wpStatus}
          isOffline={isOffline}
          onOpenSyncTab={onOpenAuth}
          onApplicationSubmitted={() => loadCmsWorkspace()}
        />
      </section>
    );
  }

  const unreadCmsNotifs = notifications.filter((n) => !n.read).length;
  const pendingReviewCount = articles.filter((a) => a.status === 'pending').length;

  const navTabs: Array<{ id: CmsTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  ];

  if (canAuthor) {
    navTabs.push(
      { id: 'editor', label: editingArticle ? 'Edit Article' : 'Write Article', icon: PenSquare },
      {
        id: 'articles',
        label: wpTotalPosts > articles.length ? `Articles (${articles.length}/${wpTotalPosts})` : `Articles (${articles.length})`,
        icon: FileText,
      },
      {
        id: 'review',
        label: isReviewer ? `Review (${pendingReviewCount})` : 'Submissions',
        icon: CheckSquare,
      }
    );
  }

  if (canAuthor) {
    navTabs.push({ id: 'media', label: `Media (${combinedMediaItems.length})`, icon: ImageIcon });
  }

  if (showWriterApply) {
    navTabs.push({ id: 'writer_apply', label: 'writer-apply', icon: PenTool });
  }

  if (isCwmManager) {
    navTabs.push({ id: 'cwm_users', label: 'CWM Users', icon: Users });
  }

  navTabs.push({
    id: 'sync',
    label: unreadCmsNotifs > 0 ? `Sync & Alerts (${unreadCmsNotifs})` : 'Sync & Alerts',
    icon: ShieldCheck,
  });

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[36px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Profile Hub</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
            Shiva Blog Content Management System
          </h1>
          {actor && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active Role:{' '}
              <strong className="text-orange-700 dark:text-[#d1881f]">
                {formatCmsRoleLabel(effectiveRole, wpStatus.wpRoleLabel)}
              </strong>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>
                {wpStatus.connected
                  ? `Synced (${wpStatus.wpDisplayName})`
                  : 'Not Connected'}
              </span>
              {isSuspended && (
                <>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <strong className="text-red-600 dark:text-red-400 uppercase">Suspended</strong>
                </>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAuthor && pendingOfflineCount > 0 && !isOffline && (
            <button
              type="button"
              disabled={syncingOffline}
              onClick={syncPendingOfflineDrafts}
              className="min-h-[40px] px-4 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
              <span>Sync {pendingOfflineCount} Offline Draft(s)</span>
            </button>
          )}
          <button
            type="button"
            disabled={loadingCms}
            onClick={loadCmsWorkspace}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingCms ? 'animate-spin' : ''}`} />
            <span>Refresh Role & CMS</span>
          </button>
        </div>
      </div>

      {/* CMS Tab Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {navTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                if (t.id === 'editor' && activeTab !== 'editor') {
                  setEditingArticle(null);
                }
                setActiveTab(t.id);
              }}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#d1881f] text-slate-950 font-bold shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold hover:border-[#d1881f]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {cmsError && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
          <span>{cmsError}</span>
          <button
            type="button"
            disabled={loadingCms}
            onClick={loadCmsWorkspace}
            className="min-h-[32px] px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loadingCms && !actor ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#d1881f]" />
          <span>Syncing live role &amp; editorial permissions...</span>
        </div>
      ) : actor ? (
        <>
          {activeTab === 'dashboard' && (
            <CmsDashboard
              actor={actor}
              wpStatus={wpStatus}
              articles={articles}
              mediaItems={combinedMediaItems}
              pendingOfflineCount={pendingOfflineCount}
              onCreateNew={() => {
                setEditingArticle(null);
                setActiveTab('editor');
              }}
              onEditArticle={(art) => {
                if (!isReviewer && !isOwnCmsArticle(art, actor, wpStatus.wpUserId)) return;
                setEditingArticle(art);
                setActiveTab('editor');
              }}
              onOpenTab={(tab) => setActiveTab(tab)}
              onInspectAuthor={handleInspectAuthor}
            />
          )}

          {activeTab === 'editor' && canAuthor && (
            <CmsArticleEditor
              actor={actor}
              initialArticle={editingArticle}
              categories={categories}
              tags={tags}
              mediaItems={combinedMediaItems}
              wpStatus={wpStatus}
              isOffline={isOffline}
              onCancel={() => setActiveTab('dashboard')}
              onArticleSaved={(saved, previousId) => {
                setArticles((prev) => {
                  const filtered = prev.filter(
                    (a) =>
                      a.id !== saved.id &&
                      (!previousId || a.id !== previousId) &&
                      !(saved.wpPostId && a.wpPostId === saved.wpPostId)
                  );
                  return [saved, ...filtered];
                });
                setWpPostsCache((prev) => {
                  const filtered = prev.filter(
                    (a) =>
                      a.id !== saved.id &&
                      (!previousId || a.id !== previousId) &&
                      !(saved.wpPostId && a.wpPostId === saved.wpPostId)
                  );
                  return [saved, ...filtered];
                });
                if (previousId) {
                  setLocalCache((prev) => prev.filter((a) => a.id !== previousId && a.id !== saved.id));
                }
                setEditingArticle(saved);
              }}
              onMediaAdded={(item) => setMediaItems((prev) => [item, ...prev])}
              onMediaUpdated={(item) =>
                setMediaItems((prev) => prev.map((m) => (m.id === item.id ? item : m)))
              }
              onMediaDeleted={(id) => setMediaItems((prev) => prev.filter((m) => m.id !== id))}
            />
          )}

          {activeTab === 'articles' && canAuthor && (
            <CmsArticlesManager
              actor={actor}
              wpStatus={wpStatus}
              articles={articles}
              mediaItems={combinedMediaItems}
              categories={categories}
              selectedAuthorKey={selectedAuthorKey}
              onSelectAuthorKey={setSelectedAuthorKey}
              onViewAuthorMedia={(authorKey, wpAuthorId) =>
                handleInspectAuthor(authorKey, 'media', wpAuthorId)
              }
              onLoadAuthorFromWp={handleLoadAuthorFromWp}
              wpTotalPosts={wpTotalPosts}
              wpLoadedPages={wpLoadedPages}
              wpTotalPages={wpTotalPages}
              wpPublicOnly={wpPublicOnly}
              loadingMoreWp={loadingMoreWp}
              onLoadNextWpPage={handleLoadNextWpPage}
              onLoadAllWpPosts={handleLoadAllWpPosts}
              onSearchWpServer={handleSearchWpServer}
              onOpenSyncTab={() => setActiveTab('sync')}
              onCreateNew={() => {
                setEditingArticle(null);
                setActiveTab('editor');
              }}
              onEditArticle={(art) => {
                if (!isReviewer && !isOwnCmsArticle(art, actor, wpStatus.wpUserId)) return;
                setEditingArticle(art);
                setActiveTab('editor');
              }}
              onArticleUpdated={(updated) =>
                setArticles((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
              }
              onArticleDeleted={(id) => setArticles((prev) => prev.filter((a) => a.id !== id))}
            />
          )}

          {activeTab === 'review' && canAuthor && (
            <CmsReviewQueue
              actor={actor}
              wpStatus={wpStatus}
              articles={articles}
              onEditArticle={(art) => {
                if (!isReviewer && !isOwnCmsArticle(art, actor, wpStatus.wpUserId)) return;
                setEditingArticle(art);
                setActiveTab('editor');
              }}
              onArticleUpdated={(updated) =>
                setArticles((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
              }
            />
          )}

          {activeTab === 'media' && canAuthor && (
            <CmsMediaLibrary
              actor={actor}
              wpStatus={wpStatus}
              mediaItems={combinedMediaItems}
              isOffline={isOffline}
              selectedAuthorKey={selectedAuthorKey}
              onSelectAuthorKey={setSelectedAuthorKey}
              onViewAuthorArticles={(authorKey, wpAuthorId) =>
                handleInspectAuthor(authorKey, 'articles', wpAuthorId)
              }
              onLoadAuthorFromWp={handleLoadAuthorFromWp}
              wpMediaTotal={wpMediaTotal}
              wpMediaLoadedPages={wpMediaLoadedPages}
              wpMediaTotalPages={wpMediaTotalPages}
              loadingMoreMedia={loadingMoreMedia}
              onLoadNextWpMediaPage={handleLoadNextWpMediaPage}
              onMediaAdded={(item) => setMediaItems((prev) => [item, ...prev])}
              onMediaUpdated={(item) =>
                setMediaItems((prev) => prev.map((m) => (m.id === item.id ? item : m)))
              }
              onMediaDeleted={(id) => setMediaItems((prev) => prev.filter((m) => m.id !== id))}
            />
          )}

          {activeTab === 'writer_apply' && (
            <WriterApplyPanel
              actor={actor}
              wpStatus={wpStatus}
              isOffline={isOffline}
              onOpenSyncTab={() => setActiveTab('sync')}
              onApplicationSubmitted={() => loadCmsWorkspace()}
            />
          )}

          {activeTab === 'cwm_users' && isCwmManager && (
            <CwmUsersPanel
              actor={actor}
              wpStatus={wpStatus}
              isOffline={isOffline}
              articles={articles}
              mediaItems={combinedMediaItems}
              onOpenSyncTab={() => setActiveTab('sync')}
              onEditArticle={(art) => {
                if (!isReviewer && !isOwnCmsArticle(art, actor, wpStatus.wpUserId)) return;
                setEditingArticle(art);
                setActiveTab('editor');
              }}
              onOpenAuthorTab={handleInspectAuthor}
            />
          )}

          {activeTab === 'sync' && (
            <CmsAuditAndSync
              actor={actor}
              wpStatus={wpStatus}
              notifications={notifications}
              isOffline={isOffline}
              onWpStatusChange={(nextStatus) => {
                setWpStatus(nextStatus);
                loadCmsWorkspace();
              }}
              onNotificationRead={(id) =>
                setNotifications((prev) =>
                  prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                )
              }
              onCheckDraftReminders={async () => {
                if (isOffline) return;
                await scanWpDraftReminders().catch(() => 0);
                const [wpN, fbN] = await Promise.all([
                  wpStatus.connected ? fetchWpCmsNotifications().catch(() => []) : Promise.resolve([]),
                  fetchCmsNotifications(effectiveRole, actor.uid).catch(() => []),
                ]);
                const map = new Map<string, CmsNotification>();
                for (const n of [...wpN, ...fbN]) {
                  if (n.id && !map.has(n.id)) map.set(n.id, n);
                }
                setNotifications(
                  Array.from(map.values()).sort(
                    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                  )
                );
              }}
            />
          )}
        </>
      ) : null}
    </section>
  );
}
