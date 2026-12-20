import { useEffect, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams, useRouter } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { MarkdownPreview } from '../../src/components/MarkdownPreview';
import { PostEditor } from '../../src/components/PostEditor';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import { getDataStore, useDataStore, useSettings } from '../../src/lib/store';
import { formatUpdatedAt } from '../../src/lib/template';
import type { PostInput } from '../../src/types/database';

export const dynamic = true;

interface ContentPageProps {
  params?: { id?: string };
}

function ContentView({ idOrSlug }: { idOrSlug: string }) {
  const { isGuest } = useAuth();
  const router = useRouter();
  const dataState = useDataStore();
  const { settings } = useSettings(!isGuest);
  const cachedPost = idOrSlug
    ? dataState.postsById[idOrSlug] ??
      Object.values(dataState.postsById).find((p) => p.slug === idOrSlug) ??
      null
    : null;

  const [loading, setLoading] = useState(!cachedPost);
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

      const currentState = getDataStore().getState();
      if (
        currentState.postsById[idOrSlug] ||
        Object.values(currentState.postsById).some((p) => p.slug === idOrSlug)
      ) {
        setLoading(false);
        setNotFound(false);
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
  }, [idOrSlug]);

  // Canonicalize /c/<uuid> to /c/<slug> once the post is loaded
  useEffect(() => {
    if (!cachedPost) return;
    if (idOrSlug !== cachedPost.slug && idOrSlug === cachedPost.id) {
      void router.replace(`/c/${encodeURIComponent(cachedPost.slug)}`);
    }
  }, [cachedPost, idOrSlug, router]);

  async function handleSave(input: PostInput) {
    if (!cachedPost || isGuest) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await getDataStore().updatePost(cachedPost.id, input);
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

  if (loading && !cachedPost) {
    return (
      <>
        <Head>
          <title>{`${settings.site_title} - contunty`}</title>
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

  if (notFound || !cachedPost || (isGuest && !cachedPost.is_published)) {
    return (
      <>
        <Head>
          <title>{`${settings.site_title} - contunty`}</title>
        </Head>
        <AppShell siteTitle={settings.site_title}>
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
    const metaEntries = Object.entries(cachedPost.metadata ?? {});

    return (
      <>
        <Head>
          <title>{`${cachedPost.title} - ${settings.site_title}`}</title>
        </Head>
        <AppShell siteTitle={settings.site_title}>
          <div className="page-header">
            <div>
              <Link href="/" className="btn btn--ghost btn--sm" style={{ marginBottom: 12 }}>
                <i className="ri-arrow-left-line icon icon--sm" aria-hidden="true" />
                <span>Posts</span>
              </Link>
              <h1 className="page-title">{cachedPost.title}</h1>
              <div className="post-row-meta" style={{ marginTop: 8 }}>
                <span
                  className={`status-label ${
                    cachedPost.is_published
                      ? 'status-label--published'
                      : 'status-label--draft'
                  }`}
                >
                  <span className="status-dot" aria-hidden="true" />
                  {cachedPost.is_published ? 'Published' : 'Draft'}
                </span>
                {cachedPost.directory && (
                  <>
                    <span className="meta-sep" aria-hidden="true">
                      /
                    </span>
                    <span className="dir-badge">
                      <i className="ri-folder-line icon icon--sm" aria-hidden="true" />
                      <span>{cachedPost.directory}</span>
                    </span>
                  </>
                )}
                <span className="meta-sep" aria-hidden="true">
                  /
                </span>
                <span className="mono-slug">{cachedPost.slug}</span>
                <span className="meta-sep" aria-hidden="true">
                  /
                </span>
                <time dateTime={cachedPost.updated_at}>
                  {formatUpdatedAt(cachedPost.updated_at)}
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

          <MarkdownPreview content={cachedPost.content} />
        </AppShell>
      </>
    );
  }

  return (
    <>
      <Head>
        <title>{`${cachedPost.title} - ${settings.site_title}`}</title>
      </Head>
      <PostEditor
        mode="edit"
        initialTitle={cachedPost.title}
        initialSlug={cachedPost.slug}
        initialContent={cachedPost.content}
        initialDirectory={cachedPost.directory}
        initialMetadata={cachedPost.metadata}
        initialPublished={cachedPost.is_published}
        settings={settings}
        onSave={handleSave}
        saving={saving}
        error={error}
        savedNotice={savedNotice}
      />
    </>
  );
}

export default function ContentPage({ params }: ContentPageProps) {
  const routeParams = useParams();
  const rawId = params?.id ?? routeParams?.id;
  const idOrSlug = Array.isArray(rawId) ? rawId[0] : (rawId ?? '');

  return (
    <RequireAuth allowGuest>
      <ContentView idOrSlug={idOrSlug} />
    </RequireAuth>
  );
}
