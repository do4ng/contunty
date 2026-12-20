import { useEffect, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams, useRouter } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { MarkdownPreview } from '../../src/components/MarkdownPreview';
import { PostEditor } from '../../src/components/PostEditor';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import { getDataStore, useDataStore, useSettings } from '../../src/lib/store';
import { formatUpdatedAt } from '../../src/lib/template';
import type { Post, PostInput, PostMetadata } from '../../src/types/database';

interface ServerSiteInfo {
  site_title: string;
  site_intro: string;
}

interface ContentServerProps {
  initialPost: Post | null;
  siteInfo: ServerSiteInfo;
}

interface ContentPageProps {
  props?: ContentServerProps;
  params?: { id?: string };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  // In local `vite dev`, `.env.local` may not be populated into `process.env`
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
      // Non-fatal in edge/serverless runtimes where process.env is already set
    }
  }

  return { url, key };
}

function normalizeServerMetadata(raw: unknown): PostMetadata {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: PostMetadata = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || v === null || v === undefined) continue;
    out[key] = typeof v === 'string' ? v : String(v);
  }
  return out;
}

export async function getServerSideProps({
  params,
}: {
  params: Record<string, string>;
}): Promise<ContentServerProps> {
  const idOrSlug = params?.id ?? '';
  const fallback: ContentServerProps = {
    initialPost: null,
    siteInfo: { site_title: 'contunty', site_intro: '' },
  };

  if (!idOrSlug) return fallback;

  const { url, key } = await readServerEnv();
  if (!url || !key) return fallback;

  const baseUrl = url.replace(/\/+$/, '');
  const column = UUID_REGEX.test(idOrSlug) ? 'id' : 'slug';
  const select =
    'id,slug,title,content,directory,position,metadata,is_published,created_at,updated_at';
  const postUrl = `${baseUrl}/rest/v1/posts?select=${select}&${column}=eq.${encodeURIComponent(
    idOrSlug,
  )}&limit=1`;
  const siteInfoUrl = `${baseUrl}/rest/v1/rpc/get_public_site_info`;

  const headers = {
    apikey: key,
    authorization: `Bearer ${key}`,
    accept: 'application/json',
  };

  try {
    const [postRes, infoRes] = await Promise.all([
      fetch(postUrl, { headers }),
      fetch(siteInfoUrl, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: '{}',
      }),
    ]);

    let initialPost: Post | null = null;
    if (postRes.ok) {
      const rows = (await postRes.json()) as Array<Record<string, unknown>>;
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row && typeof row.id === 'string') {
        initialPost = {
          id: row.id,
          slug: String(row.slug ?? ''),
          title: String(row.title ?? ''),
          content: String(row.content ?? ''),
          directory: typeof row.directory === 'string' ? row.directory : '',
          position: typeof row.position === 'number' ? row.position : 0,
          metadata: normalizeServerMetadata(row.metadata),
          is_published: Boolean(row.is_published),
          created_at: String(row.created_at ?? ''),
          updated_at: String(row.updated_at ?? ''),
        };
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

    return { initialPost, siteInfo };
  } catch {
    return fallback;
  }
}

function ContentView({
  idOrSlug,
  serverPost,
  serverSiteInfo,
}: {
  idOrSlug: string;
  serverPost: Post | null;
  serverSiteInfo?: ServerSiteInfo;
}) {
  const { isGuest } = useAuth();
  const router = useRouter();
  const dataState = useDataStore();
  const { settings } = useSettings(!isGuest);

  const cachedFromStore = idOrSlug
    ? dataState.postsById[idOrSlug] ??
      Object.values(dataState.postsById).find((p) => p.slug === idOrSlug) ??
      null
    : null;

  const matchingServerPost =
    serverPost && (serverPost.id === idOrSlug || serverPost.slug === idOrSlug)
      ? serverPost
      : null;

  const post = cachedFromStore ?? matchingServerPost;
  const siteTitle =
    settings.site_title !== 'contunty'
      ? settings.site_title
      : (serverSiteInfo?.site_title ?? settings.site_title);

  const [loading, setLoading] = useState(!post);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadPost() {
      if (!idOrSlug) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      if (matchingServerPost) {
        setLoading(false);
        setNotFound(false);
        return;
      }

      const currentState = getDataStore().getState();
      if (
        currentState.postsById[idOrSlug] ||
        Object.values(currentState.postsById).some((p) => p.slug === idOrSlug)
      ) {
        setLoading(false);
        setNotFound(false);
        return;
      }

      // For guests, if SSR already checked anon access and returned null, no need to wait again
      if (isGuest && serverPost === null && serverSiteInfo) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      setNotFound(false);

      try {
        const fetched = await getDataStore().loadPostById(idOrSlug);
        if (!active) return;
        if (!fetched) {
          setNotFound(true);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load post.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadPost();
    return () => {
      active = false;
    };
  }, [idOrSlug, matchingServerPost, isGuest, serverPost, serverSiteInfo]);

  // Canonicalize /c/<uuid> to /c/<slug> once the post is loaded
  useEffect(() => {
    if (!post) return;
    if (idOrSlug !== post.slug && idOrSlug === post.id) {
      void router.replace(`/c/${encodeURIComponent(post.slug)}`);
    }
  }, [post, idOrSlug, router]);

  async function handleSave(input: PostInput) {
    if (!post || isGuest) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await getDataStore().updatePost(post.id, input);
      setSavedNotice(updated.is_published ? 'Published' : 'Draft saved');
      if (updated.slug !== idOrSlug) {
        void router.replace(`/c/${encodeURIComponent(updated.slug)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update post.');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !post) {
    return (
      <>
        <Head>
          <title>{`${siteTitle} - contunty`}</title>
        </Head>
        <div className="editor-shell" aria-busy="true">
          <header className="editor-bar">
            <div className="editor-bar-inner">
              <div className="editor-bar-left">
                <Link href="/" className="btn btn--ghost btn--sm">
                  <i className="ri-arrow-left-line icon icon--sm" aria-hidden="true" />
                  <span>Posts</span>
                </Link>
                <span className="editor-status-text loading-inline">
                  <span className="spinner spinner--sm" aria-hidden="true" />
                  <span>Loading post…</span>
                </span>
              </div>
            </div>
          </header>
          <main className="editor-main">
            <div className="editor-meta">
              <div className="ghost-block" style={{ width: '48%', height: 28 }} />
              <div className="ghost-block" style={{ width: 180, height: 14, marginTop: 12 }} />
            </div>
            <div className="ghost-editor-body">
              <div className="ghost-block ghost-line" style={{ width: '88%' }} />
              <div className="ghost-block ghost-line" style={{ width: '74%' }} />
              <div className="ghost-block ghost-line" style={{ width: '82%' }} />
              <div className="ghost-block ghost-line" style={{ width: '56%' }} />
            </div>
          </main>
        </div>
      </>
    );
  }

  if (notFound || !post || (isGuest && !post.is_published)) {
    return (
      <>
        <Head>
          <title>{`${siteTitle} - contunty`}</title>
        </Head>
        <AppShell siteTitle={siteTitle}>
          <div className="empty-state">
            <p>{error || 'Post not found.'}</p>
            <Link href="/" className="btn">
              Back to posts
            </Link>
          </div>
        </AppShell>
      </>
    );
  }

  if (isGuest) {
    const metaEntries = Object.entries(post.metadata ?? {});
    const description = post.metadata?.description || post.metadata?.excerpt || '';

    return (
      <>
        <Head>
          <title>{`${post.title} - ${siteTitle}`}</title>
          {description ? <meta name="description" content={description} /> : <></>}
        </Head>
        <AppShell siteTitle={siteTitle}>
          <div className="page-header">
            <div>
              <Link href="/" className="btn btn--ghost btn--sm" style={{ marginBottom: 12 }}>
                <i className="ri-arrow-left-line icon icon--sm" aria-hidden="true" />
                <span>Posts</span>
              </Link>
              <h1 className="page-title">{post.title}</h1>
              <div className="post-row-meta" style={{ marginTop: 8 }}>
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
                {post.directory && (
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
          </div>

          {metaEntries.length > 0 && (
            <ul className="guide-kv-list" style={{ marginBottom: 28 }}>
              {metaEntries.map(([key, value]) => (
                <li key={key} className="guide-kv-row">
                  <span className="guide-kv-key">{key}</span>
                  <span className="guide-kv-val">{value}</span>
                </li>
              ))}
            </ul>
          )}

          <MarkdownPreview content={post.content} />
        </AppShell>
      </>
    );
  }

  return (
    <>
      <Head>
        <title>{`${post.title} - ${siteTitle}`}</title>
      </Head>
      <PostEditor
        mode="edit"
        initialTitle={post.title}
        initialSlug={post.slug}
        initialContent={post.content}
        initialDirectory={post.directory}
        initialMetadata={post.metadata}
        initialPublished={post.is_published}
        settings={settings}
        onSave={handleSave}
        saving={saving}
        error={error}
        savedNotice={savedNotice}
      />
    </>
  );
}

export default function ContentPage({ props, params }: ContentPageProps) {
  const routeParams = useParams();
  const rawId = params?.id ?? routeParams?.id;
  const idOrSlug = Array.isArray(rawId) ? rawId[0] : (rawId ?? '');
  const serverPost = props?.initialPost ?? null;
  const serverSiteInfo = props?.siteInfo;
  const ssrTitle = serverPost
    ? `${serverPost.title} - ${serverSiteInfo?.site_title ?? 'contunty'}`
    : `${serverSiteInfo?.site_title ?? 'contunty'} - contunty`;
  const ssrDesc =
    serverPost?.metadata?.description || serverPost?.metadata?.excerpt || '';

  return (
    <>
      <Head>
        <title>{ssrTitle}</title>
        {ssrDesc ? <meta name="description" content={ssrDesc} /> : <></>}
      </Head>
      <RequireAuth allowGuest>
        <ContentView
          idOrSlug={idOrSlug}
          serverPost={serverPost}
          serverSiteInfo={serverSiteInfo}
        />
      </RequireAuth>
    </>
  );
}
