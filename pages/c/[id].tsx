import { useEffect, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams, useRouter } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { ContentActions } from '../../src/components/ContentActions';
import { MarkdownPreview } from '../../src/components/MarkdownPreview';
import { PostEditor } from '../../src/components/PostEditor';
import { ACCESS_TOKEN_COOKIE, RequireAuth, useAuth, type ServerAuthState } from '../../src/lib/auth';
import { prehighlightMarkdownCodeBlocks } from '../../src/lib/shiki';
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
  serverAuth: ServerAuthState;
  serverChecked?: boolean;
  highlightedBlocks?: Record<string, string>;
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

function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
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
    const json = atob(padded);
    const payload = JSON.parse(json) as { sub?: unknown };
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function getServerSideProps({
  request,
  params,
  headers: reqHeaders,
}: {
  request?: Request;
  params: Record<string, string>;
  headers?: Headers;
}): Promise<ContentServerProps> {
  const idOrSlug = params?.id ?? '';
  const fallback: ContentServerProps = {
    initialPost: null,
    siteInfo: { site_title: 'contunty', site_intro: '' },
    serverAuth: { isAuthenticated: false, guestAccess: false },
    serverChecked: false,
  };

  // On client-side SPA navigations (/_sendary/data), return immediately without hitting
  // Supabase from the server: the browser already has auth state and the local post cache.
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
      // Ignore malformed URL and continue with normal SSR
    }
  }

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

    // Run auth verification, post query, and site info in a single parallel round-trip
    let isAuthenticated = false;
    let guestAccess = false;
    let postRes: Response;
    let infoRes: Response;

    if (authHeaders) {
      const jwtSub = cookieToken ? decodeJwtSub(cookieToken) : null;
      const memberUrl = jwtSub
        ? `${baseUrl}/rest/v1/members?select=user_id,status,role&user_id=eq.${encodeURIComponent(jwtSub)}&limit=1`
        : null;

      const [userRes, memberRes, authedPostRes, siteInfoRes] = await Promise.all([
        fetch(`${baseUrl}/auth/v1/user`, { headers: authHeaders }),
        memberUrl ? fetch(memberUrl, { headers: authHeaders }) : Promise.resolve(null),
        fetch(postUrl, { headers: authHeaders }),
        fetch(siteInfoUrl, {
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

      if (isAuthenticated) {
        postRes = authedPostRes;
      } else {
        // Cookie token was expired/invalid or user is not yet approved — fall back to anon query + guest access check
        const [anonPostRes, guestRes] = await Promise.all([
          fetch(postUrl, { headers: anonHeaders }),
          fetch(guestRpcUrl, {
            method: 'POST',
            headers: { ...anonHeaders, 'content-type': 'application/json' },
            body: '{}',
          }),
        ]);
        postRes = anonPostRes;
        if (guestRes.ok) {
          guestAccess = (await guestRes.json()) === true;
        }
      }
    } else {
      const [anonPostRes, siteInfoRes, guestRes] = await Promise.all([
        fetch(postUrl, { headers: anonHeaders }),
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
      postRes = anonPostRes;
      infoRes = siteInfoRes;
      if (guestRes.ok) {
        guestAccess = (await guestRes.json()) === true;
      }
    }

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

    const highlightedBlocks = initialPost?.content
      ? await prehighlightMarkdownCodeBlocks(initialPost.content)
      : undefined;

    return {
      initialPost,
      siteInfo,
      serverAuth: { isAuthenticated, guestAccess },
      serverChecked: true,
      highlightedBlocks,
    };
  } catch {
    return fallback;
  }
}

function ContentView({
  idOrSlug,
  serverPost,
  serverSiteInfo,
  serverAuth,
  serverChecked,
  highlightedBlocks,
}: {
  idOrSlug: string;
  serverPost: Post | null;
  serverSiteInfo?: ServerSiteInfo;
  serverAuth?: ServerAuthState;
  serverChecked?: boolean;
  highlightedBlocks?: Record<string, string>;
}) {
  const { isGuest, loading: authLoading } = useAuth();
  const effectiveIsGuest = authLoading
    ? Boolean(serverAuth && !serverAuth.isAuthenticated && serverAuth.guestAccess)
    : isGuest;
  const router = useRouter();
  const dataState = useDataStore();
  const { settings } = useSettings(!effectiveIsGuest);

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
        getDataStore().seedPost(matchingServerPost);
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

      // If the server actually checked with matching auth level and returned null, no need to re-fetch
      if (
        serverChecked &&
        serverPost === null &&
        serverSiteInfo &&
        ((effectiveIsGuest && !serverAuth?.isAuthenticated) ||
          (!effectiveIsGuest && serverAuth?.isAuthenticated))
      ) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      if (authLoading) {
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
          setError(err instanceof Error ? err.message : 'Failed to load content.');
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
  }, [
    idOrSlug,
    matchingServerPost,
    effectiveIsGuest,
    authLoading,
    serverPost,
    serverSiteInfo,
    serverAuth,
    serverChecked,
  ]);

  // Canonicalize /c/<uuid> to /c/<slug> once the post is loaded
  useEffect(() => {
    if (!post) return;
    if (idOrSlug !== post.slug && idOrSlug === post.id) {
      void router.replace(`/c/${encodeURIComponent(post.slug)}`);
    }
  }, [post, idOrSlug, router]);

  async function handleSave(input: PostInput) {
    if (!post || effectiveIsGuest) return;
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
      setError(err instanceof Error ? err.message : 'Failed to update content.');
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
                  <span>Content</span>
                </Link>
                <span className="editor-status-text loading-inline">
                  <span className="spinner spinner--sm" aria-hidden="true" />
                  <span>Loading content…</span>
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

  if (notFound || !post || (effectiveIsGuest && !post.is_published)) {
    return (
      <>
        <Head>
          <title>{`${siteTitle} - contunty`}</title>
        </Head>
        <AppShell siteTitle={siteTitle}>
          <div className="empty-state">
            <p>{error || 'Content not found.'}</p>
            <Link href="/" className="btn">
              Back to content
            </Link>
          </div>
        </AppShell>
      </>
    );
  }

  if (effectiveIsGuest) {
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
                <span>Content</span>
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

            <ContentActions item={post} siteUrl={settings.site_url} />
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

          <MarkdownPreview content={post.content} highlightedBlocks={highlightedBlocks} />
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
        initialHighlightedBlocks={highlightedBlocks}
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
  const serverAuth = props?.serverAuth;
  const serverChecked = props?.serverChecked ?? false;
  const highlightedBlocks = props?.highlightedBlocks;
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
      <RequireAuth allowGuest initialAuth={serverChecked ? serverAuth : undefined}>
        <ContentView
          idOrSlug={idOrSlug}
          serverPost={serverPost}
          serverSiteInfo={serverSiteInfo}
          serverAuth={serverAuth}
          serverChecked={serverChecked}
          highlightedBlocks={highlightedBlocks}
        />
      </RequireAuth>
    </>
  );
}
