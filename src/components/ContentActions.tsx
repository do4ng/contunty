import { useEffect, useRef, useState } from 'react';
import {
  downloadTextFile,
  formatHtmlDocument,
  formatJsonExport,
  formatMarkdownWithFrontmatter,
  formatPlainMarkdown,
  sanitizeFilename,
  type ExportableContent,
} from '../lib/contentActions';

interface ContentActionsProps {
  item: ExportableContent;
  siteUrl?: string;
  allowShare?: boolean;
  compactLabels?: boolean;
}

type OpenMenu = 'share' | 'export' | null;

export function ContentActions({
  item,
  siteUrl,
  allowShare = true,
  compactLabels = false,
}: ContentActionsProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCanNativeShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  useEffect(() => {
    if (!openMenu) return;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (!containerRef.current?.contains(event.target as Node | null)) {
        setOpenMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  function flash(label: string) {
    setFeedback(label);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 1800);
  }

  function getContentUrl(): string {
    if (typeof window === 'undefined') return '';
    const slug = item.slug.trim();
    return slug ? `${window.location.origin}/c/${encodeURIComponent(slug)}` : window.location.href;
  }

  function getPublicUrl(): string {
    const base = siteUrl?.trim().replace(/\/+$/, '') ?? '';
    const slug = item.slug.trim();
    if (!base || !slug || !item.is_published) return '';
    return `${base}/${slug}`;
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash(label);
    } catch {
      flash('Copy failed');
    } finally {
      setOpenMenu(null);
    }
  }

  async function handleNativeShare() {
    const url = getPublicUrl() || getContentUrl();
    setOpenMenu(null);
    try {
      await navigator.share({
        title: item.title || 'contunty',
        url,
      });
    } catch {
      // User cancelled share sheet
    }
  }

  function handleExport(kind: 'md-frontmatter' | 'md-plain' | 'json' | 'html') {
    const baseName = sanitizeFilename(item.slug || item.title);
    if (kind === 'md-frontmatter') {
      downloadTextFile(
        `${baseName}.md`,
        formatMarkdownWithFrontmatter(item),
        'text/markdown;charset=utf-8',
      );
    } else if (kind === 'md-plain') {
      downloadTextFile(`${baseName}.md`, formatPlainMarkdown(item), 'text/markdown;charset=utf-8');
    } else if (kind === 'json') {
      downloadTextFile(`${baseName}.json`, formatJsonExport(item), 'application/json;charset=utf-8');
    } else if (kind === 'html') {
      downloadTextFile(`${baseName}.html`, formatHtmlDocument(item), 'text/html;charset=utf-8');
    }
    setOpenMenu(null);
    flash('Exported');
  }

  const publicUrl = getPublicUrl();
  const hasSlug = Boolean(item.slug.trim());

  return (
    <div className="content-actions" ref={containerRef}>
      {feedback && (
        <span className="content-actions-feedback" role="status">
          {feedback}
        </span>
      )}

      {openMenu && (
        <div
          className="content-menu-backdrop"
          aria-hidden="true"
          onClick={() => setOpenMenu(null)}
        />
      )}

      {allowShare && hasSlug && (
        <div className="content-menu-wrap">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'share'}
            onClick={() => setOpenMenu((prev) => (prev === 'share' ? null : 'share'))}
            title="Share content"
            aria-label="Share content"
          >
            <i className="ri-share-line icon icon--sm" aria-hidden="true" />
            <span className={compactLabels ? 'hide-xs' : undefined}>Share</span>
          </button>

          {openMenu === 'share' && (
            <div className="content-menu" role="menu" aria-label="Share options">
              <div className="content-menu-header">
                <span className="content-menu-title">Share</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm content-menu-close"
                  onClick={() => setOpenMenu(null)}
                  aria-label="Close share menu"
                >
                  <i className="ri-close-line icon" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className="content-menu-item"
                role="menuitem"
                onClick={() => void copyText(getContentUrl(), 'Link copied')}
              >
                <i className="ri-link icon icon--sm" aria-hidden="true" />
                <span>Copy link</span>
              </button>
              {publicUrl && (
                <button
                  type="button"
                  className="content-menu-item"
                  role="menuitem"
                  onClick={() => void copyText(publicUrl, 'Public link copied')}
                >
                  <i className="ri-global-line icon icon--sm" aria-hidden="true" />
                  <span>Copy public URL</span>
                </button>
              )}
              {canNativeShare && (
                <button
                  type="button"
                  className="content-menu-item"
                  role="menuitem"
                  onClick={() => void handleNativeShare()}
                >
                  <i className="ri-share-forward-line icon icon--sm" aria-hidden="true" />
                  <span>Share via…</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="content-menu-wrap">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-haspopup="menu"
          aria-expanded={openMenu === 'export'}
          onClick={() => setOpenMenu((prev) => (prev === 'export' ? null : 'export'))}
          title="Export content"
          aria-label="Export content"
        >
          <i className="ri-download-2-line icon icon--sm" aria-hidden="true" />
          <span className={compactLabels ? 'hide-xs' : undefined}>Export</span>
        </button>

        {openMenu === 'export' && (
          <div className="content-menu" role="menu" aria-label="Export options">
            <div className="content-menu-header">
              <span className="content-menu-title">Export</span>
              <button
                type="button"
                className="btn btn--ghost btn--sm content-menu-close"
                onClick={() => setOpenMenu(null)}
                aria-label="Close export menu"
              >
                <i className="ri-close-line icon" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              className="content-menu-item"
              role="menuitem"
              onClick={() => handleExport('md-frontmatter')}
            >
              <i className="ri-markdown-line icon icon--sm" aria-hidden="true" />
              <span>Markdown (.md)</span>
            </button>
            <button
              type="button"
              className="content-menu-item"
              role="menuitem"
              onClick={() => handleExport('md-plain')}
            >
              <i className="ri-file-text-line icon icon--sm" aria-hidden="true" />
              <span>Plain Markdown (.md)</span>
            </button>
            <button
              type="button"
              className="content-menu-item"
              role="menuitem"
              onClick={() => handleExport('html')}
            >
              <i className="ri-html5-line icon icon--sm" aria-hidden="true" />
              <span>HTML (.html)</span>
            </button>
            <button
              type="button"
              className="content-menu-item"
              role="menuitem"
              onClick={() => handleExport('json')}
            >
              <i className="ri-braces-line icon icon--sm" aria-hidden="true" />
              <span>JSON (.json)</span>
            </button>
            <div className="content-menu-divider" role="separator" />
            <button
              type="button"
              className="content-menu-item"
              role="menuitem"
              onClick={() => void copyText(formatMarkdownWithFrontmatter(item), 'Markdown copied')}
            >
              <i className="ri-file-copy-line icon icon--sm" aria-hidden="true" />
              <span>Copy Markdown</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
