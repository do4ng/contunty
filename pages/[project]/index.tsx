import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { MarkdownPreview } from '../../src/components/MarkdownPreview';
import { Select } from '../../src/components/Select';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import { normalizeDirectoryList } from '../../src/lib/api';
import { getDataStore, usePosts, useProjectBySlug, useSettings } from '../../src/lib/store';
import { formatUpdatedAt } from '../../src/lib/template';

export async function getServerSideProps() {
  return { props: {} };
}

type FilterMode = 'all' | 'published' | 'draft';
type SortMode = 'default' | 'updated' | 'newest' | 'oldest';
type DirSelection = '__all__' | '' | string;

const SORT_OPTIONS: ReadonlyArray<{ value: SortMode; label: string; icon: string }> = [
  { value: 'default', label: 'Default', icon: 'ri-draggable' },
  { value: 'updated', label: 'Updated', icon: 'ri-time-line' },
  { value: 'newest', label: 'Newest', icon: 'ri-sort-desc' },
  { value: 'oldest', label: 'Oldest', icon: 'ri-sort-asc' },
];

const SKELETON_POST_ROWS = [56, 42, 64, 38, 50] as const;
const SKELETON_DIR_ROWS = [74, 52, 62, 46] as const;
const INTRO_MAX_HEIGHT = 160;

function PostListSkeleton() {
  return (
    <ul className="post-list" aria-busy="true" aria-label="Loading content">
      {SKELETON_POST_ROWS.map((titleWidth, index) => (
        <li key={index} className="post-row">
          <div className="post-row-main">
            <div className="ghost-block ghost-title" style={{ width: `${titleWidth}%` }} />
            <div className="post-row-meta">
              <span className="ghost-block ghost-meta" />
            </div>
          </div>
          <div className="post-row-actions">
            <span className="ghost-block ghost-action" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function DashboardSkeleton() {
  return (
    <div className="shell" aria-busy="true">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="ghost-block ghost-brand" />
          </div>
          <div className="nav-group" aria-hidden="true">
            <span className="ghost-block ghost-nav nav-link--desktop" />
            <span className="ghost-block ghost-nav nav-link--desktop" />
            <span className="ghost-block ghost-nav" />
          </div>
        </div>
      </header>

      <main className="page-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Content</h1>
            <p className="page-subtitle">
              <span className="ghost-block ghost-subtitle" />
            </p>
          </div>
          <div className="post-row-actions">
            <span className="ghost-block ghost-btn" />
          </div>
        </div>

        <div className="dashboard-layout">
          <aside className="dir-sidebar" aria-hidden="true">
            <div className="dir-header">
              <span className="dir-heading">Directories</span>
            </div>
            <ul className="dir-list">
              {SKELETON_DIR_ROWS.map((width, index) => (
                <li key={index} className="dir-item dir-item--skeleton">
                  <span className="ghost-block ghost-dir-label" style={{ width: `${width}%` }} />
                  <span className="ghost-block ghost-count" />
                </li>
              ))}
            </ul>
          </aside>

          <div style={{ minWidth: 0 }}>
            <div className="filter-bar" aria-hidden="true">
              <div className="tab-strip">
                <span className="ghost-block ghost-tab" />
                <span className="ghost-block ghost-tab" style={{ width: 64 }} />
                <span className="ghost-block ghost-tab" style={{ width: 44 }} />
              </div>
              <span className="ghost-block ghost-select" />
            </div>
            <PostListSkeleton />
          </div>
        </div>
      </main>
    </div>
  );
}

function DashboardContent({ projectSlug }: { projectSlug: string }) {
  const { isApproved, isAdmin } = useAuth();
  const isGuest = !isApproved;
  const {
    project,
    loading: projectLoading,
    notFound: projectNotFound,
  } = useProjectBySlug(projectSlug, isApproved);
  const {
    posts,
    loaded,
    loading,
    refreshing,
    error: loadError,
    refresh,
    move,
    reorder,
    remove,
    addDirectory,
    renameDirectory,
    deleteDirectory,
  } = usePosts(project?.id);
  const {
    settings,
    save: saveSettings,
  } = useSettings(project?.id, isApproved, projectSlug);

  const siteTitle =
    settings.site_title !== 'contunty'
      ? settings.site_title
      : (project?.site_title || project?.name || 'contunty');
  const siteIntro = settings.site_intro || project?.site_intro || '';

  const [actionError, setActionError] = useState<string | null>(null);
  const [editingIntro, setEditingIntro] = useState(false);
  const [introDraft, setIntroDraft] = useState('');
  const [savingIntro, setSavingIntro] = useState(false);
  const [introExpanded, setIntroExpanded] = useState(false);
  const [introOverflowing, setIntroOverflowing] = useState(false);
  const introInnerRef = useRef<HTMLDivElement | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [selectedDir, setSelectedDir] = useState<DirSelection>('__all__');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Drag-and-drop state
  const [draggingPostId, setDraggingPostId] = useState<string | null>(null);
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [dropTargetPost, setDropTargetPost] = useState<{
    id: string;
    placement: 'before' | 'after';
  } | null>(null);

  // Directory create / rename state
  const [addingDir, setAddingDir] = useState(false);
  const [newDirName, setNewDirName] = useState('');
  const [renamingDir, setRenamingDir] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Guests only ever see published posts; drafts are strictly authenticated-only
  const accessiblePosts = useMemo(() => {
    return isGuest ? posts.filter((p) => p.is_published) : posts;
  }, [posts, isGuest]);

  // Merge explicitly created directories with any directory used by visible posts
  const directories = useMemo(() => {
    return normalizeDirectoryList([
      ...(isGuest ? [] : settings.directories),
      ...accessiblePosts.map((p) => p.directory).filter(Boolean),
    ]);
  }, [isGuest, settings.directories, accessiblePosts]);

  const dirCounts = useMemo(() => {
    const map = new Map<string, number>();
    let rootCount = 0;
    for (const post of accessiblePosts) {
      if (!post.directory) {
        rootCount += 1;
      } else {
        map.set(post.directory, (map.get(post.directory) ?? 0) + 1);
      }
    }
    return { all: accessiblePosts.length, root: rootCount, byDir: map };
  }, [accessiblePosts]);

  const postsInSelectedDir = useMemo(() => {
    if (selectedDir === '__all__') return accessiblePosts;
    return accessiblePosts.filter((p) => (p.directory || '') === selectedDir);
  }, [accessiblePosts, selectedDir]);

  const counts = useMemo(() => {
    let published = 0;
    let draft = 0;
    for (const post of postsInSelectedDir) {
      if (post.is_published) published += 1;
      else draft += 1;
    }
    return { all: postsInSelectedDir.length, published, draft };
  }, [postsInSelectedDir]);

  const visiblePosts = useMemo(() => {
    const filtered =
      filter === 'published'
        ? postsInSelectedDir.filter((p) => p.is_published)
        : filter === 'draft'
          ? postsInSelectedDir.filter((p) => !p.is_published)
          : postsInSelectedDir;

    if (sortMode === 'default') {
      return filtered;
    }

    const sorted = [...filtered];
    if (sortMode === 'updated') {
      sorted.sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
      );
    } else if (sortMode === 'newest') {
      sorted.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    } else if (sortMode === 'oldest') {
      sorted.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
    }
    return sorted;
  }, [postsInSelectedDir, filter, sortMode]);

  const canReorder = !isGuest && sortMode === 'default';

  useEffect(() => {
    if (editingIntro || !siteIntro) {
      setIntroOverflowing(false);
      return;
    }

    const el = introInnerRef.current;
    if (!el) return;

    const measure = () => {
      const overflowing = el.scrollHeight > INTRO_MAX_HEIGHT + 4;
      setIntroOverflowing(overflowing);
      if (!overflowing) {
        setIntroExpanded(false);
      }
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [siteIntro, editingIntro]);

  async function handleSaveIntro(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setSavingIntro(true);
    setActionError(null);
    try {
      await saveSettings({ ...settings, site_intro: introDraft.trim() });
      setEditingIntro(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save description.');
    } finally {
      setSavingIntro(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setActionError(null);
    try {
      await remove(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete content.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCreateDirectory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newDirName.trim();
    if (!trimmed) {
      setAddingDir(false);
      return;
    }
    setActionError(null);
    try {
      await addDirectory(trimmed);
      setNewDirName('');
      setAddingDir(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create directory.');
    }
  }

  async function handleRenameDirectory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renamingDir) return;
    const oldName = renamingDir;
    const nextName = renameValue.trim();
    setRenamingDir(null);
    if (!nextName || nextName === oldName) return;

    setActionError(null);
    try {
      await renameDirectory(oldName, nextName);
      if (selectedDir === oldName) {
        setSelectedDir(nextName);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to rename directory.');
    }
  }

  async function handleDeleteDirectory(dir: string) {
    setActionError(null);
    try {
      await deleteDirectory(dir);
      if (selectedDir === dir) {
        setSelectedDir('__all__');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete directory.');
    }
  }

  function handlePostDragStart(event: React.DragEvent<HTMLLIElement>, postId: string) {
    event.dataTransfer.setData('text/contunty-post-id', postId);
    event.dataTransfer.effectAllowed = 'move';
    setDraggingPostId(postId);
  }

  function handlePostDragEnd() {
    setDraggingPostId(null);
    setDropTargetDir(null);
    setDropTargetPost(null);
  }

  function handlePostDragOver(event: React.DragEvent<HTMLLIElement>, targetId: string) {
    if (!canReorder) return;
    if (!draggingPostId && !event.dataTransfer.types.includes('text/contunty-post-id')) {
      return;
    }
    if (draggingPostId === targetId) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';

    const rect = event.currentTarget.getBoundingClientRect();
    const placement: 'before' | 'after' =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    setDropTargetDir(null);
    setDropTargetPost((prev) =>
      prev && prev.id === targetId && prev.placement === placement
        ? prev
        : { id: targetId, placement },
    );
  }

  function handlePostDragLeave(targetId: string) {
    if (!canReorder) return;
    setDropTargetPost((prev) => (prev?.id === targetId ? null : prev));
  }

  async function handlePostDrop(event: React.DragEvent<HTMLLIElement>, targetId: string) {
    if (!canReorder) return;
    event.preventDefault();
    const draggedId = event.dataTransfer.getData('text/contunty-post-id') || draggingPostId;
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: 'before' | 'after' =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    setDraggingPostId(null);
    setDropTargetDir(null);
    setDropTargetPost(null);

    if (!draggedId || draggedId === targetId) return;

    setActionError(null);
    try {
      await reorder(draggedId, targetId, placement);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reorder posts.');
    }
  }

  async function handleStepReorder(index: number, delta: -1 | 1) {
    if (!canReorder) return;
    const current = visiblePosts[index];
    const neighbor = visiblePosts[index + delta];
    if (!current || !neighbor) return;

    setActionError(null);
    try {
      await reorder(current.id, neighbor.id, delta === -1 ? 'before' : 'after');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reorder posts.');
    }
  }

  function handleDirDragOver(event: React.DragEvent<HTMLLIElement>, targetDir: string) {
    if (!draggingPostId && !event.dataTransfer.types.includes('text/contunty-post-id')) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dropTargetDir !== targetDir) {
      setDropTargetDir(targetDir);
    }
  }

  function handleDirDragLeave(targetDir: string) {
    if (dropTargetDir === targetDir) {
      setDropTargetDir(null);
    }
  }

  async function handleDirDrop(event: React.DragEvent<HTMLLIElement>, targetDir: string) {
    event.preventDefault();
    const postId = event.dataTransfer.getData('text/contunty-post-id') || draggingPostId;
    setDraggingPostId(null);
    setDropTargetDir(null);
    if (!postId) return;

    const existing = posts.find((p) => p.id === postId);
    if (existing && (existing.directory || '') === targetDir) return;

    setActionError(null);
    try {
      await move(postId, targetDir);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to move post.');
    }
  }

  if (projectLoading && !project) {
    return <DashboardSkeleton />;
  }

  if (projectNotFound || !project) {
    return (
      <>
        <Head>
          <title>Project not found - contunty</title>
        </Head>
        <AppShell>
          <div className="empty-state">
            <p>Project not found.</p>
            <Link href="/" className="btn">
              Back to projects
            </Link>
          </div>
        </AppShell>
      </>
    );
  }

  const projectBase = `/${encodeURIComponent(project.slug)}`;
  const showInitialLoading = !loaded && (loading || !loadError);
  const error = actionError || loadError;
  const writeHref =
    selectedDir && selectedDir !== '__all__'
      ? `${projectBase}/write?dir=${encodeURIComponent(selectedDir)}`
      : `${projectBase}/write`;

  return (
    <>
      <Head>
        <title>{`${siteTitle} - contunty`}</title>
      </Head>
      <AppShell siteTitle={siteTitle} project={project}>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {selectedDir === '__all__'
              ? 'Content'
              : selectedDir === ''
                ? 'Root'
                : selectedDir}
          </h1>
          <p className="page-subtitle">
            {showInitialLoading ? (
              <span className="ghost-block ghost-subtitle" aria-label="Loading content" />
            ) : isGuest ? (
              <>
                {counts.published} published · Read-only guest view
              </>
            ) : (
              <>
                {counts.all} {counts.all === 1 ? 'entry' : 'entries'} · {counts.published}{' '}
                published, {counts.draft} draft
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
            title="Refresh content from Supabase"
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
          {!isGuest && (
            <Link href={writeHref} className="btn btn--primary">
              <i className="ri-add-line icon" aria-hidden="true" />
              <span>New content</span>
            </Link>
          )}
        </div>
      </div>

      {(isAdmin || siteIntro) && (
        <section
          className={`site-intro${!siteIntro && !editingIntro ? ' site-intro--empty' : ''}`}
          aria-label="Introduction"
        >
          {editingIntro ? (
            <form className="site-intro-editor" onSubmit={(e) => void handleSaveIntro(e)}>
              <textarea
                className="textarea-input site-intro-textarea"
                placeholder="Write a short introduction (Markdown supported)…"
                value={introDraft}
                onChange={(e) => setIntroDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditingIntro(false);
                  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !savingIntro) {
                    e.preventDefault();
                    void handleSaveIntro();
                  }
                }}
                disabled={savingIntro}
                autoFocus
                aria-label="Site description"
              />
              <div className="site-intro-editor-actions">
                <span className="field-hint hide-xs">Markdown supported · Cmd/Ctrl + Enter to save</span>
                <div className="site-intro-editor-btns">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={savingIntro}
                    onClick={() => setEditingIntro(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary btn--sm"
                    disabled={savingIntro}
                  >
                    {savingIntro ? (
                      <span className="loading-inline">
                        <span className="spinner spinner--sm" aria-hidden="true" />
                        <span>Saving…</span>
                      </span>
                    ) : (
                      <>
                        <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                        <span>Save</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          ) : siteIntro ? (
            <>
              <div className="site-intro-view">
                <div
                  className={`site-intro-content${
                    !introExpanded ? ' site-intro-content--collapsed' : ''
                  }${!introExpanded && introOverflowing ? ' site-intro-content--clamped' : ''}`}
                >
                  <div ref={introInnerRef}>
                    <MarkdownPreview content={siteIntro} />
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm site-intro-edit-btn"
                    onClick={() => {
                      setIntroDraft(siteIntro);
                      setEditingIntro(true);
                    }}
                    title="Edit description"
                    aria-label="Edit description"
                  >
                    <i className="ri-pencil-line icon icon--sm" aria-hidden="true" />
                  </button>
                )}
              </div>
              {introOverflowing && (
                <div className="site-intro-toggle-wrap">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm site-intro-toggle-btn"
                    aria-expanded={introExpanded}
                    onClick={() => setIntroExpanded((prev) => !prev)}
                  >
                    <span>{introExpanded ? 'Show less' : 'See more'}</span>
                    <i
                      className={`${
                        introExpanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'
                      } icon icon--sm`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              className="btn btn--ghost btn--sm site-intro-add-btn"
              onClick={() => {
                setIntroDraft('');
                setEditingIntro(true);
              }}
            >
              <i className="ri-pencil-line icon icon--sm" aria-hidden="true" />
              <span>Add description</span>
            </button>
          )}
        </section>
      )}

      <div className="dashboard-layout">
        {/* Directory Sidebar */}
        <aside className="dir-sidebar" aria-label="Directories">
          <div className="dir-header">
            <span className="dir-heading">Directories</span>
            {!isGuest && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                style={{ height: 22, padding: '0 4px' }}
                onClick={() => setAddingDir((prev) => !prev)}
                title="New directory"
                aria-label="New directory"
              >
                <i className="ri-folder-add-line icon icon--sm" aria-hidden="true" />
              </button>
            )}
          </div>

          <ul className="dir-list">
            <li
              className={`dir-item${selectedDir === '__all__' ? ' dir-item--active' : ''}`}
            >
              <button
                type="button"
                className="dir-item-btn"
                onClick={() => setSelectedDir('__all__')}
              >
                <i className="ri-stack-line icon icon--sm" aria-hidden="true" />
                <span className="dir-item-name">All content</span>
              </button>
              {showInitialLoading ? (
                <span className="ghost-block ghost-count" aria-hidden="true" />
              ) : (
                <span className="dir-count">{dirCounts.all}</span>
              )}
            </li>

            <li
              className={`dir-item${selectedDir === '' ? ' dir-item--active' : ''}${
                dropTargetDir === '' ? ' dir-item--drop' : ''
              }`}
              onDragOver={(e) => handleDirDragOver(e, '')}
              onDragLeave={() => handleDirDragLeave('')}
              onDrop={(e) => void handleDirDrop(e, '')}
            >
              <button
                type="button"
                className="dir-item-btn"
                onClick={() => setSelectedDir('')}
              >
                <i className="ri-inbox-line icon icon--sm" aria-hidden="true" />
                <span className="dir-item-name">Root</span>
              </button>
              {showInitialLoading ? (
                <span className="ghost-block ghost-count" aria-hidden="true" />
              ) : (
                <span className="dir-count">{dirCounts.root}</span>
              )}
            </li>

            {showInitialLoading &&
              directories.length === 0 &&
              [62, 46].map((width, index) => (
                <li key={`sk-dir-${index}`} className="dir-item dir-item--skeleton" aria-hidden="true">
                  <span className="ghost-block ghost-dir-label" style={{ width: `${width}%` }} />
                  <span className="ghost-block ghost-count" />
                </li>
              ))}

            {directories.map((dir) => {
              const isActive = selectedDir === dir;
              const isDropTarget = dropTargetDir === dir;
              const isRenaming = renamingDir === dir;

              if (isRenaming) {
                return (
                  <li key={dir}>
                    <form className="dir-inline-form" onSubmit={handleRenameDirectory}>
                      <input
                        type="text"
                        className="dir-inline-input"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenamingDir(null);
                        }}
                        autoFocus
                        aria-label="Rename directory"
                      />
                      <button
                        type="submit"
                        className="btn btn--ghost btn--sm"
                        style={{ padding: '0 4px', height: 26 }}
                        aria-label="Save name"
                      >
                        <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                      </button>
                    </form>
                  </li>
                );
              }

              return (
                <li
                  key={dir}
                  className={`dir-item${isActive ? ' dir-item--active' : ''}${
                    isDropTarget ? ' dir-item--drop' : ''
                  }`}
                  onDragOver={(e) => handleDirDragOver(e, dir)}
                  onDragLeave={() => handleDirDragLeave(dir)}
                  onDrop={(e) => void handleDirDrop(e, dir)}
                >
                  <button
                    type="button"
                    className="dir-item-btn"
                    onClick={() => setSelectedDir(dir)}
                    title={dir}
                  >
                    <i
                      className={`${
                        isActive || isDropTarget ? 'ri-folder-open-line' : 'ri-folder-line'
                      } icon icon--sm`}
                      aria-hidden="true"
                    />
                    <span className="dir-item-name">{dir}</span>
                  </button>

                  <span className="dir-item-right">
                    {!isGuest && (
                      <>
                        <button
                          type="button"
                          className="dir-action-btn"
                          onClick={() => {
                            setRenamingDir(dir);
                            setRenameValue(dir);
                          }}
                          title="Rename directory"
                          aria-label={`Rename ${dir}`}
                        >
                          <i className="ri-edit-line icon icon--sm" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="dir-action-btn dir-action-btn--danger"
                          onClick={() => void handleDeleteDirectory(dir)}
                          title="Remove directory (moves content to Root)"
                          aria-label={`Remove ${dir}`}
                        >
                          <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                        </button>
                      </>
                    )}
                    <span className="dir-count">{dirCounts.byDir.get(dir) ?? 0}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          {!isGuest && addingDir && (
            <form className="dir-inline-form" onSubmit={handleCreateDirectory}>
              <input
                type="text"
                className="dir-inline-input"
                placeholder="e.g. notes or dev/react"
                value={newDirName}
                onChange={(e) => setNewDirName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingDir(false);
                    setNewDirName('');
                  }
                }}
                autoFocus
                aria-label="New directory name"
              />
              <button
                type="submit"
                className="btn btn--ghost btn--sm"
                style={{ padding: '0 4px', height: 26 }}
                aria-label="Create directory"
              >
                <i className="ri-check-line icon icon--sm" aria-hidden="true" />
              </button>
            </form>
          )}

          {!isGuest && (
            <p className="dir-hint">
              {canReorder
                ? 'Drag content to reorder or drop onto a directory.'
                : 'Reordering is disabled in chronological sort. Drag onto a directory to move.'}
            </p>
          )}
        </aside>

        {/* Main Posts Column */}
        <div style={{ minWidth: 0 }}>
          <div className="filter-bar">
            {!isGuest ? (
              <div className="tab-strip" role="tablist" aria-label="Filter content">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'all'}
                  className={`tab-btn${filter === 'all' ? ' tab-btn--active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  {showInitialLoading ? 'All' : `All (${counts.all})`}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'published'}
                  className={`tab-btn${filter === 'published' ? ' tab-btn--active' : ''}`}
                  onClick={() => setFilter('published')}
                >
                  {showInitialLoading ? 'Published' : `Published (${counts.published})`}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'draft'}
                  className={`tab-btn${filter === 'draft' ? ' tab-btn--active' : ''}`}
                  onClick={() => setFilter('draft')}
                >
                  {showInitialLoading ? 'Draft' : `Draft (${counts.draft})`}
                </button>
              </div>
            ) : (
              <div />
            )}

            <Select
              compact
              align="right"
              value={sortMode}
              options={SORT_OPTIONS}
              onChange={(next) => {
                setSortMode(next as SortMode);
                setDropTargetPost(null);
              }}
              ariaLabel="Sort content"
            />
          </div>

          {error && (
            <div className="notice notice--error" role="alert" style={{ marginBottom: 16 }}>
              {error}
            </div>
          )}

          {showInitialLoading ? (
            <PostListSkeleton />
          ) : visiblePosts.length === 0 ? (
            <div className="empty-state">
              <p>
                {posts.length === 0
                  ? 'No content yet.'
                  : 'No content in this directory or filter.'}
              </p>
              {!isGuest && (
                <Link href={writeHref} className="btn btn--primary">
                  <i className="ri-add-line icon" aria-hidden="true" />
                  <span>{posts.length === 0 ? 'Write your first content' : 'New content here'}</span>
                </Link>
              )}
            </div>
          ) : (
            <ul className="post-list">
              {visiblePosts.map((post, index) => {
                const isConfirming = confirmDeleteId === post.id;
                const isDeleting = deletingId === post.id;
                const isDragging = draggingPostId === post.id;
                const dropClass =
                  dropTargetPost?.id === post.id
                    ? dropTargetPost.placement === 'before'
                      ? ' post-row--drop-before'
                      : ' post-row--drop-after'
                    : '';

                return (
                  <li
                    key={post.id}
                    className={`post-row${isDragging ? ' post-row--dragging' : ''}${dropClass}`}
                    draggable={!isGuest}
                    onDragStart={isGuest ? undefined : (e) => handlePostDragStart(e, post.id)}
                    onDragOver={canReorder ? (e) => handlePostDragOver(e, post.id) : undefined}
                    onDragLeave={canReorder ? () => handlePostDragLeave(post.id) : undefined}
                    onDrop={canReorder ? (e) => void handlePostDrop(e, post.id) : undefined}
                    onDragEnd={isGuest ? undefined : handlePostDragEnd}
                  >
                    {!isGuest && (
                      <span
                        className="drag-handle"
                        title={
                          canReorder
                            ? 'Drag to reorder or drop onto a directory'
                            : 'Drag onto a directory to move'
                        }
                        aria-hidden="true"
                      >
                        <i className="ri-draggable icon" />
                      </span>
                    )}

                    <div className="post-row-main">
                      <Link
                        href={`${projectBase}/c/${encodeURIComponent(post.slug)}`}
                        className="post-row-title"
                        onMouseEnter={() => {
                          if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                        }}
                        onFocus={() => {
                          if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                        }}
                        onTouchStart={() => {
                          if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                        }}
                      >
                        {post.title}
                      </Link>
                      <div className="post-row-meta">
                        <span
                          className={`status-label ${
                            post.is_published
                              ? 'status-label--published'
                              : 'status-label--draft'
                          }`}
                        >
                          <span className="status-dot" aria-hidden="true" />
                          {post.is_published ? 'Published' : 'Draft'}
                        </span>
                        {selectedDir === '__all__' && post.directory && (
                          <>
                            <span className="meta-sep" aria-hidden="true">
                              /
                            </span>
                            <span className="dir-badge">
                              <i className="ri-folder-line icon icon--sm" aria-hidden="true" />
                              <span>{post.directory}</span>
                            </span>
                          </>
                        )}
                        <span className="meta-sep" aria-hidden="true">
                          /
                        </span>
                        <span className="mono-slug">{post.slug}</span>
                        <span className="meta-sep" aria-hidden="true">
                          /
                        </span>
                        <time dateTime={post.updated_at}>
                          {formatUpdatedAt(post.updated_at)}
                        </time>
                      </div>
                    </div>

                    <div className="post-row-actions">
                      {isGuest ? (
                        <Link
                          href={`${projectBase}/c/${encodeURIComponent(post.slug)}`}
                          className="btn btn--sm"
                          onMouseEnter={() => {
                            if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                          }}
                          onFocus={() => {
                            if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                          }}
                          onTouchStart={() => {
                            if (project?.id) getDataStore().prefetchPost(project.id, post.slug);
                          }}
                        >
                          <i className="ri-eye-line icon icon--sm" aria-hidden="true" />
                          <span>Read</span>
                        </Link>
                      ) : isConfirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(post.id)}
                          >
                            <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                            <span>{isDeleting ? 'Deleting…' : 'Confirm'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </>
                      ) : (
                        <>
                          {canReorder && visiblePosts.length > 1 && (
                            <span className="mobile-reorder-group">
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                disabled={index === 0}
                                onClick={() => void handleStepReorder(index, -1)}
                                title="Move content up"
                                aria-label={`Move ${post.title} up`}
                              >
                                <i className="ri-arrow-up-s-line icon icon--sm" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                disabled={index === visiblePosts.length - 1}
                                onClick={() => void handleStepReorder(index, 1)}
                                title="Move content down"
                                aria-label={`Move ${post.title} down`}
                              >
                                <i className="ri-arrow-down-s-line icon icon--sm" aria-hidden="true" />
                              </button>
                            </span>
                          )}
                          {post.is_published && settings.site_url && (
                            <a
                              href={`${settings.site_url}/${post.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn--ghost btn--sm"
                            >
                              <i
                                className="ri-external-link-line icon icon--sm"
                                aria-hidden="true"
                              />
                              <span>View</span>
                            </a>
                          )}
                          <Link
                            href={`${projectBase}/c/${encodeURIComponent(post.slug)}`}
                            className="btn btn--sm"
                          >
                            <i className="ri-edit-line icon icon--sm" aria-hidden="true" />
                            <span>Edit</span>
                          </Link>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() => setConfirmDeleteId(post.id)}
                          >
                            <i
                              className="ri-delete-bin-line icon icon--sm"
                              aria-hidden="true"
                            />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </AppShell>
    </>
  );
}

export default function ProjectDashboardPage() {
  const params = useParams();
  const rawProject = params?.project;
  const projectSlug = Array.isArray(rawProject) ? rawProject[0] : (rawProject ?? '');

  return (
    <>
      <Head>
        <title>contunty</title>
      </Head>
      <RequireAuth allowGuest projectSlug={projectSlug} fallback={<DashboardSkeleton />}>
        <DashboardContent projectSlug={projectSlug} />
      </RequireAuth>
    </>
  );
}
