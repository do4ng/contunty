import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link } from 'sendary/components';

interface MarkdownPreviewProps {
  title?: string;
  content: string;
}

interface ActiveImage {
  src: string;
  alt: string;
}

export function MarkdownPreview({ title, content }: MarkdownPreviewProps) {
  const [activeImage, setActiveImage] = useState<ActiveImage | null>(null);
  const hasContent = content.trim().length > 0;
  const hasTitle = Boolean(title && title.trim().length > 0);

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
                if (href && href.startsWith('/') && !href.startsWith('//')) {
                  return <Link href={href}>{children}</Link>;
                }
                return (
                  <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                );
              },
              img({ src, alt, ...rest }) {
                if (!src) return null;
                return (
                  <img
                    {...rest}
                    src={src}
                    alt={alt ?? ''}
                    className="prose-img-zoomable"
                    onClick={() => setActiveImage({ src, alt: alt ?? '' })}
                  />
                );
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
