import type {
  BlogArticle,
  CachedArticleRecord,
  NotificationItem,
  NotificationPreferences,
  ThemeMode,
} from '../types/blog';

const DB_NAME = 'shiva_blog_offline_db';
const DB_VERSION = 1;
const FEED_STORE = 'feed_cache';
const BOOKMARK_STORE = 'bookmarks';

const LS_THEME_KEY = 'shiva_blog_theme';
const LS_NOTIF_PREFS_KEY = 'shiva_blog_notif_prefs';
const LS_NOTIF_READ_KEY = 'shiva_blog_notif_read_ids';
const LS_PENDING_SYNC_KEY = 'shiva_blog_pending_sync';

export interface PendingBookmarkOp {
  action: 'save' | 'remove';
  postId: number;
  article?: BlogArticle;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FEED_STORE)) {
        db.createObjectStore(FEED_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BOOKMARK_STORE)) {
        db.createObjectStore(BOOKMARK_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function idbPutAll(storeName: string, items: CachedArticleRecord[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful fallback if private browsing blocks IDB
  }
}

async function idbGetAll(storeName: string): Promise<CachedArticleRecord[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<CachedArticleRecord[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as CachedArticleRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  } catch {
    return [];
  }
}

async function idbDelete(storeName: string, id: number): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function cacheFeedArticles(articles: BlogArticle[]): Promise<void> {
  const now = new Date().toISOString();
  const records: CachedArticleRecord[] = articles.map((a) => ({
    ...a,
    cachedAt: now,
  }));
  await idbPutAll(FEED_STORE, records);
}

export async function getCachedFeedArticles(): Promise<CachedArticleRecord[]> {
  return idbGetAll(FEED_STORE);
}

async function fetchImageAsDataUrl(imageUrl: string): Promise<string | undefined> {
  if (!imageUrl) return undefined;
  try {
    const proxyUrl = `/api/media-proxy?url=${encodeURIComponent(imageUrl)}`;
    const res = await fetch(proxyUrl);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (blob.size > 1_500_000) return undefined; // keep IDB lean
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export async function saveBookmarkLocally(article: BlogArticle): Promise<CachedArticleRecord> {
  const cachedImageDataUrl = await fetchImageAsDataUrl(article.featuredImage);
  const record: CachedArticleRecord = {
    ...article,
    cachedAt: new Date().toISOString(),
    cachedImageDataUrl,
  };
  await idbPutAll(BOOKMARK_STORE, [record]);
  return record;
}

export async function removeBookmarkLocally(postId: number): Promise<void> {
  await idbDelete(BOOKMARK_STORE, postId);
}

export async function getLocalBookmarks(): Promise<CachedArticleRecord[]> {
  return idbGetAll(BOOKMARK_STORE);
}

export function getSavedTheme(): ThemeMode {
  const raw = localStorage.getItem(LS_THEME_KEY);
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function persistTheme(mode: ThemeMode): void {
  localStorage.setItem(LS_THEME_KEY, mode);
}

export function getSavedNotificationPrefs(): NotificationPreferences {
  try {
    const raw = localStorage.getItem(LS_NOTIF_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        notifyNewPosts: Boolean(parsed.notifyNewPosts ?? true),
        notifyVacancies: Boolean(parsed.notifyVacancies ?? true),
        notifyResults: Boolean(parsed.notifyResults ?? true),
        notifyExamRoutines: Boolean(parsed.notifyExamRoutines ?? true),
      };
    }
  } catch {
    // ignore
  }
  return {
    notifyNewPosts: true,
    notifyVacancies: true,
    notifyResults: true,
    notifyExamRoutines: true,
  };
}

export function persistNotificationPrefs(prefs: NotificationPreferences): void {
  localStorage.setItem(LS_NOTIF_PREFS_KEY, JSON.stringify(prefs));
}

export function getReadNotificationIds(): Set<string> {
  try {
    const raw = localStorage.getItem(LS_NOTIF_READ_KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    // ignore
  }
  return new Set();
}

export function markNotificationReadLocally(id: string): void {
  const current = getReadNotificationIds();
  current.add(id);
  localStorage.setItem(LS_NOTIF_READ_KEY, JSON.stringify([...current].slice(-200)));
}

export function markAllNotificationsReadLocally(ids: string[]): void {
  const current = getReadNotificationIds();
  ids.forEach((id) => current.add(id));
  localStorage.setItem(LS_NOTIF_READ_KEY, JSON.stringify([...current].slice(-200)));
}

export function enqueuePendingSync(op: PendingBookmarkOp): void {
  const queue = getPendingSyncQueue().filter((item) => item.postId !== op.postId);
  queue.push(op);
  localStorage.setItem(LS_PENDING_SYNC_KEY, JSON.stringify(queue));
}

export function getPendingSyncQueue(): PendingBookmarkOp[] {
  try {
    const raw = localStorage.getItem(LS_PENDING_SYNC_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearPendingSyncQueue(): void {
  localStorage.removeItem(LS_PENDING_SYNC_KEY);
}

export function buildNotificationHistory(
  articles: BlogArticle[],
  prefs: NotificationPreferences,
  readIds: Set<string>
): NotificationItem[] {
  const items: NotificationItem[] = [];
  for (const a of articles) {
    const slugs = a.categories.map((c) => c.slug);
    let type: NotificationItem['type'] = 'post';
    if (slugs.includes('result') || slugs.includes('see') || slugs.includes('neb')) {
      type = 'result';
    } else if (
      slugs.includes('vacancy') ||
      slugs.includes('lok-sewa') ||
      slugs.includes('bank-job') ||
      slugs.includes('ngo-job')
    ) {
      type = 'vacancy';
    } else if (slugs.includes('exam') || slugs.includes('syllabus') || /routine/i.test(a.title)) {
      type = 'routine';
    }

    const enabled =
      (type === 'post' && prefs.notifyNewPosts) ||
      (type === 'vacancy' && prefs.notifyVacancies) ||
      (type === 'result' && prefs.notifyResults) ||
      (type === 'routine' && prefs.notifyExamRoutines);

    if (!enabled) continue;

    const id = `notif-${a.id}`;
    items.push({
      id,
      postId: a.id,
      type,
      title: a.title,
      summary: a.excerpt || 'Tap to view full notice details.',
      timestamp: a.date,
      read: readIds.has(id),
      link: a.link,
    });
  }
  return items.slice(0, 20);
}

export async function clearCachedFeed(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FEED_STORE, 'readwrite');
      tx.objectStore(FEED_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

const LS_AUTO_REFRESH_KEY = 'shiva_blog_auto_refresh';

export function getAutoRefreshEnabled(): boolean {
  const raw = localStorage.getItem(LS_AUTO_REFRESH_KEY);
  return raw === null ? true : raw === 'true';
}

export function persistAutoRefreshEnabled(enabled: boolean): void {
  localStorage.setItem(LS_AUTO_REFRESH_KEY, String(enabled));
}

