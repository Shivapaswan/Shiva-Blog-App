import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  ExternalLink,
  Eye,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  PenSquare,
  Plus,
  Search,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { WpCategory } from '../../types/blog';
import type {
  CmsArticle,
  CmsArticleStatus,
  CmsMediaItem,
  CmsRoleAssignment,
  WpConnectorStatus,
} from '../../types/cms';
import { formatNepaliFriendlyDate } from '../ArticleCard';
import {
  addEditorialCommentToArticle,
  deleteCloudCmsArticle,
  deriveSubmissionHistory,
  getArticleMediaUrls,
  getCmsAuthorKey,
  isOwnCmsArticle,
  isReviewerRole,
} from '../../lib/cmsFirebase';
import { sanitizeClientRichHtml } from '../../lib/cmsOfflineDb';

interface CmsArticlesManagerProps {
  actor: CmsRoleAssignment;
  wpStatus?: WpConnectorStatus;
  articles: CmsArticle[];
  mediaItems?: CmsMediaItem[];
  categories: WpCategory[];
  selectedAuthorKey?: string;
  onSelectAuthorKey?: (authorKey: string) => void;
  onViewAuthorMedia?: (authorKey: string, wpAuthorId?: number) => void;
  onLoadAuthorFromWp?: (wpAuthorId: number) => Promise<void>;
  wpTotalPosts?: number;
  wpLoadedPages?: number;
  wpTotalPages?: number;
  wpPublicOnly?: boolean;
  loadingMoreWp?: boolean;
  onLoadNextWpPage?: () => void;
  onLoadAllWpPosts?: () => void;
  onSearchWpServer?: (term: string) => void;
  onOpenSyncTab?: () => void;
  onCreateNew: () => void;
  onEditArticle: (article: CmsArticle) => void;
  onArticleUpdated?: (article: CmsArticle) => void;
  onArticleDeleted: (id: string) => void;
}

const PAGE_SIZE = 12;

export function CmsArticlesManager({
  actor,
  wpStatus,
  articles,
  mediaItems = [],
  categories,
  selectedAuthorKey: controlledAuthorKey,
  onSelectAuthorKey,
  onViewAuthorMedia,
  onLoadAuthorFromWp,
  wpTotalPosts = 0,
  wpLoadedPages = 0,
  wpTotalPages = 1,
  wpPublicOnly = false,
  loadingMoreWp = false,
  onLoadNextWpPage,
  onLoadAllWpPosts,
  onSearchWpServer,
  onOpenSyncTab,
  onCreateNew,
  onEditArticle,
  onArticleUpdated,
  onArticleDeleted,
}: CmsArticlesManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CmsArticleStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [internalAuthorKey, setInternalAuthorKey] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated_desc' | 'updated_asc' | 'title_asc' | 'title_desc' | 'words'>('updated_desc');
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadingAuthorWp, setLoadingAuthorWp] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewArticle, setPreviewArticle] = useState<CmsArticle | null>(null);
  const [historyArticle, setHistoryArticle] = useState<CmsArticle | null>(null);
  const [historyCommentText, setHistoryCommentText] = useState('');
  const [postingHistoryComment, setPostingHistoryComment] = useState(false);
  const [previewLightbox, setPreviewLightbox] = useState<{
    url: string;
    articleTitle: string;
    authorName: string;
  } | null>(null);

  const activeAuthorKey = controlledAuthorKey ?? internalAuthorKey;
  const setActiveAuthorKey = (nextKey: string) => {
    setInternalAuthorKey(nextKey);
    onSelectAuthorKey?.(nextKey);
    setPage(1);
  };

  const catNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const authorsList = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; wpAuthorId?: number; articleCount: number; mediaCount: number }
    >();
    for (const a of articles) {
      const key = getCmsAuthorKey(a, actor.uid, wpStatus?.wpUserId);
      const existing = map.get(key);
      if (existing) {
        existing.articleCount += 1;
        if (!existing.wpAuthorId && a.wpAuthorId) existing.wpAuthorId = a.wpAuthorId;
      } else {
        map.set(key, {
          key,
          name: a.authorName || 'Author',
          wpAuthorId: a.wpAuthorId,
          articleCount: 1,
          mediaCount: 0,
        });
      }
    }
    for (const m of mediaItems) {
      const key = getCmsAuthorKey(m, actor.uid, wpStatus?.wpUserId);
      const existing = map.get(key);
      if (existing) {
        existing.mediaCount += 1;
      } else {
        map.set(key, {
          key,
          name: m.authorName || 'Author',
          wpAuthorId: m.wpAuthorId,
          articleCount: 0,
          mediaCount: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.articleCount - a.articleCount);
  }, [articles, mediaItems, actor.uid, wpStatus?.wpUserId]);

  const effectiveAuthorKey = useMemo(() => {
    if (activeAuthorKey === 'all' || activeAuthorKey === 'mine') return activeAuthorKey;
    if (authorsList.length > 0 && !authorsList.some((au) => au.key === activeAuthorKey)) {
      return 'all';
    }
    return activeAuthorKey;
  }, [activeAuthorKey, authorsList]);

  const selectedAuthorInfo = useMemo(
    () =>
      effectiveAuthorKey !== 'all' && effectiveAuthorKey !== 'mine'
        ? authorsList.find((a) => a.key === effectiveAuthorKey) || null
        : null,
    [effectiveAuthorKey, authorsList]
  );

  const myArticlesCount = useMemo(
    () => articles.filter((a) => isOwnCmsArticle(a, actor, wpStatus?.wpUserId)).length,
    [articles, actor, wpStatus?.wpUserId]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles
      .filter((a) => {
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && !a.categoryIds.includes(Number(categoryFilter))) {
          return false;
        }
        if (effectiveAuthorKey === 'mine') {
          if (!isOwnCmsArticle(a, actor, wpStatus?.wpUserId)) return false;
        } else if (effectiveAuthorKey !== 'all') {
          const key = getCmsAuthorKey(a, actor.uid, wpStatus?.wpUserId);
          if (key !== effectiveAuthorKey) return false;
        }
        if (q) {
          const hay = `${a.title} ${a.excerpt} ${a.authorName} ${a.tagNames.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'title_asc') return a.title.localeCompare(b.title);
        if (sortBy === 'title_desc') return b.title.localeCompare(a.title);
        if (sortBy === 'words') return b.wordCount - a.wordCount;
        if (sortBy === 'updated_asc') {
          return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [
    articles,
    statusFilter,
    categoryFilter,
    effectiveAuthorKey,
    searchQuery,
    sortBy,
    actor,
    wpStatus?.wpUserId,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  async function handleConfirmDelete(article: CmsArticle) {
    setErrorMsg(null);
    setDeletingId(article.id);
    try {
      await deleteCloudCmsArticle(article, actor);
      setConfirmDeleteId(null);
      onArticleDeleted(article.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove article.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleFetchAuthorWp(wpAuthorId: number) {
    if (!onLoadAuthorFromWp || loadingAuthorWp) return;
    setLoadingAuthorWp(true);
    try {
      await onLoadAuthorFromWp(wpAuthorId);
    } finally {
      setLoadingAuthorWp(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* WordPress Sync Status & Batch Loader Banner */}
      {wpTotalPosts > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <p className="font-bold text-slate-900 dark:text-slate-100">
              Published Archive: {articles.length} loaded of {wpTotalPosts} total posts on shivapaswan.com.np
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              {wpPublicOnly
                ? 'Showing published posts. Connect your Account in Sync & Alerts to also load Draft, Pending, Rejected, and Private posts.'
                : `Authenticated CMS active · Page ${wpLoadedPages} of ${wpTotalPages}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {wpPublicOnly && onOpenSyncTab && (
              <button
                type="button"
                onClick={onOpenSyncTab}
                className="min-h-[38px] px-3.5 rounded-xl border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-[#d1881f] text-xs font-bold"
              >
                Connect Account
              </button>
            )}
            {wpLoadedPages < wpTotalPages && onLoadNextWpPage && (
              <button
                type="button"
                disabled={loadingMoreWp}
                onClick={onLoadNextWpPage}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {loadingMoreWp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
                <span>Load Next 100</span>
              </button>
            )}
            {wpLoadedPages < wpTotalPages && onLoadAllWpPosts && (
              <button
                type="button"
                disabled={loadingMoreWp}
                onClick={onLoadAllWpPosts}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {loadingMoreWp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
                <span>Load All ({wpTotalPosts})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim() && onSearchWpServer) {
                    onSearchWpServer(searchQuery.trim());
                  }
                }}
                placeholder="Search loaded posts, author name, or press Enter to query server..."
                className="w-full min-h-[42px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            {searchQuery.trim() && onSearchWpServer && (
              <button
                type="button"
                disabled={loadingMoreWp}
                onClick={() => onSearchWpServer(searchQuery.trim())}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold whitespace-nowrap"
              >
                Search
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onCreateNew}
            className="min-h-[42px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Article</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | CmsArticleStatus);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
          >
            <option value="all">All Statuses ({articles.length})</option>
            <option value="draft">Drafts</option>
            <option value="pending">Pending Review</option>
            <option value="published">Published</option>
            <option value="rejected">Rejected</option>
            <option value="scheduled">Scheduled</option>
            <option value="private">Private</option>
          </select>

          <select
            aria-label="Filter by writer or author"
            value={effectiveAuthorKey}
            onChange={(e) => {
              const nextKey = e.target.value;
              setActiveAuthorKey(nextKey);
              const found = authorsList.find((au) => au.key === nextKey);
              if (found?.wpAuthorId && onLoadAuthorFromWp) {
                handleFetchAuthorWp(found.wpAuthorId);
              }
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
          >
            <option value="all">All Writers / Authors ({authorsList.length})</option>
            <option value="mine">My Content Only ({myArticlesCount})</option>
            {authorsList.map((au) => (
              <option key={au.key} value={au.key}>
                {au.name} ({au.articleCount} articles · {au.mediaCount} media)
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort articles"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'updated_desc' | 'updated_asc' | 'title_asc' | 'title_desc' | 'words');
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
          >
            <option value="updated_desc">Sort: Date (Newest)</option>
            <option value="updated_asc">Sort: Date (Oldest)</option>
            <option value="title_asc">Sort: Title (A–Z)</option>
            <option value="title_desc">Sort: Title (Z–A)</option>
            <option value="words">Sort: Word Count</option>
          </select>
        </div>
      </div>

      {/* Selected Writer Portfolio Banner */}
      {selectedAuthorInfo && (
        <div className="rounded-2xl border border-orange-200 dark:border-orange-900/70 bg-orange-50/70 dark:bg-orange-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#d1881f] text-slate-950 flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="text-xs space-y-0.5">
              <p className="font-bold text-slate-900 dark:text-slate-50 text-sm">
                Writer: {selectedAuthorInfo.name}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                Showing {filtered.length} article(s) and {selectedAuthorInfo.mediaCount} media item(s) for this writer.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedAuthorInfo.wpAuthorId && onLoadAuthorFromWp && (
              <button
                type="button"
                disabled={loadingAuthorWp}
                onClick={() => handleFetchAuthorWp(selectedAuthorInfo.wpAuthorId!)}
                className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
              >
                {loadingAuthorWp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5" />
                )}
                <span>Sync Author Content &amp; Media</span>
              </button>
            )}
            {onViewAuthorMedia && (
              <button
                type="button"
                onClick={() => onViewAuthorMedia(selectedAuthorInfo.key, selectedAuthorInfo.wpAuthorId)}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>View Media ({selectedAuthorInfo.mediaCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveAuthorKey('all')}
              className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              Show All Authors
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Article Rows */}
      {pageItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            No matching CMS articles
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adjust your filters, click Search above, or create a new article.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {pageItems.map((article) => {
            const isReviewer = isReviewerRole(actor.role, wpStatus?.capabilities);
            const isOwn = isOwnCmsArticle(article, actor, wpStatus?.wpUserId);
            const canDeletePublished =
              isReviewer ||
              actor.role === 'author' ||
              Boolean(wpStatus?.capabilities?.canDeletePublishedPosts);
            const canEdit =
              isReviewer ||
              (isOwn &&
                (article.status !== 'published' ||
                  actor.role === 'author' ||
                  Boolean(wpStatus?.capabilities?.canPublishPosts)));
            const canDelete =
              actor.role === 'administrator' ||
              actor.role === 'content_writer_manager' ||
              (isOwn &&
                (article.status !== 'published' || canDeletePublished));

            const articleMediaUrls = getArticleMediaUrls(article);
            const articleAuthorKey = getCmsAuthorKey(article, actor.uid, wpStatus?.wpUserId);

            return (
              <div
                key={article.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                        {article.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveAuthorKey(articleAuthorKey);
                          if (article.wpAuthorId && onLoadAuthorFromWp) {
                            handleFetchAuthorWp(article.wpAuthorId);
                          }
                        }}
                        className="font-semibold text-slate-700 dark:text-slate-200 hover:text-orange-700 dark:hover:text-[#d1881f] hover:underline"
                      >
                        {article.authorName}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        {formatNepaliFriendlyDate(article.updatedAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{article.wordCount} words</span>
                      {article.wpPostId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num text-emerald-700 dark:text-emerald-400">
                            Post #{article.wpPostId}
                          </span>
                        </>
                      )}
                      {articleMediaUrls.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                            <ImageIcon className="w-3 h-3 text-[#d1881f]" />
                            <span>{articleMediaUrls.length} media</span>
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                      {article.title}
                    </h3>

                    {article.excerpt && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {article.excerpt}
                      </p>
                    )}

                    {article.categoryIds.length > 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Categories:{' '}
                        {article.categoryIds
                          .map((id) => catNameMap.get(id) || `#${id}`)
                          .join(', ')}
                      </p>
                    )}

                    {/* Article Featured & Inline Media Strip */}
                    {articleMediaUrls.length > 0 && (
                      <div className="pt-1.5 flex flex-wrap items-center gap-2">
                        {articleMediaUrls.slice(0, 6).map((imgUrl, idx) => (
                          <button
                            key={imgUrl}
                            type="button"
                            onClick={() =>
                              setPreviewLightbox({
                                url: imgUrl,
                                articleTitle: article.title,
                                authorName: article.authorName,
                              })
                            }
                            title={`Preview media ${idx + 1} from ${article.title}`}
                            className="relative w-16 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-[#d1881f] bg-slate-100 dark:bg-slate-800 shrink-0"
                          >
                            <img
                              src={imgUrl}
                              alt={`${article.title} media ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            {idx === 0 && article.featuredImageUrl === imgUrl && (
                              <span className="absolute bottom-0 inset-x-0 bg-slate-950/75 text-[9px] font-bold text-amber-300 text-center leading-tight py-0.5">
                                Featured
                              </span>
                            )}
                          </button>
                        ))}
                        {articleMediaUrls.length > 6 && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1.5">
                            +{articleMediaUrls.length - 6} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewArticle(article)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#d1881f]" />
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setHistoryArticle(article);
                        setHistoryCommentText('');
                      }}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <History className="w-3.5 h-3.5 text-[#d1881f]" />
                      <span>History</span>
                    </button>

                    {onViewAuthorMedia && (
                      <button
                        type="button"
                        onClick={() => onViewAuthorMedia(articleAuthorKey, article.wpAuthorId)}
                        className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#d1881f]" />
                        <span>Media</span>
                      </button>
                    )}

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onEditArticle(article)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                      >
                        <PenSquare className="w-3.5 h-3.5" />
                        <span>{article.status === 'rejected' ? 'Edit & Resubmit' : 'Edit'}</span>
                      </button>
                    )}

                    {canDelete && confirmDeleteId !== article.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(article.id)}
                        aria-label={`Trash ${article.title}`}
                        className="min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {confirmDeleteId === article.id && (
                  <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-red-800 dark:text-red-200">
                      Confirm moving this article to Trash?
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={deletingId === article.id}
                        onClick={() => handleConfirmDelete(article)}
                        className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold"
                      >
                        {deletingId === article.id ? 'Removing...' : 'Confirm Trash'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {article.status === 'rejected' && article.rejectionReason && (
                  <div className="rounded-xl bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-800 dark:text-red-200">
                    <span className="font-bold">Rejection feedback: </span>
                    {article.rejectionReason}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            Page {currentPage} of {totalPages} ({filtered.length} articles)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 inline-flex items-center gap-1 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 inline-flex items-center gap-1 text-xs font-semibold"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Media Lightbox Modal */}
      {previewLightbox && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewLightbox(null)}
        >
          <div
            className="max-w-3xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                  {previewLightbox.articleTitle}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Author: {previewLightbox.authorName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewLightbox(null)}
                aria-label="Close image preview"
                className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={previewLightbox.url}
                alt={previewLightbox.articleTitle}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 truncate">
                {previewLightbox.url}
              </span>
              <a
                href={previewLightbox.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-lg bg-[#d1881f] text-slate-950 font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Image</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Article Preview Modal */}
      {previewArticle && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setPreviewArticle(null)}
        >
          <div
            className="max-w-3xl w-full my-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
                  Article Preview · {previewArticle.status}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-50 truncate">
                  {previewArticle.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewArticle(null)}
                aria-label="Close article preview"
                className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>By <strong className="text-slate-800 dark:text-slate-200">{previewArticle.authorName}</strong></span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{formatNepaliFriendlyDate(previewArticle.updatedAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{previewArticle.wordCount} words</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">Rev #{previewArticle.revision}</span>
              </div>

              {previewArticle.featuredImageUrl && (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-72 bg-slate-100 dark:bg-slate-950">
                  <img
                    src={previewArticle.featuredImageUrl}
                    alt={previewArticle.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-72 object-cover"
                  />
                </div>
              )}

              {previewArticle.excerpt && (
                <p className="text-sm italic text-slate-600 dark:text-slate-300 border-l-4 border-[#d1881f] pl-3.5">
                  {previewArticle.excerpt}
                </p>
              )}

              <div
                className="article-prose text-sm text-slate-800 dark:text-slate-200 leading-relaxed"
                dangerouslySetInnerHTML={{
                  __html: sanitizeClientRichHtml(previewArticle.contentHtml) || '<p>(No content body yet)</p>',
                }}
              />

              {(previewArticle.seoTitle || previewArticle.seoDescription || previewArticle.tagNames.length > 0) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-1.5 text-xs">
                  <p className="font-bold text-slate-900 dark:text-slate-100">SEO &amp; Taxonomy Summary</p>
                  {previewArticle.seoTitle && (
                    <p className="text-orange-700 dark:text-[#d1881f] font-semibold">
                      {previewArticle.seoTitle}
                    </p>
                  )}
                  {previewArticle.seoDescription && (
                    <p className="text-slate-600 dark:text-slate-400">{previewArticle.seoDescription}</p>
                  )}
                  {previewArticle.tagNames.length > 0 && (
                    <p className="text-slate-500">Tags: {previewArticle.tagNames.join(', ')}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submission History & Editorial Comments Modal */}
      {historyArticle && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setHistoryArticle(null)}
        >
          <div
            className="max-w-2xl w-full my-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
                  Submission History &amp; Editorial Notes
                </span>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-50 truncate">
                  {historyArticle.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryArticle(null)}
                aria-label="Close submission history"
                className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
              <div className="space-y-3">
                {deriveSubmissionHistory(historyArticle).map((evt) => (
                  <div
                    key={evt.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                        {evt.type.replace('_', ' ')}
                        {evt.revision ? ` · Rev #${evt.revision}` : ''}
                      </span>
                      <span className="font-mono-num text-slate-400">
                        {new Date(evt.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{evt.summary}</p>
                    <p className="text-[11px] text-slate-500">
                      By {evt.actorName} ({evt.actorRole})
                    </p>
                  </div>
                ))}
              </div>

              {(isReviewerRole(actor.role, wpStatus?.capabilities) ||
                isOwnCmsArticle(historyArticle, actor, wpStatus?.wpUserId)) && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[#d1881f]" />
                    <span>Add Editorial Note or Reply</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={historyCommentText}
                      onChange={(e) => setHistoryCommentText(e.target.value)}
                      placeholder="Write editorial note or response..."
                      className="flex-1 min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button
                      type="button"
                      disabled={postingHistoryComment || !historyCommentText.trim()}
                      onClick={async () => {
                        setPostingHistoryComment(true);
                        try {
                          const updated = await addEditorialCommentToArticle(
                            historyArticle,
                            actor,
                            historyCommentText.trim(),
                            Boolean(wpStatus?.connected)
                          );
                          setHistoryArticle(updated);
                          onArticleUpdated?.(updated);
                          setHistoryCommentText('');
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error ? err.message : 'Unable to save editorial comment.'
                          );
                        } finally {
                          setPostingHistoryComment(false);
                        }
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {postingHistoryComment ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>Send</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
