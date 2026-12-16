import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Building2,
  CalendarClock,
  ExternalLink,
  GraduationCap,
  Share2,
  Users,
} from 'lucide-react';
import type { BlogArticle, UserProfileData } from '../types/blog';
import { ArticleCard, formatNepaliFriendlyDate } from './ArticleCard';
import { ArticleCommentsSection } from './ArticleCommentsSection';
import { ImageWithFallback } from './ImageWithFallback';
import { escapePlainTextHtml, normalizeArticleImagesHtml } from '../lib/mediaProxy';
import { rankRelatedByInterests } from '../lib/readingInterests';

interface JobDetailScreenProps {
  job: BlogArticle;
  relatedArticles?: BlogArticle[];
  isBookmarked: boolean;
  bookmarkedIds?: Set<number>;
  cachedImageUrl?: string;
  userProfile: UserProfileData | null;
  isOffline?: boolean;
  onOpenAuth: () => void;
  onClose: () => void;
  onOpenArticle?: (article: BlogArticle) => void;
  onToggleBookmark: (article: BlogArticle) => void;
}

export function JobDetailScreen({
  job,
  relatedArticles = [],
  isBookmarked,
  bookmarkedIds = new Set<number>(),
  cachedImageUrl,
  userProfile,
  isOffline = false,
  onOpenAuth,
  onClose,
  onOpenArticle,
  onToggleBookmark,
}: JobDetailScreenProps) {
  const v = job.vacancy;
  const [fetchedRelated, setFetchedRelated] = useState<BlogArticle[]>([]);
  const [extraRelated, setExtraRelated] = useState<BlogArticle[]>([]);
  const [visibleRelatedCount, setVisibleRelatedCount] = useState(4);
  const [relatedPage, setRelatedPage] = useState(1);
  const [hasMoreRelatedRemote, setHasMoreRelatedRemote] = useState(!isOffline);
  const [loadingMoreRelated, setLoadingMoreRelated] = useState(false);

  useEffect(() => {
    setExtraRelated([]);
    setVisibleRelatedCount(4);
    setRelatedPage(1);
    setHasMoreRelatedRemote(!isOffline);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (relatedArticles.length >= 4 || isOffline) {
      setFetchedRelated([]);
      return;
    }
    const primaryCatId = job.categories[0]?.id;
    const url = primaryCatId
      ? `/api/wp/posts?category=${primaryCatId}&per_page=8`
      : '/api/wp/posts?per_page=8';
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then(async (data) => {
        const list = ((data?.articles || []) as BlogArticle[]).filter((a) => a.id !== job.id);
        if (list.length > 0) {
          setFetchedRelated(list);
          return;
        }
        if (primaryCatId) {
          const fallbackRes = await fetch('/api/wp/posts?per_page=8').catch(() => null);
          const fallbackData = fallbackRes?.ok ? await fallbackRes.json().catch(() => null) : null;
          const fallbackList = ((fallbackData?.articles || []) as BlogArticle[]).filter(
            (a) => a.id !== job.id
          );
          setFetchedRelated(fallbackList);
        }
      })
      .catch(() => {});
  }, [job.id, job.categories, relatedArticles.length, isOffline]);

  const effectiveRelated = rankRelatedByInterests(job, [
    ...relatedArticles,
    ...fetchedRelated,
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
        const incoming = (data?.articles || []).filter((a) => a.id !== job.id);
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
    if (navigator.share) {
      try {
        await navigator.share({ title: job.title, url: job.link });
        return;
      } catch {
        // ignore cancel
      }
    }
    await navigator.clipboard.writeText(job.link).catch(() => {});
  }

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 pb-24 sm:pb-12">
      <div className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-2 -ml-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-orange-700"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share job notice"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onToggleBookmark(job)}
              className={`min-h-[44px] px-3.5 rounded-xl border inline-flex items-center gap-1.5 text-xs font-bold ${
                isBookmarked
                  ? 'bg-[#d1881f] border-[#d1881f] text-slate-950'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#d1881f]'
              }`}
            >
              {isBookmarked ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
              <span>{isBookmarked ? 'Saved' : 'Save Offline'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="text-orange-700 dark:text-orange-400 font-semibold">
              {job.categories.map((c) => c.name).join(' / ') || 'Notice'}
            </span>
            <span aria-hidden="true">·</span>
            <time dateTime={job.date} className="font-mono-num">
              Published {formatNepaliFriendlyDate(job.date)}
            </time>
          </div>
          <h1
            className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            {job.title}
          </h1>
        </div>

        {/* Structured Vacancy Overview — shown ONLY for genuine vacancy posts */}
        {v && (
          <div className="rounded-2xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/50 dark:bg-orange-950/20 p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-orange-800 dark:text-orange-300">
              Vacancy Specifications
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="flex items-start gap-3">
                <Building2 className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Organization</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{v.organization}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <CalendarClock className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Application Deadline</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 font-mono-num">{v.deadline}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <GraduationCap className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Required Qualification</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{v.qualification}</p>
                </div>
              </div>

              {v.postsCount && (
                <div className="flex items-start gap-3">
                  <Users className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Vacancy Count</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 font-mono-num">{v.postsCount}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-orange-200/70 dark:border-orange-900/40 flex flex-wrap gap-2.5">
              {v.officialLinks.map((lnk) => (
                <a
                  key={lnk.url}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <span className="truncate max-w-[240px]">{lnk.label}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="aspect-[16/9] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
          <ImageWithFallback
            src={job.featuredImage}
            cachedSrc={cachedImageUrl}
            alt={job.title}
            className="w-full h-full object-cover"
          />
        </div>

        <div
          className="article-prose"
          dangerouslySetInnerHTML={{
            __html: normalizeArticleImagesHtml(job.contentHtml || `<p>${escapePlainTextHtml(job.excerpt)}</p>`),
          }}
        />

        <ArticleCommentsSection
          postId={job.id}
          userProfile={userProfile}
          isOffline={isOffline}
          onOpenAuth={onOpenAuth}
        />

        {visibleRelated.length > 0 && onOpenArticle && (
          <section className="mt-10 pt-8 border-t border-slate-200 dark:border-slate-800 space-y-5">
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
      </div>
    </div>
  );
}
