import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Lock,
  LogIn,
  MessageSquare,
  RefreshCw,
  Reply,
  Send,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import type { ArticleComment, UserProfileData } from '../types/blog';
import { authorizedServerFetch } from '../lib/firebase';
import { formatNepaliFriendlyDate } from './ArticleCard';

interface ArticleCommentsSectionProps {
  postId: number;
  userProfile: UserProfileData | null;
  isOffline?: boolean;
  onOpenAuth: () => void;
}

function CommentAvatar({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl?: string;
}) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
      />
    );
  }

  return (
    <div className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-xs font-bold flex items-center justify-center shrink-0 border border-orange-200/70 dark:border-orange-900/50">
      {initials || <UserIcon className="w-4 h-4" />}
    </div>
  );
}

export function ArticleCommentsSection({
  postId,
  userProfile,
  isOffline = false,
  onOpenAuth,
}: ArticleCommentsSectionProps) {
  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<ArticleComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const loadComments = useCallback(async () => {
    if (isOffline || !navigator.onLine) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/wp/posts/${postId}/comments`);
      const data = (await res.json().catch(() => ({}))) as {
        comments?: ArticleComment[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Unable to load comments (HTTP ${res.status}).`);
      }
      setComments(Array.isArray(data.comments) ? data.comments : []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load comments.');
    } finally {
      setLoading(false);
    }
  }, [postId, isOffline]);

  useEffect(() => {
    setComments([]);
    setReplyingTo(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    loadComments();
  }, [loadComments]);

  async function handleSubmitComment(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!userProfile) {
      onOpenAuth();
      return;
    }

    if (isOffline || !navigator.onLine) {
      setSubmitError('You are offline. Reconnect to post a comment.');
      return;
    }

    const clean = commentText.trim();
    if (clean.length < 2 || clean.length > 2000) {
      setSubmitError('Comment must be between 2 and 2000 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authorizedServerFetch(`/api/wp/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content: clean,
          parentId: replyingTo ? replyingTo.id : 0,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        comment?: ArticleComment;
        error?: string;
      };
      if (!res.ok || !data.comment) {
        throw new Error(data.error || `Could not post comment (HTTP ${res.status}).`);
      }

      setComments((prev) => [data.comment!, ...prev]);
      setCommentText('');
      setReplyingTo(null);
      setSubmitSuccess(
        data.comment.status === 'pending'
          ? 'Comment submitted and awaiting moderation.'
          : 'Your comment has been published.'
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setSubmitting(false);
    }
  }

  const { topLevel, repliesByParent } = useMemo(() => {
    const ids = new Set(comments.map((c) => c.id));
    const parents: ArticleComment[] = [];
    const childMap = new Map<number, ArticleComment[]>();

    for (const c of comments) {
      if (c.parentId > 0 && ids.has(c.parentId)) {
        const list = childMap.get(c.parentId) || [];
        list.push(c);
        childMap.set(c.parentId, list);
      } else {
        parents.push(c);
      }
    }
    return { topLevel: parents, repliesByParent: childMap };
  }, [comments]);

  return (
    <section
      aria-label="Article comments"
      className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 space-y-6"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="w-5 h-5 text-[#d1881f]" />
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Comments <span className="text-sm font-mono-num text-slate-500">({comments.length})</span>
          </h2>
        </div>

        <button
          type="button"
          onClick={loadComments}
          disabled={loading || isOffline}
          className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-[#d1881f] inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Logged-in Only Comment Composer */}
      {!userProfile ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Sign in required to post a comment
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only logged-in users can comment or reply on Shiva Blog articles.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <LogIn className="w-4 h-4" />
            <span>Login / Register to Comment</span>
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmitComment}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
          noValidate
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CommentAvatar name={userProfile.displayName} avatarUrl={userProfile.photoURL} />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {userProfile.displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Commenting as {userProfile.wpRoleLabel || 'Logged-in Member'}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-mono-num text-slate-400">
              {commentText.length}/2000
            </span>
          </div>

          {replyingTo && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <span className="truncate">
                Replying to <strong>{replyingTo.authorName}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="Cancel reply"
                className="p-1 hover:text-red-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <textarea
            rows={3}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              replyingTo
                ? `Write a reply to ${replyingTo.authorName}...`
                : 'Share your thoughts or questions about this notice...'
            }
            maxLength={2000}
            disabled={submitting || isOffline}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
          />

          {submitError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {submitError}
            </p>
          )}
          {submitSuccess && (
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {submitSuccess}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || isOffline || commentText.trim().length < 2}
              className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Posting...' : replyingTo ? 'Post Reply' : 'Post Comment'}</span>
            </button>
          </div>
        </form>
      )}

      {isOffline && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Comments require an internet connection to load or submit.</span>
        </div>
      )}

      {loadError && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {/* Comments List */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      ) : comments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          No comments yet. {userProfile ? 'Be the first to share your thoughts above.' : 'Sign in to start the conversation.'}
        </div>
      ) : (
        <ul className="space-y-4">
          {topLevel.map((comment) => {
            const replies = repliesByParent.get(comment.id) || [];
            return (
              <li
                key={comment.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CommentAvatar
                      name={comment.authorName}
                      avatarUrl={comment.authorAvatarUrl}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {comment.authorName}
                      </p>
                      <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {comment.authorRoleLabel && (
                          <>
                            <span className="font-semibold text-orange-700 dark:text-[#d1881f]">
                              {comment.authorRoleLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <time dateTime={comment.date} className="font-mono-num">
                          {formatNepaliFriendlyDate(comment.date)}
                        </time>
                      </div>
                    </div>
                  </div>

                  {userProfile && (
                    <button
                      type="button"
                      onClick={() => setReplyingTo(comment)}
                      className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-orange-700 dark:text-slate-400 dark:hover:text-[#d1881f] inline-flex items-center gap-1 shrink-0"
                    >
                      <Reply className="w-3.5 h-3.5" />
                      <span>Reply</span>
                    </button>
                  )}
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                  {comment.content}
                </p>

                {replies.length > 0 && (
                  <ul className="mt-3 pl-4 sm:pl-6 border-l-2 border-slate-200 dark:border-slate-800 space-y-3">
                    {replies.map((reply) => (
                      <li key={reply.id} className="space-y-1.5 pt-1">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CommentAvatar
                            name={reply.authorName}
                            avatarUrl={reply.authorAvatarUrl}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {reply.authorName}
                            </p>
                            <div className="flex items-center flex-wrap gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {reply.authorRoleLabel && (
                                <>
                                  <span className="font-semibold text-orange-700 dark:text-[#d1881f]">
                                    {reply.authorRoleLabel}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <time dateTime={reply.date} className="font-mono-num">
                                {formatNepaliFriendlyDate(reply.date)}
                              </time>
                            </div>
                          </div>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words pl-11">
                          {reply.content}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
