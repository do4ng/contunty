import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import { useImages, useProjectBySlug, useSettings } from '../../src/lib/store';
import { formatUpdatedAt } from '../../src/lib/template';
import type { StorageImage } from '../../src/types/database';

export async function getServerSideProps() {
  return { props: {} };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function ImagesContent({ projectSlug }: { projectSlug: string }) {
  const { isApproved } = useAuth();
  const {
    project,
    loading: projectLoading,
    notFound: projectNotFound,
  } = useProjectBySlug(projectSlug, isApproved);
  const { images, loaded, loading, refreshing, error: loadError, refresh, upload, remove } =
    useImages(project?.id);
  const { settings } = useSettings(project?.id, Boolean(project), projectSlug);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<StorageImage | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (!activeImage) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setActiveImage(null);
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeImage]);

  const totalBytes = useMemo(
    () => images.reduce((sum, img) => sum + (img.size || 0), 0),
    [images],
  );

  async function handleFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) {
      setActionError('Select or drop image files only.');
      return;
    }

    setUploading(true);
    setActionError(null);
    try {
      for (const file of list) {
        await upload(file);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to upload image.');
    } finally {
      setUploading(false);
    }
  }

  async function handleCopy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  async function handleDelete(path: string) {
    setDeletingPath(path);
    setActionError(null);
    try {
      await remove(path);
      setConfirmDeletePath(null);
      if (activeImage?.path === path) {
        setActiveImage(null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete image.');
    } finally {
      setDeletingPath(null);
    }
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

  if (projectLoading && !project) {
    return (
      <AppShell>
        <div className="empty-state">Loading project…</div>
      </AppShell>
    );
  }

  if (projectNotFound || !project) {
    return (
      <AppShell>
        <div className="empty-state">
          <p>Project not found.</p>
          <Link href="/" className="btn">
            Back to projects
          </Link>
        </div>
      </AppShell>
    );
  }

  const showInitialLoading = !loaded && loading;
  const error = actionError || loadError;
  const siteTitle =
    settings.site_title !== 'contunty' ? settings.site_title : project.name;

  return (
    <>
      <Head>
        <title>{`${siteTitle} - contunty`}</title>
      </Head>
      <AppShell siteTitle={siteTitle} project={project}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Images</h1>
          <p className="page-subtitle">
            {showInitialLoading ? (
              <span className="loading-inline">
                <span className="spinner spinner--sm" aria-hidden="true" />
                <span>Loading images…</span>
              </span>
            ) : (
              <>
                {images.length} {images.length === 1 ? 'file' : 'files'}
                {totalBytes > 0 ? ` · ${formatBytes(totalBytes)}` : ''}
              </>
            )}
          </p>
        </div>

        <div className="post-row-actions">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={refreshing || showInitialLoading}
            onClick={() => void refresh().catch(() => {})}
            title="Refresh images from Supabase Storage"
          >
            {refreshing ? (
              <span className="loading-inline">
                <span className="spinner spinner--sm" aria-hidden="true" />
                <span>Syncing</span>
              </span>
            ) : (
              <>
                <i className="ri-refresh-line icon" aria-hidden="true" />
                <span>Refresh</span>
              </>
            )}
          </button>

          <input
            ref={fileInputRef}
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
            className="btn btn--primary"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? (
              <span className="loading-inline">
                <span className="spinner spinner--sm" aria-hidden="true" />
                <span>Uploading…</span>
              </span>
            ) : (
              <>
                <i className="ri-upload-2-line icon" aria-hidden="true" />
                <span>Upload</span>
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice--error" role="alert" style={{ marginBottom: 20 }}>
          {error}
        </div>
      )}

      <div
        className="image-dropzone"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {showInitialLoading ? (
          <div className="image-grid" aria-busy="true" aria-label="Loading images">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="image-card">
                <div
                  className="ghost-block"
                  style={{ width: '100%', aspectRatio: '16 / 10', borderRadius: 0 }}
                />
                <div className="image-card-body">
                  <div className="ghost-block" style={{ width: '70%', height: 13 }} />
                  <div className="ghost-block" style={{ width: '45%', height: 11 }} />
                </div>
              </div>
            ))}
          </div>
        ) : images.length === 0 ? (
          <div className="empty-state">
            <p>No uploaded images yet. Drag and drop images here or click Upload.</p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <i className="ri-upload-2-line icon" aria-hidden="true" />
              <span>Upload your first image</span>
            </button>
          </div>
        ) : (
          <div className="image-grid">
            {images.map((img) => {
              const mdKey = `md:${img.path}`;
              const urlKey = `url:${img.path}`;
              const isConfirming = confirmDeletePath === img.path;
              const isDeleting = deletingPath === img.path;

              return (
                <div key={img.path} className="image-card">
                  <button
                    type="button"
                    className="image-thumb-btn"
                    onClick={() => setActiveImage(img)}
                    aria-label={`Preview ${img.name}`}
                  >
                    <img
                      src={img.publicUrl}
                      alt={img.name}
                      className="image-thumb"
                      loading="lazy"
                    />
                  </button>

                  <div className="image-card-body">
                    <div className="image-card-name" title={img.path}>
                      {img.name}
                    </div>
                    <div className="image-card-meta">
                      <span>{formatBytes(img.size)}</span>
                      <span className="meta-sep" aria-hidden="true">
                        /
                      </span>
                      <time dateTime={img.createdAt}>
                        {formatUpdatedAt(img.createdAt)}
                      </time>
                    </div>

                    <div className="image-card-actions">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(img.path)}
                          >
                            <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                            <span>{isDeleting ? 'Deleting…' : 'Confirm'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeletePath(null)}
                          >
                            <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="image-card-actions-left">
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() =>
                                void handleCopy(mdKey, `![${img.name}](${img.publicUrl})`)
                              }
                              title="Copy Markdown image syntax"
                            >
                              <i
                                className={`${
                                  copiedKey === mdKey ? 'ri-check-line' : 'ri-markdown-line'
                                } icon icon--sm`}
                                aria-hidden="true"
                              />
                              <span>{copiedKey === mdKey ? 'Copied' : 'MD'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => void handleCopy(urlKey, img.publicUrl)}
                              title="Copy public image URL"
                            >
                              <i
                                className={`${
                                  copiedKey === urlKey ? 'ri-check-line' : 'ri-link'
                                } icon icon--sm`}
                                aria-hidden="true"
                              />
                              <span>{copiedKey === urlKey ? 'Copied' : 'URL'}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() => setConfirmDeletePath(img.path)}
                            title="Delete image"
                            aria-label={`Delete ${img.name}`}
                          >
                            <i
                              className="ri-delete-bin-line icon icon--sm"
                              aria-hidden="true"
                            />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {isDragging && (
          <div className="editor-drop-overlay" aria-live="polite">
            <i className="ri-upload-cloud-2-line icon" aria-hidden="true" />
            <span>Drop images to upload</span>
          </div>
        )}
      </div>

      {activeImage && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={activeImage.name}
          onClick={() => setActiveImage(null)}
        >
          <div className="lightbox-toolbar" onClick={(e) => e.stopPropagation()}>
            <a
              href={activeImage.publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="lightbox-btn"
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
              src={activeImage.publicUrl}
              alt={activeImage.name}
              className="lightbox-image"
            />
            <figcaption className="lightbox-caption">
              {activeImage.path} · {formatBytes(activeImage.size)}
            </figcaption>
          </figure>
        </div>
      )}
    </AppShell>
    </>
  );
}

export default function ImagesPage() {
  const params = useParams();
  const rawProject = params?.project;
  const projectSlug = Array.isArray(rawProject) ? rawProject[0] : (rawProject ?? '');

  return (
    <RequireAuth>
      <ImagesContent projectSlug={projectSlug} />
    </RequireAuth>
  );
}
