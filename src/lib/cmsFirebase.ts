import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import type {
  CmsArticle,
  CmsArticleStatus,
  CmsAuditLog,
  CmsMediaItem,
  CmsNotification,
  CmsNotificationType,
  CmsRole,
  CmsRoleAssignment,
  EditorialComment,
  SubmissionHistoryEvent,
  WpCapabilities,
} from '../types/cms';
import { auth, authorizedServerFetch, db, handleFirestoreError, OperationType } from './firebase';
import { computeRichTextCounts, sanitizeClientRichHtml } from './cmsOfflineDb';

export const ALL_CMS_ROLES: CmsRole[] = [
  'administrator',
  'content_writer_manager',
  'editor',
  'author',
  'content_writer',
  'contributor',
  'subscriber',
];

export function formatCmsRoleLabel(role: CmsRole | string, wpRoleLabel?: string): string {
  if (wpRoleLabel && wpRoleLabel.trim()) return wpRoleLabel.trim();
  switch (role) {
    case 'administrator':
      return 'Administrator';
    case 'content_writer_manager':
      return 'Content Writer Manager';
    case 'editor':
      return 'Editor';
    case 'author':
      return 'Author';
    case 'content_writer':
      return 'Content Writer';
    case 'contributor':
      return 'Contributor';
    default:
      return 'Subscriber';
  }
}

export function isReviewerRole(role: CmsRole, caps?: WpCapabilities): boolean {
  if (caps) return Boolean(caps.canEditOthersPosts || caps.canManageWriters || caps.canManageOptions);
  return role === 'administrator' || role === 'content_writer_manager' || role === 'editor';
}

export function isCwmManagerRole(role: CmsRole, caps?: WpCapabilities): boolean {
  if (caps) return Boolean(caps.canManageWriters || caps.canManageOptions);
  return role === 'administrator' || role === 'content_writer_manager';
}

export function canAuthorRole(
  role: CmsRole,
  caps?: WpCapabilities,
  cwmUserStatus?: string,
  writerStatus?: string
): boolean {
  if (cwmUserStatus === 'suspended') return false;
  if (writerStatus === 'approved') return true;
  if (
    role === 'administrator' ||
    role === 'content_writer_manager' ||
    role === 'editor' ||
    role === 'author' ||
    role === 'content_writer'
  ) {
    return true;
  }
  if (caps) return Boolean(caps.canEditPosts);
  return role !== 'subscriber';
}

export function canPublishDirectlyRole(role: CmsRole, caps?: WpCapabilities, cwmUserStatus?: string): boolean {
  if (cwmUserStatus === 'suspended') return false;
  if (caps) return Boolean(caps.canPublishPosts);
  return role === 'administrator' || role === 'content_writer_manager' || role === 'editor' || role === 'author';
}

export function canUploadMediaRole(role: CmsRole, caps?: WpCapabilities, cwmUserStatus?: string): boolean {
  if (cwmUserStatus === 'suspended') return false;
  if (caps) return Boolean(caps.canUploadFiles);
  return role !== 'subscriber' && role !== 'contributor';
}

export function canApplyWriterRole(
  role: CmsRole,
  caps?: WpCapabilities,
  writerStatus?: string,
  userStatus?: string
): boolean {
  if (userStatus === 'suspended') return false;
  if (
    role === 'administrator' ||
    role === 'content_writer_manager' ||
    role === 'editor' ||
    role === 'author' ||
    role === 'content_writer'
  ) {
    return false;
  }
  if (writerStatus === 'approved') return false;
  if (caps && typeof caps.canApplyWriter === 'boolean') return caps.canApplyWriter;
  return role === 'subscriber' || role === 'contributor';
}

export function isApprovedCmsUserRole(
  role: CmsRole,
  _caps?: WpCapabilities,
  writerStatus?: string,
  userStatus?: string
): boolean {
  if (userStatus === 'suspended') return false;
  if (writerStatus === 'approved') return true;
  return (
    role === 'administrator' ||
    role === 'content_writer_manager' ||
    role === 'editor' ||
    role === 'author' ||
    role === 'content_writer'
  );
}

export function isOwnCmsArticle(
  article: { ownerId?: string; wpAuthorId?: number; authorEmail?: string },
  actor?: { uid?: string; email?: string } | null,
  currentWpUserId?: number
): boolean {
  if (!actor) return false;
  if (actor.uid && article.ownerId === actor.uid) return true;
  if (typeof currentWpUserId === 'number' && currentWpUserId > 0) {
    if (article.wpAuthorId === currentWpUserId) return true;
    if (
      article.ownerId === `wp:${currentWpUserId}` ||
      article.ownerId === `wp_author_${currentWpUserId}` ||
      article.ownerId === `wp_${currentWpUserId}`
    ) {
      return true;
    }
  }
  if (
    actor.email &&
    article.authorEmail &&
    actor.email.trim().toLowerCase() === article.authorEmail.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function getCmsAuthorKey(
  item: { wpAuthorId?: number; ownerId?: string; authorName?: string },
  currentActorUid?: string,
  currentWpUserId?: number
): string {
  if (typeof item.wpAuthorId === 'number' && item.wpAuthorId > 0) {
    return `wp_${item.wpAuthorId}`;
  }
  if (item.ownerId) {
    if (item.ownerId.startsWith('wp_author_')) {
      const parsed = Number(item.ownerId.replace('wp_author_', ''));
      if (parsed > 0) return `wp_${parsed}`;
    }
    if (item.ownerId.startsWith('wp:')) {
      const parsed = Number(item.ownerId.replace('wp:', ''));
      if (parsed > 0) return `wp_${parsed}`;
    }
    if (
      currentActorUid &&
      currentWpUserId &&
      currentWpUserId > 0 &&
      item.ownerId === currentActorUid
    ) {
      return `wp_${currentWpUserId}`;
    }
    return `uid_${item.ownerId}`;
  }
  return `name_${(item.authorName || 'unknown').trim().toLowerCase()}`;
}

export function extractImageUrlsFromHtml(html: string): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const regex = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const rawUrl = (match[1] || match[2] || match[3] || '').trim();
    if (!rawUrl) continue;
    if (!rawUrl.startsWith('https://') && !rawUrl.startsWith('/api/cms/media/file/')) continue;
    if (!seen.has(rawUrl)) {
      seen.add(rawUrl);
      urls.push(rawUrl);
    }
  }
  return urls;
}

export function getArticleMediaUrls(article: CmsArticle): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (url?: string) => {
    if (!url) return;
    const trimmed = url.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('/api/cms/media/file/')) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  };
  push(article.featuredImageUrl);
  for (const inlineUrl of extractImageUrlsFromHtml(article.contentHtml)) {
    push(inlineUrl);
  }
  push(article.ogImageUrl);
  return out;
}

function inferMimeTypeFromUrl(url: string): CmsMediaItem['mimeType'] {
  const lower = url.toLowerCase().split('?')[0];
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

export function buildCombinedAuthorMedia(
  libraryMedia: CmsMediaItem[],
  articles: CmsArticle[],
  currentActorUid?: string,
  currentWpUserId?: number
): CmsMediaItem[] {
  const byUrl = new Map<string, CmsMediaItem>();
  const articleByImageUrl = new Map<string, CmsArticle>();

  for (const art of articles) {
    for (const imgUrl of getArticleMediaUrls(art)) {
      if (!articleByImageUrl.has(imgUrl)) {
        articleByImageUrl.set(imgUrl, art);
      }
    }
  }

  for (const item of libraryMedia) {
    if (!item.url) continue;
    const matchedArt = articleByImageUrl.get(item.url);
    byUrl.set(item.url, {
      ...item,
      source: item.source || 'library',
      wpPostId: item.wpPostId || matchedArt?.wpPostId,
      postTitle: item.postTitle || matchedArt?.title,
    });
  }

  for (const art of articles) {
    const urls = getArticleMediaUrls(art);
    urls.forEach((url, idx) => {
      if (byUrl.has(url)) return;
      const resolvedWpAuthorId =
        typeof art.wpAuthorId === 'number' && art.wpAuthorId > 0
          ? art.wpAuthorId
          : currentActorUid && currentWpUserId && art.ownerId === currentActorUid
            ? currentWpUserId
            : undefined;
      byUrl.set(url, {
        id: `art_media_${art.id}_${idx}`,
        ownerId: art.ownerId,
        wpAuthorId: resolvedWpAuthorId,
        authorName: art.authorName || 'Author',
        wpPostId: art.wpPostId,
        postTitle: art.title,
        source: 'article',
        url,
        title: `${art.title.slice(0, 80)}${idx === 0 && art.featuredImageUrl === url ? ' (Featured)' : ` (Image ${idx + 1})`}`,
        altText: art.title,
        caption: `Used in "${art.title}"`,
        mimeType: inferMimeTypeFromUrl(url),
        sizeBytes: 0,
        createdAt: art.updatedAt || art.createdAt,
      });
    });
  }

  return Array.from(byUrl.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

function mapArticleDoc(data: Record<string, unknown>): CmsArticle {
  return {
    id: String(data.id),
    ownerId: String(data.ownerId),
    wpAuthorId: typeof data.wpAuthorId === 'number' && data.wpAuthorId > 0 ? data.wpAuthorId : undefined,
    authorName: String(data.authorName || 'Author'),
    authorEmail: String(data.authorEmail || ''),
    wpPostId: typeof data.wpPostId === 'number' ? data.wpPostId : undefined,
    title: String(data.title || ''),
    contentHtml: String(data.contentHtml || ''),
    excerpt: String(data.excerpt || ''),
    status: (data.status as CmsArticleStatus) || 'draft',
    scheduledAt: data.scheduledAt ? String(data.scheduledAt) : undefined,
    featuredMediaId: data.featuredMediaId ? String(data.featuredMediaId) : undefined,
    featuredImageUrl: data.featuredImageUrl ? String(data.featuredImageUrl) : undefined,
    categoryIds: Array.isArray(data.categoryIds) ? data.categoryIds.map(Number) : [],
    tagNames: Array.isArray(data.tagNames) ? data.tagNames.map(String) : [],
    seoTitle: data.seoTitle ? String(data.seoTitle) : undefined,
    seoDescription: data.seoDescription ? String(data.seoDescription) : undefined,
    focusKeyword: data.focusKeyword ? String(data.focusKeyword) : undefined,
    canonicalUrl: data.canonicalUrl ? String(data.canonicalUrl) : undefined,
    ogTitle: data.ogTitle ? String(data.ogTitle) : undefined,
    ogDescription: data.ogDescription ? String(data.ogDescription) : undefined,
    ogImageUrl: data.ogImageUrl ? String(data.ogImageUrl) : undefined,
    rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
    editorialComments: Array.isArray(data.editorialComments)
      ? (data.editorialComments as EditorialComment[])
      : [],
    reviewerId: data.reviewerId ? String(data.reviewerId) : undefined,
    revision: Number(data.revision || 1),
    wordCount: Number(data.wordCount || 0),
    charCount: Number(data.charCount || 0),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function ensureCmsRoleAssignment(user: User): Promise<CmsRoleAssignment> {
  const path = `cms_roles/${user.uid}`;
  const ref = doc(db, 'cms_roles', user.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const existingRole = (data.role as CmsRole) || 'subscriber';
      return {
        uid: String(data.uid),
        email: String(data.email || user.email || ''),
        displayName: String(data.displayName || user.displayName || 'Reader'),
        role: existingRole,
        assignedBy: String(data.assignedBy || user.uid),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    }

    // Every newly created user starts strictly as 'subscriber' until promoted in WordPress / CWM
    const assignedRole: CmsRole = 'subscriber';
    const displayName = (user.displayName || 'Shiva Blog Reader').slice(0, 100);

    const payload = {
      uid: user.uid,
      email: (user.email || 'user@shivapaswan.com.np').slice(0, 160),
      displayName,
      role: assignedRole,
      assignedBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);

    return {
      uid: user.uid,
      email: payload.email,
      displayName,
      role: assignedRole,
      assignedBy: user.uid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllCmsRoles(): Promise<CmsRoleAssignment[]> {
  if (!auth.currentUser) return [];
  const path = 'cms_roles';
  try {
    const q = query(collection(db, 'cms_roles'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid),
        email: String(data.email),
        displayName: String(data.displayName),
        role: (data.role as CmsRole) || 'subscriber',
        assignedBy: String(data.assignedBy),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateCmsUserRole(
  targetUser: CmsRoleAssignment,
  nextRole: CmsRole,
  actor: CmsRoleAssignment
): Promise<void> {
  if (!auth.currentUser) return;
  const path = `cms_roles/${targetUser.uid}`;
  try {
    const ref = doc(db, 'cms_roles', targetUser.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Target CMS user role record does not exist.');
    const existing = snap.data();

    await setDoc(ref, {
      uid: existing.uid,
      email: existing.email,
      displayName: existing.displayName,
      role: nextRole,
      assignedBy: actor.uid,
      createdAt: existing.createdAt,
      updatedAt: serverTimestamp(),
    });

    await appendCmsAuditLog(
      actor,
      'update_role',
      'role',
      targetUser.uid,
      `Changed ${targetUser.email} role from ${targetUser.role} to ${nextRole}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchCmsArticles(role: CmsRole, _uid: string): Promise<CmsArticle[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.isAnonymous) return [];
  const path = 'cms_articles';
  try {
    const q =
      isReviewerRole(role)
        ? query(collection(db, 'cms_articles'), orderBy('updatedAt', 'desc'), limit(100))
        : query(
            collection(db, 'cms_articles'),
            where('ownerId', '==', fbUser.uid),
            limit(100)
          );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapArticleDoc(d.data() as Record<string, unknown>));
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveArticleResult {
  saved: CmsArticle | null;
  conflict: boolean;
  serverArticle?: CmsArticle;
}

export async function saveCloudCmsArticle(
  article: CmsArticle,
  actor: CmsRoleAssignment,
  expectedBaseRevision?: number,
  forceOverwrite = false
): Promise<SaveArticleResult> {
  const articleId = article.id || generateSafeId('art');
  const path = `cms_articles/${articleId}`;
  const ref = doc(db, 'cms_articles', articleId);

  const sanitizedHtml = sanitizeClientRichHtml(article.contentHtml || '').slice(0, 200000);
  const { wordCount, charCount } = computeRichTextCounts(sanitizedHtml);
  const isReviewer = isReviewerRole(actor.role);
  const canPublishOwn = canPublishDirectlyRole(actor.role);

  // Enforce server-matching status bounds before sending to Firestore
  let targetStatus: CmsArticleStatus = article.status || 'draft';
  if (!canPublishOwn && targetStatus !== 'draft' && targetStatus !== 'pending') {
    targetStatus = 'pending';
  } else if (!isReviewer && targetStatus === 'rejected') {
    targetStatus = 'pending';
  }

  // If signed in directly via WordPress without a Firebase Auth session, skip Firestore mirror cleanly
  if (!auth.currentUser) {
    const nextRevision = (article.revision || 1) + (expectedBaseRevision ? 1 : 0);
    return {
      saved: {
        ...article,
        id: articleId,
        ownerId: article.ownerId || actor.uid,
        authorName: article.authorName || actor.displayName,
        authorEmail: article.authorEmail || actor.email,
        contentHtml: sanitizedHtml,
        status: targetStatus,
        revision: nextRevision,
        wordCount,
        charCount,
        createdAt: article.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      conflict: false,
    };
  }

  try {
    const existingSnap = await getDoc(ref);

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      const serverArticle = mapArticleDoc(existingData);

      if (
        !forceOverwrite &&
        typeof expectedBaseRevision === 'number' &&
        serverArticle.revision > expectedBaseRevision
      ) {
        return { saved: null, conflict: true, serverArticle };
      }

      const nextRevision = serverArticle.revision + 1;
      const nextPayload: Record<string, unknown> = {
        id: serverArticle.id,
        ownerId: serverArticle.ownerId,
        authorName: serverArticle.authorName,
        authorEmail: serverArticle.authorEmail,
        title: (article.title || 'Untitled Draft').trim().slice(0, 300),
        contentHtml: sanitizedHtml,
        excerpt: (article.excerpt || '').trim().slice(0, 1200),
        status: targetStatus,
        categoryIds: (article.categoryIds || []).filter((n) => Number.isInteger(n)).slice(0, 10),
        tagNames: (article.tagNames || []).map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 15),
        revision: nextRevision,
        wordCount,
        charCount,
        createdAt: existingData.createdAt,
        updatedAt: serverTimestamp(),
      };

      const setOptionalStr = (key: string, val: string | undefined, maxLen: number) => {
        if (typeof val === 'string' && val.trim().length > 0) {
          nextPayload[key] = val.trim().slice(0, maxLen);
        }
      };

      setOptionalStr('featuredMediaId', article.featuredMediaId, 128);
      setOptionalStr('featuredImageUrl', article.featuredImageUrl, 600);
      setOptionalStr('seoTitle', article.seoTitle, 160);
      setOptionalStr('seoDescription', article.seoDescription, 320);
      setOptionalStr('focusKeyword', article.focusKeyword, 120);
      setOptionalStr('canonicalUrl', article.canonicalUrl, 500);
      setOptionalStr('ogTitle', article.ogTitle, 160);
      setOptionalStr('ogDescription', article.ogDescription, 320);
      setOptionalStr('ogImageUrl', article.ogImageUrl, 600);

      if (isReviewer) {
        if (typeof article.wpPostId === 'number' && article.wpPostId >= 0) {
          nextPayload.wpPostId = article.wpPostId;
        } else if (typeof existingData.wpPostId === 'number') {
          nextPayload.wpPostId = existingData.wpPostId;
        }
        setOptionalStr('scheduledAt', article.scheduledAt, 40);
        setOptionalStr('rejectionReason', article.rejectionReason, 1000);
        if (article.reviewerId) {
          nextPayload.reviewerId = article.reviewerId.slice(0, 128);
        } else if (existingData.reviewerId) {
          nextPayload.reviewerId = String(existingData.reviewerId).slice(0, 128);
        }
        if (Array.isArray(article.editorialComments) && article.editorialComments.length > 0) {
          nextPayload.editorialComments = article.editorialComments.slice(0, 25);
        } else if (Array.isArray(existingData.editorialComments)) {
          nextPayload.editorialComments = existingData.editorialComments;
        }
      } else {
        // Keep immutable reviewer fields untouched for Contributors per firestore.rules
        if (typeof existingData.wpPostId === 'number') nextPayload.wpPostId = existingData.wpPostId;
        if (typeof existingData.scheduledAt === 'string') nextPayload.scheduledAt = existingData.scheduledAt;
        if (typeof existingData.rejectionReason === 'string') nextPayload.rejectionReason = existingData.rejectionReason;
        if (typeof existingData.reviewerId === 'string') nextPayload.reviewerId = existingData.reviewerId;
        if (Array.isArray(existingData.editorialComments)) nextPayload.editorialComments = existingData.editorialComments;
      }

      await setDoc(ref, nextPayload);

      const savedArticle: CmsArticle = {
        ...article,
        id: serverArticle.id,
        ownerId: serverArticle.ownerId,
        authorName: serverArticle.authorName,
        authorEmail: serverArticle.authorEmail,
        contentHtml: sanitizedHtml,
        status: targetStatus,
        revision: nextRevision,
        wordCount,
        charCount,
        createdAt: serverArticle.createdAt,
        updatedAt: new Date().toISOString(),
      };
      return { saved: savedArticle, conflict: false };
    }

    // Create new article document (revision == 1)
    const createPayload: Record<string, unknown> = {
      id: articleId,
      ownerId: actor.uid,
      authorName: actor.displayName.slice(0, 100),
      authorEmail: actor.email.slice(0, 160),
      title: (article.title || 'Untitled Draft').trim().slice(0, 300),
      contentHtml: sanitizedHtml,
      excerpt: (article.excerpt || '').trim().slice(0, 1200),
      status: targetStatus,
      categoryIds: (article.categoryIds || []).filter((n) => Number.isInteger(n)).slice(0, 10),
      tagNames: (article.tagNames || []).map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 15),
      revision: 1,
      wordCount,
      charCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const setCreateOptionalStr = (key: string, val: string | undefined, maxLen: number) => {
      if (typeof val === 'string' && val.trim().length > 0) {
        createPayload[key] = val.trim().slice(0, maxLen);
      }
    };
    setCreateOptionalStr('featuredMediaId', article.featuredMediaId, 128);
    setCreateOptionalStr('featuredImageUrl', article.featuredImageUrl, 600);
    setCreateOptionalStr('seoTitle', article.seoTitle, 160);
    setCreateOptionalStr('seoDescription', article.seoDescription, 320);
    setCreateOptionalStr('focusKeyword', article.focusKeyword, 120);
    setCreateOptionalStr('canonicalUrl', article.canonicalUrl, 500);
    setCreateOptionalStr('ogTitle', article.ogTitle, 160);
    setCreateOptionalStr('ogDescription', article.ogDescription, 320);
    setCreateOptionalStr('ogImageUrl', article.ogImageUrl, 600);
    if (isReviewer) {
      setCreateOptionalStr('scheduledAt', article.scheduledAt, 40);
      if (typeof article.wpPostId === 'number' && article.wpPostId >= 0) {
        createPayload.wpPostId = article.wpPostId;
      }
    }

    await setDoc(ref, createPayload);

    const savedArticle: CmsArticle = {
      ...article,
      id: articleId,
      ownerId: actor.uid,
      authorName: actor.displayName,
      authorEmail: actor.email,
      contentHtml: sanitizedHtml,
      status: targetStatus,
      revision: 1,
      wordCount,
      charCount,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return { saved: savedArticle, conflict: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudCmsArticle(
  article: CmsArticle,
  actor: CmsRoleAssignment
): Promise<void> {
  const path = `cms_articles/${article.id}`;
  try {
    if (article.wpPostId) {
      await authorizedServerFetch('/api/cms/wp/trash-article', {
        method: 'POST',
        body: JSON.stringify({ wpPostId: article.wpPostId, status: article.status }),
      }).catch(() => {});
    }
    if (!auth.currentUser) return;
    await deleteDoc(doc(db, 'cms_articles', article.id));
    await appendCmsAuditLog(
      actor,
      'delete_article',
      'article',
      article.id,
      `Deleted article "${article.title.slice(0, 70)}" (${article.status})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reviewCmsArticleDecision(
  article: CmsArticle,
  decision: 'published' | 'rejected' | 'draft',
  reviewer: CmsRoleAssignment,
  feedback?: string
): Promise<CmsArticle> {
  const nextComments: EditorialComment[] = [...(article.editorialComments || [])];
  if (feedback && feedback.trim()) {
    nextComments.push({
      id: generateSafeId('cmt'),
      authorUid: reviewer.uid,
      authorName: reviewer.displayName,
      authorRole: reviewer.role,
      message: feedback.trim().slice(0, 400),
      createdAt: new Date().toISOString(),
    });
  }

  const updatedInput: CmsArticle = {
    ...article,
    status: decision,
    reviewerId: reviewer.uid,
    rejectionReason: decision === 'rejected' ? (feedback || 'Needs revision before publication.').trim().slice(0, 1000) : undefined,
    editorialComments: nextComments.slice(-25),
  };

  const result = await saveCloudCmsArticle(updatedInput, reviewer, article.revision, true);
  if (!result.saved) throw new Error('Failed to save review decision.');

  const notifType: CmsNotificationType =
    decision === 'published'
      ? 'approved'
      : decision === 'rejected'
        ? 'rejected'
        : 'needs_revision';

  const notifMessage =
    decision === 'published'
      ? `Your article "${article.title.slice(0, 80)}" was approved and published.`
      : decision === 'rejected'
        ? `Article rejected: ${(feedback || 'Please review editorial feedback.').slice(0, 140)}`
        : `Editorial revision requested: ${(feedback || 'Updated to draft for edits.').slice(0, 140)}`;

  await createCmsNotification({
    recipientUid: article.ownerId,
    targetRole: 'author',
    type: notifType,
    articleId: article.id,
    articleTitle: article.title,
    message: notifMessage,
  });

  if (decision === 'published') {
    await createCmsNotification({
      recipientUid: article.ownerId,
      targetRole: 'author',
      type: 'published',
      articleId: article.id,
      articleTitle: article.title,
      message: `"${article.title.slice(0, 80)}" is now published live on Shiva Blog.`,
    });
  }

  await appendCmsAuditLog(
    reviewer,
    `review_${decision}`,
    'article',
    article.id,
    `Marked "${article.title.slice(0, 60)}" as ${decision}`
  );

  return result.saved;
}

export async function addEditorialCommentToArticle(
  article: CmsArticle,
  actor: CmsRoleAssignment,
  message: string,
  wpConnected = false
): Promise<CmsArticle> {
  const cleanMsg = message.trim().slice(0, 1500);
  if (!cleanMsg) throw new Error('Comment message is required.');

  let nextComments: EditorialComment[] = [
    ...(article.editorialComments || []),
    {
      id: generateSafeId('cmt'),
      authorUid: actor.uid,
      authorName: actor.displayName,
      authorRole: actor.role,
      message: cleanMsg.slice(0, 400),
      createdAt: new Date().toISOString(),
    },
  ].slice(-25);
  let nextHistory: SubmissionHistoryEvent[] | undefined = article.submissionHistory;

  if (wpConnected && article.wpPostId) {
    const wpRes = await authorizedServerFetch(`/api/cms/wp/articles/${article.wpPostId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ message: cleanMsg }),
    });
    const wpJson = (await wpRes.json().catch(() => ({}))) as {
      error?: string;
      comments?: Array<Record<string, unknown>>;
      submissionHistory?: SubmissionHistoryEvent[];
    };
    if (!wpRes.ok) {
      throw new Error(wpJson.error || `Unable to post comment (HTTP ${wpRes.status})`);
    }
    if (Array.isArray(wpJson.comments)) {
      nextComments = wpJson.comments.map((c) => ({
        id: String(c.id || generateSafeId('ec')),
        authorUid: String(c.authorId || c.authorUid || actor.uid),
        authorName: String(c.authorName || actor.displayName),
        authorRole: ((c.authorRole as CmsRole) || actor.role),
        message: String(c.message || ''),
        createdAt: String(c.createdAt || new Date().toISOString()),
      }));
    }
    if (Array.isArray(wpJson.submissionHistory)) {
      nextHistory = wpJson.submissionHistory;
    }
  }

  let savedArticle: CmsArticle = {
    ...article,
    editorialComments: nextComments,
    submissionHistory: nextHistory,
    updatedAt: new Date().toISOString(),
  };

  if (isReviewerRole(actor.role) && auth.currentUser) {
    try {
      const updated = await saveCloudCmsArticle(
        {
          ...savedArticle,
          reviewerId: actor.uid,
        },
        actor,
        article.revision,
        true
      );
      if (updated.saved) {
        savedArticle = {
          ...updated.saved,
          submissionHistory: nextHistory || updated.saved.submissionHistory,
        };
      }
    } catch {
      // WordPress already recorded the editorial comment authoritatively
    }
  }

  if (auth.currentUser) {
    await createCmsNotification({
      recipientUid: article.ownerId,
      targetRole: isReviewerRole(actor.role) ? 'author' : 'reviewer',
      type: 'editorial_comment',
      articleId: article.id,
      articleTitle: article.title,
      message: `${actor.displayName}: ${cleanMsg.slice(0, 140)}`,
    }).catch(() => {});
  }

  return savedArticle;
}

export function deriveSubmissionHistory(article: CmsArticle): SubmissionHistoryEvent[] {
  if (Array.isArray(article.submissionHistory) && article.submissionHistory.length > 0) {
    return [...article.submissionHistory].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }
  const events: SubmissionHistoryEvent[] = [
    {
      id: `hist_created_${article.id}`,
      type: 'created',
      actorName: article.authorName || 'Author',
      actorRole: 'author',
      summary: 'Article draft created',
      status: 'draft',
      revision: 1,
      createdAt: article.createdAt,
    },
  ];
  if (article.status === 'pending') {
    events.push({
      id: `hist_pending_${article.id}`,
      type: 'submitted',
      actorName: article.authorName || 'Author',
      actorRole: 'author',
      summary: 'Submitted for editorial review',
      status: 'pending',
      revision: article.revision,
      createdAt: article.updatedAt,
    });
  } else if (article.status === 'published') {
    events.push({
      id: `hist_pub_${article.id}`,
      type: 'published',
      actorName: article.authorName || 'Editor',
      actorRole: 'editor',
      summary: `Published live (revision #${article.revision})`,
      status: 'published',
      revision: article.revision,
      createdAt: article.updatedAt,
    });
  } else if (article.status === 'rejected' && article.rejectionReason) {
    events.push({
      id: `hist_rej_${article.id}`,
      type: 'rejected',
      actorName: 'Editorial Reviewer',
      actorRole: 'editor',
      summary: article.rejectionReason,
      status: 'rejected',
      revision: article.revision,
      createdAt: article.updatedAt,
    });
  }
  for (const c of article.editorialComments || []) {
    events.push({
      id: `hist_cmt_${c.id}`,
      type: 'editorial_comment',
      actorName: c.authorName,
      actorRole: c.authorRole,
      summary: c.message,
      status: article.status,
      revision: article.revision,
      createdAt: c.createdAt,
    });
  }
  return events.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export async function fetchCmsMedia(role: CmsRole, _uid: string): Promise<CmsMediaItem[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.isAnonymous) return [];
  const path = 'cms_media';
  try {
    const q =
      isReviewerRole(role)
        ? query(collection(db, 'cms_media'), orderBy('createdAt', 'desc'), limit(100))
        : query(collection(db, 'cms_media'), where('ownerId', '==', fbUser.uid), limit(100));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id),
        ownerId: String(data.ownerId),
        wpMediaId: typeof data.wpMediaId === 'number' ? data.wpMediaId : undefined,
        url: String(data.url),
        title: String(data.title || 'Media'),
        altText: String(data.altText || ''),
        caption: String(data.caption || ''),
        mimeType: (data.mimeType as CmsMediaItem['mimeType']) || 'image/jpeg',
        sizeBytes: Number(data.sizeBytes || 0),
        createdAt: toIsoString(data.createdAt),
      };
    });
    return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCmsMediaMetadata(
  item: Omit<CmsMediaItem, 'id' | 'ownerId' | 'createdAt'>,
  actor: CmsRoleAssignment
): Promise<CmsMediaItem> {
  const mediaId = generateSafeId('med');
  if (!auth.currentUser) {
    return {
      ...item,
      id: item.wpMediaId ? `wp_media_${item.wpMediaId}` : mediaId,
      ownerId: actor.uid,
      createdAt: new Date().toISOString(),
    };
  }
  const path = `cms_media/${mediaId}`;
  try {
    const payload: Record<string, unknown> = {
      id: mediaId,
      ownerId: actor.uid,
      url: item.url.slice(0, 600),
      title: (item.title || 'Uploaded Image').trim().slice(0, 160),
      altText: (item.altText || '').trim().slice(0, 250),
      caption: (item.caption || '').trim().slice(0, 350),
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      createdAt: serverTimestamp(),
    };
    if (typeof item.wpMediaId === 'number' && item.wpMediaId >= 0) {
      payload.wpMediaId = item.wpMediaId;
    }
    await setDoc(doc(db, 'cms_media', mediaId), payload);

    await appendCmsAuditLog(
      actor,
      'upload_media',
      'media',
      mediaId,
      `Uploaded ${payload.title} (${Math.round(item.sizeBytes / 1024)} KB)`
    );

    return {
      ...item,
      id: mediaId,
      ownerId: actor.uid,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCmsMediaDetails(
  media: CmsMediaItem,
  updates: { title: string; altText: string; caption: string }
): Promise<CmsMediaItem> {
  if (!auth.currentUser) {
    return {
      ...media,
      title: updates.title.trim().slice(0, 160) || 'Image',
      altText: updates.altText.trim().slice(0, 250),
      caption: updates.caption.trim().slice(0, 350),
    };
  }
  const path = `cms_media/${media.id}`;
  try {
    const ref = doc(db, 'cms_media', media.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Media record missing.');
    const existing = snap.data();

    const nextPayload: Record<string, unknown> = {
      id: existing.id,
      ownerId: existing.ownerId,
      url: existing.url,
      title: updates.title.trim().slice(0, 160) || 'Image',
      altText: updates.altText.trim().slice(0, 250),
      caption: updates.caption.trim().slice(0, 350),
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
      createdAt: existing.createdAt,
    };
    if (typeof existing.wpMediaId === 'number') {
      nextPayload.wpMediaId = existing.wpMediaId;
    }

    await setDoc(ref, nextPayload);
    return {
      ...media,
      title: String(nextPayload.title),
      altText: String(nextPayload.altText),
      caption: String(nextPayload.caption),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCmsMediaRecord(mediaId: string): Promise<void> {
  if (!auth.currentUser) return;
  const path = `cms_media/${mediaId}`;
  try {
    await deleteDoc(doc(db, 'cms_media', mediaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createCmsNotification(input: {
  recipientUid: string;
  targetRole: 'author' | 'reviewer';
  type: CmsNotificationType;
  articleId: string;
  articleTitle: string;
  message: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  const notifId = generateSafeId('ntf');
  const path = `cms_notifications/${notifId}`;
  try {
    await setDoc(doc(db, 'cms_notifications', notifId), {
      id: notifId,
      recipientUid: input.recipientUid.slice(0, 128),
      targetRole: input.targetRole,
      type: input.type,
      articleId: input.articleId.slice(0, 128),
      articleTitle: (input.articleTitle || 'Article').slice(0, 300),
      message: input.message.slice(0, 600),
      read: false,
      createdAt: serverTimestamp(),
    });

    await authorizedServerFetch('/api/cms/notifications/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        eventType: input.type,
        articleId: input.articleId,
        title: input.articleTitle,
      }),
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCmsNotifications(role: CmsRole, _uid: string): Promise<CmsNotification[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.isAnonymous) return [];
  const path = 'cms_notifications';
  try {
    const map = new Map<string, CmsNotification>();
    const authorSnap = await getDocs(
      query(collection(db, 'cms_notifications'), where('recipientUid', '==', fbUser.uid), limit(40))
    );
    for (const d of authorSnap.docs) {
      const data = d.data();
      map.set(d.id, {
        id: String(data.id),
        recipientUid: String(data.recipientUid),
        targetRole: (data.targetRole as 'author' | 'reviewer') || 'author',
        type: data.type as CmsNotificationType,
        articleId: String(data.articleId),
        articleTitle: String(data.articleTitle),
        message: String(data.message),
        read: Boolean(data.read),
        createdAt: toIsoString(data.createdAt),
      });
    }

    if (isReviewerRole(role)) {
      const revSnap = await getDocs(
        query(collection(db, 'cms_notifications'), where('targetRole', '==', 'reviewer'), limit(40))
      );
      for (const d of revSnap.docs) {
        const data = d.data();
        map.set(d.id, {
          id: String(data.id),
          recipientUid: String(data.recipientUid),
          targetRole: (data.targetRole as 'author' | 'reviewer') || 'reviewer',
          type: data.type as CmsNotificationType,
          articleId: String(data.articleId),
          articleTitle: String(data.articleTitle),
          message: String(data.message),
          read: Boolean(data.read),
          createdAt: toIsoString(data.createdAt),
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchWpCmsNotifications(): Promise<CmsNotification[]> {
  try {
    const res = await authorizedServerFetch('/api/cms/wp/notifications');
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      notifications?: Array<Record<string, unknown>>;
    };
    const rows = Array.isArray(data.notifications) ? data.notifications : [];
    return rows.map((n) => ({
      id: String(n.id || ''),
      recipientUid: String(n.recipientUserId || ''),
      targetRole: n.targetRole === 'reviewer' ? 'reviewer' : 'author',
      type: (n.type as CmsNotificationType) || 'submitted',
      articleId: String(n.articleId || ''),
      articleTitle: String(n.title || 'Article'),
      message: String(n.message || ''),
      read: Boolean(n.read),
      createdAt: String(n.createdAt || new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

export async function scanWpDraftReminders(): Promise<number> {
  try {
    const res = await authorizedServerFetch('/api/cms/wp/notifications/draft-reminders', {
      method: 'POST',
    });
    if (!res.ok) return 0;
    const data = (await res.json().catch(() => ({}))) as { createdCount?: number };
    return Number(data.createdCount || 0);
  } catch {
    return 0;
  }
}

export async function markCmsNotificationRead(notif: CmsNotification): Promise<void> {
  if (notif.read) return;
  if (notif.id.startsWith('ntf_') && !auth.currentUser) {
    await authorizedServerFetch(`/api/cms/wp/notifications/${encodeURIComponent(notif.id)}/read`, {
      method: 'POST',
    }).catch(() => {});
    return;
  }
  if (notif.id.startsWith('ntf_') && notif.id.length < 20) {
    // WordPress option-backed notification ID (ntf_<8-10 chars>)
    await authorizedServerFetch(`/api/cms/wp/notifications/${encodeURIComponent(notif.id)}/read`, {
      method: 'POST',
    }).catch(() => {});
    return;
  }
  if (!auth.currentUser) return;
  const path = `cms_notifications/${notif.id}`;
  try {
    const ref = doc(db, 'cms_notifications', notif.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await authorizedServerFetch(`/api/cms/wp/notifications/${encodeURIComponent(notif.id)}/read`, {
        method: 'POST',
      }).catch(() => {});
      return;
    }
    const existing = snap.data();
    await setDoc(ref, {
      id: existing.id,
      recipientUid: existing.recipientUid,
      targetRole: existing.targetRole,
      type: existing.type,
      articleId: existing.articleId,
      articleTitle: existing.articleTitle,
      message: existing.message,
      read: true,
      createdAt: existing.createdAt,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function appendCmsAuditLog(
  actor: CmsRoleAssignment,
  action: string,
  targetType: CmsAuditLog['targetType'],
  targetId: string,
  summary: string
): Promise<void> {
  if (!auth.currentUser) return;
  const logId = generateSafeId('log');
  const path = `cms_audit_logs/${logId}`;
  try {
    await setDoc(doc(db, 'cms_audit_logs', logId), {
      id: logId,
      actorUid: actor.uid,
      actorEmail: actor.email.slice(0, 160),
      actorRole: actor.role,
      action: action.slice(0, 80),
      targetType,
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCmsAuditLogs(): Promise<CmsAuditLog[]> {
  if (!auth.currentUser) return [];
  const path = 'cms_audit_logs';
  try {
    const q = query(collection(db, 'cms_audit_logs'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id),
        actorUid: String(data.actorUid),
        actorEmail: String(data.actorEmail),
        actorRole: (data.actorRole as CmsRole) || 'subscriber',
        action: String(data.action),
        targetType: (data.targetType as CmsAuditLog['targetType']) || 'article',
        targetId: String(data.targetId),
        summary: String(data.summary),
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
