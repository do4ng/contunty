import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'sendary/components';
import { ContentActions } from './ContentActions';
import { MarkdownPreview } from './MarkdownPreview';
import { Select } from './Select';
import { DEFAULT_SETTINGS } from '../lib/api';
import { getDataStore, useDataStore } from '../lib/store';
import { formatMarkdownWithCursor } from '../lib/formatMarkdown';
import { renderHighlightedMarkdown } from '../lib/markdownHighlight';
import { generateSlug } from '../lib/template';
import type { AppSettings, PostInput, PostMetadata } from '../types/database';

type EditorMode = 'write' | 'split' | 'preview';

function subscribeWideViewport(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(min-width: 960px)');
  mq.addEventListener?.('change', listener);
  return () => mq.removeEventListener?.('change', listener);
}

function getWideViewportSnapshot(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= 960;
}

function getWideViewportServerSnapshot(): boolean {
  return true;
}

interface MetadataRow {
  id: number;
  key: string;
  value: string;
}

const SUGGESTED_META_KEYS = ['description', 'cover', 'author', 'excerpt'] as const;

interface PostEditorProps {
  mode: 'create' | 'edit';
  projectId: string;
  projectSlug: string;
  initialTitle?: string;
  initialSlug?: string;
  initialContent?: string;
  initialDirectory?: string;
  initialMetadata?: PostMetadata;
  initialPublished?: boolean;
  initialHighlightedBlocks?: Record<string, string>;
  settings?: AppSettings;
  onSave: (input: PostInput) => Promise<void>;
  onRegenerateTitle?: () => string;
  saving: boolean;
  error: string | null;
  savedNotice?: string | null;
}

function splitMetadata(
  meta: PostMetadata | undefined,
  schema: AppSettings['metadata_schema'],
  startId: number,
): { schemaValues: Record<string, string>; customRows: MetadataRow[] } {
  const schemaKeys = new Set(schema.map((f) => f.key));
  const schemaValues: Record<string, string> = {};
  for (const field of schema) {
    schemaValues[field.key] = meta?.[field.key] ?? '';
  }

  const customRows: MetadataRow[] = [];
  if (meta) {
    let idx = 0;
    for (const [key, value] of Object.entries(meta)) {
      if (schemaKeys.has(key)) continue;
      customRows.push({ id: startId + idx++, key, value });
    }
  }

  return { schemaValues, customRows };
}

function combineMetadata(
  schemaValues: Record<string, string>,
  schema: AppSettings['metadata_schema'],
  customRows: MetadataRow[],
): PostMetadata {
  const result: PostMetadata = {};

  for (const field of schema) {
    const val = schemaValues[field.key];
    if (val !== undefined && val !== '') {
      result[field.key] = val;
    }
  }

  for (const row of customRows) {
    const key = row.key.trim();
    if (!key) continue;
    result[key] = row.value;
  }

  return result;
}

function isMarkdownOrTextFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.txt') ||
    file.type === 'text/markdown' ||
    file.type === 'text/plain'
  );
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

export function PostEditor({
  mode,
  projectId,
  projectSlug,
  initialTitle = '',
  initialSlug = '',
  initialContent = '',
  initialDirectory = '',
  initialMetadata,
  initialPublished = false,
  initialHighlightedBlocks,
  settings = DEFAULT_SETTINGS,
  onSave,
  onRegenerateTitle,
  saving,
  error,
  savedNotice,
}: PostEditorProps) {
  const nextMetaIdRef = useRef(1);
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState(initialSlug);
  const [slugEdited, setSlugEdited] = useState(Boolean(initialSlug));
  const [directory, setDirectory] = useState(initialDirectory);
  const [content, setContent] = useState(initialContent);
  const [schemaValues, setSchemaValues] = useState<Record<string, string>>(
    () => splitMetadata(initialMetadata, settings.metadata_schema, 1).schemaValues,
  );
  const [metaRows, setMetaRows] = useState<MetadataRow[]>(() => {
    const { customRows } = splitMetadata(
      initialMetadata,
      settings.metadata_schema,
      nextMetaIdRef.current,
    );
    nextMetaIdRef.current += customRows.length + 1;
    return customRows;
  });
  const [metaOpen, setMetaOpen] = useState(
    Boolean(
      (initialMetadata && Object.keys(initialMetadata).length > 0) ||
        settings.metadata_schema.some((f) => f.required),
    ),
  );
  const [isPublished, setIsPublished] = useState(initialPublished);
  const { editorViewMode } = useDataStore();
  const isWideViewport = useSyncExternalStore(
    subscribeWideViewport,
    getWideViewportSnapshot,
    getWideViewportServerSnapshot,
  );
  const preferredViewMode: EditorMode = editorViewMode ?? settings.editor_default_view;
  const viewMode: EditorMode =
    !isWideViewport && preferredViewMode === 'split' ? 'write' : preferredViewMode;
  const setViewMode = (next: EditorMode) => {
    getDataStore().setEditorViewMode(next);
  };
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const userEditedTitleRef = useRef(false);
  const userEditedContentRef = useRef(false);
  const userEditedMetaRef = useRef(false);
  const latestContentRef = useRef(content);
  latestContentRef.current = content;

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        title: title.trim(),
        slug: slug.trim(),
        directory,
        content,
        metadata: combineMetadata(schemaValues, settings.metadata_schema, metaRows),
      }),
    [title, slug, directory, content, schemaValues, settings.metadata_schema, metaRows],
  );
  const [savedSnapshot, setSavedSnapshot] = useState(currentSnapshot);
  const isDirty = currentSnapshot !== savedSnapshot;

  // Sync when async initial values arrive on /write (template) or /edit/[id] (fetched post)
  useEffect(() => {
    if (mode === 'edit') {
      setTitle(initialTitle);
      setSlug(initialSlug);
      setSlugEdited(Boolean(initialSlug));
      setDirectory(initialDirectory);
      if (initialContent !== latestContentRef.current) {
        setContent(initialContent);
      }
      setIsPublished(initialPublished);
      const { schemaValues: nextSchemaVals, customRows } = splitMetadata(
        initialMetadata,
        settings.metadata_schema,
        nextMetaIdRef.current,
      );
      nextMetaIdRef.current += customRows.length + 1;
      setSchemaValues(nextSchemaVals);
      setMetaRows(customRows);
      if (
        customRows.length > 0 ||
        Object.values(nextSchemaVals).some((v) => v.trim().length > 0)
      ) {
        setMetaOpen(true);
      }
      setSavedSnapshot(
        JSON.stringify({
          title: initialTitle.trim(),
          slug: initialSlug.trim(),
          directory: initialDirectory,
          content: initialContent,
          metadata: combineMetadata(nextSchemaVals, settings.metadata_schema, customRows),
        }),
      );
    } else {
      const nextTitle =
        !userEditedTitleRef.current && initialTitle ? initialTitle : title;
      const nextContent =
        !userEditedContentRef.current && initialContent ? initialContent : content;
      const nextDir = initialDirectory || directory;
      let nextMeta = combineMetadata(schemaValues, settings.metadata_schema, metaRows);

      if (!userEditedTitleRef.current && initialTitle) {
        setTitle(initialTitle);
      }
      if (!userEditedContentRef.current && initialContent) {
        setContent(initialContent);
      }
      if (initialDirectory) {
        setDirectory(initialDirectory);
      }
      if (!userEditedMetaRef.current && initialMetadata) {
        const { schemaValues: nextSchemaVals, customRows } = splitMetadata(
          initialMetadata,
          settings.metadata_schema,
          nextMetaIdRef.current,
        );
        nextMetaIdRef.current += customRows.length + 1;
        setSchemaValues(nextSchemaVals);
        setMetaRows(customRows);
        nextMeta = combineMetadata(nextSchemaVals, settings.metadata_schema, customRows);
      }
      if (settings.metadata_schema.some((f) => f.required)) {
        setMetaOpen(true);
      }
      if (
        !userEditedTitleRef.current &&
        !userEditedContentRef.current &&
        !userEditedMetaRef.current
      ) {
        setSavedSnapshot(
          JSON.stringify({
            title: nextTitle.trim(),
            slug: slug.trim(),
            directory: nextDir,
            content: nextContent,
            metadata: nextMeta,
          }),
        );
      }
      setIsPublished(initialPublished);
    }
  }, [
    mode,
    initialTitle,
    initialSlug,
    initialDirectory,
    initialContent,
    initialMetadata,
    initialPublished,
    settings.metadata_schema,
  ]);

  // Apply configured default editor view on desktop screens
  const computedSlugPlaceholder = useMemo(() => {
    return title.trim() ? generateSlug(title) : 'auto-generated-from-title';
  }, [title]);

  const wordCount = useMemo(() => {
    const trimmed = content.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [content]);

  const highlightedContent = useMemo(() => {
    return renderHighlightedMarkdown(content);
  }, [content]);

  function insertTextAtCursor(snippet: string) {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => (prev ? `${prev}\n${snippet}` : snippet));
      return;
    }

    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    setContent((prev) => `${prev.slice(0, start)}${snippet}${prev.slice(end)}`);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        const nextPos = start + snippet.length;
        textareaRef.current.focus();
        textareaRef.current.selectionStart = nextPos;
        textareaRef.current.selectionEnd = nextPos;
      }
    });
  }

  function wrapSelection(marker: string) {
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const wrapped = `${marker}${selected}${marker}`;
    const next = `${content.slice(0, start)}${wrapped}${content.slice(end)}`;
    userEditedContentRef.current = true;
    setContent(next);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      if (selected.length > 0) {
        textareaRef.current.selectionStart = start + marker.length;
        textareaRef.current.selectionEnd = end + marker.length;
      } else {
        textareaRef.current.selectionStart = start + marker.length;
        textareaRef.current.selectionEnd = start + marker.length;
      }
    });
  }

  function insertLinePrefix(prefix: string) {
    const el = textareaRef.current;
    if (!el) {
      userEditedContentRef.current = true;
      setContent((prev) => (prev ? `${prev}\n${prefix}` : prefix));
      return;
    }

    const start = el.selectionStart;
    const lineStart = content.lastIndexOf('\n', start - 1) + 1;
    const next = `${content.slice(0, lineStart)}${prefix}${content.slice(lineStart)}`;
    userEditedContentRef.current = true;
    setContent(next);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const nextPos = start + prefix.length;
      textareaRef.current.focus();
      textareaRef.current.selectionStart = nextPos;
      textareaRef.current.selectionEnd = nextPos;
    });
  }

  function insertMarkdownLink() {
    const el = textareaRef.current;
    if (!el) {
      insertTextAtCursor('[text](https://)');
      return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || 'text';
    const snippet = `[${selected}](https://)`;
    const next = `${content.slice(0, start)}${snippet}${content.slice(end)}`;
    userEditedContentRef.current = true;
    setContent(next);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const urlStart = start + selected.length + 3;
      const urlEnd = urlStart + 8;
      textareaRef.current.focus();
      textareaRef.current.selectionStart = urlStart;
      textareaRef.current.selectionEnd = urlEnd;
    });
  }

  // Warn before closing tab or reloading when there are unsaved changes
  useEffect(() => {
    if (!isDirty) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  async function handleFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;

    setLocalError(null);

    const snippets: string[] = [];
    let hasImageUpload = false;

    for (const file of list) {
      if (isMarkdownOrTextFile(file)) {
        const text = await file.text();
        if (!content.trim() && list.length === 1) {
          setContent(text);
          return;
        }
        snippets.push(text);
      } else if (isImageFile(file)) {
        hasImageUpload = true;
        setUploading(true);
        try {
          const uploaded = await getDataStore().uploadImage(projectId, file);
          const alt = stripExtension(file.name) || 'image';
          snippets.push(`![${alt}](${uploaded.publicUrl})`);
        } catch (err) {
          setLocalError(err instanceof Error ? err.message : 'Failed to upload image.');
        } finally {
          setUploading(false);
        }
      } else {
        setLocalError(
          `Unsupported file "${file.name}". Drop Markdown (.md, .txt) or image files.`,
        );
      }
    }

    if (snippets.length > 0) {
      const joined = snippets.join('\n\n');
      insertTextAtCursor(hasImageUpload ? `\n${joined}\n` : joined);
    }
  }

  async function runPrettierFormat(): Promise<string> {
    if (!content.trim()) return content;

    const el = textareaRef.current;
    const hadFocus = typeof document !== 'undefined' && document.activeElement === el;
    const cursorOffset = el?.selectionStart ?? 0;
    const textareaScrollTop = el?.scrollTop ?? 0;
    const windowScrollY = typeof window !== 'undefined' ? window.scrollY : 0;

    setFormatting(true);
    setLocalError(null);
    try {
      const { formatted, cursorOffset: nextCursor } = await formatMarkdownWithCursor(
        content,
        cursorOffset,
        {
          tabWidth: settings.editor_tab_size,
          proseWrap: settings.prettier_prose_wrap,
          printWidth: settings.prettier_print_width,
          singleQuote: settings.prettier_single_quote,
        },
      );

      if (formatted !== content) {
        userEditedContentRef.current = true;
        latestContentRef.current = formatted;
        setContent(formatted);

        requestAnimationFrame(() => {
          const target = textareaRef.current;
          if (target) {
            if (hadFocus) {
              target.focus({ preventScroll: true });
            }
            target.setSelectionRange(nextCursor, nextCursor);
            target.scrollTop = textareaScrollTop;
            if (backdropRef.current) {
              backdropRef.current.scrollTop = textareaScrollTop;
            }
          }
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: windowScrollY, behavior: 'instant' });
          }
        });
      }

      return formatted;
    } catch (err) {
      console.error('[contunty] Prettier format failed:', err);
      setLocalError(
        `Prettier format failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return content;
    } finally {
      setFormatting(false);
    }
  }

  async function submitWithPublishState(
    publishState: boolean,
    options?: { format?: boolean },
  ) {
    setLocalError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setLocalError('Title is required.');
      return;
    }

    for (const field of settings.metadata_schema) {
      if (field.required && !(schemaValues[field.key] ?? '').trim()) {
        setMetaOpen(true);
        setLocalError(`Metadata field "${field.key}" is required.`);
        return;
      }
    }

    const shouldFormat =
      (options?.format ?? settings.editor_format_on_save) &&
      settings.editor_format_on_save &&
      content.trim().length > 0;

    const contentToSave = shouldFormat ? await runPrettierFormat() : content;

    const metadataPayload = combineMetadata(
      schemaValues,
      settings.metadata_schema,
      metaRows,
    );

    setIsPublished(publishState);
    await onSave({
      title: trimmedTitle,
      slug: slugEdited ? slug.trim() : '',
      content: contentToSave,
      directory,
      metadata: metadataPayload,
      is_published: publishState,
    });
    setSavedSnapshot(
      JSON.stringify({
        title: trimmedTitle,
        slug: slug.trim(),
        directory,
        content: contentToSave,
        metadata: metadataPayload,
      }),
    );
  }

  function updateSchemaValue(key: string, nextValue: string) {
    userEditedMetaRef.current = true;
    setSchemaValues((prev) => ({ ...prev, [key]: nextValue }));
  }

  function addMetaRow(prefillKey = '') {
    userEditedMetaRef.current = true;
    const id = nextMetaIdRef.current++;
    setMetaRows((prev) => [...prev, { id, key: prefillKey, value: '' }]);
    setMetaOpen(true);
  }

  function updateMetaRow(id: number, field: 'key' | 'value', nextValue: string) {
    userEditedMetaRef.current = true;
    setMetaRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: nextValue } : row)),
    );
  }

  function removeMetaRow(id: number) {
    userEditedMetaRef.current = true;
    setMetaRows((prev) => prev.filter((row) => row.id !== id));
  }

  // Cmd/Ctrl + S formats Markdown (preserving cursor) and saves; Alt + Shift + F formats only
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (!saving && !uploading && !formatting) {
          void submitWithPublishState(isPublished, { format: true });
        }
        return;
      }

      if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (!formatting && !saving) {
          void runPrettierFormat();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  function handleTextareaKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Tab') {
      event.preventDefault();
      const spaces = ' '.repeat(settings.editor_tab_size);
      const el = event.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${content.slice(0, start)}${spaces}${content.slice(end)}`;
      userEditedContentRef.current = true;
      setContent(next);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + spaces.length;
          textareaRef.current.selectionEnd = start + spaces.length;
        }
      });
      return;
    }

    if (event.metaKey || event.ctrlKey) {
      const key = event.key.toLowerCase();
      if (key === 'b') {
        event.preventDefault();
        wrapSelection('**');
      } else if (key === 'i') {
        event.preventDefault();
        wrapSelection('*');
      }
    }
  }

  function handleTextareaScroll(event: React.UIEvent<HTMLTextAreaElement>) {
    if (!backdropRef.current) return;
    backdropRef.current.scrollTop = event.currentTarget.scrollTop;
    backdropRef.current.scrollLeft = event.currentTarget.scrollLeft;
  }

  function handleDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.files || event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    void handleFiles(event.dataTransfer.files);
  }

  function handlePaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = event.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      event.preventDefault();
      void handleFiles(imageFiles);
    }
  }

  function handleRegenerate() {
    if (!onRegenerateTitle) return;
    const nextTitle = onRegenerateTitle();
    userEditedTitleRef.current = false;
    setTitle(nextTitle);
  }

  const displayError = localError || error;
  const showWritePane = viewMode === 'write' || viewMode === 'split';
  const showPreviewPane = viewMode === 'preview' || viewMode === 'split';
  const filledSchemaCount = settings.metadata_schema.filter(
    (f) => (schemaValues[f.key] ?? '').trim().length > 0,
  ).length;
  const activeMetaCount =
    filledSchemaCount + metaRows.filter((row) => row.key.trim().length > 0).length;
  const usedMetaKeys = new Set([
    ...settings.metadata_schema.map((f) => f.key.toLowerCase()),
    ...metaRows.map((row) => row.key.trim().toLowerCase()),
  ]);
  const availableSuggestions = SUGGESTED_META_KEYS.filter((k) => !usedMetaKeys.has(k));

  return (
    <div className="editor-shell">
      <header className="editor-bar">
        <div className="editor-bar-inner">
          <div className="editor-bar-left">
            <Link
              href={projectSlug ? `/${encodeURIComponent(projectSlug)}` : '/'}
              className="btn btn--ghost btn--sm"
              aria-label="Back to content"
              onClick={(e) => {
                if (
                  isDirty &&
                  !window.confirm('You have unsaved changes. Leave without saving?')
                ) {
                  e.preventDefault();
                }
              }}
            >
              <i className="ri-arrow-left-line icon icon--sm" aria-hidden="true" />
              <span className="hide-xs">Content</span>
            </Link>
            <span className="editor-status-text loading-inline">
              {(uploading || saving || formatting) ? (
                <span className="spinner spinner--sm" aria-hidden="true" />
              ) : isDirty ? (
                <span className="unsaved-dot" title="Unsaved changes" aria-hidden="true" />
              ) : null}
              <span>
                {uploading
                  ? 'Uploading image…'
                  : formatting
                    ? 'Formatting…'
                    : saving
                      ? 'Saving…'
                      : isDirty
                        ? 'Unsaved'
                        : savedNotice
                          ? savedNotice
                          : isPublished
                            ? 'Published'
                            : 'Draft'}
              </span>
            </span>
          </div>

          <div className="editor-bar-right">
            <ContentActions
              item={{
                title: title.trim() || 'Untitled',
                slug: slug.trim() || generateSlug(title.trim()),
                content,
                directory,
                metadata: combineMetadata(schemaValues, settings.metadata_schema, metaRows),
                is_published: isPublished,
              }}
              siteUrl={settings.site_url}
              allowShare={mode === 'edit'}
              compactLabels
            />
            {mode === 'edit' && isPublished && settings.site_url && slug.trim() && (
              <a
                href={`${settings.site_url}/${slug.trim()}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn--ghost btn--sm"
                aria-label="View published content"
              >
                <i className="ri-external-link-line icon icon--sm" aria-hidden="true" />
                <span className="hide-xs">View</span>
              </a>
            )}
            <button
              type="button"
              className="btn btn--sm"
              disabled={saving || uploading}
              onClick={() => void submitWithPublishState(false)}
            >
              <i className="ri-draft-line icon icon--sm" aria-hidden="true" />
              <span>{isPublished ? 'Unpublish' : 'Draft'}</span>
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={saving || uploading}
              onClick={() => void submitWithPublishState(true)}
            >
              <i
                className={`${
                  mode === 'edit' && isPublished ? 'ri-check-line' : 'ri-send-plane-2-line'
                } icon icon--sm`}
                aria-hidden="true"
              />
              <span>{mode === 'edit' && isPublished ? 'Update' : 'Publish'}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="editor-subbar">
        <div className="editor-subbar-inner">
          <div className="editor-mode-tabs" role="tablist" aria-label="Editor view">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'write'}
              className={`tab-btn${viewMode === 'write' ? ' tab-btn--active' : ''}`}
              onClick={() => setViewMode('write')}
            >
              <i className="ri-edit-2-line icon icon--sm" aria-hidden="true" />
              <span>Write</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'split'}
              className={`tab-btn editor-split-tab${viewMode === 'split' ? ' tab-btn--active' : ''}`}
              onClick={() => setViewMode('split')}
            >
              <i className="ri-layout-column-line icon icon--sm" aria-hidden="true" />
              <span>Split</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'preview'}
              className={`tab-btn${viewMode === 'preview' ? ' tab-btn--active' : ''}`}
              onClick={() => setViewMode('preview')}
            >
              <i className="ri-eye-line icon icon--sm" aria-hidden="true" />
              <span>Preview</span>
            </button>
          </div>

          <div className="editor-subbar-right">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={formatting || saving || !content.trim()}
              onClick={() => void runPrettierFormat()}
              title="Format Markdown with Prettier (Alt + Shift + F)"
            >
              <i className="ri-code-s-slash-line icon icon--sm" aria-hidden="true" />
              <span>{formatting ? 'Formatting…' : 'Format'}</span>
            </button>
            <span className="editor-stats">
              {wordCount} {wordCount === 1 ? 'word' : 'words'}
              <span className="hide-xs"> · {content.length} chars</span>
            </span>
          </div>
        </div>
      </div>

      <main className="editor-main">
        {displayError && (
          <div className="editor-error-banner" role="alert">
            {displayError}
          </div>
        )}

        <div className="editor-meta">
          <div className="editor-title-row">
            <input
              type="text"
              className="editor-title-input"
              placeholder="Content title"
              value={title}
              onChange={(e) => {
                userEditedTitleRef.current = true;
                setTitle(e.target.value);
              }}
              aria-label="Content title"
            />
            {mode === 'create' && onRegenerateTitle && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={handleRegenerate}
                title="Re-apply auto title template"
              >
                <i className="ri-refresh-line icon icon--sm" aria-hidden="true" />
                <span>Template</span>
              </button>
            )}
          </div>

          <div className="editor-slug-row">
            <Select
              compact
              mono
              value={directory}
              ariaLabel="Directory"
              options={[
                { value: '', label: 'Root', icon: 'ri-inbox-line' },
                ...Array.from(
                  new Set([
                    ...settings.directories,
                    ...(directory ? [directory] : []),
                  ]),
                )
                  .sort((a, b) => a.localeCompare(b))
                  .map((dir) => ({
                    value: dir,
                    label: dir,
                    icon: 'ri-folder-line',
                  })),
              ]}
              onChange={(nextDir) => setDirectory(nextDir)}
            />
            <span className="slug-prefix">/</span>
            <input
              type="text"
              className="editor-slug-input"
              placeholder={computedSlugPlaceholder}
              value={slug}
              onChange={(e) => {
                setSlugEdited(e.target.value.trim().length > 0);
                setSlug(e.target.value);
              }}
              aria-label="Content slug"
            />
          </div>

          <div className="meta-toggle-row">
            <button
              type="button"
              className="meta-toggle-btn"
              aria-expanded={metaOpen}
              onClick={() => setMetaOpen((prev) => !prev)}
            >
              <i
                className={`${metaOpen ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} icon icon--sm`}
                aria-hidden="true"
              />
              <i className="ri-list-settings-line icon icon--sm" aria-hidden="true" />
              <span>
                Metadata{activeMetaCount > 0 ? ` (${activeMetaCount})` : ''}
              </span>
            </button>
          </div>

          {metaOpen && (
            <div className="meta-panel">
              {settings.metadata_schema.map((field) => {
                const val = schemaValues[field.key] ?? '';
                const inputId = `meta-schema-${field.key}`;

                return (
                  <div key={field.key} className="meta-schema-field">
                    <label htmlFor={inputId} className="meta-schema-label">
                      {field.label || field.key}
                      {field.required && (
                        <span className="meta-required" aria-hidden="true">
                          *
                        </span>
                      )}
                    </label>

                    {field.type === 'textarea' ? (
                      <textarea
                        id={inputId}
                        className="meta-textarea"
                        placeholder={field.placeholder || field.key}
                        value={val}
                        onChange={(e) => updateSchemaValue(field.key, e.target.value)}
                      />
                    ) : field.type === 'boolean' ? (
                      <div className="segmented" role="radiogroup" aria-label={field.key}>
                        {(['true', 'false'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            role="radio"
                            aria-checked={val === opt}
                            className={`segmented-btn${
                              val === opt ? ' segmented-btn--active' : ''
                            }`}
                            onClick={() => updateSchemaValue(field.key, opt)}
                          >
                            {opt === 'true' ? 'True' : 'False'}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <input
                        id={inputId}
                        type={field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'}
                        className={`meta-input${field.type === 'url' ? ' meta-input--key' : ''}`}
                        placeholder={field.placeholder || field.key}
                        value={val}
                        onChange={(e) => updateSchemaValue(field.key, e.target.value)}
                      />
                    )}
                  </div>
                );
              })}

              {metaRows.map((row) => (
                <div key={row.id} className="meta-entry">
                  <input
                    type="text"
                    className="meta-input meta-input--key"
                    placeholder="key"
                    value={row.key}
                    onChange={(e) => updateMetaRow(row.id, 'key', e.target.value)}
                    aria-label="Metadata key"
                  />
                  <input
                    type="text"
                    className="meta-input"
                    placeholder="value"
                    value={row.value}
                    onChange={(e) => updateMetaRow(row.id, 'value', e.target.value)}
                    aria-label="Metadata value"
                  />
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => removeMetaRow(row.id)}
                    aria-label={`Remove ${row.key || 'metadata field'}`}
                  >
                    <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                  </button>
                </div>
              ))}

              <div className="meta-footer">
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => addMetaRow('')}
                >
                  <i className="ri-add-line icon icon--sm" aria-hidden="true" />
                  <span>
                    {settings.metadata_schema.length > 0 ? 'Add custom field' : 'Add field'}
                  </span>
                </button>
                {availableSuggestions.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="meta-suggest-btn"
                    onClick={() => addMetaRow(key)}
                  >
                    +{key}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {showWritePane && (
          <div className="quick-toolbar" role="toolbar" aria-label="Markdown formatting">
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertLinePrefix('## ')}
              title="Heading"
            >
              H2
            </button>
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => wrapSelection('**')}
              title="Bold (Cmd/Ctrl + B)"
            >
              <strong>B</strong>
            </button>
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => wrapSelection('*')}
              title="Italic (Cmd/Ctrl + I)"
            >
              <em>I</em>
            </button>
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => wrapSelection('`')}
              title="Inline code"
            >
              `code`
            </button>
            <span className="quick-tool-sep" aria-hidden="true" />
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertLinePrefix('- ')}
              title="Bullet list"
              aria-label="Bullet list"
            >
              <i className="ri-list-unordered icon icon--sm" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertLinePrefix('> ')}
              title="Quote"
              aria-label="Quote"
            >
              <i className="ri-double-quotes-l icon icon--sm" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="quick-tool-btn"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={insertMarkdownLink}
              title="Link"
              aria-label="Insert link"
            >
              <i className="ri-link icon icon--sm" aria-hidden="true" />
            </button>
            <span className="quick-tool-sep" aria-hidden="true" />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              className="quick-tool-btn"
              disabled={uploading}
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => imageInputRef.current?.click()}
              title="Upload image"
            >
              <i className="ri-image-add-line icon icon--sm" aria-hidden="true" />
              <span>Image</span>
            </button>
          </div>
        )}

        <div
          className={`editor-panes${viewMode === 'split' ? ' editor-panes--split' : ''}`}
        >
          {showWritePane && (
            <div
              className={`editor-pane${isDragging ? ' editor-pane--dragging' : ''}`}
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <div
                className="editor-surface"
                style={
                  {
                    '--editor-font-size': `${settings.editor_font_size}px`,
                    '--editor-tab-size': String(settings.editor_tab_size),
                  } as React.CSSProperties
                }
              >
                {settings.editor_highlight && (
                  <div
                    ref={backdropRef}
                    className="editor-highlight"
                    aria-hidden="true"
                  >
                    {highlightedContent}
                    {content.endsWith('\n') ? '\u200b' : ''}
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  className={`editor-textarea${settings.editor_highlight ? '' : ' editor-textarea--plain'}`}
                  placeholder="Write in Markdown… (drop .md, .txt, or image files here)"
                  value={content}
                  onChange={(e) => {
                    userEditedContentRef.current = true;
                    setContent(e.target.value);
                  }}
                  onKeyDown={handleTextareaKeyDown}
                  onScroll={handleTextareaScroll}
                  onPaste={handlePaste}
                  spellCheck
                  aria-label="Markdown content"
                />
              </div>

              {isDragging && (
                <div className="editor-drop-overlay" aria-live="polite">
                  <i className="ri-upload-cloud-2-line icon" aria-hidden="true" />
                  <span>Drop Markdown (.md, .txt) or image files</span>
                </div>
              )}
            </div>
          )}

          {showPreviewPane && (
            <div className="preview-pane">
              <MarkdownPreview
                title={title}
                content={content}
                highlightedBlocks={initialHighlightedBlocks}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
