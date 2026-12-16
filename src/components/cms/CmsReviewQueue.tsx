import { useState } from 'react';
import {
  CheckCircle2,
  MessageSquare,
  PenSquare,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import type {
  CmsArticle,
  CmsRoleAssignment,
  WpConnectorStatus,
} from '../../types/cms';
import { formatNepaliFriendlyDate } from '../ArticleCard';
import { authorizedServerFetch } from '../../lib/firebase';
import {
  addEditorialCommentToArticle,
  isOwnCmsArticle,
  isReviewerRole,
  reviewCmsArticleDecision,
} from '../../lib/cmsFirebase';
import { sanitizeClientRichHtml } from '../../lib/cmsOfflineDb';

interface CmsReviewQueueProps {
  actor: CmsRoleAssignment;
  wpStatus?: WpConnectorStatus;
  articles: CmsArticle[];
  onEditArticle: (article: CmsArticle) => void;
  onArticleUpdated: (article: CmsArticle) => void;
}

export function CmsReviewQueue({
  actor,
  wpStatus,
  articles,
  onEditArticle,
  onArticleUpdated,
}: CmsReviewQueueProps) {
  const isReviewer = isReviewerRole(actor.role, wpStatus?.capabilities);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, string>>({});
  const [commentMap, setCommentMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const scopedArticles = isReviewer
    ? articles
    : articles.filter((a) => isOwnCmsArticle(a, actor, wpStatus?.wpUserId));
  const pendingArticles = scopedArticles.filter((a) => a.status === 'pending');
  const reviewedHistory = scopedArticles.filter(
    (a) => a.status === 'rejected' || (a.editorialComments && a.editorialComments.length > 0)
  );

  async function handleDecision(
    article: CmsArticle,
    decision: 'published' | 'rejected' | 'draft'
  ) {
    setErrorMsg(null);
    setBusyId(article.id);
    try {
      const feedback = feedbackMap[article.id] || '';
      if (article.wpPostId && wpStatus?.connected) {
        const wpDecision =
          decision === 'published'
            ? 'approve_publish'
            : decision === 'rejected'
              ? 'reject'
              : 'needs_revision';
        const wpRes = await authorizedServerFetch('/api/cms/wp/review-article', {
          method: 'POST',
          body: JSON.stringify({
            wpPostId: article.wpPostId,
            decision: wpDecision,
            reason: feedback,
          }),
        });
        if (!wpRes.ok) {
          const wpErr = (await wpRes.json().catch(() => ({}))) as { error?: string; message?: string };
          throw new Error(wpErr.error || wpErr.message || `Review failed (HTTP ${wpRes.status})`);
        }
      }
      const updated = await reviewCmsArticleDecision(article, decision, actor, feedback);
      onArticleUpdated(updated);
      setFeedbackMap((prev) => ({ ...prev, [article.id]: '' }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record review decision.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddComment(article: CmsArticle) {
    const msg = (commentMap[article.id] || '').trim();
    if (!msg) return;
    setErrorMsg(null);
    setBusyId(article.id);
    try {
      const updated = await addEditorialCommentToArticle(
        article,
        actor,
        msg,
        Boolean(wpStatus?.connected)
      );
      onArticleUpdated(updated);
      setCommentMap((prev) => ({ ...prev, [article.id]: '' }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to post editorial comment.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
          {isReviewer ? 'Editorial Review Queue' : 'My Submission Status & Feedback'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          {isReviewer
            ? 'Review contributor submissions, leave editorial comments, approve & publish, or return articles with revision notes.'
            : 'Track pending submissions, read reviewer feedback, and reopen rejected articles to edit and resubmit.'}
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Pending Submissions */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
          Pending Review ({pendingArticles.length})
        </h3>

        {pendingArticles.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No articles are currently waiting in the pending review queue.
          </div>
        ) : (
          pendingArticles.map((art) => (
            <div
              key={art.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-bold text-orange-700 dark:text-[#d1881f]">
                      Submitted by {art.authorName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatNepaliFriendlyDate(art.updatedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{art.wordCount} words</span>
                  </div>
                  <h4 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    {art.title}
                  </h4>
                  {art.excerpt && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                      {art.excerpt}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onEditArticle(art)}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 self-start"
                >
                  <PenSquare className="w-3.5 h-3.5" />
                  <span>Open in Editor</span>
                </button>
              </div>

              {/* Content Snapshot */}
              <div
                className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 max-h-48 overflow-y-auto text-xs sm:text-sm text-slate-700 dark:text-slate-300 article-prose"
                dangerouslySetInnerHTML={{
                  __html: sanitizeClientRichHtml(art.contentHtml) || '<p>(Empty content)</p>',
                }}
              />

              {/* Reviewer Actions */}
              {isReviewer && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <textarea
                    rows={2}
                    value={feedbackMap[art.id] || ''}
                    onChange={(e) =>
                      setFeedbackMap((prev) => ({ ...prev, [art.id]: e.target.value }))
                    }
                    placeholder="Optional editorial feedback or rejection reason..."
                    className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busyId === art.id}
                      onClick={() => handleDecision(art, 'published')}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve & Publish</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyId === art.id}
                      onClick={() => handleDecision(art, 'draft')}
                      className="min-h-[42px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Needs Revision (Return Draft)</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyId === art.id}
                      onClick={() => handleDecision(art, 'rejected')}
                      className="min-h-[42px] px-4 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject Submission</span>
                    </button>
                  </div>

                  {/* Quick Editorial Comment */}
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={commentMap[art.id] || ''}
                      onChange={(e) =>
                        setCommentMap((prev) => ({ ...prev, [art.id]: e.target.value }))
                      }
                      placeholder="Post editorial note to author..."
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === art.id || !(commentMap[art.id] || '').trim()}
                      onClick={() => handleAddComment(art)}
                      className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Comment</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Editorial Feedback & Rejected History */}
      {reviewedHistory.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            Recent Editorial Feedback & Comments
          </h3>
          <div className="space-y-3">
            {reviewedHistory.slice(0, 8).map((art) => (
              <div
                key={art.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                      {art.status}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {art.title}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEditArticle(art)}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                  >
                    {art.status === 'rejected' ? 'Edit & Resubmit' : 'Open'}
                  </button>
                </div>

                {art.rejectionReason && (
                  <p className="text-xs text-red-700 dark:text-red-300">
                    Reason: {art.rejectionReason}
                  </p>
                )}

                {art.editorialComments && art.editorialComments.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {art.editorialComments.map((cmt) => (
                      <div key={cmt.id} className="flex items-start gap-2 text-xs">
                        <MessageSquare className="w-3.5 h-3.5 text-orange-700 dark:text-[#d1881f] shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {cmt.authorName} ({cmt.authorRole}):{' '}
                          </span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {cmt.message}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(isReviewer || isOwnCmsArticle(art, actor, wpStatus?.wpUserId)) && (
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={commentMap[art.id] || ''}
                      onChange={(e) =>
                        setCommentMap((prev) => ({ ...prev, [art.id]: e.target.value }))
                      }
                      placeholder={isReviewer ? 'Add follow-up note...' : 'Reply to editorial feedback...'}
                      className="flex-1 min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === art.id || !(commentMap[art.id] || '').trim()}
                      onClick={() => handleAddComment(art)}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Reply</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
