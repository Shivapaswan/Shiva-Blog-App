import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowUpRight,
  Bell,
  Bookmark,
  Briefcase,
  GraduationCap,
  HardDriveDownload,
  Home,
  LayoutGrid,
  RefreshCw,
  Search,
  User,
  WifiOff,
} from 'lucide-react';
import {
  auth,
  authorizedServerFetch,
  ensureUserProfile,
  fetchCloudBookmarks,
  getClientDeviceHeaders,
  getWpAppBearerToken,
  removeCloudBookmark,
  saveCloudBookmark,
  setWpAppBearerToken,
  signInWithGoogleAccount,
  signOutAccount,
  testFirestoreConnection,
  updateCloudPreferences,
  updateFirebaseAuthUserProfile,
} from './lib/firebase';
import { rankRelatedByInterests, recordArticleInterest } from './lib/readingInterests';
import {
  buildNotificationHistory,
  cacheFeedArticles,
  clearCachedFeed,
  clearPendingSyncQueue,
  enqueuePendingSync,
  getAutoRefreshEnabled,
  getCachedFeedArticles,
  getLocalBookmarks,
  getPendingSyncQueue,
  getReadNotificationIds,
  getSavedNotificationPrefs,
  getSavedTheme,
  markAllNotificationsReadLocally,
  markNotificationReadLocally,
  persistAutoRefreshEnabled,
  persistNotificationPrefs,
  persistTheme,
  removeBookmarkLocally,
  saveBookmarkLocally,
} from './lib/offlineDb';
import type {
  BlogArticle,
  CachedArticleRecord,
  NotificationPreferences,
  ThemeMode,
  TwoFactorChallenge,
  UserProfileData,
  WpCategory,
} from './types/blog';
import { ArticleCard, ArticleSkeletonCard, formatNepaliFriendlyDate } from './components/ArticleCard';
import { ArticleReader } from './components/ArticleReader';
import { AuthScreen } from './components/AuthScreen';
import { CategoriesSection } from './components/CategoriesSection';
import { ImageWithFallback } from './components/ImageWithFallback';
import { JobDetailScreen } from './components/JobDetailScreen';
import { JobsSection } from './components/JobsSection';
import { NotificationsScreen } from './components/NotificationsScreen';
import { OfflineArticlesScreen } from './components/OfflineArticlesScreen';
import { ProfileSection, type ProfileSubScreen } from './components/ProfileSection';
import { ResultsSection } from './components/ResultsSection';
import { SavedSection } from './components/SavedSection';
import { SearchSection } from './components/SearchSection';
import { SettingsScreen } from './components/SettingsScreen';
import { SplashOnboarding } from './components/SplashOnboarding';
import { CmsPortal } from './components/cms/CmsPortal';

type BottomTab = 'home' | 'categories' | 'search' | 'bookmarks' | 'profile';
type OverlayRoute =
  | null
  | { type: 'cms' }
  | { type: 'notifications' }
  | { type: 'offline' }
  | { type: 'settings' }
  | { type: 'auth' }
  | { type: 'see_results' }
  | { type: 'neb_results' }
  | { type: 'jobs' };

const HOME_CATEGORY_CHIPS: Array<{ id: number | null; label: string }> = [
  { id: null, label: 'All News' },
  { id: 8, label: 'Lok Sewa' },
  { id: 4, label: 'Bank Jobs' },
  { id: 12, label: 'Nepal Govt Jobs' },
  { id: 505, label: 'NEB' },
  { id: 564, label: 'SEE' },
  { id: 513, label: 'Education News' },
  { id: 7, label: 'Exam Notices' },
  { id: 331, label: 'Career Guidance' },
];

export default function App() {
  const [introStage, setIntroStage] = useState<'none' | 'splash' | 'onboarding'>(() =>
    localStorage.getItem('shiva_blog_onboarded') === 'true' ? 'none' : 'splash'
  );

  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [subScreen, setSubScreen] = useState<OverlayRoute>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);

  const [articles, setArticles] = useState<BlogArticle[]>([]);
  const [popularArticles, setPopularArticles] = useState<BlogArticle[]>([]);
  const [categories, setCategories] = useState<WpCategory[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);
  const [cachedFeed, setCachedFeed] = useState<CachedArticleRecord[]>([]);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [readingArticle, setReadingArticle] = useState<BlogArticle | null>(null);
  const [viewingJob, setViewingJob] = useState<BlogArticle | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Bookmarks & Offline Library
  const [bookmarks, setBookmarks] = useState<CachedArticleRecord[]>([]);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingCloud, setSyncingCloud] = useState(false);

  // Theme, Auto-refresh & Notification Preferences
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [autoRefresh, setAutoRefresh] = useState<boolean>(() => getAutoRefreshEnabled());
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(() =>
    getSavedNotificationPrefs()
  );
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() =>
    getReadNotificationIds()
  );

  // Auth & Profile
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<TwoFactorChallenge | null>(null);

  const returnAfterAuthRef = useRef<{
    tab: BottomTab;
    subScreen: OverlayRoute;
    readingArticle: BlogArticle | null;
    viewingJob: BlogArticle | null;
  } | null>(null);

  // Pull-to-refresh touch tracking
  const pullStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);

  // Record user reading interests when viewing articles or job notices
  useEffect(() => {
    const activeItem = readingArticle || viewingJob;
    if (activeItem) {
      recordArticleInterest(activeItem, 1);
    }
  }, [readingArticle, viewingJob]);

  // Apply Dark / Light / System Theme
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const shouldDark = theme === 'dark' || (theme === 'system' && media.matches);
      root.classList.toggle('dark', shouldDark);
    };

    applyTheme();
    persistTheme(theme);

    if (theme === 'system') {
      media.addEventListener('change', applyTheme);
      return () => media.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [theme]);

  // Monitor Online/Offline Status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load local IndexedDB bookmarks & cached feed on mount
  useEffect(() => {
    getLocalBookmarks().then(setBookmarks);
    getCachedFeedArticles().then(setCachedFeed);
    setPendingSyncCount(getPendingSyncQueue().length);
    testFirestoreConnection();
  }, []);

  const syncBookmarksWithCloud = useCallback(async (uid: string) => {
    const activeUser = auth.currentUser;
    if (!navigator.onLine || !activeUser || activeUser.isAnonymous || activeUser.uid !== uid) {
      return;
    }
    setSyncingCloud(true);
    try {
      const queue = getPendingSyncQueue();
      for (const op of queue) {
        if (op.action === 'save' && op.article) {
          await saveCloudBookmark(uid, op.article);
        } else if (op.action === 'remove') {
          await removeCloudBookmark(uid, op.postId);
        }
      }
      if (queue.length > 0) {
        clearPendingSyncQueue();
        setPendingSyncCount(0);
      }

      const cloudItems = await fetchCloudBookmarks(uid);
      const localItems = await getLocalBookmarks();
      const localIds = new Set(localItems.map((l) => l.id));
      const cloudIds = new Set(cloudItems.map((c) => c.postId));

      for (const local of localItems) {
        if (!cloudIds.has(local.id)) {
          await saveCloudBookmark(uid, local);
        }
      }

      for (const c of cloudItems) {
        if (!localIds.has(c.postId)) {
          const stub: BlogArticle = {
            id: c.postId,
            date: c.publishedDate,
            modified: c.publishedDate,
            slug: c.slug,
            link: c.link,
            title: c.title,
            excerpt: c.excerpt,
            contentHtml: '',
            plainText: c.excerpt,
            featuredImage: c.featuredImage,
            authorName: 'Shiva Paswan',
            readingTimeMinutes: 3,
            categories: [{ id: 0, name: c.categoryName, slug: 'saved' }],
            isFeatured: false,
            isTrending: false,
          };
          await saveBookmarkLocally(stub);
        }
      }

      const updatedLocal = await getLocalBookmarks();
      setBookmarks(updatedLocal);
    } catch (err) {
      console.error('Bookmark sync error:', err);
    } finally {
      setSyncingCloud(false);
    }
  }, []);

  // Firebase Auth & WordPress Session listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser && !firebaseUser.isAnonymous) {
        try {
          const profile = await ensureUserProfile(firebaseUser, {
            themePreference: getSavedTheme(),
            prefs: getSavedNotificationPrefs(),
          });

          let enrichedProfile: UserProfileData = {
            ...profile,
            authSource: 'google',
          };

          if (navigator.onLine) {
            const sessionRes = await authorizedServerFetch('/api/auth/wp/session').catch(() => null);
            const sessionJson = sessionRes
              ? ((await sessionRes.json().catch(() => null)) as {
                  connected?: boolean;
                  error?: string;
                  cwmUserStatus?: string;
                  userProfile?: Partial<UserProfileData>;
                } | null)
              : null;

            if (
              sessionRes?.status === 403 ||
              sessionJson?.cwmUserStatus === 'suspended' ||
              sessionJson?.userProfile?.cwmUserStatus === 'suspended'
            ) {
              const suspendMsg =
                sessionJson?.error ||
                'This account is suspended under Content Writer Manager rules.';
              setWpAppBearerToken(null);
              setUserProfile(null);
              setAuthError(suspendMsg);
              await signOutAccount().catch(() => signOut(auth).catch(() => {}));
              setAuthReady(true);
              return;
            }

            if (sessionRes?.ok && sessionJson?.connected && sessionJson.userProfile) {
              const wpPhoto = sessionJson.userProfile.photoURL;
              if (wpPhoto && wpPhoto !== profile.photoURL) {
                updateCloudPreferences(firebaseUser.uid, { photoURL: wpPhoto }).catch(() => {});
              }
              enrichedProfile = {
                ...enrichedProfile,
                ...sessionJson.userProfile,
                uid: profile.uid,
                photoURL: wpPhoto || enrichedProfile.photoURL,
                themePreference: profile.themePreference,
                notifyNewPosts: profile.notifyNewPosts,
                notifyVacancies: profile.notifyVacancies,
                notifyResults: profile.notifyResults,
                notifyExamRoutines: profile.notifyExamRoutines,
                authSource: 'google',
              };
            } else {
              const idToken = await firebaseUser.getIdToken().catch(() => '');
              if (idToken) {
                const wpGoogleRes = await authorizedServerFetch('/api/auth/wp/google', {
                  method: 'POST',
                  body: JSON.stringify({ idToken }),
                }).catch(() => null);
                const wpGoogleJson = wpGoogleRes
                  ? ((await wpGoogleRes.json().catch(() => null)) as {
                      error?: string;
                      created?: boolean;
                      cwmUserStatus?: string;
                      userProfile?: Partial<UserProfileData>;
                    } | null)
                  : null;

                if (
                  wpGoogleRes?.status === 403 ||
                  wpGoogleJson?.cwmUserStatus === 'suspended' ||
                  wpGoogleJson?.userProfile?.cwmUserStatus === 'suspended' ||
                  String(wpGoogleJson?.error || '').toLowerCase().includes('suspend')
                ) {
                  const suspendMsg =
                    wpGoogleJson?.error ||
                    'This account is suspended under Content Writer Manager rules.';
                  setWpAppBearerToken(null);
                  setUserProfile(null);
                  setAuthError(suspendMsg);
                  await signOutAccount().catch(() => signOut(auth).catch(() => {}));
                  setAuthReady(true);
                  return;
                }

                if (wpGoogleRes?.ok && wpGoogleJson?.userProfile) {
                  const wpPhoto = wpGoogleJson.userProfile.photoURL;
                  if (wpPhoto && wpPhoto !== profile.photoURL) {
                    updateCloudPreferences(firebaseUser.uid, { photoURL: wpPhoto }).catch(() => {});
                  }
                  enrichedProfile = {
                    ...enrichedProfile,
                    ...wpGoogleJson.userProfile,
                    uid: profile.uid,
                    photoURL: wpPhoto || enrichedProfile.photoURL,
                    wpCreated: Boolean(wpGoogleJson.created),
                    themePreference: profile.themePreference,
                    notifyNewPosts: profile.notifyNewPosts,
                    notifyVacancies: profile.notifyVacancies,
                    notifyResults: profile.notifyResults,
                    notifyExamRoutines: profile.notifyExamRoutines,
                    authSource: 'google',
                  };
                }
              }
            }
          }

          setUserProfile((prev) => ({
            ...enrichedProfile,
            wpCreated: enrichedProfile.wpCreated ?? prev?.wpCreated,
          }));
          setTheme(profile.themePreference);
          const mergedPrefs: NotificationPreferences = {
            notifyNewPosts: profile.notifyNewPosts,
            notifyVacancies: profile.notifyVacancies,
            notifyResults: profile.notifyResults,
            notifyExamRoutines: profile.notifyExamRoutines,
          };
          setNotifPrefs(mergedPrefs);
          persistNotificationPrefs(mergedPrefs);
          await syncBookmarksWithCloud(firebaseUser.uid);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to load profile');
        }
      } else if (!getWpAppBearerToken()) {
        setUserProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [syncBookmarksWithCloud]);

  // Automatic sync when connection returns
  useEffect(() => {
    const activeUser = auth.currentUser;
    if (!isOffline && authReady && userProfile && activeUser && !activeUser.isAnonymous) {
      syncBookmarksWithCloud(activeUser.uid);
    }
  }, [isOffline, authReady, userProfile, syncBookmarksWithCloud]);

  const loadCategories = useCallback(async (refresh = false) => {
    if (!navigator.onLine) return;
    setLoadingCategories(true);
    try {
      const res = await fetch(`/api/wp/categories${refresh ? '?refresh=1' : ''}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.categories) setCategories(data.categories);
      }
    } catch {
      // ignore
    } finally {
      setLoadingCategories(false);
    }
  }, []);

  useEffect(() => {
    if (isOffline) return;
    loadCategories();
    fetch('/api/wp/posts?category=473&per_page=6')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.articles) setPopularArticles(data.articles);
      })
      .catch(() => {
        // ignore
      });
  }, [isOffline, loadCategories]);

  const loadFeed = useCallback(
    async (targetPage: number, catId: number | null, isRefresh = false) => {
      if (targetPage === 1) {
        if (isRefresh) setRefreshing(true);
        else setLoadingFeed(true);
      } else {
        setLoadingMore(true);
      }
      setFeedError(null);

      if (!navigator.onLine) {
        const local = await getCachedFeedArticles();
        const filtered = catId
          ? local.filter((a) => a.categories.some((c) => c.id === catId))
          : local;
        setArticles(filtered);
        setCachedFeed(local);
        setTotalPages(1);
        setLoadingFeed(false);
        setRefreshing(false);
        setLoadingMore(false);
        return;
      }

      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          per_page: '12',
        });
        if (catId) params.set('category', String(catId));
        if (isRefresh) params.set('refresh', '1');

        const res = await fetch(`/api/wp/posts?${params.toString()}`);
        if (!res.ok) {
          throw new Error(`Unable to connect to shivapaswan.com.np (HTTP ${res.status})`);
        }
        const data = await res.json();
        const incoming: BlogArticle[] = data.articles || [];

        if (targetPage === 1) {
          setArticles(incoming);
        } else {
          setArticles((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...incoming.filter((p) => !seen.has(p.id))];
          });
        }
        setTotalPages(data.totalPages || 1);
        setPage(targetPage);

        await cacheFeedArticles(incoming);
        const updatedCache = await getCachedFeedArticles();
        setCachedFeed(updatedCache);
      } catch (err) {
        const local = await getCachedFeedArticles();
        if (local.length > 0 && targetPage === 1) {
          const filtered = catId
            ? local.filter((a) => a.categories.some((c) => c.id === catId))
            : local;
          setArticles(filtered);
        } else {
          setFeedError(err instanceof Error ? err.message : 'Failed to load feed');
        }
      } finally {
        setLoadingFeed(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    loadFeed(1, selectedCategoryId);
  }, [selectedCategoryId, loadFeed]);

  // Automatic background refresh every 5 minutes when enabled
  useEffect(() => {
    if (!autoRefresh || isOffline) return undefined;
    const interval = setInterval(() => {
      if (activeTab === 'home' && !subScreen && !readingArticle && !viewingJob) {
        loadFeed(1, selectedCategoryId, true);
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [autoRefresh, isOffline, activeTab, subScreen, readingArticle, viewingJob, selectedCategoryId, loadFeed]);

  const bookmarkedIds = useMemo(
    () => new Set(bookmarks.map((b) => b.id)),
    [bookmarks]
  );

  const cachedImageMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const b of bookmarks) {
      if (b.cachedImageDataUrl) map.set(b.id, b.cachedImageDataUrl);
    }
    return map;
  }, [bookmarks]);

  const notifications = useMemo(
    () =>
      buildNotificationHistory(
        cachedFeed.length > 0 ? cachedFeed : articles,
        notifPrefs,
        readNotifIds
      ),
    [cachedFeed, articles, notifPrefs, readNotifIds]
  );

  async function handleToggleBookmark(article: BlogArticle) {
    const exists = bookmarkedIds.has(article.id);
    const activeFirebaseUid =
      auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null;
    if (exists) {
      await removeBookmarkLocally(article.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== article.id));
      if (userProfile && activeFirebaseUid) {
        if (navigator.onLine) {
          await removeCloudBookmark(activeFirebaseUid, article.id);
        } else {
          enqueuePendingSync({ action: 'remove', postId: article.id });
          setPendingSyncCount(getPendingSyncQueue().length);
        }
      }
    } else {
      recordArticleInterest(article, 3);
      const savedRecord = await saveBookmarkLocally(article);
      setBookmarks((prev) => [savedRecord, ...prev.filter((b) => b.id !== article.id)]);
      if (userProfile && activeFirebaseUid) {
        if (navigator.onLine) {
          await saveCloudBookmark(activeFirebaseUid, article);
        } else {
          enqueuePendingSync({ action: 'save', postId: article.id, article });
          setPendingSyncCount(getPendingSyncQueue().length);
        }
      }
    }
  }

  async function handleChangeTheme(mode: ThemeMode) {
    setTheme(mode);
    persistTheme(mode);
    const activeUser = auth.currentUser;
    if (userProfile && activeUser && !activeUser.isAnonymous && navigator.onLine) {
      await updateCloudPreferences(activeUser.uid, { themePreference: mode });
    }
  }

  async function handleUpdateNotifPrefs(nextPrefs: NotificationPreferences) {
    setNotifPrefs(nextPrefs);
    persistNotificationPrefs(nextPrefs);
    const activeUser = auth.currentUser;
    if (userProfile && navigator.onLine) {
      if (activeUser && !activeUser.isAnonymous) {
        await updateCloudPreferences(activeUser.uid, nextPrefs);
      }
      authorizedServerFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify(nextPrefs),
      }).catch(() => {});
    }
  }

  function buildWpBackedUserProfile(
    wpProfile: Partial<UserProfileData>,
    authSource: 'account' | 'google',
    created = false
  ): UserProfileData {
    return {
      uid: wpProfile.uid || `wp:${wpProfile.wpUserId || 'user'}`,
      displayName: wpProfile.displayName || wpProfile.wpUsername || 'Shiva Blog User',
      firstName: wpProfile.firstName,
      lastName: wpProfile.lastName,
      bio: wpProfile.bio,
      email: wpProfile.email || '',
      photoURL: wpProfile.photoURL,
      wpUserId: wpProfile.wpUserId,
      wpUsername: wpProfile.wpUsername,
      wpRole: wpProfile.wpRole || 'subscriber',
      wpRoleLabel: wpProfile.wpRoleLabel || 'Subscriber',
      currentSid: wpProfile.currentSid,
      activeDevicesCount: wpProfile.activeDevicesCount,
      twoFactorEnabled: wpProfile.twoFactorEnabled,
      twoFactorMethod: wpProfile.twoFactorMethod,
      hasLocalPassword: wpProfile.hasLocalPassword,
      wpCreated: created,
      authSource,
      themePreference: theme,
      ...notifPrefs,
    };
  }

  function openAuthFromContext() {
    returnAfterAuthRef.current = {
      tab: activeTab,
      subScreen: subScreen?.type === 'auth' ? null : subScreen,
      readingArticle,
      viewingJob,
    };
    setViewingJob(null);
    setReadingArticle(null);
    setSubScreen({ type: 'auth' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function completeAuthReturn() {
    const ctx = returnAfterAuthRef.current;
    returnAfterAuthRef.current = null;
    setTwoFactorChallenge(null);
    if (ctx) {
      setActiveTab(ctx.tab);
      setSubScreen(ctx.subScreen);
      setReadingArticle(ctx.readingArticle);
      setViewingJob(ctx.viewingJob);
    } else {
      setSubScreen(null);
    }
  }

  async function handleSignIn() {
    setAuthError(null);
    setTwoFactorChallenge(null);
    setAuthLoading(true);
    try {
      setWpAppBearerToken(null);
      const user = await signInWithGoogleAccount();
      const idToken = await user.getIdToken();
      const wpRes = await authorizedServerFetch('/api/auth/wp/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      const wpJson = (await wpRes.json().catch(() => ({}))) as {
        error?: string;
        created?: boolean;
        cwmUserStatus?: string;
        userProfile?: Partial<UserProfileData>;
      };
      if (
        !wpRes.ok ||
        wpJson.cwmUserStatus === 'suspended' ||
        wpJson.userProfile?.cwmUserStatus === 'suspended'
      ) {
        const errMsg =
          wpJson.error ||
          (wpRes.status === 403
            ? 'This account is suspended under Content Writer Manager rules.'
            : `Google sign-in failed (HTTP ${wpRes.status})`);
        setWpAppBearerToken(null);
        setUserProfile(null);
        await signOutAccount().catch(() => {});
        throw new Error(errMsg);
      }
      if (wpJson.userProfile) {
        const wpPhoto = wpJson.userProfile.photoURL || user.photoURL || undefined;
        if (wpPhoto) {
          updateCloudPreferences(user.uid, { photoURL: wpPhoto }).catch(() => {});
        }
        setUserProfile((prev) => ({
          ...buildWpBackedUserProfile(wpJson.userProfile!, 'google', Boolean(wpJson.created)),
          uid: user.uid,
          photoURL: wpPhoto || prev?.photoURL,
        }));
      }
      completeAuthReturn();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleEmailLogin(email: string, password: string) {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/wp/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientDeviceHeaders(),
        },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        twoFactorRequired?: boolean;
        challengeToken?: string;
        email?: string;
        emailMasked?: string;
        method?: string;
        message?: string;
        appToken?: string;
        userProfile?: Partial<UserProfileData>;
      };
      if (res.ok && data.twoFactorRequired && data.challengeToken) {
        const method = data.method === 'email' ? 'email' : 'totp';
        setTwoFactorChallenge({
          challengeToken: data.challengeToken,
          email: data.email || email,
          emailMasked: data.emailMasked,
          method,
          message:
            data.message ||
            (method === 'email'
              ? 'Enter the 6-digit verification code sent to your email.'
              : 'Enter the 6-digit verification code from your authenticator app.'),
        });
        return;
      }
      if (!res.ok || !data.appToken || !data.userProfile) {
        throw new Error(data.error || 'Invalid email address or password.');
      }
      if (data.userProfile.cwmUserStatus === 'suspended') {
        setWpAppBearerToken(null);
        setUserProfile(null);
        throw new Error('This account is suspended under Content Writer Manager rules.');
      }
      setWpAppBearerToken(data.appToken);
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
      setUserProfile(buildWpBackedUserProfile(data.userProfile, 'account', false));
      completeAuthReturn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to log in with your email and password.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleVerifyTwoFactorLogin(code: string) {
    if (!twoFactorChallenge) return;
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/wp/2fa/verify-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientDeviceHeaders(),
        },
        body: JSON.stringify({
          challengeToken: twoFactorChallenge.challengeToken,
          code,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        appToken?: string;
        userProfile?: Partial<UserProfileData>;
      };
      if (!res.ok || !data.appToken || !data.userProfile) {
        throw new Error(data.error || 'Invalid or expired two-factor verification code.');
      }
      setWpAppBearerToken(data.appToken);
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
      setUserProfile(buildWpBackedUserProfile(data.userProfile, 'account', false));
      completeAuthReturn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify two-factor code.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleResendTwoFactorCode(): Promise<string> {
    if (!twoFactorChallenge) {
      throw new Error('Two-factor session expired. Please sign in again.');
    }
    setAuthError(null);
    const res = await fetch('/api/auth/wp/2fa/send-login-code', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getClientDeviceHeaders(),
      },
      body: JSON.stringify({ challengeToken: twoFactorChallenge.challengeToken }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      const msg = data.error || 'Unable to resend verification email.';
      setAuthError(msg);
      throw new Error(msg);
    }
    return data.message || 'A new 6-digit verification code has been sent to your email.';
  }

  async function handleEmailRegister(email: string, username: string, password: string) {
    setAuthError(null);
    setTwoFactorChallenge(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/wp/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientDeviceHeaders(),
        },
        body: JSON.stringify({ username, displayName: username, email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        appToken?: string;
        userProfile?: Partial<UserProfileData>;
      };
      if (!res.ok || !data.appToken || !data.userProfile) {
        throw new Error(data.error || 'Unable to register account.');
      }
      setWpAppBearerToken(data.appToken);
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
      setUserProfile(buildWpBackedUserProfile(data.userProfile, 'account', true));
      completeAuthReturn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create account.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handlePasswordReset(email: string): Promise<string> {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/wp/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to send password reset email.');
      }
      return (
        data.message ||
        'Password reset email requested. Check your inbox and spam folder.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send reset email';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleUpdateProfile(updates: {
    displayName: string;
    firstName: string;
    lastName: string;
    bio: string;
  }) {
    const res = await authorizedServerFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      userProfile?: Partial<UserProfileData>;
    };
    if (!res.ok) {
      throw new Error(data.error || `Unable to update profile (HTTP ${res.status}).`);
    }

    const nextDisplayName = data.userProfile?.displayName || updates.displayName;
    setUserProfile((prev) =>
      prev
        ? {
            ...prev,
            ...(data.userProfile || {}),
            uid: prev.uid,
            displayName: nextDisplayName,
            firstName: data.userProfile?.firstName ?? updates.firstName,
            lastName: data.userProfile?.lastName ?? updates.lastName,
            bio: data.userProfile?.bio ?? updates.bio,
            photoURL: data.userProfile?.photoURL || prev.photoURL,
          }
        : prev
    );

    if (auth.currentUser && navigator.onLine) {
      await updateFirebaseAuthUserProfile({ displayName: nextDisplayName });
      await updateCloudPreferences(auth.currentUser.uid, {
        displayName: nextDisplayName,
      }).catch(() => {});
    }
  }

  async function handleUploadAvatar(file: File) {
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.readAsDataURL(file);
    });
    if (!dataBase64) {
      throw new Error('Selected image could not be processed.');
    }

    const res = await authorizedServerFetch('/api/profile/avatar', {
      method: 'POST',
      body: JSON.stringify({ dataBase64, filename: file.name }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      photoURL?: string;
      userProfile?: Partial<UserProfileData>;
    };
    if (!res.ok || !data.photoURL) {
      throw new Error(data.error || `Failed to upload profile photo (HTTP ${res.status}).`);
    }

    const uploadedUrl = data.photoURL;
    setUserProfile((prev) =>
      prev
        ? {
            ...prev,
            ...(data.userProfile || {}),
            uid: prev.uid,
            photoURL: uploadedUrl,
          }
        : prev
    );

    if (auth.currentUser && navigator.onLine) {
      if (uploadedUrl.startsWith('https://')) {
        await updateFirebaseAuthUserProfile({ photoURL: uploadedUrl });
      }
      await updateCloudPreferences(auth.currentUser.uid, {
        photoURL: uploadedUrl,
      }).catch(() => {});
    }
  }

  async function handleSignOut() {
    await authorizedServerFetch('/api/cms/wp/disconnect', { method: 'POST' }).catch(() => {});
    await signOutAccount();
    setUserProfile(null);
  }

  async function handleSignOutAllDevices() {
    await authorizedServerFetch('/api/auth/sessions/revoke', {
      method: 'POST',
      body: JSON.stringify({ all: true }),
    }).catch(() => {});
    await signOutAccount();
    setUserProfile(null);
  }

  function handleOpenArticleById(postId: number) {
    const found =
      articles.find((a) => a.id === postId) ||
      cachedFeed.find((a) => a.id === postId) ||
      bookmarks.find((b) => b.id === postId);
    if (found) {
      if (found.vacancy) setViewingJob(found);
      else setReadingArticle(found);
      return;
    }
    fetch(`/api/wp/posts/${postId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.article) {
          if (data.article.vacancy) setViewingJob(data.article);
          else setReadingArticle(data.article);
        }
      })
      .catch(() => {});
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (window.scrollY <= 4 && activeTab === 'home' && !subScreen && !readingArticle && !viewingJob) {
      pullStartY.current = e.touches[0].clientY;
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (pullStartY.current === null) return;
    const delta = e.touches[0].clientY - pullStartY.current;
    if (delta > 0 && delta < 110) {
      setPullDistance(delta);
    }
  }

  function handleTouchEnd() {
    if (pullDistance > 68 && !refreshing) {
      loadFeed(1, selectedCategoryId, true);
    }
    pullStartY.current = null;
    setPullDistance(0);
  }

  function switchTab(tab: BottomTab) {
    setActiveTab(tab);
    setSubScreen(null);
    setViewingJob(null);
    setReadingArticle(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openSubScreen(screen: ProfileSubScreen) {
    if (screen === 'auth') {
      openAuthFromContext();
      return;
    }
    setSubScreen({ type: screen });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Screen 1 & 2: Splash Screen & Onboarding Screens
  if (introStage === 'splash') {
    return (
      <SplashOnboarding
        mode="splash"
        onFinishSplash={() => setIntroStage('onboarding')}
        onCompleteOnboarding={() => {
          localStorage.setItem('shiva_blog_onboarded', 'true');
          setIntroStage('none');
        }}
      />
    );
  }

  if (introStage === 'onboarding') {
    return (
      <SplashOnboarding
        mode="onboarding"
        onFinishSplash={() => setIntroStage('onboarding')}
        onCompleteOnboarding={() => {
          localStorage.setItem('shiva_blog_onboarded', 'true');
          setIntroStage('none');
        }}
      />
    );
  }

  const buildRelatedPool = (target: BlogArticle): BlogArticle[] => {
    const combinedPool = [...articles, ...popularArticles, ...cachedFeed];
    return rankRelatedByInterests(target, combinedPool);
  };

  // Screen 12: Dedicated Job Details Screen
  if (viewingJob) {
    return (
      <JobDetailScreen
        job={viewingJob}
        relatedArticles={buildRelatedPool(viewingJob)}
        isBookmarked={bookmarkedIds.has(viewingJob.id)}
        bookmarkedIds={bookmarkedIds}
        cachedImageUrl={cachedImageMap.get(viewingJob.id)}
        userProfile={userProfile}
        isOffline={isOffline}
        onOpenAuth={openAuthFromContext}
        onClose={() => setViewingJob(null)}
        onOpenArticle={(target) => {
          if (target.vacancy) {
            setViewingJob(target);
          } else {
            setViewingJob(null);
            setReadingArticle(target);
          }
        }}
        onToggleBookmark={handleToggleBookmark}
      />
    );
  }

  // Screen 5: Dedicated Article Details Screen
  if (readingArticle) {
    return (
      <ArticleReader
        article={readingArticle}
        relatedArticles={buildRelatedPool(readingArticle)}
        isBookmarked={bookmarkedIds.has(readingArticle.id)}
        cachedImageUrl={cachedImageMap.get(readingArticle.id)}
        bookmarkedIds={bookmarkedIds}
        userProfile={userProfile}
        isOffline={isOffline}
        onOpenAuth={openAuthFromContext}
        onClose={() => setReadingArticle(null)}
        onOpenArticle={(target) => {
          if (target.vacancy) {
            setReadingArticle(null);
            setViewingJob(target);
          } else {
            setReadingArticle(target);
          }
        }}
        onToggleBookmark={handleToggleBookmark}
      />
    );
  }

  const featuredPost = articles[0];
  const gridPosts = articles.slice(1);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top Bar Contract: 3 zones separated by gap-8 (Brand | 5 Nav Links | 1 Primary CTA) */}
      <header className="sticky top-0 z-40 h-14 sm:h-16 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => switchTab('home')}
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 rounded-lg"
          >
            <img
              src="/assets/aistudio/Shiva_Blog_Official_Logo_896483b4.png"
              alt="Shiva Blog logo"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-contain bg-white"
            />
            <span>Shiva Blog</span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300"
          >
            {[
              { id: 'home' as const, label: 'Home' },
              { id: 'categories' as const, label: 'Categories' },
              { id: 'search' as const, label: 'Search' },
              { id: 'bookmarks' as const, label: 'Bookmarks' },
              { id: 'profile' as const, label: 'Profile' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id && !subScreen
                    ? 'border-[#d1881f] text-orange-700 dark:text-[#d1881f]'
                    : 'border-transparent hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openSubScreen('notifications')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Bell className="w-4 h-4" />
              <span>{unreadNotifCount > 0 ? `Alerts (${unreadNotifCount})` : 'Alerts'}</span>
            </button>
          </div>
        </div>
      </header>

      {pullDistance > 16 && (
        <div
          className="flex items-center justify-center text-xs font-semibold text-orange-700 dark:text-orange-400 py-2"
          style={{ transform: `translateY(${Math.min(18, pullDistance * 0.25)}px)` }}
        >
          {pullDistance > 68 ? 'Release to refresh feed' : 'Pull down to refresh'}
        </div>
      )}

      {isOffline && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>You are offline. Viewing cached articles and saved bookmarks.</span>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {/* Sub-screens for dedicated routes */}
        {subScreen?.type === 'cms' && (
          <CmsPortal
            userProfile={userProfile}
            categories={categories}
            isOffline={isOffline}
            onBack={() => setSubScreen(null)}
            onOpenAuth={() => openSubScreen('auth')}
            onAccountSuspended={async (suspendMsg) => {
              await handleSignOut();
              setAuthError(suspendMsg);
              openSubScreen('auth');
            }}
            onWpSessionSynced={(wp) => {
              if (!wp.connected || wp.cwmUserStatus === 'suspended') return;
              setUserProfile((prev) => {
                if (!prev) return prev;
                const nextRole = wp.wpRole || prev.wpRole;
                const nextLabel = wp.wpRoleLabel || prev.wpRoleLabel;
                const nextUserId = wp.wpUserId || prev.wpUserId;
                const nextUsername = wp.wpUsername || prev.wpUsername;
                if (
                  prev.wpRole === nextRole &&
                  prev.wpRoleLabel === nextLabel &&
                  prev.wpUserId === nextUserId &&
                  prev.wpUsername === nextUsername
                ) {
                  return prev;
                }
                return {
                  ...prev,
                  wpRole: nextRole,
                  wpRoleLabel: nextLabel,
                  wpUserId: nextUserId,
                  wpUsername: nextUsername,
                };
              });
            }}
          />
        )}

        {subScreen?.type === 'notifications' && (
          <NotificationsScreen
            isSignedIn={Boolean(userProfile)}
            notifPrefs={notifPrefs}
            notifications={notifications}
            onBack={() => setSubScreen(null)}
            onUpdateNotifPrefs={handleUpdateNotifPrefs}
            onMarkNotificationRead={(id) => {
              markNotificationReadLocally(id);
              setReadNotifIds(getReadNotificationIds());
            }}
            onMarkAllNotificationsRead={() => {
              markAllNotificationsReadLocally(notifications.map((n) => n.id));
              setReadNotifIds(getReadNotificationIds());
            }}
            onOpenArticleById={handleOpenArticleById}
          />
        )}

        {subScreen?.type === 'offline' && (
          <OfflineArticlesScreen
            cachedFeed={cachedFeed}
            bookmarks={bookmarks}
            isOffline={isOffline}
            onBack={() => setSubScreen(null)}
            onOpenArticle={setReadingArticle}
            onToggleBookmark={handleToggleBookmark}
            onClearFeedCache={async () => {
              await clearCachedFeed();
              setCachedFeed([]);
            }}
          />
        )}

        {subScreen?.type === 'settings' && (
          <SettingsScreen
            theme={theme}
            autoRefresh={autoRefresh}
            onBack={() => setSubScreen(null)}
            onChangeTheme={handleChangeTheme}
            onToggleAutoRefresh={(enabled) => {
              setAutoRefresh(enabled);
              persistAutoRefreshEnabled(enabled);
            }}
            onClearCache={async () => {
              await clearCachedFeed();
              setCachedFeed([]);
            }}
            onReplayOnboarding={() => {
              setSubScreen(null);
              setIntroStage('splash');
            }}
          />
        )}

        {subScreen?.type === 'auth' && (
          <AuthScreen
            userProfile={userProfile}
            authLoading={authLoading}
            authError={authError}
            twoFactorChallenge={twoFactorChallenge}
            onClearError={() => setAuthError(null)}
            onBack={() => completeAuthReturn()}
            onSignIn={handleSignIn}
            onEmailLogin={handleEmailLogin}
            onVerifyTwoFactorLogin={handleVerifyTwoFactorLogin}
            onResendTwoFactorCode={handleResendTwoFactorCode}
            onCancelTwoFactor={() => {
              setTwoFactorChallenge(null);
              setAuthError(null);
            }}
            onEmailRegister={handleEmailRegister}
            onPasswordReset={handlePasswordReset}
            onUpdateProfile={handleUpdateProfile}
            onUploadAvatar={handleUploadAvatar}
            onProfilePatch={(partial) => {
              setUserProfile((prev) =>
                prev ? { ...prev, ...partial, uid: auth.currentUser?.uid || prev.uid } : prev
              );
            }}
            onOpenCms={() => {
              returnAfterAuthRef.current = null;
              openSubScreen('cms');
            }}
            onSignOut={handleSignOut}
            onSignOutAllDevices={handleSignOutAllDevices}
            onContinueAsGuest={() => completeAuthReturn()}
          />
        )}

        {subScreen?.type === 'see_results' && (
          <ResultsSection
            initialBoard="SEE"
            onBack={() => setSubScreen(null)}
            onOpenArticle={setReadingArticle}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={handleToggleBookmark}
            isOffline={isOffline}
            cachedArticles={cachedFeed}
          />
        )}

        {subScreen?.type === 'neb_results' && (
          <ResultsSection
            initialBoard="NEB"
            onBack={() => setSubScreen(null)}
            onOpenArticle={setReadingArticle}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={handleToggleBookmark}
            isOffline={isOffline}
            cachedArticles={cachedFeed}
          />
        )}

        {subScreen?.type === 'jobs' && (
          <JobsSection
            onBack={() => setSubScreen(null)}
            onOpenJobDetail={(a) => (a.vacancy ? setViewingJob(a) : setReadingArticle(a))}
            isOffline={isOffline}
            cachedArticles={cachedFeed}
          />
        )}

        {/* Primary Bottom-Nav Screens */}
        {!subScreen && activeTab === 'home' && (
          <div className="space-y-8">
            {/* Quick Access Portals (SEE, NEB, Lok Sewa, Offline) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  id: 'jobs' as const,
                  label: 'Lok Sewa Vacancies',
                  sub: 'Govt & Bank Jobs',
                  icon: Briefcase,
                },
                {
                  id: 'see_results' as const,
                  label: 'SEE Results',
                  sub: 'Class 10 Portal',
                  icon: GraduationCap,
                },
                {
                  id: 'neb_results' as const,
                  label: 'NEB Results',
                  sub: 'Class 11 & 12',
                  icon: GraduationCap,
                },
                {
                  id: 'offline' as const,
                  label: 'Offline Articles',
                  sub: `${new Set([...cachedFeed.map((c) => c.id), ...bookmarks.map((b) => b.id)]).size} cached locally`,
                  icon: HardDriveDownload,
                },
              ].map((quick) => {
                const Icon = quick.icon;
                return (
                  <button
                    key={quick.id}
                    type="button"
                    onClick={() => openSubScreen(quick.id)}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 text-left hover:border-orange-400 dark:hover:border-orange-700 transition-colors flex items-center gap-3"
                  >
                    <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {quick.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {quick.sub}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Category Filter Strip + Refresh */}
            <div className="flex items-center justify-between gap-4">
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1"
                role="tablist"
                aria-label="Article categories"
              >
                {HOME_CATEGORY_CHIPS.map((cat) => {
                  const active = selectedCategoryId === cat.id;
                  return (
                    <button
                      key={cat.label}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#d1881f] text-slate-950 font-bold shadow-sm'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold hover:border-[#d1881f]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => loadFeed(1, selectedCategoryId, true)}
                disabled={refreshing || isOffline}
                className="hidden sm:inline-flex min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-400 items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {loadingFeed ? (
              <div className="space-y-6">
                <div className="h-72 sm:h-96 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <ArticleSkeletonCard key={i} />
                  ))}
                </div>
              </div>
            ) : feedError ? (
              <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
                <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Unable to load latest notices
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{feedError}</p>
                <button
                  type="button"
                  onClick={() => loadFeed(1, selectedCategoryId, true)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-sm font-bold"
                >
                  Retry Connection
                </button>
              </div>
            ) : articles.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
                <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                  No articles available in this category
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Select “All News” or check your internet connection to fetch new posts.
                </p>
              </div>
            ) : (
              <>
                {featuredPost && (
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
                    <div className="lg:col-span-7 relative aspect-[16/10] lg:aspect-auto lg:min-h-[360px] bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          featuredPost.vacancy
                            ? setViewingJob(featuredPost)
                            : setReadingArticle(featuredPost)
                        }
                        className="w-full h-full block"
                        aria-label={`Read featured article: ${featuredPost.title}`}
                      >
                        <ImageWithFallback
                          src={featuredPost.featuredImage}
                          cachedSrc={cachedImageMap.get(featuredPost.id)}
                          alt={featuredPost.title}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    </div>

                    <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-6">
                      <div className="space-y-3">
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <span className="text-orange-700 dark:text-orange-400 font-bold">
                            Featured · {featuredPost.categories[0]?.name || 'Education'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <time dateTime={featuredPost.date} className="font-mono-num">
                            {formatNepaliFriendlyDate(featuredPost.date)}
                          </time>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            featuredPost.vacancy
                              ? setViewingJob(featuredPost)
                              : setReadingArticle(featuredPost)
                          }
                          className="text-left block w-full"
                        >
                          <h1
                            className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 leading-tight hover:text-orange-700 dark:hover:text-orange-400 transition-colors"
                            style={{ textWrap: 'balance' }}
                          >
                            {featuredPost.title}
                          </h1>
                        </button>

                        {featuredPost.excerpt && (
                          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                            {featuredPost.excerpt}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            featuredPost.vacancy
                              ? setViewingJob(featuredPost)
                              : setReadingArticle(featuredPost)
                          }
                          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>{featuredPost.vacancy ? 'View Job Details' : 'Read Full Notice'}</span>
                          <ArrowUpRight className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleBookmark(featuredPost)}
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-400 whitespace-nowrap shrink-0"
                        >
                          {bookmarkedIds.has(featuredPost.id) ? 'Saved' : 'Save Offline'}
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {selectedCategoryId === null && popularArticles.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                        Popular & Trending Notices
                      </h2>
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId(473)}
                        className="text-xs font-semibold text-orange-700 dark:text-orange-400 hover:underline whitespace-nowrap shrink-0"
                      >
                        View Trending
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {popularArticles.slice(0, 3).map((pop) => (
                        <button
                          key={pop.id}
                          type="button"
                          onClick={() => setReadingArticle(pop)}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-orange-400 dark:hover:border-orange-700 transition-colors space-y-1.5"
                        >
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="text-orange-700 dark:text-orange-400 font-semibold">
                              {pop.categories[0]?.name || 'Trending'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">
                              {formatNepaliFriendlyDate(pop.date)}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-2">
                            {pop.title}
                          </p>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                      Latest News & Updates
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                      {articles.length} articles loaded
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {gridPosts.map((article, idx) => (
                      <ArticleCard
                        key={article.id}
                        article={article}
                        isBookmarked={bookmarkedIds.has(article.id)}
                        cachedImageUrl={cachedImageMap.get(article.id)}
                        onOpen={(a) => (a.vacancy ? setViewingJob(a) : setReadingArticle(a))}
                        onToggleBookmark={handleToggleBookmark}
                        index={idx}
                      />
                    ))}
                  </div>

                  {page < totalPages && !isOffline && (
                    <div className="pt-4 flex justify-center">
                      <button
                        type="button"
                        onClick={() => loadFeed(page + 1, selectedCategoryId)}
                        disabled={loadingMore}
                        className="min-h-[44px] px-6 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-orange-500 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors disabled:opacity-50"
                      >
                        {loadingMore ? 'Loading more...' : 'Load More Articles'}
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {!subScreen && activeTab === 'categories' && (
          <CategoriesSection
            categories={categories}
            onSelectCategory={(cat) => {
              setSelectedCategoryId(cat.id);
              setActiveTab('home');
            }}
          />
        )}

        {!subScreen && activeTab === 'search' && (
          <SearchSection
            categories={categories}
            cachedArticles={cachedFeed}
            bookmarkedIds={bookmarkedIds}
            isOffline={isOffline}
            onOpenArticle={(a) => (a.vacancy ? setViewingJob(a) : setReadingArticle(a))}
            onToggleBookmark={handleToggleBookmark}
            onSelectCategory={(cat) => {
              setSelectedCategoryId(cat.id);
              setActiveTab('home');
            }}
          />
        )}

        {!subScreen && activeTab === 'bookmarks' && (
          <SavedSection
            bookmarks={bookmarks}
            isSignedIn={Boolean(userProfile)}
            isOffline={isOffline}
            syncing={syncingCloud}
            pendingCount={pendingSyncCount}
            onOpenArticle={(a) => (a.vacancy ? setViewingJob(a) : setReadingArticle(a))}
            onRemoveBookmark={handleToggleBookmark}
            onSyncNow={() => {
              const activeUser = auth.currentUser;
              if (userProfile && activeUser && !activeUser.isAnonymous) {
                syncBookmarksWithCloud(activeUser.uid);
              }
            }}
          />
        )}

        {!subScreen && activeTab === 'profile' && (
          <ProfileSection
            userProfile={userProfile}
            bookmarksCount={bookmarks.length}
            offlineCount={new Set([...cachedFeed.map((c) => c.id), ...bookmarks.map((b) => b.id)]).size}
            unreadNotifCount={unreadNotifCount}
            onNavigateSubScreen={openSubScreen}
          />
        )}
      </main>

      <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-6">
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>Shiva Blog · Official Content Portal (shivapaswan.com.np)</span>
          <a
            href="https://www.shivapaswan.com.np"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-orange-700 dark:hover:text-orange-400 font-semibold"
          >
            Visit Official Website
          </a>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar: Home | Categories | Search | Bookmarks | Profile */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-16">
          {[
            { id: 'home' as const, label: 'Home', icon: Home },
            { id: 'categories' as const, label: 'Categories', icon: LayoutGrid },
            { id: 'search' as const, label: 'Search', icon: Search },
            { id: 'bookmarks' as const, label: 'Bookmarks', icon: Bookmark },
            { id: 'profile' as const, label: 'Profile', icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id && !subScreen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'text-orange-700 dark:text-[#d1881f]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 w-8 h-0.5 rounded-full bg-[#d1881f]"
                  />
                )}
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-[72px]">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
