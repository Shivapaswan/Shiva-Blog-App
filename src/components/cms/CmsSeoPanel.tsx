import { CheckCircle2, Globe, Search, Share2 } from 'lucide-react';

interface CmsSeoPanelProps {
  articleTitle: string;
  excerpt: string;
  wordCount: number;
  featuredImageUrl?: string;
  seoTitle: string;
  seoDescription: string;
  focusKeyword: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
  onChange: (patch: {
    seoTitle?: string;
    seoDescription?: string;
    focusKeyword?: string;
    canonicalUrl?: string;
    ogTitle?: string;
    ogDescription?: string;
    ogImageUrl?: string;
  }) => void;
}

export function CmsSeoPanel({
  articleTitle,
  excerpt,
  wordCount,
  featuredImageUrl,
  seoTitle,
  seoDescription,
  focusKeyword,
  canonicalUrl,
  ogTitle,
  ogDescription,
  ogImageUrl,
  onChange,
}: CmsSeoPanelProps) {
  const effectiveTitle = seoTitle.trim() || articleTitle.trim() || 'Article Title Preview | Shiva Blog';
  const effectiveDesc =
    seoDescription.trim() ||
    excerpt.trim() ||
    'Write a clear meta description (120–160 characters) for better ranking on Google Nepal search results.';
  const effectiveSlug = (articleTitle || 'article-notice')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  const kwLower = focusKeyword.trim().toLowerCase();
  const checks = [
    {
      label: 'SEO Title length optimal (30–60 chars)',
      ok: effectiveTitle.length >= 30 && effectiveTitle.length <= 65,
    },
    {
      label: 'Meta Description length optimal (110–160 chars)',
      ok: effectiveDesc.length >= 110 && effectiveDesc.length <= 165,
    },
    {
      label: 'Focus Keyword appears in SEO Title',
      ok: Boolean(kwLower && effectiveTitle.toLowerCase().includes(kwLower)),
    },
    {
      label: 'Article length >= 300 words',
      ok: wordCount >= 300,
    },
    {
      label: 'Featured or Social OG image configured',
      ok: Boolean(ogImageUrl.trim() || featuredImageUrl),
    },
  ];
  const scorePct = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-2.5">
          <Search className="w-5 h-5 text-orange-700 dark:text-[#d1881f]" />
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            SEO & Social Meta
          </h3>
        </div>

        <div className="text-xs font-bold font-mono-num text-orange-700 dark:text-[#d1881f]">
          SEO Readiness: {scorePct}/100
        </div>
      </div>

      {/* Google Search Snippet Live Preview */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-1.5">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <Globe className="w-3.5 h-3.5 text-emerald-600" />
          <span className="truncate">
            {canonicalUrl.trim() || `https://www.shivapaswan.com.np/${effectiveSlug}/`}
          </span>
        </div>
        <p className="text-base font-bold text-blue-700 dark:text-blue-400 leading-snug line-clamp-1">
          {effectiveTitle}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
          {effectiveDesc}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>SEO Title</span>
            <span className="font-mono-num">{seoTitle.length}/60</span>
          </div>
          <input
            type="text"
            maxLength={160}
            value={seoTitle}
            onChange={(e) => onChange({ seoTitle: e.target.value })}
            placeholder={articleTitle || 'Custom Google search title'}
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Focus Keyword
          </label>
          <input
            type="text"
            maxLength={120}
            value={focusKeyword}
            onChange={(e) => onChange({ focusKeyword: e.target.value })}
            placeholder="e.g. Lok Sewa Vacancy 2083, SEE Result 2082"
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Meta Description</span>
            <span className="font-mono-num">{seoDescription.length}/160</span>
          </div>
          <textarea
            rows={2}
            maxLength={320}
            value={seoDescription}
            onChange={(e) => onChange({ seoDescription: e.target.value })}
            placeholder="Concise summary with focus keyword for Nepal searchers..."
            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Canonical URL
          </label>
          <input
            type="url"
            maxLength={500}
            value={canonicalUrl}
            onChange={(e) => onChange({ canonicalUrl: e.target.value })}
            placeholder="https://www.shivapaswan.com.np/..."
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Open Graph Social Preview Inputs */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
          <Share2 className="w-4 h-4 text-orange-700 dark:text-[#d1881f]" />
          <span>Open Graph (Facebook / X / WhatsApp Share Card)</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            maxLength={160}
            value={ogTitle}
            onChange={(e) => onChange({ ogTitle: e.target.value })}
            placeholder="OG Social Title (defaults to SEO Title)"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />
          <input
            type="url"
            maxLength={600}
            value={ogImageUrl}
            onChange={(e) => onChange({ ogImageUrl: e.target.value })}
            placeholder={featuredImageUrl || 'OG Image URL (defaults to Featured Image)'}
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            maxLength={320}
            value={ogDescription}
            onChange={(e) => onChange({ ogDescription: e.target.value })}
            placeholder="OG Social Description (defaults to Meta Description)"
            className="md:col-span-2 min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
        {checks.map((c) => (
          <div key={c.label} className="flex items-center gap-2 text-xs">
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                c.ok ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-700'
              }`}
            />
            <span className={c.ok ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-500'}>
              {c.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
