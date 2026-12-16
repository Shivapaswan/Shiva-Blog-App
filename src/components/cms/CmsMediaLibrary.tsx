import { useMemo, useState } from 'react';
import {
  Check,
  CloudDownload,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import type {
  CmsMediaItem,
  CmsRoleAssignment,
  WpConnectorStatus,
} from '../../types/cms';
import { authorizedServerFetch } from '../../lib/firebase';
import {
  canUploadMediaRole,
  deleteCmsMediaRecord,
  getCmsAuthorKey,
  saveCmsMediaMetadata,
  updateCmsMediaDetails,
} from '../../lib/cmsFirebase';

interface CmsMediaLibraryProps {
  actor: CmsRoleAssignment;
  wpStatus?: WpConnectorStatus;
  mediaItems: CmsMediaItem[];
  isOffline: boolean;
  selectedAuthorKey?: string;
  onSelectAuthorKey?: (authorKey: string) => void;
  onViewAuthorArticles?: (authorKey: string, wpAuthorId?: number) => void;
  onLoadAuthorFromWp?: (wpAuthorId: number) => Promise<void>;
  wpMediaTotal?: number;
  wpMediaLoadedPages?: number;
  wpMediaTotalPages?: number;
  loadingMoreMedia?: boolean;
  onLoadNextWpMediaPage?: () => void;
  onMediaAdded: (item: CmsMediaItem) => void;
  onMediaUpdated: (item: CmsMediaItem) => void;
  onMediaDeleted: (id: string) => void;
  onSelectFeatured?: (item: CmsMediaItem) => void;
  onInsertIntoEditor?: (item: CmsMediaItem) => void;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

async function compressImageFile(
  file: File,
  enableCompression: boolean
): Promise<{ dataUrl: string; compressed: boolean }> {
  const readOriginal = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });

  if (!enableCompression || file.type === 'image/gif' || file.size < 220 * 1024) {
    return { dataUrl: await readOriginal(), compressed: false };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        readOriginal().then((d) => resolve({ dataUrl: d, compressed: false }));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const targetMime = file.type === 'image/png' ? 'image/webp' : file.type;
      const out = canvas.toDataURL(targetMime, 0.84);
      resolve({ dataUrl: out, compressed: true });
    };
    img.onerror = async () => {
      URL.revokeObjectURL(objUrl);
      resolve({ dataUrl: await readOriginal(), compressed: false });
    };
    img.src = objUrl;
  });
}

export function CmsMediaLibrary({
  actor,
  wpStatus,
  mediaItems,
  isOffline,
  selectedAuthorKey: controlledAuthorKey,
  onSelectAuthorKey,
  onViewAuthorArticles,
  onLoadAuthorFromWp,
  wpMediaTotal = 0,
  wpMediaLoadedPages = 0,
  wpMediaTotalPages = 1,
  loadingMoreMedia = false,
  onLoadNextWpMediaPage,
  onMediaAdded,
  onMediaUpdated,
  onMediaDeleted,
  onSelectFeatured,
  onInsertIntoEditor,
}: CmsMediaLibraryProps) {
  const canUploadMedia = canUploadMediaRole(
    actor.role,
    wpStatus?.capabilities,
    wpStatus?.cwmUserStatus
  );
  const [title, setTitle] = useState('');
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [compressBeforeUpload, setCompressBeforeUpload] = useState(true);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAlt, setEditAlt] = useState('');
  const [editCaption, setEditCaption] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'library' | 'article'>('all');
  const [internalAuthorKey, setInternalAuthorKey] = useState<string>('all');
  const [loadingAuthorWp, setLoadingAuthorWp] = useState(false);
  const [previewItem, setPreviewItem] = useState<CmsMediaItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeAuthorKey = controlledAuthorKey ?? internalAuthorKey;
  const setActiveAuthorKey = (nextKey: string) => {
    setInternalAuthorKey(nextKey);
    onSelectAuthorKey?.(nextKey);
  };

  const authorsList = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; wpAuthorId?: number; count: number }
    >();
    for (const item of mediaItems) {
      const key = getCmsAuthorKey(item, actor.uid, wpStatus?.wpUserId);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.wpAuthorId && item.wpAuthorId) existing.wpAuthorId = item.wpAuthorId;
      } else {
        map.set(key, {
          key,
          name:
            item.authorName ||
            (item.ownerId === actor.uid ? actor.displayName : 'Author'),
          wpAuthorId: item.wpAuthorId,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [mediaItems, actor.uid, actor.displayName, wpStatus?.wpUserId]);

  const selectedAuthorInfo = useMemo(
    () => (activeAuthorKey !== 'all' ? authorsList.find((a) => a.key === activeAuthorKey) || null : null),
    [activeAuthorKey, authorsList]
  );

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mediaItems.filter((item) => {
      const itemSource = item.source === 'article' ? 'article' : 'library';
      if (sourceFilter !== 'all' && itemSource !== sourceFilter) return false;
      if (activeAuthorKey !== 'all') {
        const key = getCmsAuthorKey(item, actor.uid, wpStatus?.wpUserId);
        if (key !== activeAuthorKey) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.altText} ${item.caption} ${item.authorName || ''} ${item.postTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mediaItems, sourceFilter, activeAuthorKey, searchQuery, actor.uid, wpStatus?.wpUserId]);

  async function handleFetchAuthorWp(wpAuthorId: number) {
    if (!onLoadAuthorFromWp || loadingAuthorWp) return;
    setLoadingAuthorWp(true);
    try {
      await onLoadAuthorFromWp(wpAuthorId);
    } finally {
      setLoadingAuthorWp(false);
    }
  }

  async function handleCopyUrl(item: CmsMediaItem) {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    if (isOffline) {
      setErrorMsg('Media uploads require an internet connection so server magic-byte verification can run.');
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMsg('Unsupported file type. Only JPEG, PNG, WebP, or GIF images are allowed.');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES * 2) {
      setErrorMsg('Original image is too large (over 10 MB). Choose a smaller image.');
      return;
    }

    try {
      setUploadProgress(20);
      setUploadStage('Validating & optimizing image...');
      const { dataUrl } = await compressImageFile(file, compressBeforeUpload);

      const estimatedBytes = Math.ceil((dataUrl.split(',')[1]?.length || 0) * 0.75);
      if (estimatedBytes > MAX_UPLOAD_BYTES) {
        setUploadProgress(null);
        setErrorMsg('Image exceeds 5 MB upload cap even after compression.');
        return;
      }

      setUploadProgress(58);
      setUploadStage('Uploading & checking file signature...');
      const uploadRes = await authorizedServerFetch('/api/cms/media/upload', {
        method: 'POST',
        body: JSON.stringify({
          dataBase64: dataUrl,
          filename: file.name,
          title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
          altText: altText.trim() || file.name.replace(/\.[^.]+$/, ''),
          caption: caption.trim(),
        }),
      });

      const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
        error?: string;
        url?: string;
        wpMediaId?: number;
        wpAuthorId?: number;
        authorName?: string;
        title?: string;
        altText?: string;
        caption?: string;
        mimeType?: CmsMediaItem['mimeType'];
        sizeBytes?: number;
      };

      if (!uploadRes.ok || !uploadJson.url) {
        throw new Error(uploadJson.error || `Upload failed (HTTP ${uploadRes.status})`);
      }

      setUploadProgress(88);
      setUploadStage('Saving metadata to library...');
      const savedItem = await saveCmsMediaMetadata(
        {
          url: uploadJson.url,
          wpMediaId: uploadJson.wpMediaId,
          title: uploadJson.title || title.trim() || file.name,
          altText: uploadJson.altText || altText.trim(),
          caption: uploadJson.caption || caption.trim(),
          mimeType: uploadJson.mimeType || 'image/jpeg',
          sizeBytes: uploadJson.sizeBytes || estimatedBytes,
        },
        actor
      );

      setUploadProgress(100);
      setUploadStage('Saved!');
      onMediaAdded({
        ...savedItem,
        wpAuthorId: uploadJson.wpAuthorId || wpStatus?.wpUserId,
        authorName: uploadJson.authorName || actor.displayName,
        source: 'library',
      });
      setTitle('');
      setAltText('');
      setCaption('');
      setTimeout(() => {
        setUploadProgress(null);
        setUploadStage('');
      }, 1000);
    } catch (err) {
      setUploadProgress(null);
      setUploadStage('');
      setErrorMsg(err instanceof Error ? err.message : 'Media upload failed');
    }
  }

  async function handleSaveEdit(item: CmsMediaItem) {
    try {
      const updated = await updateCmsMediaDetails(item, {
        title: editTitle,
        altText: editAlt,
        caption: editCaption,
      });
      onMediaUpdated(updated);
      setEditingId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update media details.');
    }
  }

  async function handleDelete(item: CmsMediaItem) {
    try {
      await deleteCmsMediaRecord(item.id);
      onMediaDeleted(item.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete media item.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              Upload Verified Media
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports JPEG, PNG, WebP, GIF up to 5 MB. Executables & SVG scripts are blocked by signature inspection.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={compressBeforeUpload}
              onChange={(e) => setCompressBeforeUpload(e.target.checked)}
              className="w-4 h-4 accent-[#d1881f] rounded"
            />
            <Sparkles className="w-3.5 h-3.5 text-[#d1881f]" />
            <span>Auto-compress large images</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Image Title (optional)"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={altText}
            onChange={(e) => setAltText(e.target.value)}
            placeholder="Alt Text for SEO & Accessibility"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Image Caption (optional)"
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        {canUploadMedia ? (
          <label className="min-h-[96px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#d1881f] bg-slate-50 dark:bg-slate-950/70 p-4 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors">
            <Upload className="w-6 h-6 text-orange-700 dark:text-[#d1881f]" />
            <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
              Select image from device to upload & optimize
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>
        ) : (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs font-semibold text-amber-900 dark:text-amber-200">
            Your current account role ({actor.role}) does not include media upload capability, so you can browse your article media below.
          </div>
        )}

        {uploadProgress !== null && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-orange-700 dark:text-[#d1881f]">
              <span>{uploadStage}</span>
              <span className="font-mono-num">{uploadProgress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#d1881f] transition-all duration-300"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Media Search & Writer/Author Filter Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search media by title, writer name, or article..."
              className="w-full min-h-[40px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            aria-label="Filter media by writer or author"
            value={activeAuthorKey}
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
            <option value="all">All Writers / Authors ({mediaItems.length} media)</option>
            {authorsList.map((au) => (
              <option key={au.key} value={au.key}>
                {au.name} ({au.count} media)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: `All (${mediaItems.length})` },
                {
                  id: 'library',
                  label: `Media Library (${mediaItems.filter((m) => m.source !== 'article').length})`,
                },
                {
                  id: 'article',
                  label: `Article Images (${mediaItems.filter((m) => m.source === 'article').length})`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSourceFilter(f.id)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold transition-colors ${
                  sourceFilter === f.id
                    ? 'bg-[#d1881f] text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#d1881f]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {wpMediaTotal > 0 && wpMediaLoadedPages < wpMediaTotalPages && onLoadNextWpMediaPage && (
            <button
              type="button"
              disabled={loadingMoreMedia}
              onClick={onLoadNextWpMediaPage}
              className="min-h-[34px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold inline-flex items-center gap-1.5"
            >
              {loadingMoreMedia ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudDownload className="w-3.5 h-3.5" />
              )}
              <span>
                Load More Media ({wpMediaLoadedPages}/{wpMediaTotalPages})
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Selected Writer Banner */}
      {selectedAuthorInfo && (
        <div className="rounded-2xl border border-orange-200 dark:border-orange-900/70 bg-orange-50/70 dark:bg-orange-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#d1881f] text-slate-950 flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="text-xs space-y-0.5">
              <p className="font-bold text-slate-900 dark:text-slate-50 text-sm">
                Media by {selectedAuthorInfo.name}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                Showing {filteredMedia.length} media item(s) uploaded or used in articles by this writer.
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
                <span>Sync Author Media</span>
              </button>
            )}
            {onViewAuthorArticles && (
              <button
                type="button"
                onClick={() => onViewAuthorArticles(selectedAuthorInfo.key, selectedAuthorInfo.wpAuthorId)}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>View Writer&apos;s Articles</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveAuthorKey('all')}
              className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              All Authors
            </button>
          </div>
        </div>
      )}

      {/* Media Grid */}
      {filteredMedia.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
          <ImageIcon className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
            No matching CMS images found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Upload a featured image above, clear author/search filters, or load more media.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMedia.map((item) => {
            const isEditing = editingId === item.id;
            const isArticleDerived = item.source === 'article' || item.id.startsWith('art_media_');
            const isEditableDbItem = !isArticleDerived && !item.id.startsWith('wp_media_');
            const canDelete =
              isEditableDbItem &&
              (item.ownerId === actor.uid ||
                actor.role === 'administrator' ||
                actor.role === 'content_writer_manager');
            const itemAuthorKey = getCmsAuthorKey(item, actor.uid, wpStatus?.wpUserId);
            const authorLabel =
              item.authorName ||
              (item.ownerId === actor.uid ? actor.displayName : 'Author');

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  className="aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden relative group text-left"
                >
                  <img
                    src={item.url}
                    alt={item.altText || item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/75 text-[10px] font-bold text-white">
                    {isArticleDerived ? 'In Article' : item.wpMediaId ? 'Server Media' : 'CMS Upload'}
                  </span>
                </button>
                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Title"
                        className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                      <input
                        type="text"
                        value={editAlt}
                        onChange={(e) => setEditAlt(e.target.value)}
                        placeholder="Alt text"
                        className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                      <input
                        type="text"
                        value={editCaption}
                        onChange={(e) => setEditCaption(e.target.value)}
                        placeholder="Caption"
                        className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(item)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#d1881f] text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>By</span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAuthorKey(itemAuthorKey);
                            if (item.wpAuthorId && onLoadAuthorFromWp) {
                              handleFetchAuthorWp(item.wpAuthorId);
                            }
                          }}
                          className="font-semibold text-orange-700 dark:text-[#d1881f] hover:underline truncate max-w-[180px]"
                        >
                          {authorLabel}
                        </button>
                      </div>
                      {item.postTitle && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                          Article: {item.postTitle}
                        </p>
                      )}
                      {item.altText && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          Alt: {item.altText}
                        </p>
                      )}
                      <p className="text-[11px] font-mono-num text-slate-400">
                        {item.sizeBytes > 0 ? `${Math.round(item.sizeBytes / 1024)} KB · ` : ''}
                        {item.mimeType.replace('image/', '').toUpperCase()}
                        {item.wpMediaId ? ` · Media #${item.wpMediaId}` : ''}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {onSelectFeatured && (
                      <button
                        type="button"
                        onClick={() => onSelectFeatured(item)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Set Featured</span>
                      </button>
                    )}
                    {onInsertIntoEditor && (
                      <button
                        type="button"
                        onClick={() => onInsertIntoEditor(item)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Insert in Article
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(item)}
                      aria-label="Copy image URL"
                      className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#d1881f] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>URL</span>
                        </>
                      )}
                    </button>
                    {!isEditing && isEditableDbItem && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditTitle(item.title);
                          setEditAlt(item.altText);
                          setEditCaption(item.caption);
                        }}
                        aria-label="Edit image details"
                        className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#d1881f]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        aria-label="Delete image"
                        className="min-h-[38px] px-2.5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Media Lightbox Preview */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="max-w-3xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                  {previewItem.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Author: {previewItem.authorName || actor.displayName}
                  {previewItem.postTitle ? ` · Article: ${previewItem.postTitle}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close media preview"
                className="min-h-[36px] min-w-[36px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={previewItem.url}
                alt={previewItem.altText || previewItem.title}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 truncate max-w-md">
                {previewItem.url}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyUrl(previewItem)}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedId === previewItem.id ? 'Copied!' : 'Copy URL'}</span>
                </button>
                <a
                  href={previewItem.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3 rounded-lg bg-[#d1881f] text-slate-950 font-bold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Original</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
