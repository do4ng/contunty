import { useEffect, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams, useRouter, useSearchQuery } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { PostEditor } from '../../src/components/PostEditor';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import { normalizeDirectoryName } from '../../src/lib/api';
import { getDataStore, useProjectBySlug, useSettings } from '../../src/lib/store';
import { renderTitleTemplate } from '../../src/lib/template';
import type { PostInput, PostMetadata } from '../../src/types/database';

export async function getServerSideProps() {
  return { props: {} };
}

function WriteContent({ projectSlug }: { projectSlug: string }) {
  const router = useRouter();
  const { isApproved } = useAuth();
  const searchQuery = useSearchQuery();
  const initialDirFromUrl = normalizeDirectoryName(searchQuery.get('dir') ?? '');
  const { project, loading: projectLoading, notFound } = useProjectBySlug(
    projectSlug,
    isApproved,
  );
  const { settings, loaded } = useSettings(project?.id, Boolean(project), projectSlug);
  const [initialTitle, setInitialTitle] = useState('');
  const [initialContent, setInitialContent] = useState('');
  const [initialMetadata, setInitialMetadata] = useState<PostMetadata | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appliedProjectRef = useRef<string | null>(null);

  useEffect(() => {
    if (!project || !loaded || appliedProjectRef.current === project.id) return;
    appliedProjectRef.current = project.id;
    setInitialTitle(renderTitleTemplate(settings.title_template));
    if (settings.default_content) {
      setInitialContent(renderTitleTemplate(settings.default_content));
    }
    if (settings.metadata_schema.length > 0) {
      const defaults: PostMetadata = {};
      for (const field of settings.metadata_schema) {
        if (field.defaultValue) {
          defaults[field.key] = renderTitleTemplate(field.defaultValue);
        }
      }
      setInitialMetadata(defaults);
    }
  }, [project, loaded, settings.title_template, settings.default_content, settings.metadata_schema]);

  async function handleSave(input: PostInput) {
    if (!project) return;
    setSaving(true);
    setError(null);
    try {
      const created = await getDataStore().createPost(project.id, input);
      void router.replace(
        `/${encodeURIComponent(project.slug)}/c/${encodeURIComponent(created.slug)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save content.');
    } finally {
      setSaving(false);
    }
  }

  if (projectLoading) {
    return (
      <AppShell>
        <div className="empty-state">Loading project…</div>
      </AppShell>
    );
  }

  if (notFound || !project) {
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

  return (
    <>
      <Head>
        <title>{`${settings.site_title || project.name} - contunty`}</title>
      </Head>
      <PostEditor
        mode="create"
        projectId={project.id}
        projectSlug={project.slug}
        initialTitle={initialTitle}
        initialContent={initialContent}
        initialDirectory={initialDirFromUrl}
        initialMetadata={initialMetadata}
        initialPublished={settings.default_publish_status === 'published'}
        settings={settings}
        onSave={handleSave}
        onRegenerateTitle={() => renderTitleTemplate(settings.title_template)}
        saving={saving}
        error={error}
      />
    </>
  );
}

export default function WritePage() {
  const params = useParams();
  const rawProject = params?.project;
  const projectSlug = Array.isArray(rawProject) ? rawProject[0] : (rawProject ?? '');

  return (
    <RequireAuth>
      <WriteContent projectSlug={projectSlug} />
    </RequireAuth>
  );
}
