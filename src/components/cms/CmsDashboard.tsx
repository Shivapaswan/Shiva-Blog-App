import {
  Ban,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileEdit,
  FileText,
  KeyRound,
  PenSquare,
  PenTool,
  Plus,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  CmsArticle,
  CmsMediaItem,
  CmsRoleAssignment,
  WpConnectorStatus,
} from '../../types/cms';
import { formatNepaliFriendlyDate } from '../ArticleCard';
import {
  canApplyWriterRole,
  canAuthorRole,
  getCmsAuthorKey,
  isCwmManagerRole,
  isOwnCmsArticle,
  isReviewerRole,
} from '../../lib/cmsFirebase';
import type { CmsTab } from './CmsPortal';

interface CmsDashboardProps {
  actor: CmsRoleAssignment;
  wpStatus: WpConnectorStatus;
  articles: CmsArticle[];
  mediaItems?: CmsMediaItem[];
  pendingOfflineCount: number;
  onCreateNew: () => void;
  onEditArticle: (article: CmsArticle) => void;
  onOpenTab: (tab: CmsTab) => void;
  onInspectAuthor?: (authorKey: string, tab: 'articles' | 'media', wpAuthorId?: number) => void;
}

export function CmsDashboard({
  actor,
  wpStatus,
  articles,
  mediaItems = [],
  pendingOfflineCount,
  onCreateNew,
  onEditArticle,
  onOpenTab,
  onInspectAuthor,
}: CmsDashboardProps) {
  const caps = wpStatus.capabilities;
  const isSuspended = wpStatus.cwmUserStatus === 'suspended';
  const canAuthor = canAuthorRole(actor.role, caps, wpStatus.cwmUserStatus, wpStatus.cwmWriterStatus);
  const isReviewer = isReviewerRole(actor.role, caps);
  const isCwmManager = isCwmManagerRole(actor.role, caps);
  const canApply = canApplyWriterRole(
    actor.role,
    caps,
    wpStatus.cwmWriterStatus,
    wpStatus.cwmUserStatus
  );

  const mySubmissions = articles.filter((a) => isOwnCmsArticle(a, actor, wpStatus.wpUserId));
  const scopeList = isReviewer ? articles : mySubmissions;

  const stats = [
    {
      label: isReviewer ? 'Total Articles' : 'My Submissions',
      value: scopeList.length,
      icon: FileText,
    },
    {
      label: 'Published Articles',
      value: scopeList.filter((a) => a.status === 'published').length,
      icon: CheckCircle2,
    },
    {
      label: 'Pending Review',
      value: scopeList.filter((a) => a.status === 'pending').length,
      icon: Clock,
    },
    {
      label: 'Draft Articles',
      value: scopeList.filter((a) => a.status === 'draft').length,
      icon: FileEdit,
    },
    {
      label: 'Rejected Articles',
      value: scopeList.filter((a) => a.status === 'rejected').length,
      icon: XCircle,
    },
    ...(isReviewer
      ? [
          {
            label: 'Scheduled / Private',
            value: scopeList.filter((a) => a.status === 'scheduled' || a.status === 'private').length,
            icon: FileCheck2,
          },
        ]
      : []),
  ];

  const recentlyUpdated = [...scopeList]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 5);

  const authorDirectory = (() => {
    const map = new Map<
      string,
      { key: string; name: string; wpAuthorId?: number; articleCount: number; mediaCount: number }
    >();
    for (const a of articles) {
      const key = getCmsAuthorKey(a, actor.uid, wpStatus.wpUserId);
      const ex = map.get(key);
      if (ex) {
        ex.articleCount += 1;
        if (!ex.wpAuthorId && a.wpAuthorId) ex.wpAuthorId = a.wpAuthorId;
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
      const key = getCmsAuthorKey(m, actor.uid, wpStatus.wpUserId);
      const ex = map.get(key);
      if (ex) {
        ex.mediaCount += 1;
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
    return Array.from(map.values())
      .sort((a, b) => b.articleCount + b.mediaCount - (a.articleCount + a.mediaCount))
      .slice(0, 8);
  })();

  return (
    <div className="space-y-6">
      {/* Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {canAuthor ? (
            <button
              type="button"
              onClick={onCreateNew}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Create New Article</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenTab('writer_apply')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <PenTool className="w-4 h-4" />
              <span>Apply as Content Writer (writer-apply)</span>
            </button>
          )}

          {isReviewer && (
            <button
              type="button"
              onClick={() => onOpenTab('review')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Send className="w-4 h-4 text-orange-700 dark:text-[#d1881f]" />
              <span>
                Review Queue ({articles.filter((a) => a.status === 'pending').length})
              </span>
            </button>
          )}

          {isCwmManager && (
            <button
              type="button"
              onClick={() => onOpenTab('cwm_users')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Users className="w-4 h-4 text-orange-700 dark:text-[#d1881f]" />
              <span>Manage CWM Users</span>
            </button>
          )}
        </div>

        {pendingOfflineCount > 0 && canAuthor && (
          <span className="text-xs font-bold text-orange-700 dark:text-[#d1881f]">
            {pendingOfflineCount} offline edits queued
          </span>
        )}
      </div>

      {/* Account Connection Notice when not synced yet */}
      {!wpStatus.connected && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-[#d1881f] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                Link your Account to Match Your Exact Role
              </p>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                Sign in with your email and password in Sync &amp; Alerts so the app mirrors your live Content Writer Manager permissions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenTab('sync')}
            className="min-h-[40px] px-4 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold shrink-0 self-start sm:self-auto"
          >
            Connect Account
          </button>
        </div>
      )}

      {/* Suspension Notice */}
      {isSuspended && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-5 flex items-start gap-3">
          <Ban className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm text-red-800 dark:text-red-200 space-y-1">
            <p className="font-bold">Your account is suspended under Content Writer Manager rules</p>
            <p>Article writing, media uploads, and writer applications are disabled until an Administrator or Content Writer Manager unsuspends your account.</p>
          </div>
        </div>
      )}

      {/* Subscriber Onboarding Card */}
      {!canAuthor && !isSuspended && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
            Want to Publish Articles on Shiva Blog?
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            New accounts start as <strong>Subscriber</strong> per Content Writer Manager rules. Submit your details through <strong>writer-apply</strong>; once approved by the Administrator or Content Writer Manager, your writing studio, media uploads, and submission queue unlock automatically.
          </p>
          {canApply && (
            <button
              type="button"
              onClick={() => onOpenTab('writer_apply')}
              className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
            >
              <PenTool className="w-4 h-4" />
              <span>Open writer-apply Form</span>
            </button>
          )}
        </div>
      )}

      {/* Stats Grid & Articles Sections (Only for Authoring Roles) */}
      {canAuthor && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {stats.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span className="text-xs font-semibold truncate">{item.label}</span>
                    <Icon className="w-4 h-4 text-orange-700 dark:text-[#d1881f] shrink-0" />
                  </div>
                  <p className="text-2xl font-extrabold font-mono-num text-slate-900 dark:text-slate-50">
                    {item.value}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Recently Updated Articles
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenTab('articles')}
                  className="text-xs font-semibold text-orange-700 dark:text-[#d1881f] hover:underline"
                >
                  View All
                </button>
              </div>

              {recentlyUpdated.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    No articles drafted yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap Create New Article to begin writing with auto-save and SEO tools.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentlyUpdated.map((art) => (
                    <div
                      key={art.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                            {art.status}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{art.authorName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{formatNepaliFriendlyDate(art.updatedAt)}</span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {art.title}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditArticle(art)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0"
                      >
                        <PenSquare className="w-3.5 h-3.5" />
                        <span>Open</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  My Submissions
                </h3>
                <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                  {mySubmissions.length} total
                </span>
              </div>

              {mySubmissions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                  Your personal drafts, pending notices, and published articles will appear here.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {mySubmissions.slice(0, 5).map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onEditArticle(art)}
                      className="w-full py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                          {art.status}
                        </span>
                        <span className="font-mono-num text-slate-400">
                          Rev {art.revision} · {art.wordCount}w
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                        {art.title}
                      </p>
                      {art.rejectionReason && art.status === 'rejected' && (
                        <p className="text-xs text-red-600 dark:text-red-400 truncate mt-0.5">
                          Feedback: {art.rejectionReason}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {isReviewer && authorDirectory.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Writers & Authors — Content & Media
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Select any writer or author to view all their written articles and uploaded or article-embedded media.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTab('media')}
                  className="text-xs font-semibold text-orange-700 dark:text-[#d1881f] hover:underline"
                >
                  Open Media Library ({mediaItems.length})
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {authorDirectory.map((au) => (
                  <div
                    key={au.key}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {au.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        {au.articleCount} articles · {au.mediaCount} media
                      </p>
                    </div>
                    {onInspectAuthor && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectAuthor(au.key, 'articles', au.wpAuthorId)}
                          className="flex-1 min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold hover:border-[#d1881f]"
                        >
                          Articles
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectAuthor(au.key, 'media', au.wpAuthorId)}
                          className="flex-1 min-h-[32px] px-2.5 rounded-lg bg-[#d1881f] text-slate-950 text-xs font-bold hover:bg-[#bc7817]"
                        >
                          Media
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Content Writer Manager live control notice */}
      {isCwmManager && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Users className="w-5 h-5 text-orange-700 dark:text-[#d1881f] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Content Writer Manager Control
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                All writer approvals, rejections, role assignments, and suspensions are enforced directly by the Content Writer Manager system.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenTab('cwm_users')}
            className="min-h-[40px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold shrink-0 self-start sm:self-auto"
          >
            Open CWM Users
          </button>
        </div>
      )}
    </div>
  );
}
