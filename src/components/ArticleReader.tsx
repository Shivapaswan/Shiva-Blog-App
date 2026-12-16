import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  Share2,
  Briefcase,
  GraduationCap,
} from 'lucide-react';
import type { BlogArticle, UserProfileData } from '../types/blog';
import { formatNepaliFriendlyDate, ArticleCard } from './ArticleCard';
import { ArticleCommentsSection } from './ArticleCommentsSection';
import { ImageWithFallback } from './ImageWithFallback';
import { escapePlainTextHtml, normalizeArticleImagesHtml } from '../lib/mediaProxy';
import { rankRelatedByInterests } from '../lib/readingInterests';

interface ArticleReaderProps {
  article: BlogArticle;
  relatedArticles: BlogArticle[];
  isBookmarked: boolean;
  cachedImageUrl?: string;
  bookmarkedIds: Set<number>;
  userProfile: UserProfileData | null;
  isOffline?: boolean;
  onOpenAuth: () => void;
  onClose: () => void;
  onOpenArticle: (article: BlogArticle) => void;
  onToggleBookmark: (article: BlogArticle) => void;
}

export function ArticleReader({
  article,
  relatedArticles,
  isBookmarked,
  cachedImageUrl,
  bookmarkedIds,
  userProfile,
  isOffline = false,
  onOpenAuth,
  onClose,
  onOpenArticle,
  onToggleBookmark,
}: ArticleReaderProps) {
  const [fullArticle, setFullArticle] = useState<BlogArticle>(article);
  const [copied, setCopied] = useState(false);
  const [fallbackRelated, setFallbackRelated] = useState<BlogArticle[]>([]);
  const [extraRelated, setExtraRelated] = useState<BlogArticle[]>([]);
  const [visibleRelatedCount, setVisibleRelatedCount] = useState(4);
  const [relatedPage, setRelatedPage] = useState(1);
  const [hasMoreRelatedRemote, setHasMoreRelatedRemote] = useState(!isOffline);
  const [loadingMoreRelated, setLoadingMoreRelated] = useState(false);

  useEffect(() => {
    setFullArticle(article);
    setExtraRelated([]);
    setVisibleRelatedCount(4);
    setRelatedPage(1);
    setHasMoreRelatedRemote(!isOffline);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Fetch fresh full post if opened from lightweight bookmark/notification
    if (!article.contentHtml || article.contentHtml.length < 40) {
      fetch(`/api/wp/posts/${article.id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.article) setFullArticle(data.article);
        })
        .catch(() => {
          // Keep cached content offline
        });
    }

    if (relatedArticles.length < 4 && !isOffline) {
      const catId = article.categories[0]?.id;
      const url = catId ? `/api/wp/posts?category=${catId}&per_page=8` : '/api/wp/posts?per_page=8';
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then(async (data) => {
          const list = ((data?.articles || []) as BlogArticle[]).filter((a) => a.id !== article.id);
          if (list.length > 0) {
            setFallbackRelated(list);
            return;
          }
          if (catId) {
            const recentRes = await fetch('/api/wp/posts?per_page=8').catch(() => null);
            const recentJson = recentRes?.ok ? await recentRes.json().catch(() => null) : null;
            const recentList = ((recentJson?.articles || []) as BlogArticle[]).filter(
              (a) => a.id !== article.id
            );
            setFallbackRelated(recentList);
          }
        })
        .catch(() => {});
    } else {
      setFallbackRelated([]);
    }
  }, [article, relatedArticles.length, isOffline]);

  const effectiveRelated = rankRelatedByInterests(fullArticle, [
    ...relatedArticles,
    ...fallbackRelated,
    ...extraRelated,
  ]);
  const visibleRelated = effectiveRelated.slice(0, visibleRelatedCount);
  const canLoadMoreRelated =
    effectiveRelated.length > visibleRelatedCount || (!isOffline && hasMoreRelatedRemote);

  async function handleLoadMoreRelated() {
    if (effectiveRelated.length >= visibleRelatedCount + 4 || isOffline || !hasMoreRelatedRemote) {
      setVisibleRelatedCount((prev) => prev + 4);
      return;
    }
    setLoadingMoreRelated(true);
    try {
      const nextPage = relatedPage;
      const res = await fetch(`/api/wp/posts?page=${nextPage}&per_page=10`);
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          articles?: BlogArticle[];
          totalPages?: number;
        } | null;
        const incoming = (data?.articles || []).filter((a) => a.id !== fullArticle.id);
        setExtraRelated((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...incoming.filter((p) => !seen.has(p.id))];
        });
        setRelatedPage(nextPage + 1);
        setHasMoreRelatedRemote(nextPage < (data?.totalPages || 1));
      } else {
        setHasMoreRelatedRemote(false);
      }
      setVisibleRelatedCount((prev) => prev + 4);
    } catch {
      setHasMoreRelatedRemote(false);
    } finally {
      setLoadingMoreRelated(false);
    }
  }

  async function handleShare() {
    const shareData = {
      title: fullArticle.title,
      text: fullArticle.excerpt || fullArticle.title,
      url: fullArticle.link,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // User cancelled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(fullArticle.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  }

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 pb-24 sm:pb-12">
      {/* Sticky Reader Action Bar */}
      <div className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-2 -ml-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-orange-700 dark:hover:text-orange-400 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share article"
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-orange-400 dark:hover:border-orange-700 inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span className="hidden sm:inline">Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Share</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onToggleBookmark(fullArticle)}
              aria-label={isBookmarked ? 'Remove saved article' : 'Save article offline'}
              className={`min-h-[44px] px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                isBookmarked
                  ? 'bg-[#d1881f] border-[#d1881f] text-slate-950'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#d1881f]'
              }`}
            >
              {isBookmarked ? (
                <>
                  <BookmarkCheck className="w-4 h-4" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-4 h-4" />
                  <span>Save Offline</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Article Content Container */}
      <article className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
        <div className="space-y-4">
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
            <span className="text-orange-700 dark:text-orange-400 font-semibold">
              {fullArticle.categories.map((c) => c.name).join(' / ') || 'Education News'}
            </span>
            <span aria-hidden="true">·</span>
            <time dateTime={fullArticle.date} className="font-mono-num">
              Published {formatNepaliFriendlyDate(fullArticle.date)}
            </time>
            <span aria-hidden="true">·</span>
            <span>By {fullArticle.authorName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{fullArticle.readingTimeMinutes} min read</span>
          </div>

          <h1
            className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-slate-50 leading-tight tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            {fullArticle.title}
          </h1>
        </div>

        {/* Featured Image */}
        <div className="mt-6 aspect-[16/9] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
          <ImageWithFallback
            src={fullArticle.featuredImage}
            cachedSrc={cachedImageUrl}
            alt={fullArticle.title}
            className="w-full h-full object-cover"
          />
        </div>

        {/* Structured Vacancy Summary (if job post) */}
        {fullArticle.vacancy && (
          <section className="mt-6 rounded-2xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/60 dark:bg-orange-950/20 p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-orange-800 dark:text-orange-300">
              <Briefcase className="w-4 h-4" />
              <span>Vacancy Quick Summary</span>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Organization</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {fullArticle.vacancy.organization}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Deadline</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 font-mono-num">
                  {fullArticle.vacancy.deadline}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Qualification</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {fullArticle.vacancy.qualification}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2 pt-2 border-t border-orange-200/70 dark:border-orange-900/40">
              {fullArticle.vacancy.officialLinks.map((lnk) => (
                <a
                  key={lnk.url}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span className="truncate max-w-[220px]">{lnk.label}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              ))}
            </div>
          </section>
        )}

        {/* Structured Result Info (if SEE/NEB/Result post) */}
        {fullArticle.resultInfo && (
          <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <GraduationCap className="w-4 h-4 text-orange-600 dark:text-orange-400" />
              <span>{fullArticle.resultInfo.board} Result Instructions & Official Portals</span>
            </div>
            <ul className="list-disc pl-5 text-sm text-slate-600 dark:text-slate-300 space-y-1">
              {fullArticle.resultInfo.instructions.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-2">
              {fullArticle.resultInfo.officialPortals.map((portal) => (
                <a
                  key={portal.url}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-orange-500 inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>{portal.label}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                </a>
              ))}
            </div>
          </section>
        )}

        {/* Full Sanitized WordPress Content */}
        <div
          className="article-prose mt-7"
          dangerouslySetInnerHTML={{
            __html: normalizeArticleImagesHtml(
              fullArticle.contentHtml ||
                `<p>${escapePlainTextHtml(fullArticle.excerpt) || 'Full content is available on shivapaswan.com.np.'}</p>`
            ),
          }}
        />

        {/* Open Original Website CTA */}
        <div className="mt-10 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Published on Shiva Paswan Official Portal
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-all">
              {fullArticle.link}
            </p>
          </div>
          <a
            href={fullArticle.link}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-[#d1881f] hover:bg-slate-800 dark:hover:bg-[#bc7817] text-white dark:text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Original Website</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {/* Comments (Logged-in users can post) */}
        <ArticleCommentsSection
          postId={fullArticle.id}
          userProfile={userProfile}
          isOffline={isOffline}
          onOpenAuth={onOpenAuth}
        />

        {/* Related Content */}
        {visibleRelated.length > 0 && (
          <section className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Related Content
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Recommended for you
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {visibleRelated.map((rel, i) => (
                <ArticleCard
                  key={rel.id}
                  article={rel}
                  isBookmarked={bookmarkedIds.has(rel.id)}
                  onOpen={onOpenArticle}
                  onToggleBookmark={onToggleBookmark}
                  index={i}
                />
              ))}
            </div>
            {canLoadMoreRelated && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  onClick={handleLoadMoreRelated}
                  disabled={loadingMoreRelated}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#d1881f] text-sm font-bold text-slate-800 dark:text-slate-100 transition-colors disabled:opacity-50"
                >
                  {loadingMoreRelated ? 'Loading more...' : 'Load More'}
                </button>
              </div>
            )}
          </section>
        )}
      </article>
    </div>
  );
}
