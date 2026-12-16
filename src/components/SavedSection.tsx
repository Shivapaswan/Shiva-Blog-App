import { Bookmark, Cloud, HardDriveDownload, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import type { BlogArticle, CachedArticleRecord } from '../types/blog';
import { ArticleCard } from './ArticleCard';

interface SavedSectionProps {
  bookmarks: CachedArticleRecord[];
  isSignedIn: boolean;
  isOffline: boolean;
  syncing: boolean;
  pendingCount: number;
  onOpenArticle: (article: BlogArticle) => void;
  onRemoveBookmark: (article: BlogArticle) => void;
  onSyncNow: () => void;
}

export function SavedSection({
  bookmarks,
  isSignedIn,
  isOffline,
  syncing,
  pendingCount,
  onOpenArticle,
  onRemoveBookmark,
  onSyncNow,
}: SavedSectionProps) {
  const bookmarkedIds = new Set(bookmarks.map((b) => b.id));
  const cachedImagesCount = bookmarks.filter((b) => Boolean(b.cachedImageDataUrl)).length;

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
            Saved & Offline Reading
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Articles and cached images stored locally in IndexedDB so you can read anytime without internet.
          </p>
        </div>

        {isSignedIn && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing || isOffline}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Cloud Bookmarks'}</span>
          </button>
        )}
      </div>

      {/* Offline & Sync Summary Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <HardDriveDownload className="w-4 h-4 text-orange-600 dark:text-orange-400" />
            <span className="font-mono-num">{bookmarks.length}</span> saved offline
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span>
            <span className="font-mono-num font-semibold">{cachedImagesCount}</span> cached images
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span className="inline-flex items-center gap-1.5">
            {isOffline ? (
              <>
                <WifiOff className="w-4 h-4 text-amber-600" />
                <span>Offline mode active</span>
              </>
            ) : isSignedIn ? (
              <>
                <Cloud className="w-4 h-4 text-emerald-600" />
                <span>
                  {pendingCount > 0
                    ? `${pendingCount} pending sync`
                    : 'Synced with your account'}
                </span>
              </>
            ) : (
              <span>Guest local storage (Sign in to sync across devices)</span>
            )}
          </span>
        </div>
      </div>

      {bookmarks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center mx-auto">
            <Bookmark className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            No saved articles yet
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Tap the bookmark icon on any news, Lok Sewa vacancy, or exam notice to save its full content and image for offline reading.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {bookmarks.map((item, idx) => (
            <div key={item.id} className="flex flex-col gap-2">
              <ArticleCard
                article={item}
                isBookmarked={bookmarkedIds.has(item.id)}
                cachedImageUrl={item.cachedImageDataUrl}
                onOpen={onOpenArticle}
                onToggleBookmark={onRemoveBookmark}
                index={idx}
              />
              <button
                type="button"
                onClick={() => onRemoveBookmark(item)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove from Offline Library</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
