import { Bookmark, BookmarkCheck, Clock } from 'lucide-react';
import type { BlogArticle } from '../types/blog';
import { ImageWithFallback } from './ImageWithFallback';

interface ArticleCardProps {
  article: BlogArticle;
  isBookmarked: boolean;
  cachedImageUrl?: string;
  onOpen: (article: BlogArticle) => void;
  onToggleBookmark: (article: BlogArticle) => void;
  index?: number;
}

export function formatNepaliFriendlyDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function ArticleCard({
  article,
  isBookmarked,
  cachedImageUrl,
  onOpen,
  onToggleBookmark,
  index = 0,
}: ArticleCardProps) {
  const primaryCategory = article.categories[0]?.name || 'Education News';

  return (
    <article className="group flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-colors hover:border-orange-300 dark:hover:border-orange-800">
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => onOpen(article)}
          className="w-full h-full block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600"
          aria-label={`Read article: ${article.title}`}
        >
          <ImageWithFallback
            src={article.featuredImage}
            cachedSrc={cachedImageUrl}
            alt={article.title}
            fallbackIndex={index}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleBookmark(article);
          }}
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark article'}
          className="absolute top-2.5 right-2.5 min-h-[44px] min-w-[44px] rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-orange-600 dark:hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600"
        >
          {isBookmarked ? (
            <BookmarkCheck className="w-5 h-5 text-orange-600 dark:text-orange-400" />
          ) : (
            <Bookmark className="w-5 h-5" />
          )}
        </button>
      </div>

      <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="text-orange-700 dark:text-orange-400 font-semibold">
              {primaryCategory}
            </span>
            <span aria-hidden="true">·</span>
            <time dateTime={article.date} className="font-mono-num">
              {formatNepaliFriendlyDate(article.date)}
            </time>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-mono-num">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {article.readingTimeMinutes} min
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpen(article)}
            className="text-left block w-full focus-visible:outline-none focus-visible:underline"
          >
            <h3 className="text-base sm:text-lg font-bold leading-snug text-slate-900 dark:text-slate-100 group-hover:text-orange-700 dark:group-hover:text-orange-400 transition-colors line-clamp-2">
              {article.title}
            </h3>
          </button>

          {article.excerpt && (
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
              {article.excerpt}
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">By {article.authorName}</span>
          <button
            type="button"
            onClick={() => onOpen(article)}
            className="min-h-[36px] px-2 text-orange-700 dark:text-orange-400 font-semibold whitespace-nowrap shrink-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 rounded"
          >
            Read notice
          </button>
        </div>
      </div>
    </article>
  );
}

export function ArticleSkeletonCard() {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="aspect-[16/10] w-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
      <div className="p-5 space-y-3">
        <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-5 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-5 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
      </div>
    </div>
  );
}
