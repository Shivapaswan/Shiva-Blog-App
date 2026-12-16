import { ArrowLeft, HardDriveDownload, Trash2, WifiOff } from 'lucide-react';
import type { BlogArticle, CachedArticleRecord } from '../types/blog';
import { ArticleCard } from './ArticleCard';

interface OfflineArticlesScreenProps {
  cachedFeed: CachedArticleRecord[];
  bookmarks: CachedArticleRecord[];
  isOffline: boolean;
  onBack: () => void;
  onOpenArticle: (article: BlogArticle) => void;
  onToggleBookmark: (article: BlogArticle) => void;
  onClearFeedCache: () => void;
}

export function OfflineArticlesScreen({
  cachedFeed,
  bookmarks,
  isOffline,
  onBack,
  onOpenArticle,
  onToggleBookmark,
  onClearFeedCache,
}: OfflineArticlesScreenProps) {
  const bookmarkedIds = new Set(bookmarks.map((b) => b.id));
  const merged = new Map<number, CachedArticleRecord>();
  for (const b of bookmarks) merged.set(b.id, b);
  for (const c of cachedFeed) {
    if (!merged.has(c.id)) merged.set(c.id, c);
  }
  const allOffline = Array.from(merged.values());

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              Offline Articles Cache
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Recently viewed feed articles and saved bookmarks stored locally for reading without internet.
            </p>
          </div>
          {cachedFeed.length > 0 && (
            <button
              type="button"
              onClick={onClearFeedCache}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-red-400 inline-flex items-center gap-2 self-start sm:self-auto"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Feed Cache</span>
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <HardDriveDownload className="w-4 h-4 text-orange-600 dark:text-orange-400" />
          <span className="font-mono-num">{allOffline.length}</span> articles readable offline
        </span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
        <span>
          <span className="font-mono-num font-semibold">{bookmarks.length}</span> pinned bookmarks with images
        </span>
        {isOffline && (
          <>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
              <WifiOff className="w-4 h-4" />
              <span>Offline mode active</span>
            </span>
          </>
        )}
      </div>

      {allOffline.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No articles are cached yet. Browse the Home feed while online to cache articles automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {allOffline.map((article, idx) => (
            <ArticleCard
              key={article.id}
              article={article}
              isBookmarked={bookmarkedIds.has(article.id)}
              cachedImageUrl={article.cachedImageDataUrl}
              onOpen={onOpenArticle}
              onToggleBookmark={onToggleBookmark}
              index={idx}
            />
          ))}
        </div>
      )}
    </section>
  );
}
