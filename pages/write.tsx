import { useEffect, useRef, useState } from 'react';
import { Head } from 'sendary/components';
import { useRouter, useSearchQuery } from '$sendary-router';
import { PostEditor } from '../src/components/PostEditor';
import { RequireAuth } from '../src/lib/auth';
import { normalizeDirectoryName } from '../src/lib/api';
import { getDataStore, useSettings } from '../src/lib/store';
import { renderTitleTemplate } from '../src/lib/template';
import type { PostInput, PostMetadata } from '../src/types/database';

function WriteContent() {
  const router = useRouter();
  const searchQuery = useSearchQuery();
  const initialDirFromUrl = normalizeDirectoryName(searchQuery.get('dir') ?? '');
  const { settings, loaded } = useSettings();
  const [initialTitle, setInitialTitle] = useState('');
  const [initialContent, setInitialContent] = useState('');
  const [initialMetadata, setInitialMetadata] = useState<PostMetadata | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appliedRef = useRef(false);

  useEffect(() => {
    if (!loaded || appliedRef.current) return;
    appliedRef.current = true;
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
  }, [loaded, settings.title_template, settings.default_content, settings.metadata_schema]);

  async function handleSave(input: PostInput) {
    setSaving(true);
    setError(null);
    try {
      const created = await getDataStore().createPost(input);
      void router.replace(`/c/${encodeURIComponent(created.slug)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save content.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Head>
        <title>{`${settings.site_title} - contunty`}</title>
      </Head>
      <PostEditor
        mode="create"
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
  return (
    <RequireAuth>
      <WriteContent />
    </RequireAuth>
  );
}
