import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link } from 'sendary/components';
import {
  codeBlockCacheKey,
  getCachedHighlightedCode,
  highlightCode,
  normalizeLang,
  seedHighlightedCode,
} from '../lib/shiki';

interface MarkdownPreviewProps {
  title?: string;
  content: string;
  highlightedBlocks?: Record<string, string>;
}

interface ActiveImage {
  src: string;
  alt: string;
}

function sanitizeSafeHref(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return trimmed;
    }
  } catch {
    // Reject malformed or dangerous schemes (e.g. javascript:, data:, vbscript:)
  }
  return null;
}

function sanitizeSafeImageSrc(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // Reject malformed or dangerous schemes
  }
  return null;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function ShikiCodeBlock({
  code,
  rawLang,
  initialHtml,
}: {
  code: string;
  rawLang?: string;
  initialHtml?: string | null;
}) {
  const displayLang = rawLang?.replace(/^language-/, '').trim() || '';
  const normalized = normalizeLang(rawLang);
  const [html, setHtml] = useState<string | null>(
    () => initialHtml ?? getCachedHighlightedCode(code, normalized),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const precomputed = initialHtml ?? getCachedHighlightedCode(code, normalized);
    if (precomputed) {
      setHtml(precomputed);
      return;
    }

    let cancelled = false;
    void highlightCode(code, normalized)
      .then((result) => {
        if (!cancelled) {
          setHtml(result);
        }
      })
      .catch(() => {
        // Keep plain fallback code block if highlighting fails
      });

    return () => {
      cancelled = true;
    };
  }, [code, normalized, initialHtml]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="prose-codeblock">
      <div className="prose-codeblock-header">
        <span className="prose-codeblock-lang">{displayLang || 'text'}</span>
        <button
          type="button"
          className="prose-codeblock-copy"
          onClick={() => void handleCopy()}
          aria-label="Copy code"
        >
          <i
            className={`${copied ? 'ri-check-line' : 'ri-file-copy-line'} icon icon--sm`}
            aria-hidden="true"
          />
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {html ? (
        <div className="prose-shiki" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="prose-shiki-fallback">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function MarkdownPreview({ title, content, highlightedBlocks }: MarkdownPreviewProps) {
  const [activeImage, setActiveImage] = useState<ActiveImage | null>(null);
  const hasContent = content.trim().length > 0;
  const hasTitle = Boolean(title && title.trim().length > 0);

  useEffect(() => {
    seedHighlightedCode(highlightedBlocks);
  }, [highlightedBlocks]);

  useEffect(() => {
    if (!activeImage) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveImage(null);
      }
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeImage]);

  if (!hasContent && !hasTitle) {
    return <p className="preview-empty">Nothing to preview yet.</p>;
  }

  return (
    <>
      <article className="prose">
        {hasTitle && <h1>{title}</h1>}
        {hasContent ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a({ href, children, ...rest }) {
                const safeHref = sanitizeSafeHref(href);
                if (!safeHref) {
                  return <span>{children}</span>;
                }
                if (safeHref.startsWith('/') && !safeHref.startsWith('//')) {
                  return <Link href={safeHref}>{children}</Link>;
                }
                if (safeHref.startsWith('#')) {
                  return (
                    <a {...rest} href={safeHref}>
                      {children}
                    </a>
                  );
                }
                return (
                  <a {...rest} href={safeHref} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                );
              },
              img({ src, alt, ...rest }) {
                const safeSrc = sanitizeSafeImageSrc(src);
                if (!safeSrc) return null;
                return (
                  <img
                    {...rest}
                    src={safeSrc}
                    alt={alt ?? ''}
                    className="prose-img-zoomable"
                    onClick={() => setActiveImage({ src: safeSrc, alt: alt ?? '' })}
                  />
                );
              },
              pre({ children }) {
                const child = Array.isArray(children) ? children[0] : children;
                if (
                  React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)
                ) {
                  const codeText = extractText(child.props.children).replace(/\n$/, '');
                  const rawLang =
                    typeof child.props.className === 'string'
                      ? child.props.className
                          .split(/\s+/)
                          .find((cls) => cls.startsWith('language-'))
                      : undefined;
                  const key = codeBlockCacheKey(codeText, rawLang);
                  const precomputed = highlightedBlocks?.[key] ?? null;
                  return (
                    <ShikiCodeBlock
                      code={codeText}
                      rawLang={rawLang}
                      initialHtml={precomputed}
                    />
                  );
                }
                return <pre>{children}</pre>;
              },
              table({ children, ...rest }) {
                return (
                  <div className="prose-table-wrap">
                    <table {...rest}>{children}</table>
                  </div>
                );
              },
            }}
          >
            {content}
          </ReactMarkdown>
        ) : (
          <p className="preview-empty">Start writing Markdown to see live preview.</p>
        )}
      </article>

      {activeImage && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={activeImage.alt || 'Image preview'}
          onClick={() => setActiveImage(null)}
        >
          <div className="lightbox-toolbar" onClick={(e) => e.stopPropagation()}>
            <a
              href={activeImage.src}
              target="_blank"
              rel="noopener noreferrer"
              className="lightbox-btn"
              title="Open original image"
            >
              <i className="ri-external-link-line icon" aria-hidden="true" />
              <span>Original</span>
            </a>
            <button
              type="button"
              className="lightbox-btn"
              onClick={() => setActiveImage(null)}
              aria-label="Close image preview"
            >
              <i className="ri-close-line icon" aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>

          <figure className="lightbox-figure" onClick={(e) => e.stopPropagation()}>
            <img
              src={activeImage.src}
              alt={activeImage.alt}
              className="lightbox-image"
            />
            {activeImage.alt && (
              <figcaption className="lightbox-caption">{activeImage.alt}</figcaption>
            )}
          </figure>
        </div>
      )}
    </>
  );
}
