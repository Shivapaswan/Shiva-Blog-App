import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  Table2,
  Undo2,
  X,
} from 'lucide-react';
import { computeRichTextCounts, sanitizeClientRichHtml } from '../../lib/cmsOfflineDb';

interface RichTextEditorProps {
  articleId: string;
  value: string;
  onChange: (nextHtml: string) => void;
  onOpenMediaPicker?: () => void;
  autoSaveStatus: string;
  insertedImageSignal?: {
    url: string;
    altText: string;
    caption: string;
    wpMediaId?: number;
    nonce: number;
  } | null;
}

function unwrapDirectMediaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^\/api\/media-proxy\?/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed, 'https://local.invalid');
      const target = parsed.searchParams.get('url');
      if (target) {
        return target.replace(/^http:\/\/(www\.)?shivapaswan\.com\.np/i, 'https://www.shivapaswan.com.np');
      }
    } catch {
      // fall through
    }
  }
  return trimmed.replace(/^http:\/\/(www\.)?shivapaswan\.com\.np/i, 'https://www.shivapaswan.com.np');
}

export function RichTextEditor({
  articleId,
  value,
  onChange,
  onOpenMediaPicker,
  autoSaveStatus,
  insertedImageSignal,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastArticleIdRef = useRef<string>('');
  const lastExternalValueRef = useRef<string>('');

  const [previewMode, setPreviewMode] = useState(false);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);

  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const [imgAlt, setImgAlt] = useState('');
  const [imgCaption, setImgCaption] = useState('');
  const [imgError, setImgError] = useState<string | null>(null);

  // Sync editor DOM when switching article or loading an external conflict resolution
  useEffect(() => {
    const el = editorRef.current;
    if (!el || previewMode) return;
    const cleanedValue = sanitizeClientRichHtml(value || '') || '<p></p>';
    const isDifferentArticle = lastArticleIdRef.current !== articleId;
    const isExternalReset = value !== lastExternalValueRef.current && cleanedValue !== el.innerHTML;
    if (isDifferentArticle || isExternalReset) {
      el.innerHTML = cleanedValue;
      // Ensure DOM images load reliably without saving referrerpolicy into stored HTML
      el.querySelectorAll('img').forEach((img) => img.setAttribute('referrerpolicy', 'no-referrer'));
      lastArticleIdRef.current = articleId;
      lastExternalValueRef.current = value;
    }
  }, [articleId, value, previewMode]);

  // Handle image picked from Media Library modal
  useEffect(() => {
    if (!insertedImageSignal) return;
    insertFigureHtml(
      insertedImageSignal.url,
      insertedImageSignal.altText,
      insertedImageSignal.caption,
      insertedImageSignal.wpMediaId
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertedImageSignal?.nonce]);

  const counts = useMemo(() => computeRichTextCounts(value), [value]);

  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }

  function emitChange() {
    const el = editorRef.current;
    if (!el) return;
    el.querySelectorAll('img').forEach((img) => {
      if (!img.getAttribute('referrerpolicy')) {
        img.setAttribute('referrerpolicy', 'no-referrer');
      }
    });
    const cleaned = sanitizeClientRichHtml(el.innerHTML);
    lastExternalValueRef.current = cleaned;
    onChange(cleaned);
  }

  function runCommand(command: string, commandVal?: string) {
    if (previewMode) return;
    restoreSelection();
    document.execCommand(command, false, commandVal);
    emitChange();
    saveSelection();
  }

  function insertHtmlAtCursor(htmlFragment: string) {
    if (previewMode) setPreviewMode(false);
    setTimeout(() => {
      restoreSelection();
      const safe = sanitizeClientRichHtml(htmlFragment);
      if (document.queryCommandSupported('insertHTML')) {
        document.execCommand('insertHTML', false, safe);
      } else if (editorRef.current) {
        editorRef.current.innerHTML += safe;
      }
      emitChange();
    }, 0);
  }

  function insertFigureHtml(url: string, alt: string, caption: string, wpMediaId?: number) {
    const safeUrl = unwrapDirectMediaUrl(url);
    if (!/^(https:\/\/|\/api\/cms\/media\/file\/)/i.test(safeUrl)) return;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const captionHtml = caption.trim()
      ? `<figcaption>${esc(caption.trim())}</figcaption>`
      : '';
    const mediaAttr =
      typeof wpMediaId === 'number' && wpMediaId > 0
        ? ` data-wp-media-id="${wpMediaId}"`
        : '';
    const html = `<figure><img src="${esc(safeUrl)}" alt="${esc(alt.trim() || 'Article image')}"${mediaAttr} />${captionHtml}</figure><p><br /></p>`;
    insertHtmlAtCursor(html);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const plainData = e.clipboardData.getData('text/plain');
    let cleanToInsert = '';
    if (htmlData) {
      cleanToInsert = sanitizeClientRichHtml(htmlData);
    }
    if (!cleanToInsert && plainData) {
      const escaped = plainData
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      cleanToInsert = escaped
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
        .join('');
    }
    if (cleanToInsert) {
      document.execCommand('insertHTML', false, cleanToInsert);
      emitChange();
    }
  }

  function handleConfirmLink() {
    const trimmed = linkUrl.trim();
    if (!/^(https:\/\/|mailto:)/i.test(trimmed)) {
      setLinkError('Links must use HTTPS (https://...) or mailto: for reader safety.');
      return;
    }
    const label = (linkLabel.trim() || trimmed).replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeHref = trimmed.replace(/"/g, '&quot;');
    insertHtmlAtCursor(
      `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
    setLinkError(null);
    setLinkLabel('');
    setLinkUrl('https://');
    setLinkModalOpen(false);
  }

  function handleConfirmTable() {
    const rows = Math.max(2, Math.min(10, tableRows));
    const cols = Math.max(2, Math.min(6, tableCols));
    let header = '<tr>';
    for (let c = 1; c <= cols; c++) {
      header += `<th>Column ${c}</th>`;
    }
    header += '</tr>';

    let body = '';
    for (let r = 1; r < rows; r++) {
      body += '<tr>';
      for (let c = 1; c <= cols; c++) {
        body += `<td>Cell ${r}.${c}</td>`;
      }
      body += '</tr>';
    }
    insertHtmlAtCursor(`<table><thead>${header}</thead><tbody>${body}</tbody></table><p><br /></p>`);
    setTableModalOpen(false);
  }

  function handleConfirmManualImage() {
    const trimmed = unwrapDirectMediaUrl(imgUrl);
    if (!/^(https:\/\/|\/api\/cms\/media\/file\/)/i.test(trimmed)) {
      setImgError('Image URL must be HTTPS or an uploaded Shiva Blog media asset.');
      return;
    }
    insertFigureHtml(trimmed, imgAlt, imgCaption);
    setImgUrl('');
    setImgAlt('');
    setImgCaption('');
    setImgError(null);
    setImageModalOpen(false);
  }

  const sanitizedPreview = useMemo(() => {
    const cleaned = sanitizeClientRichHtml(value);
    return cleaned.replace(/<img\b([^>]*)>/gi, '<img referrerpolicy="no-referrer"$1>');
  }, [value]);

  const blockOptions = [
    { label: 'Paragraph', icon: Pilcrow, action: () => runCommand('formatBlock', '<p>') },
    { label: 'Heading 1', icon: Heading1, action: () => runCommand('formatBlock', '<h1>') },
    { label: 'Heading 2', icon: Heading2, action: () => runCommand('formatBlock', '<h2>') },
    { label: 'Heading 3', icon: Heading3, action: () => runCommand('formatBlock', '<h3>') },
    ...(onOpenMediaPicker
      ? [
          {
            label: 'Image',
            icon: ImagePlus,
            action: () => {
              saveSelection();
              onOpenMediaPicker();
            },
          },
        ]
      : []),
    { label: 'List', icon: List, action: () => runCommand('insertUnorderedList') },
    { label: 'Numbered List', icon: ListOrdered, action: () => runCommand('insertOrderedList') },
    { label: 'Quote', icon: Quote, action: () => runCommand('formatBlock', '<blockquote>') },
    {
      label: 'Table',
      icon: Table2,
      action: () => {
        saveSelection();
        setTableModalOpen(true);
      },
    },
    {
      label: 'Separator',
      icon: Minus,
      action: () => insertHtmlAtCursor('<hr /><p><br /></p>'),
    },
  ];

  // Block Editor toolbar aligned with WordPress Gutenberg blocks (no Classic Editor options)
  const toolbarButtons = [
    { label: 'Undo', icon: Undo2, action: () => runCommand('undo') },
    { label: 'Redo', icon: Redo2, action: () => runCommand('redo') },
    { label: 'Paragraph', icon: Pilcrow, action: () => runCommand('formatBlock', '<p>') },
    { label: 'H1', icon: Heading1, action: () => runCommand('formatBlock', '<h1>') },
    { label: 'H2', icon: Heading2, action: () => runCommand('formatBlock', '<h2>') },
    { label: 'H3', icon: Heading3, action: () => runCommand('formatBlock', '<h3>') },
    { label: 'Bold', icon: Bold, action: () => runCommand('bold') },
    { label: 'Italic', icon: Italic, action: () => runCommand('italic') },
    { label: 'Align Left', icon: AlignLeft, action: () => runCommand('justifyLeft') },
    { label: 'Align Center', icon: AlignCenter, action: () => runCommand('justifyCenter') },
    { label: 'Align Right', icon: AlignRight, action: () => runCommand('justifyRight') },
    { label: 'Bullet List', icon: List, action: () => runCommand('insertUnorderedList') },
    { label: 'Numbered List', icon: ListOrdered, action: () => runCommand('insertOrderedList') },
    { label: 'Quote', icon: Quote, action: () => runCommand('formatBlock', '<blockquote>') },
    {
      label: 'Insert Link',
      icon: Link2,
      action: () => {
        saveSelection();
        setLinkModalOpen(true);
      },
    },
    ...(onOpenMediaPicker
      ? [
          {
            label: 'Insert Image Block',
            icon: ImagePlus,
            action: () => {
              saveSelection();
              onOpenMediaPicker();
            },
          },
        ]
      : []),
    {
      label: 'Insert Table Block',
      icon: Table2,
      action: () => {
        saveSelection();
        setTableModalOpen(true);
      },
    },
    {
      label: 'Separator Block',
      icon: Minus,
      action: () => insertHtmlAtCursor('<hr /><p><br /></p>'),
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Block Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1">
          <div className="relative">
            <button
              type="button"
              disabled={previewMode}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
                setBlockMenuOpen((prev) => !prev);
              }}
              className="min-h-[36px] px-2.5 rounded-lg bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Block</span>
            </button>
            {blockMenuOpen && !previewMode && (
              <div className="absolute left-0 top-full mt-1.5 z-30 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 grid grid-cols-1 gap-0.5">
                {blockOptions.map((blk) => {
                  const Icon = blk.icon;
                  return (
                    <button
                      key={blk.label}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setBlockMenuOpen(false);
                        blk.action();
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-orange-50 dark:hover:bg-slate-800 flex items-center gap-2"
                    >
                      <Icon className="w-3.5 h-3.5 text-orange-700 dark:text-[#d1881f]" />
                      <span>{blk.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {toolbarButtons.map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.label}
                type="button"
                title={btn.label}
                aria-label={btn.label}
                disabled={previewMode}
                onMouseDown={(e) => {
                  e.preventDefault();
                  btn.action();
                }}
                className="min-w-[36px] min-h-[36px] px-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-orange-100 dark:hover:bg-slate-800 hover:text-orange-800 dark:hover:text-[#d1881f] disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              saveSelection();
              setImageModalOpen(true);
            }}
            disabled={previewMode}
            className="min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#d1881f] disabled:opacity-40"
          >
            Image URL + Caption
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPreviewMode((prev) => !prev)}
          className={`min-h-[36px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            previewMode
              ? 'bg-[#d1881f] text-slate-950'
              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#d1881f]'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{previewMode ? 'Edit Blocks' : 'Live Preview'}</span>
        </button>
      </div>

      {/* Inline Dialogs for Link / Table / Captioned Image */}
      {linkModalOpen && (
        <div className="p-4 bg-orange-50/70 dark:bg-slate-950 border-b border-orange-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Insert HTTPS Hyperlink
            </span>
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Link anchor text (e.g. Official Notice)"
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://www.shivapaswan.com.np/..."
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          {linkError && <p className="text-xs text-red-600 dark:text-red-400">{linkError}</p>}
          <button
            type="button"
            onClick={handleConfirmLink}
            className="min-h-[38px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold"
          >
            Insert Hyperlink
          </button>
        </div>
      )}

      {tableModalOpen && (
        <div className="p-4 bg-orange-50/70 dark:bg-slate-950 border-b border-orange-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Insert Table Block
            </span>
            <button
              type="button"
              onClick={() => setTableModalOpen(false)}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
              Rows:
              <input
                type="number"
                min={2}
                max={10}
                value={tableRows}
                onChange={(e) => setTableRows(Number(e.target.value))}
                className="w-16 min-h-[38px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
              Columns:
              <input
                type="number"
                min={2}
                max={6}
                value={tableCols}
                onChange={(e) => setTableCols(Number(e.target.value))}
                className="w-16 min-h-[38px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </label>
            <button
              type="button"
              onClick={handleConfirmTable}
              className="min-h-[38px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold"
            >
              Insert Table Block
            </button>
          </div>
        </div>
      )}

      {imageModalOpen && (
        <div className="p-4 bg-orange-50/70 dark:bg-slate-950 border-b border-orange-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Insert Image Block
            </span>
            <button
              type="button"
              onClick={() => setImageModalOpen(false)}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="url"
              value={imgUrl}
              onChange={(e) => setImgUrl(e.target.value)}
              placeholder="HTTPS image URL"
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={imgAlt}
              onChange={(e) => setImgAlt(e.target.value)}
              placeholder="Alt text (accessibility & SEO)"
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={imgCaption}
              onChange={(e) => setImgCaption(e.target.value)}
              placeholder="Visible image caption (optional)"
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          {imgError && <p className="text-xs text-red-600 dark:text-red-400">{imgError}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleConfirmManualImage}
              className="min-h-[38px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold"
            >
              Insert Image Block
            </button>
            {onOpenMediaPicker && (
              <button
                type="button"
                onClick={() => {
                  setImageModalOpen(false);
                  onOpenMediaPicker();
                }}
                className="min-h-[38px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Browse Uploaded Media Library
              </button>
            )}
          </div>
        </div>
      )}

      {/* Editable Surface or Live Preview */}
      {previewMode ? (
        <div
          className="article-prose min-h-[360px] p-5 sm:p-6 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 overflow-y-auto"
          dangerouslySetInnerHTML={{
            __html:
              sanitizedPreview ||
              '<p>Start writing in Nepali Unicode or English to preview your article...</p>',
          }}
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emitChange}
          onBlur={saveSelection}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onPaste={handlePaste}
          lang="ne"
          dir="auto"
          aria-label="Block article content editor"
          className="article-prose min-h-[380px] max-h-[620px] overflow-y-auto p-5 sm:p-6 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-300 [&_th]:dark:border-slate-700 [&_th]:p-2 [&_th]:bg-slate-100 [&_th]:dark:bg-slate-800 [&_td]:border [&_td]:border-slate-300 [&_td]:dark:border-slate-700 [&_td]:p-2 [&_blockquote]:border-l-4 [&_blockquote]:border-[#d1881f] [&_blockquote]:pl-4 [&_blockquote]:italic [&_figure]:my-4 [&_figcaption]:text-xs [&_figcaption]:text-slate-500 [&_figcaption]:mt-1.5 [&_figcaption]:text-center [&_h1]:text-2xl [&_h1]:font-extrabold [&_h2]:text-xl [&_h2]:font-bold [&_h3]:text-lg [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
        />
      )}

      {/* Footer Counters & Auto-Save Timestamp */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4 font-mono-num">
          <span>{counts.wordCount} words</span>
          <span>{counts.charCount} characters</span>
          <span>Block Editor</span>
        </div>
        <span className="text-orange-700 dark:text-[#d1881f] font-semibold">
          {autoSaveStatus}
        </span>
      </div>
    </div>
  );
}
