import React, { useMemo, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { AppShell } from '../src/components/AppShell';
import { MarkdownPreview } from '../src/components/MarkdownPreview';
import { Select } from '../src/components/Select';
import {
  ACCESS_TOKEN_COOKIE,
  RequireAuth,
  useAuth,
  type ServerAuthState,
} from '../src/lib/auth';
import { normalizeDirectoryList } from '../src/lib/api';
import { prehighlightMarkdownCodeBlocks } from '../src/lib/shiki';
import { getDataStore, usePosts, useSettings } from '../src/lib/store';
import { formatUpdatedAt } from '../src/lib/template';

interface ServerSiteInfo {
  site_title: string;
  site_intro: string;
}

interface IndexServerProps {
  siteInfo: ServerSiteInfo;
  serverAuth: ServerAuthState;
  serverChecked?: boolean;
  highlightedIntroBlocks?: Record<string, string>;
}

interface IndexPageProps {
  props?: IndexServerProps;
}

async function readServerEnv(): Promise<{ url: string; key: string }> {
  const nodeProcess = (
    globalThis as {
      process?: {
        env?: Record<string, string | undefined>;
        cwd?: () => string;
      };
    }
  ).process;
  const env = nodeProcess?.env ?? {};

  let url = env.VITE_SUPABASE_URL?.trim() || env.SUPABASE_URL?.trim() || '';
  let key =
    env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    env.VITE_SUPABASE_ANON_KEY?.trim() ||
    env.SUPABASE_ANON_KEY?.trim() ||
    '';

  if ((!url || !key) && typeof nodeProcess?.cwd === 'function') {
    try {
      const fsModName = 'node:fs';
      const pathModName = 'node:path';
      const [{ readFileSync, existsSync }, { join }] = await Promise.all([
        import(/* @vite-ignore */ fsModName) as Promise<{
          readFileSync: (p: string, enc: string) => string;
          existsSync: (p: string) => boolean;
        }>,
        import(/* @vite-ignore */ pathModName) as Promise<{
          join: (...parts: string[]) => string;
        }>,
      ]);
      for (const filename of ['.env.local', '.env']) {
        const filePath = join(nodeProcess.cwd(), filename);
        if (!existsSync(filePath)) continue;
        const raw = readFileSync(filePath, 'utf-8');
        for (const line of raw.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eq = trimmed.indexOf('=');
          if (eq <= 0) continue;
          const k = trimmed.slice(0, eq).trim();
          const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
          if (!url && (k === 'VITE_SUPABASE_URL' || k === 'SUPABASE_URL')) url = v;
          if (
            !key &&
            (k === 'VITE_SUPABASE_PUBLISHABLE_KEY' ||
              k === 'VITE_SUPABASE_ANON_KEY' ||
              k === 'SUPABASE_ANON_KEY')
          ) {
            key = v;
          }
        }
      }
    } catch {
      // Non-fatal in serverless runtimes
    }
  }

  return { url, key };
}

function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq).trim() === name) {
      const raw = trimmed.slice(eq + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

function decodeJwtSub(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function getServerSideProps({
  request,
  headers: reqHeaders,
}: {
  request?: Request;
  headers?: Headers;
}): Promise<IndexServerProps> {
  const fallback: IndexServerProps = {
    siteInfo: { site_title: 'contunty', site_intro: '' },
    serverAuth: { isAuthenticated: false, guestAccess: false },
    serverChecked: false,
  };

  if (request?.url) {
    try {
      const reqPathname = new URL(request.url, 'http://localhost').pathname;
      if (
        reqPathname === '/_sendary/data' ||
        reqPathname.endsWith('/_sendary/data') ||
        reqPathname === '/.sendary/__page_data'
      ) {
        return fallback;
      }
    } catch {
      // Continue with normal SSR
    }
  }

  const { url, key } = await readServerEnv();
  if (!url || !key) return fallback;

  const baseUrl = url.replace(/\/+$/, '');
  const siteInfoUrl = `${baseUrl}/rest/v1/rpc/get_public_site_info`;
  const guestRpcUrl = `${baseUrl}/rest/v1/rpc/is_guest_cms_enabled`;
  const anonHeaders = {
    apikey: key,
    authorization: `Bearer ${key}`,
    accept: 'application/json',
  };

  try {
    const cookieToken = readCookie(reqHeaders?.get('cookie'), ACCESS_TOKEN_COOKIE);
    const authHeaders = cookieToken
      ? {
          apikey: key,
          authorization: `Bearer ${cookieToken}`,
          accept: 'application/json',
        }
      : null;

    let isAuthenticated = false;
    let guestAccess = false;
    let infoRes: Response;

    if (authHeaders) {
      const jwtSub = cookieToken ? decodeJwtSub(cookieToken) : null;
      const memberUrl = jwtSub
        ? `${baseUrl}/rest/v1/members?select=user_id,status,role&user_id=eq.${encodeURIComponent(jwtSub)}&limit=1`
        : null;

      const [userRes, memberRes, siteInfoRes, guestRes] = await Promise.all([
        fetch(`${baseUrl}/auth/v1/user`, { headers: authHeaders }),
        memberUrl ? fetch(memberUrl, { headers: authHeaders }) : Promise.resolve(null),
        fetch(siteInfoUrl, {
          method: 'POST',
          headers: { ...anonHeaders, 'content-type': 'application/json' },
          body: '{}',
        }),
        fetch(guestRpcUrl, {
          method: 'POST',
          headers: { ...anonHeaders, 'content-type': 'application/json' },
          body: '{}',
        }),
      ]);

      let memberApproved = false;
      if (userRes.ok && memberRes?.ok && jwtSub) {
        const [userData, rows] = (await Promise.all([
          userRes.json(),
          memberRes.json(),
        ])) as [
          { id?: unknown; is_anonymous?: unknown } | null,
          Array<{ user_id?: unknown; status?: unknown }>,
        ];
        const validUser =
          typeof userData?.id === 'string' &&
          userData.id === jwtSub &&
          userData.is_anonymous !== true;
        memberApproved =
          validUser &&
          Array.isArray(rows) &&
          rows[0]?.user_id === userData.id &&
          rows[0]?.status === 'approved';
      }

      isAuthenticated = memberApproved;
      infoRes = siteInfoRes;
      if (!isAuthenticated && guestRes.ok) {
        guestAccess = (await guestRes.json()) === true;
      }
    } else {
      const [siteInfoRes, guestRes] = await Promise.all([
        fetch(siteInfoUrl, {
          method: 'POST',
          headers: { ...anonHeaders, 'content-type': 'application/json' },
          body: '{}',
        }),
        fetch(guestRpcUrl, {
          method: 'POST',
          headers: { ...anonHeaders, 'content-type': 'application/json' },
          body: '{}',
        }),
      ]);
      infoRes = siteInfoRes;
      if (guestRes.ok) {
        guestAccess = (await guestRes.json()) === true;
      }
    }

    let siteInfo: ServerSiteInfo = { site_title: 'contunty', site_intro: '' };
    if (infoRes.ok) {
      const info = (await infoRes.json()) as Record<string, unknown> | null;
      if (info && typeof info === 'object') {
        siteInfo = {
          site_title:
            typeof info.site_title === 'string' && info.site_title.trim()
              ? info.site_title.trim()
              : 'contunty',
          site_intro: typeof info.site_intro === 'string' ? info.site_intro : '',
        };
      }
    }

    const highlightedIntroBlocks = siteInfo.site_intro
      ? await prehighlightMarkdownCodeBlocks(siteInfo.site_intro)
      : undefined;

    return {
      siteInfo,
      serverAuth: { isAuthenticated, guestAccess },
      serverChecked: true,
      highlightedIntroBlocks,
    };
  } catch {
    return fallback;
  }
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

function DashboardContent({
  serverSiteInfo,
  serverAuth,
  highlightedIntroBlocks,
}: {
  serverSiteInfo?: ServerSiteInfo;
  serverAuth?: ServerAuthState;
  highlightedIntroBlocks?: Record<string, string>;
}) {
  const { isApproved, isAdmin, loading: authLoading } = useAuth();
  const effectiveIsApproved = authLoading
    ? Boolean(serverAuth?.isAuthenticated)
    : isApproved;
  const isGuest = !effectiveIsApproved;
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
  } = usePosts();
  const {
    settings,
    loaded: settingsLoaded,
    save: saveSettings,
  } = useSettings(effectiveIsApproved);

  const siteTitle =
    settings.site_title !== 'contunty'
      ? settings.site_title
      : (serverSiteInfo?.site_title ?? settings.site_title);
  const siteIntro = settingsLoaded
    ? settings.site_intro
    : settings.site_intro || (serverSiteInfo?.site_intro ?? '');

  const [actionError, setActionError] = useState<string | null>(null);
  const [editingIntro, setEditingIntro] = useState(false);
  const [introDraft, setIntroDraft] = useState('');
  const [savingIntro, setSavingIntro] = useState(false);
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

  const showInitialLoading = !loaded && (loading || !loadError);
  const error = actionError || loadError;
  const writeHref =
    selectedDir && selectedDir !== '__all__'
      ? `/write?dir=${encodeURIComponent(selectedDir)}`
      : '/write';

  return (
    <>
      <Head>
        <title>{`${siteTitle} - contunty`}</title>
      </Head>
      <AppShell siteTitle={siteTitle}>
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
              <span className="loading-inline">
                <span className="spinner spinner--sm" aria-hidden="true" />
                <span>Loading content…</span>
              </span>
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
            <div className="site-intro-view">
              <div className="site-intro-content">
                <MarkdownPreview content={siteIntro} highlightedBlocks={highlightedIntroBlocks} />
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
              <span className="dir-count">{dirCounts.all}</span>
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
              <span className="dir-count">{dirCounts.root}</span>
            </li>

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
                          className="dir-action-btn"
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
                  All ({counts.all})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'published'}
                  className={`tab-btn${filter === 'published' ? ' tab-btn--active' : ''}`}
                  onClick={() => setFilter('published')}
                >
                  Published ({counts.published})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'draft'}
                  className={`tab-btn${filter === 'draft' ? ' tab-btn--active' : ''}`}
                  onClick={() => setFilter('draft')}
                >
                  Draft ({counts.draft})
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
            <ul className="post-list" aria-busy="true" aria-label="Loading content">
              {[62, 44, 54, 38].map((titleWidth, index) => (
                <li key={index} className="post-row">
                  <div className="post-row-main">
                    <div
                      className="ghost-block ghost-title"
                      style={{ width: `${titleWidth}%` }}
                    />
                    <div className="post-row-meta">
                      <span className="ghost-block ghost-meta" />
                    </div>
                  </div>
                  <div className="post-row-actions">
                    <span className="ghost-block ghost-action" />
                    <span className="ghost-block ghost-action" />
                  </div>
                </li>
              ))}
            </ul>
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
                    onMouseEnter={() => {
                      void getDataStore()
                        .loadPostById(post.slug)
                        .catch(() => {});
                    }}
                    onTouchStart={() => {
                      void getDataStore()
                        .loadPostById(post.slug)
                        .catch(() => {});
                    }}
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
                      <Link href={`/c/${encodeURIComponent(post.slug)}`} className="post-row-title">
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
                        <Link href={`/c/${encodeURIComponent(post.slug)}`} className="btn btn--sm">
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
                          <Link href={`/c/${encodeURIComponent(post.slug)}`} className="btn btn--sm">
                            <i className="ri-edit-line icon icon--sm" aria-hidden="true" />
                            <span>Edit</span>
                          </Link>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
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

export default function IndexPage({ props }: IndexPageProps) {
  const serverSiteInfo = props?.siteInfo;
  const serverAuth = props?.serverAuth;
  const serverChecked = props?.serverChecked ?? false;
  const highlightedIntroBlocks = props?.highlightedIntroBlocks;
  const ssrTitle = `${serverSiteInfo?.site_title ?? 'contunty'} - contunty`;
  const ssrDesc = (serverSiteInfo?.site_intro ?? '')
    .replace(/[#*_`>\[\]()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);

  return (
    <>
      <Head>
        <title>{ssrTitle}</title>
        {ssrDesc ? <meta name="description" content={ssrDesc} /> : <></>}
      </Head>
      <RequireAuth allowGuest initialAuth={serverChecked ? serverAuth : undefined}>
        <DashboardContent
          serverSiteInfo={serverSiteInfo}
          serverAuth={serverAuth}
          highlightedIntroBlocks={highlightedIntroBlocks}
        />
      </RequireAuth>
    </>
  );
}
