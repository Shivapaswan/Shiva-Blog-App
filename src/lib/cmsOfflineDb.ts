import type { CmsLocalDraft, WpTag } from '../types/cms';

const CMS_DB_NAME = 'shiva_blog_cms_db';
const CMS_DB_VERSION = 1;
const DRAFTS_STORE = 'cms_drafts';
const TAGS_STORE = 'cms_tags_cache';

function openCmsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(CMS_DB_NAME, CMS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
        db.createObjectStore(DRAFTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(TAGS_STORE)) {
        db.createObjectStore(TAGS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open CMS IndexedDB'));
  });
}

export async function saveLocalCmsDraft(draft: CmsLocalDraft): Promise<void> {
  try {
    const db = await openCmsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFTS_STORE, 'readwrite');
      tx.objectStore(DRAFTS_STORE).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // fallback silently in restricted private tabs
  }
}

export async function getLocalCmsDraft(id: string): Promise<CmsLocalDraft | null> {
  try {
    const db = await openCmsDb();
    const record = await new Promise<CmsLocalDraft | null>((resolve, reject) => {
      const tx = db.transaction(DRAFTS_STORE, 'readonly');
      const req = tx.objectStore(DRAFTS_STORE).get(id);
      req.onsuccess = () => resolve((req.result as CmsLocalDraft | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function getAllLocalCmsDrafts(): Promise<CmsLocalDraft[]> {
  try {
    const db = await openCmsDb();
    const rows = await new Promise<CmsLocalDraft[]>((resolve, reject) => {
      const tx = db.transaction(DRAFTS_STORE, 'readonly');
      const req = tx.objectStore(DRAFTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as CmsLocalDraft[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort(
      (a, b) => new Date(b.lastSavedAt).getTime() - new Date(a.lastSavedAt).getTime()
    );
  } catch {
    return [];
  }
}

export async function getPendingSyncCmsDrafts(): Promise<CmsLocalDraft[]> {
  const all = await getAllLocalCmsDrafts();
  return all.filter((d) => d.pendingSync);
}

export async function deleteLocalCmsDraft(id: string): Promise<void> {
  try {
    const db = await openCmsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFTS_STORE, 'readwrite');
      tx.objectStore(DRAFTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function cacheWpTags(tags: WpTag[]): Promise<void> {
  try {
    const db = await openCmsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TAGS_STORE, 'readwrite');
      const store = tx.objectStore(TAGS_STORE);
      store.clear();
      for (const tag of tags) {
        store.put(tag);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function getCachedWpTags(): Promise<WpTag[]> {
  try {
    const db = await openCmsDb();
    const rows = await new Promise<WpTag[]>((resolve, reject) => {
      const tx = db.transaction(TAGS_STORE, 'readonly');
      const req = tx.objectStore(TAGS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as WpTag[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  } catch {
    return [];
  }
}

const ALLOWED_TAGS = new Set([
  'H1', 'H2', 'H3', 'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL',
  'BLOCKQUOTE', 'UL', 'OL', 'LI', 'A', 'FIGURE', 'FIGCAPTION', 'IMG',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'HR',
]);

/**
 * Sanitizes copied/pasted or edited rich HTML in the browser using DOMParser
 * before sending to server-side sanitizer / Firestore.
 * Supports Nepali Devanagari Unicode and English content cleanly.
 */
export function sanitizeClientRichHtml(rawHtml: string): string {
  if (typeof window === 'undefined' || !rawHtml) return '';
  const withoutWpComments = rawHtml.replace(/<!--\s*\/?wp:[\s\S]*?-->/g, '');
  const doc = new DOMParser().parseFromString(`<div>${withoutWpComments}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const unwrapProxy = (rawSrc: string): string => {
    const trimmed = rawSrc.trim();
    if (/^\/api\/media-proxy\?/i.test(trimmed)) {
      try {
        const u = new URL(trimmed, 'https://local.invalid');
        const target = u.searchParams.get('url');
        if (target) {
          return target.replace(/^http:\/\/(www\.)?shivapaswan\.com\.np/i, 'https://www.shivapaswan.com.np');
        }
      } catch {
        // ignore
      }
    }
    return trimmed.replace(/^http:\/\/(www\.)?shivapaswan\.com\.np/i, 'https://www.shivapaswan.com.np');
  };

  const walk = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    // Unwrap container divs/spans while keeping children (except dangerous blocks)
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'SVG') {
      return null;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      for (const child of Array.from(el.childNodes)) {
        const cleanedChild = walk(child);
        if (cleanedChild) frag.appendChild(cleanedChild);
      }
      return frag;
    }

    if (tag === 'FIGCAPTION' && !(el.textContent || '').trim()) {
      return null;
    }

    const cleanEl = document.createElement(tag.toLowerCase());

    const textAlign = el.style?.textAlign?.toLowerCase();
    if (textAlign && ['left', 'center', 'right'].includes(textAlign)) {
      cleanEl.style.textAlign = textAlign;
    }

    if (tag === 'A') {
      const href = (el.getAttribute('href') || '').trim();
      if (/^(https:\/\/|mailto:)/i.test(href)) {
        cleanEl.setAttribute('href', href);
        cleanEl.setAttribute('target', '_blank');
        cleanEl.setAttribute('rel', 'noopener noreferrer');
      } else {
        const frag = document.createDocumentFragment();
        for (const child of Array.from(el.childNodes)) {
          const cleanedChild = walk(child);
          if (cleanedChild) frag.appendChild(cleanedChild);
        }
        return frag;
      }
    } else if (tag === 'IMG') {
      const src = unwrapProxy(el.getAttribute('src') || '');
      if (!/^(https:\/\/|\/api\/cms\/media\/file\/)/i.test(src)) {
        return null;
      }
      cleanEl.setAttribute('src', src);
      cleanEl.setAttribute('alt', (el.getAttribute('alt') || 'Article image').slice(0, 250));
      const mediaId = el.getAttribute('data-wp-media-id') || (el.className.match(/\bwp-image-(\d+)\b/)?.[1] || '');
      if (/^\d+$/.test(mediaId)) {
        cleanEl.setAttribute('data-wp-media-id', mediaId);
      }
    } else if (tag === 'TH' || tag === 'TD') {
      const colspan = el.getAttribute('colspan');
      if (colspan && /^\d{1,2}$/.test(colspan)) {
        cleanEl.setAttribute('colspan', colspan);
      }
    }

    for (const child of Array.from(el.childNodes)) {
      const cleanedChild = walk(child);
      if (cleanedChild) cleanEl.appendChild(cleanedChild);
    }

    return cleanEl;
  };

  const outContainer = document.createElement('div');
  for (const child of Array.from(root.childNodes)) {
    const cleaned = walk(child);
    if (cleaned) outContainer.appendChild(cleaned);
  }
  return outContainer.innerHTML.trim();
}

export function extractPlainTextFromHtml(html: string): string {
  if (!html) return '';
  if (typeof window !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function computeRichTextCounts(html: string): { wordCount: number; charCount: number } {
  const plain = extractPlainTextFromHtml(html);
  if (!plain) return { wordCount: 0, charCount: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  // Use Intl.Segmenter when available for accurate Nepali Devanagari grapheme clusters
  let chars = Array.from(plain).length;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    chars = Array.from(segmenter.segment(plain)).length;
  }
  return { wordCount: words, charCount: chars };
}
