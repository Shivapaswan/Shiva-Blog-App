import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  ImagePlus,
  Loader2,
  Save,
  Send,
  Tag,
  X,
} from 'lucide-react';
import type { WpCategory } from '../../types/blog';
import type {
  CmsArticle,
  CmsArticleStatus,
  CmsMediaItem,
  CmsRoleAssignment,
  WpConnectorStatus,
  WpTag,
} from '../../types/cms';
import { auth, authorizedServerFetch } from '../../lib/firebase';
import {
  appendCmsAuditLog,
  canPublishDirectlyRole,
  canUploadMediaRole,
  createCmsNotification,
  formatCmsRoleLabel,
  generateSafeId,
  isOwnCmsArticle,
  isReviewerRole,
  saveCloudCmsArticle,
} from '../../lib/cmsFirebase';
import {
  computeRichTextCounts,
  deleteLocalCmsDraft,
  saveLocalCmsDraft,
} from '../../lib/cmsOfflineDb';
import { RichTextEditor } from './RichTextEditor';
import { CmsSeoPanel } from './CmsSeoPanel';
import { CmsMediaLibrary } from './CmsMediaLibrary';

interface CmsArticleEditorProps {
  actor: CmsRoleAssignment;
  initialArticle: CmsArticle | null;
  categories: WpCategory[];
  tags: WpTag[];
  mediaItems: CmsMediaItem[];
  wpStatus: WpConnectorStatus;
  isOffline: boolean;
  onCancel: () => void;
  onArticleSaved: (article: CmsArticle, previousId?: string) => void;
  onMediaAdded: (item: CmsMediaItem) => void;
  onMediaUpdated: (item: CmsMediaItem) => void;
  onMediaDeleted: (id: string) => void;
}

function createEmptyArticle(actor: CmsRoleAssignment): CmsArticle {
  const now = new Date().toISOString();
  return {
    id: generateSafeId('art'),
    ownerId: actor.uid,
    authorName: actor.displayName,
    authorEmail: actor.email,
    title: '',
    contentHtml: '<p></p>',
    excerpt: '',
    status: 'draft',
    categoryIds: [],
    tagNames: [],
    seoTitle: '',
    seoDescription: '',
    focusKeyword: '',
    canonicalUrl: '',
    ogTitle: '',
    ogDescription: '',
    ogImageUrl: '',
    revision: 1,
    wordCount: 0,
    charCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function CmsArticleEditor({
  actor,
  initialArticle,
  categories,
  tags,
  mediaItems,
  wpStatus,
  isOffline,
  onCancel,
  onArticleSaved,
  onMediaAdded,
  onMediaUpdated,
  onMediaDeleted,
}: CmsArticleEditorProps) {
  const [draft, setDraft] = useState<CmsArticle>(() =>
    initialArticle ? { ...initialArticle } : createEmptyArticle(actor)
  );
  const [baseRevision, setBaseRevision] = useState<number>(initialArticle?.revision || 0);
  const [tagInput, setTagInput] = useState('');
  const [autoSaveStatus, setAutoSaveStatus] = useState('Ready');
  const [isDirty, setIsDirty] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [conflictServerArticle, setConflictServerArticle] = useState<CmsArticle | null>(null);

  const [mediaModalMode, setMediaModalMode] = useState<'none' | 'featured' | 'inline'>('none');
  const [insertImageSignal, setInsertImageSignal] = useState<{
    url: string;
    altText: string;
    caption: string;
    wpMediaId?: number;
    nonce: number;
  } | null>(null);

  const isReviewer = isReviewerRole(actor.role, wpStatus.capabilities);
  const canPublishDirectly = canPublishDirectlyRole(
    actor.role,
    wpStatus.capabilities,
    wpStatus.cwmUserStatus
  );
  const canUpload = canUploadMediaRole(
    actor.role,
    wpStatus.capabilities,
    wpStatus.cwmUserStatus
  );
  const unauthorizedEdit = Boolean(
    !isReviewer && initialArticle && !isOwnCmsArticle(initialArticle, actor, wpStatus.wpUserId)
  );
  const contributorLockedPublished = Boolean(
    unauthorizedEdit ||
    (!canPublishDirectly && initialArticle && initialArticle.status === 'published')
  );

  const firstRenderRef = useRef(true);
  const skipDirtyCheckRef = useRef(false);

  // Warn user if closing browser tab while unsaved edits exist
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Automatic local IndexedDB draft auto-save every 2.5 seconds after changes
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (skipDirtyCheckRef.current) {
      skipDirtyCheckRef.current = false;
      return;
    }
    setIsDirty(true);
    setAutoSaveStatus('Saving draft locally...');
    const timer = setTimeout(async () => {
      const counts = computeRichTextCounts(draft.contentHtml);
      const updated: CmsArticle = {
        ...draft,
        wordCount: counts.wordCount,
        charCount: counts.charCount,
        updatedAt: new Date().toISOString(),
      };
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      await saveLocalCmsDraft({
        id: updated.id,
        baseRevision,
        article: updated,
        pendingSync: true,
        lastSavedAt: new Date().toISOString(),
      });
      setAutoSaveStatus(
        isOffline ? `Saved offline (${nowStr})` : `Auto-saved locally (${nowStr})`
      );
    }, 2500);

    return () => clearTimeout(timer);
  }, [draft, baseRevision, isOffline]);

  function toggleCategory(catId: number) {
    setDraft((prev) => {
      const exists = prev.categoryIds.includes(catId);
      const next = exists
        ? prev.categoryIds.filter((id) => id !== catId)
        : prev.categoryIds.length < 10
          ? [...prev.categoryIds, catId]
          : prev.categoryIds;
      return { ...prev, categoryIds: next };
    });
  }

  function addTag(name: string) {
    const clean = name.trim().slice(0, 50);
    if (!clean) return;
    setDraft((prev) => {
      if (prev.tagNames.some((t) => t.toLowerCase() === clean.toLowerCase()) || prev.tagNames.length >= 15) {
        return prev;
      }
      return { ...prev, tagNames: [...prev.tagNames, clean] };
    });
    setTagInput('');
  }

  function removeTag(name: string) {
    setDraft((prev) => ({
      ...prev,
      tagNames: prev.tagNames.filter((t) => t !== name),
    }));
  }

  async function handleSave(targetStatus: CmsArticleStatus, forceOverwrite = false) {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!draft.title.trim()) {
      setErrorMsg('Please enter an article title before saving or submitting.');
      return;
    }

    if (targetStatus === 'scheduled' && !draft.scheduledAt) {
      setErrorMsg('Select a future date and time to schedule this article.');
      return;
    }

    const effectiveStatus: CmsArticleStatus =
      !canPublishDirectly && targetStatus !== 'draft' ? 'pending' : targetStatus;

    setSaving(true);
    try {
      // If offline, keep safely queued in IndexedDB
      if (isOffline) {
        const counts = computeRichTextCounts(draft.contentHtml);
        const offlineArticle: CmsArticle = {
          ...draft,
          status: effectiveStatus,
          wordCount: counts.wordCount,
          charCount: counts.charCount,
          updatedAt: new Date().toISOString(),
        };
        await saveLocalCmsDraft({
          id: offlineArticle.id,
          baseRevision,
          article: offlineArticle,
          pendingSync: true,
          lastSavedAt: new Date().toISOString(),
        });
        setDraft(offlineArticle);
        setSuccessMsg('Offline mode: changes stored locally and queued to sync when online returns.');
        setSaving(false);
        return;
      }

      // Server-side HTML sanitization before persistence
      let serverCleanedHtml = draft.contentHtml;
      try {
        const cleanRes = await authorizedServerFetch('/api/cms/sanitize-html', {
          method: 'POST',
          body: JSON.stringify({ html: draft.contentHtml }),
        });
        if (cleanRes.ok) {
          const cleanJson = (await cleanRes.json()) as { sanitizedHtml?: string };
          if (cleanJson.sanitizedHtml !== undefined) serverCleanedHtml = cleanJson.sanitizedHtml;
        }
      } catch {
        // client DOM sanitizer already cleaned HTML
      }

      let nextArticle: CmsArticle = {
        ...draft,
        contentHtml: serverCleanedHtml,
        status: effectiveStatus,
      };

      let wpSynced = false;
      if (wpStatus.connected) {
        const featuredMediaObj = mediaItems.find((m) => m.id === nextArticle.featuredMediaId);
        const wpSyncRes = await authorizedServerFetch('/api/cms/wp/sync-article', {
          method: 'POST',
          body: JSON.stringify({
            wpPostId: nextArticle.wpPostId,
            title: nextArticle.title,
            contentHtml: nextArticle.contentHtml,
            excerpt: nextArticle.excerpt,
            status: nextArticle.status,
            scheduledAt: nextArticle.scheduledAt,
            categoryIds: nextArticle.categoryIds,
            tagNames: nextArticle.tagNames,
            featuredMediaId: featuredMediaObj?.wpMediaId,
            seoTitle: nextArticle.seoTitle,
            seoDescription: nextArticle.seoDescription,
            focusKeyword: nextArticle.focusKeyword,
            canonicalUrl: nextArticle.canonicalUrl,
            ogTitle: nextArticle.ogTitle,
            ogDescription: nextArticle.ogDescription,
            ogImageUrl: nextArticle.ogImageUrl,
            expectedRevision: !forceOverwrite && baseRevision > 0 ? baseRevision : undefined,
            forceOverwrite,
          }),
        });
        const wpSyncJson = (await wpSyncRes.json().catch(() => ({}))) as {
          error?: string;
          conflict?: boolean;
          serverArticle?: CmsArticle;
          wpPostId?: number;
          revision?: number;
          enforcedStatus?: CmsArticleStatus;
        };
        if (wpSyncRes.status === 409 && wpSyncJson.serverArticle) {
          setConflictServerArticle(wpSyncJson.serverArticle);
          setErrorMsg(
            wpSyncJson.error ||
              `Revision conflict detected on the server (server rev ${wpSyncJson.serverArticle.revision}). Choose how to resolve below.`
          );
          setSaving(false);
          return;
        }
        if (!wpSyncRes.ok || !wpSyncJson.wpPostId) {
          throw new Error(wpSyncJson.error || `Article save failed (HTTP ${wpSyncRes.status})`);
        }
        wpSynced = true;
        const normalizedWpStatus: CmsArticleStatus =
          wpSyncJson.enforcedStatus === ('publish' as CmsArticleStatus)
            ? 'published'
            : wpSyncJson.enforcedStatus === ('future' as CmsArticleStatus)
              ? 'scheduled'
              : wpSyncJson.enforcedStatus || effectiveStatus;
        nextArticle = {
          ...nextArticle,
          id: `wp_${wpSyncJson.wpPostId}`,
          wpPostId: wpSyncJson.wpPostId,
          revision: typeof wpSyncJson.revision === 'number' ? wpSyncJson.revision : nextArticle.revision,
          status: normalizedWpStatus,
        };
      }

      const preSaveId = draft.id;
      let res: { saved: CmsArticle | null; conflict: boolean; serverArticle?: CmsArticle } = {
        saved: nextArticle,
        conflict: false,
      };
      try {
        res = await saveCloudCmsArticle(
          nextArticle,
          actor,
          baseRevision > 0 ? baseRevision : undefined,
          forceOverwrite
        );
      } catch (cloudErr) {
        if (!wpSynced) {
          throw cloudErr;
        }
        // WordPress CWM/REST already persisted the article authoritatively
        res = { saved: nextArticle, conflict: false };
      }

      if (res.conflict && res.serverArticle) {
        setConflictServerArticle(res.serverArticle);
        setErrorMsg(
          `Revision conflict: this article was updated elsewhere (server rev ${res.serverArticle.revision}). Choose how to resolve below.`
        );
        setSaving(false);
        return;
      }

      if (res.saved) {
        const finalSaved: CmsArticle = {
          ...res.saved,
          wpAuthorId: res.saved.wpAuthorId || wpStatus.wpUserId || draft.wpAuthorId,
        };
        skipDirtyCheckRef.current = true;
        setConflictServerArticle(null);
        setDraft(finalSaved);
        setBaseRevision(finalSaved.revision);
        setIsDirty(false);
        await deleteLocalCmsDraft(finalSaved.id);
        if (preSaveId && preSaveId !== finalSaved.id) {
          await deleteLocalCmsDraft(preSaveId);
        }
        onArticleSaved(finalSaved, preSaveId !== finalSaved.id ? preSaveId : undefined);

        if (effectiveStatus === 'pending') {
          await createCmsNotification({
            recipientUid: actor.uid,
            targetRole: 'reviewer',
            type: 'submitted',
            articleId: res.saved.id,
            articleTitle: res.saved.title,
            message: `${actor.displayName} submitted "${res.saved.title.slice(0, 70)}" for editorial review.`,
          });
        } else if (effectiveStatus === 'published') {
          await createCmsNotification({
            recipientUid: actor.uid,
            targetRole: 'author',
            type: 'published',
            articleId: res.saved.id,
            articleTitle: res.saved.title,
            message: `"${res.saved.title.slice(0, 70)}" is published live on Shiva Blog.`,
          }).catch(() => {});
          await appendCmsAuditLog(
            actor,
            'publish_article',
            'article',
            res.saved.id,
            `Published "${res.saved.title.slice(0, 70)}"`
          );
        }

        const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setAutoSaveStatus(`Saved (${nowLabel})`);
        setSuccessMsg(
          effectiveStatus === 'pending'
            ? 'Article submitted for editorial review!'
            : effectiveStatus === 'published'
              ? 'Article published to Shiva Blog!'
              : `Article saved as ${effectiveStatus}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save article.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            if (isDirty) {
              setConfirmLeaveOpen(true);
            } else {
              onCancel();
            }
          }}
          className="min-h-[42px] px-3 -ml-2 rounded-xl inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700 self-start"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to CMS</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving || Boolean(contributorLockedPublished)}
            onClick={() => handleSave('draft')}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#d1881f] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            disabled={saving || Boolean(contributorLockedPublished)}
            onClick={() => handleSave(canPublishDirectly ? draft.status : 'pending')}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>
              {canPublishDirectly
                ? draft.status === 'published'
                  ? 'Publish / Update Live'
                  : `Save (${draft.status})`
                : draft.status === 'rejected'
                  ? 'Resubmit for Review'
                  : 'Submit for Review'}
            </span>
          </button>
        </div>
      </div>

      {/* Notices, Rejection Reasons & Conflict Resolution */}
      {draft.status === 'rejected' && draft.rejectionReason && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
            Editorial Rejection Feedback
          </p>
          <p className="text-sm text-red-900 dark:text-red-100">{draft.rejectionReason}</p>
        </div>
      )}

      {contributorLockedPublished && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200">
          {unauthorizedEdit
            ? 'You can only edit your own articles under Content Writer Manager rules.'
            : 'This article is already published. Only roles with edit_published_posts (Author, Editor, Content Writer Manager, or Administrator) can modify or delete published posts.'}
        </div>
      )}

      {confirmLeaveOpen && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-slate-900 dark:text-slate-100">
              You have unsaved changes in the editor
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Save your draft locally/server before leaving so your edits are not lost.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                setConfirmLeaveOpen(false);
                if (draft.title.trim()) {
                  await handleSave('draft');
                } else {
                  await saveLocalCmsDraft({
                    id: draft.id,
                    baseRevision,
                    article: { ...draft, updatedAt: new Date().toISOString() },
                    pendingSync: true,
                    lastSavedAt: new Date().toISOString(),
                  });
                }
                setIsDirty(false);
                onCancel();
              }}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold"
            >
              Save Draft & Leave
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmLeaveOpen(false);
                setIsDirty(false);
                onCancel();
              }}
              className="min-h-[36px] px-3.5 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold"
            >
              Discard & Leave
            </button>
            <button
              type="button"
              onClick={() => setConfirmLeaveOpen(false)}
              className="min-h-[36px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              Keep Editing
            </button>
          </div>
        </div>
      )}

      {conflictServerArticle && (
        <div className="rounded-2xl border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-orange-700 dark:text-[#d1881f] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Offline / Multi-Device Conflict Detected
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Server has revision #{conflictServerArticle.revision} updated at{' '}
                {new Date(conflictServerArticle.updatedAt).toLocaleString()}.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSave(draft.status, true)}
              className="min-h-[38px] px-4 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold"
            >
              Keep My Version & Overwrite
            </button>
            <button
              type="button"
              onClick={() => {
                skipDirtyCheckRef.current = true;
                setDraft(conflictServerArticle);
                setBaseRevision(conflictServerArticle.revision);
                setIsDirty(false);
                setConflictServerArticle(null);
                setErrorMsg(null);
              }}
              className="min-h-[38px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              Load Server Version
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Title, Excerpt, Rich Text Editor, SEO */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                Title
              </label>
              <input
                type="text"
                maxLength={300}
                value={draft.title}
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Lok Sewa Aayog Kharidar Vacancy 2083 Notice & Syllabus"
                className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                Short Summary / Excerpt
              </label>
              <textarea
                rows={2}
                maxLength={1200}
                value={draft.excerpt}
                onChange={(e) => setDraft((p) => ({ ...p, excerpt: e.target.value }))}
                placeholder="Brief summary displayed on article cards and search results..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <RichTextEditor
            articleId={draft.id}
            value={draft.contentHtml}
            onChange={(html) => setDraft((p) => ({ ...p, contentHtml: html }))}
            onOpenMediaPicker={canUpload ? () => setMediaModalMode('inline') : undefined}
            autoSaveStatus={autoSaveStatus}
            insertedImageSignal={insertImageSignal}
          />

          <CmsSeoPanel
            articleTitle={draft.title}
            excerpt={draft.excerpt}
            wordCount={computeRichTextCounts(draft.contentHtml).wordCount}
            featuredImageUrl={draft.featuredImageUrl}
            seoTitle={draft.seoTitle || ''}
            seoDescription={draft.seoDescription || ''}
            focusKeyword={draft.focusKeyword || ''}
            canonicalUrl={draft.canonicalUrl || ''}
            ogTitle={draft.ogTitle || ''}
            ogDescription={draft.ogDescription || ''}
            ogImageUrl={draft.ogImageUrl || ''}
            onChange={(patch) => setDraft((p) => ({ ...p, ...patch }))}
          />
        </div>

        {/* Right: Publishing Status, Featured Image, Categories, Tags */}
        <div className="lg:col-span-4 space-y-5">
          {/* Publishing / Status Controls */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Publication & Workflow
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                Article Status
              </label>
              {canPublishDirectly ? (
                <select
                  value={draft.status}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, status: e.target.value as CmsArticleStatus }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  <option value="draft">Draft</option>
                  <option value="pending">Pending Review</option>
                  <option value="published">Published (Live)</option>
                  <option value="scheduled">Scheduled Publication</option>
                  <option value="private">Private</option>
                  {isReviewer && <option value="rejected">Rejected</option>}
                </select>
              ) : (
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Current status: <span className="uppercase text-orange-700 dark:text-[#d1881f]">{draft.status}</span>
                  <p className="text-[11px] font-normal text-slate-500 mt-1">
                    {formatCmsRoleLabel(actor.role, wpStatus.wpRoleLabel)} accounts save drafts or submit for editorial review. Publishing is enforced by account roles.
                  </p>
                </div>
              )}
            </div>

            {canPublishDirectly && draft.status === 'scheduled' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Schedule Date & Time</span>
                </label>
                <input
                  type="datetime-local"
                  value={(draft.scheduledAt || '').slice(0, 16)}
                  onChange={(e) => setDraft((p) => ({ ...p, scheduledAt: e.target.value }))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            {draft.wpPostId && (
              <p className="text-xs font-mono-num text-emerald-700 dark:text-emerald-400">
                Linked Post ID: #{draft.wpPostId}
              </p>
            )}
          </div>

          {/* Featured Image */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Featured Image
            </h3>
            {draft.featuredImageUrl ? (
              <div className="space-y-2.5">
                <div className="aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                  <img
                    src={draft.featuredImageUrl}
                    alt={draft.title || 'Featured'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                {canUpload && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMediaModalMode('featured')}
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Change Image
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          featuredImageUrl: undefined,
                          featuredMediaId: undefined,
                        }))
                      }
                      className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-xs font-semibold text-red-600 dark:text-red-400"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ) : canUpload ? (
              <button
                type="button"
                onClick={() => setMediaModalMode('featured')}
                className="w-full min-h-[92px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#d1881f] flex flex-col items-center justify-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                <ImagePlus className="w-5 h-5 text-orange-700 dark:text-[#d1881f]" />
                <span>Choose or Upload Featured Image</span>
              </button>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                Your current account role ({formatCmsRoleLabel(actor.role, wpStatus.wpRoleLabel)}) does not include file upload permission. An Editor or Content Writer Manager can attach a featured image during review.
              </p>
            )}
          </div>

          {/* Category Selector */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {categories.length === 0 ? (
                <p className="text-xs text-slate-500">No items loaded yet.</p>
              ) : (
                categories.map((cat) => {
                  const checked = draft.categoryIds.includes(cat.id);
                  return (
                    <label
                      key={cat.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer text-xs"
                    >
                      <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCategory(cat.id)}
                          className="w-4 h-4 accent-[#d1881f] rounded"
                        />
                        <span>{cat.name}</span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Tags */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-orange-700 dark:text-[#d1881f]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Tags
              </h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag(tagInput);
                  }
                }}
                placeholder="Add tag (e.g. Lok Sewa)"
                className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                onClick={() => addTag(tagInput)}
                className="min-h-[38px] px-3 rounded-xl bg-[#d1881f] text-slate-950 text-xs font-bold"
              >
                Add
              </button>
            </div>

            {draft.tagNames.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draft.tagNames.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/50 text-orange-800 dark:text-orange-200 text-xs font-semibold inline-flex items-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <span>{tag}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            {tags.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                  Popular Tags:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tags.slice(0, 12).map((t) => {
                    const added = draft.tagNames.some(
                      (n) => n.toLowerCase() === t.name.toLowerCase()
                    );
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={added}
                        onClick={() => addTag(t.name)}
                        className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-[#d1881f] disabled:opacity-40"
                      >
                        + {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Media Picker Modal */}
      {mediaModalMode !== 'none' && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm p-4 overflow-y-auto flex items-start justify-center">
          <div className="w-full max-w-5xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5 sm:p-6 my-8 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                {mediaModalMode === 'featured'
                  ? 'Select or Upload Featured Image'
                  : 'Insert Image into Article'}
              </h3>
              <button
                type="button"
                onClick={() => setMediaModalMode('none')}
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>

            <CmsMediaLibrary
              actor={actor}
              wpStatus={wpStatus}
              mediaItems={mediaItems}
              isOffline={isOffline}
              onMediaAdded={onMediaAdded}
              onMediaUpdated={onMediaUpdated}
              onMediaDeleted={onMediaDeleted}
              onSelectFeatured={
                mediaModalMode === 'featured'
                  ? (item) => {
                      setDraft((p) => ({
                        ...p,
                        featuredMediaId: item.id,
                        featuredImageUrl: item.url,
                      }));
                      setMediaModalMode('none');
                    }
                  : undefined
              }
              onInsertIntoEditor={
                mediaModalMode === 'inline'
                  ? (item) => {
                      setInsertImageSignal({
                        url: item.url,
                        altText: item.altText || item.title,
                        caption: item.caption || '',
                        wpMediaId: item.wpMediaId,
                        nonce: Date.now(),
                      });
                      setMediaModalMode('none');
                    }
                  : undefined
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
