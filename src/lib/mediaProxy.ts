import { sanitizeClientRichHtml } from './cmsOfflineDb';

export function escapePlainTextHtml(text?: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toProxiedWpImageUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim().replace(/&amp;/g, '&');
  if (url.startsWith('/wp-content/')) {
    url = `https://www.shivapaswan.com.np${url}`;
  } else if (/^http:\/\/(www\.)?shivapaswan\.com\.np\/wp-content\//i.test(url)) {
    url = url.replace(/^http:\/\//i, 'https://');
  }

  if (/^https:\/\/(www\.)?shivapaswan\.com\.np\/wp-content\//i.test(url)) {
    return `/api/media-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

/**
 * Sanitizes article HTML on the client (blocking XSS from offline cache/storage)
 * and ensures inline WordPress <img> tags route through /api/media-proxy
 * so hotlink protection on shivapaswan.com.np never blocks content images.
 */
export function normalizeArticleImagesHtml(html: string): string {
  if (!html) return '';
  const sanitized = typeof window !== 'undefined' ? sanitizeClientRichHtml(html) : html;
  return sanitized.replace(/<img\s+([^>]*?)>/gi, (fullTag, attrs: string) => {
    const lazyMatch = attrs.match(
      /\bdata-(?:lazy-src|src|orig-file|large-file)\s*=\s*(["'])([^"']+)\1/i
    );
    const srcMatch = attrs.match(/\bsrc\s*=\s*(["'])([^"']+)\1/i);
    const candidate =
      lazyMatch?.[2] && !lazyMatch[2].startsWith('data:')
        ? lazyMatch[2]
        : srcMatch?.[2] || '';

    if (!candidate) return fullTag;

    const finalSrc = toProxiedWpImageUrl(candidate);
    if (!finalSrc || /^(javascript|vbscript):/i.test(finalSrc)) return '';

    const cleanedAttrs = attrs
      .replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\bsrcset\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\bsizes\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\bdata-(?:lazy-)?src(?:set)?\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\breferrerpolicy\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s*\/\s*$/, '')
      .trim();

    return `<img src="${finalSrc}" referrerpolicy="no-referrer" ${cleanedAttrs} />`;
  });
}
