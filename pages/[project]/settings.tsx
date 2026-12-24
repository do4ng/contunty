import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useParams, useRouter } from '$sendary-router';
import { AppShell } from '../../src/components/AppShell';
import { Select } from '../../src/components/Select';
import { RequireAuth, useAuth } from '../../src/lib/auth';
import {
  DEFAULT_SETTINGS,
  deleteMember,
  listMembers,
  normalizeProjectSlug,
  updateMember,
  validateProjectSlug,
} from '../../src/lib/api';
import { getDataStore, useProjectBySlug, useSettings } from '../../src/lib/store';
import {
  DEFAULT_TITLE_TEMPLATE,
  TEMPLATE_VARIABLES,
  formatUpdatedAt,
  generateRandomToken,
  renderTitleTemplate,
} from '../../src/lib/template';
import type {
  AppSettings,
  DefaultPublishStatus,
  EditorDefaultView,
  Member,
  MemberRole,
  MemberStatus,
  MetadataFieldSchema,
  MetadataFieldType,
  PrettierProseWrap,
  ThemePreference,
} from '../../src/types/database';
import { applyThemePreference } from '../../src/lib/theme';

export async function getServerSideProps() {
  return { props: {} };
}

type SettingsTab =
  | 'writing'
  | 'metadata'
  | 'editor'
  | 'prettier'
  | 'privacy'
  | 'blog'
  | 'project'
  | 'members';

const FONT_SIZES = [13, 14, 15, 16] as const;
const PRINT_WIDTHS = [80, 100, 120] as const;
const METADATA_FIELD_TYPES: ReadonlyArray<{ value: MetadataFieldType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'textarea', label: 'Long text' },
  { value: 'url', label: 'URL' },
  { value: 'date', label: 'Date' },
  { value: 'boolean', label: 'Boolean' },
];

const SCHEMA_PRESETS: ReadonlyArray<MetadataFieldSchema> = [
  { key: 'description', type: 'textarea', placeholder: 'Short summary for SEO' },
  { key: 'cover', type: 'url', placeholder: 'https://...' },
  { key: 'author', type: 'text', placeholder: 'Author name' },
  { key: 'featured', type: 'boolean', defaultValue: 'false' },
];

const SETTINGS_TABS: ReadonlyArray<{
  id: SettingsTab;
  label: string;
  icon: string;
  adminOnly?: boolean;
}> = [
  { id: 'writing', label: 'Writing', icon: 'ri-quill-pen-line' },
  { id: 'metadata', label: 'Metadata', icon: 'ri-list-settings-line' },
  { id: 'editor', label: 'Editor', icon: 'ri-layout-column-line' },
  { id: 'prettier', label: 'Prettier', icon: 'ri-code-s-slash-line' },
  { id: 'privacy', label: 'Privacy', icon: 'ri-shield-user-line' },
  { id: 'blog', label: 'Blog', icon: 'ri-global-line' },
  { id: 'project', label: 'Project', icon: 'ri-folder-settings-line', adminOnly: true },
  { id: 'members', label: 'Members', icon: 'ri-team-line', adminOnly: true },
];

function SettingsContent({ projectSlug }: { projectSlug: string }) {
  const router = useRouter();
  const { user, isApproved, isAdmin } = useAuth();
  const {
    project,
    loading: projectLoading,
    notFound: projectNotFound,
  } = useProjectBySlug(projectSlug, isApproved);
  const { settings: storedSettings, loaded, loading, save } = useSettings(
    project?.id,
    Boolean(project),
    projectSlug,
  );
  const [activeTab, setActiveTab] = useState<SettingsTab>('writing');
  const [settings, setSettings] = useState<AppSettings>(storedSettings);
  const [sampleRandom, setSampleRandom] = useState('k7m2x');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [projectSlugDraft, setProjectSlugDraft] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [projectSaving, setProjectSaving] = useState(false);
  const [projectSaved, setProjectSaved] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const dirtyRef = useRef(false);

  async function loadMembersList() {
    if (!isAdmin) return;
    setMembersLoading(true);
    setMembersError(null);
    try {
      const rows = await listMembers();
      setMembers(rows);
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Failed to load members.');
    } finally {
      setMembersLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      void loadMembersList();
    }
  }, [isAdmin]);

  const pendingMembers = useMemo(
    () => members.filter((m) => m.status === 'pending'),
    [members],
  );
  const approvedMembers = useMemo(
    () => members.filter((m) => m.status === 'approved'),
    [members],
  );
  const rejectedMembers = useMemo(
    () => members.filter((m) => m.status === 'rejected'),
    [members],
  );
  const approvedAdminCount = useMemo(
    () => approvedMembers.filter((m) => m.role === 'admin').length,
    [approvedMembers],
  );

  async function handleUpdateMember(
    userId: string,
    patch: { status?: MemberStatus; role?: MemberRole },
  ) {
    setMemberBusyId(userId);
    setMembersError(null);
    try {
      const updated = await updateMember(userId, patch);
      setMembers((prev) => prev.map((m) => (m.user_id === userId ? updated : m)));
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Failed to update member.');
    } finally {
      setMemberBusyId(null);
    }
  }

  async function handleDeleteMember(userId: string) {
    setMemberBusyId(userId);
    setMembersError(null);
    try {
      await deleteMember(userId);
      setMembers((prev) => prev.filter((m) => m.user_id !== userId));
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setMemberBusyId(null);
    }
  }

  useEffect(() => {
    setSampleRandom(generateRandomToken(5));
  }, []);

  useEffect(() => {
    dirtyRef.current = false;
    setSaved(false);
    setSettings(storedSettings);
  }, [project?.id]);

  useEffect(() => {
    if (project) {
      setProjectName(project.name);
      setProjectSlugDraft(project.slug);
      setProjectDesc(project.description);
      setProjectSaved(false);
      setProjectError(null);
      setConfirmDeleteProject(false);
    }
  }, [project]);

  useEffect(() => {
    if (loaded && !dirtyRef.current) {
      setSettings(storedSettings);
    }
  }, [loaded, storedSettings]);

  const previewTitle = useMemo(() => {
    return renderTitleTemplate(settings.title_template || DEFAULT_TITLE_TEMPLATE, {
      random: sampleRandom,
    });
  }, [settings.title_template, sampleRandom]);

  const previewPostUrl = useMemo(() => {
    const base = settings.site_url.trim().replace(/\/+$/, '');
    return base ? `${base}/my-first-post` : '';
  }, [settings.site_url]);

  function updateField<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    dirtyRef.current = true;
    setSaved(false);
    setSettings((prev) => ({ ...prev, [key]: value }));
  }

  function insertToken(token: string) {
    const input = titleInputRef.current;
    dirtyRef.current = true;
    setSaved(false);

    if (!input) {
      updateField('title_template', `${settings.title_template}${token}`);
      return;
    }

    const current = settings.title_template;
    const start = input.selectionStart ?? current.length;
    const end = input.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
    updateField('title_template', next);

    requestAnimationFrame(() => {
      input.focus();
      const caret = start + token.length;
      input.setSelectionRange(caret, caret);
    });
  }

  function handleReset() {
    dirtyRef.current = true;
    setSaved(false);
    setSettings(DEFAULT_SETTINGS);
  }

  function addSchemaField(preset?: MetadataFieldSchema) {
    const nextField: MetadataFieldSchema = preset
      ? { ...preset }
      : { key: '', type: 'text', required: false };
    updateField('metadata_schema', [...settings.metadata_schema, nextField]);
  }

  function updateSchemaField(index: number, patch: Partial<MetadataFieldSchema>) {
    const next = settings.metadata_schema.map((field, idx) =>
      idx === index ? { ...field, ...patch } : field,
    );
    updateField('metadata_schema', next);
  }

  function moveSchemaField(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= settings.metadata_schema.length) return;
    const next = [...settings.metadata_schema];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateField('metadata_schema', next);
  }

  function removeSchemaField(index: number) {
    updateField(
      'metadata_schema',
      settings.metadata_schema.filter((_, idx) => idx !== index),
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);

    try {
      const persisted = await save(settings);
      dirtyRef.current = false;
      setSettings(persisted);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveProject() {
    if (!project) return;
    const trimmedName = projectName.trim();
    if (!trimmedName) {
      setProjectError('Project name is required.');
      return;
    }
    const normalizedSlug = normalizeProjectSlug(projectSlugDraft);
    const slugErr = validateProjectSlug(normalizedSlug);
    if (slugErr) {
      setProjectError(slugErr);
      return;
    }

    setProjectSaving(true);
    setProjectSaved(false);
    setProjectError(null);
    try {
      const updated = await getDataStore().updateProject(project.id, {
        name: trimmedName,
        slug: normalizedSlug,
        description: projectDesc.trim(),
      });
      setProjectSaved(true);
      if (updated.slug !== project.slug) {
        void router.replace(`/${encodeURIComponent(updated.slug)}/settings`);
      }
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Failed to update project.');
    } finally {
      setProjectSaving(false);
    }
  }

  async function handleDeleteProject() {
    if (!project) return;
    setDeletingProject(true);
    setProjectError(null);
    try {
      await getDataStore().deleteProject(project.id);
      void router.replace('/');
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Failed to delete project.');
      setDeletingProject(false);
    }
  }

  const disabled = loading || saving || !isAdmin;
  const visibleTabs = useMemo(
    () => SETTINGS_TABS.filter((item) => !item.adminOnly || isAdmin),
    [isAdmin],
  );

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
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Writing defaults, editor preferences, and blog metadata synced via Supabase.
          </p>
        </div>
      </div>

      <div className="guide-tabs">
        <div className="tab-strip" role="tablist" aria-label="Settings sections">
          {visibleTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={`tab-btn${activeTab === item.id ? ' tab-btn--active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <i className={`${item.icon} icon icon--sm`} aria-hidden="true" />
              <span>{item.label}</span>
              {item.id === 'members' && pendingMembers.length > 0 && (
                <span className="tab-badge">{pendingMembers.length}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {!isAdmin && (
        <div className="notice" style={{ marginBottom: 24 }}>
          Workspace settings are managed by admins. You have read-only access here.
        </div>
      )}

      {error && (
        <div className="notice notice--error" role="alert" style={{ marginBottom: 24 }}>
          {error}
        </div>
      )}

      <form className="settings-stack" onSubmit={handleSubmit}>
        {activeTab === 'writing' && (
          <section className="settings-section">
            <h2 className="section-heading">Writing defaults</h2>
            <p className="section-desc">
              Applied automatically whenever you create new content at <code>/write</code>.
            </p>

            <div className="settings-fields">
              <div className="field">
                <label htmlFor="title-template-input" className="field-label">
                  Auto title template
                </label>
                <input
                  ref={titleInputRef}
                  id="title-template-input"
                  type="text"
                  className="input input--mono"
                  placeholder={DEFAULT_TITLE_TEMPLATE}
                  value={settings.title_template}
                  onChange={(e) => updateField('title_template', e.target.value)}
                  disabled={disabled}
                />

                <div className="preview-box" aria-live="polite">
                  <div className="preview-box-header">
                    <span className="preview-box-label">Live preview</span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setSampleRandom(generateRandomToken(5))}
                    >
                      <i className="ri-refresh-line icon icon--sm" aria-hidden="true" />
                      <span>Refresh sample</span>
                    </button>
                  </div>
                  <div className="preview-box-value">{previewTitle}</div>
                </div>

                <table className="var-table">
                  <thead>
                    <tr>
                      <th>Variable</th>
                      <th>Output</th>
                    </tr>
                  </thead>
                  <tbody>
                    {TEMPLATE_VARIABLES.map((item) => (
                      <tr key={item.token}>
                        <td>
                          <button
                            type="button"
                            className="token-btn"
                            onClick={() => insertToken(item.token)}
                            title={`Insert ${item.token}`}
                          >
                            {item.token}
                          </button>
                        </td>
                        <td>{item.label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="field">
                <label htmlFor="default-content-input" className="field-label">
                  Default body template
                </label>
                <textarea
                  id="default-content-input"
                  className="textarea-input"
                  placeholder="Optional starter Markdown for new content (supports {date}, {time}, {random})"
                  value={settings.default_content}
                  onChange={(e) => updateField('default_content', e.target.value)}
                  disabled={disabled}
                />
                <span className="field-hint">
                  Leave blank to start with an empty document.
                </span>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Default status for Cmd/Ctrl + S</div>
                  <div className="setting-row-desc">
                    Initial publish state when saving new content with the keyboard shortcut.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Default publish status">
                  {(['draft', 'published'] as DefaultPublishStatus[]).map((status) => (
                    <button
                      key={status}
                      type="button"
                      role="radio"
                      aria-checked={settings.default_publish_status === status}
                      className={`segmented-btn${
                        settings.default_publish_status === status
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('default_publish_status', status)}
                      disabled={disabled}
                    >
                      {status === 'draft' ? 'Draft' : 'Published'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'metadata' && (
          <section className="settings-section">
            <h2 className="section-heading">Metadata schema</h2>
            <p className="section-desc">
              Define structured fields that appear automatically in the Metadata panel on{' '}
              <code>/write</code> and <code>/c/[id]</code>. Default values support{' '}
              <code>{'{date}'}</code>, <code>{'{time}'}</code>, and <code>{'{random}'}</code>.
            </p>

            <div className="schema-list">
              {settings.metadata_schema.length === 0 ? (
                <div className="notice">
                  No schema fields defined yet. Add a field below or pick a preset.
                </div>
              ) : (
                settings.metadata_schema.map((field, index) => (
                  <div key={index} className="schema-row">
                    <input
                      type="text"
                      className="meta-input meta-input--key"
                      placeholder="key (e.g. description)"
                      value={field.key}
                      onChange={(e) => updateSchemaField(index, { key: e.target.value })}
                      disabled={disabled}
                      aria-label="Field key"
                    />

                    <Select
                      value={field.type}
                      options={METADATA_FIELD_TYPES}
                      onChange={(nextType) =>
                        updateSchemaField(index, {
                          type: nextType as MetadataFieldType,
                        })
                      }
                      disabled={disabled}
                      ariaLabel="Field type"
                    />

                    <input
                      type="text"
                      className="meta-input"
                      placeholder={
                        field.type === 'boolean' ? 'true / false' : 'default value (optional)'
                      }
                      value={field.defaultValue ?? ''}
                      onChange={(e) =>
                        updateSchemaField(index, { defaultValue: e.target.value })
                      }
                      disabled={disabled}
                      aria-label="Default value"
                    />

                    <label className="schema-check">
                      <input
                        type="checkbox"
                        checked={Boolean(field.required)}
                        onChange={(e) =>
                          updateSchemaField(index, { required: e.target.checked })
                        }
                        disabled={disabled}
                      />
                      <span>Required</span>
                    </label>

                    <div className="schema-row-actions">
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={disabled || index === 0}
                        onClick={() => moveSchemaField(index, -1)}
                        title="Move up"
                        aria-label="Move field up"
                      >
                        <i className="ri-arrow-up-s-line icon icon--sm" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={disabled || index === settings.metadata_schema.length - 1}
                        onClick={() => moveSchemaField(index, 1)}
                        title="Move down"
                        aria-label="Move field down"
                      >
                        <i className="ri-arrow-down-s-line icon icon--sm" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={disabled}
                        onClick={() => removeSchemaField(index)}
                        title="Remove field"
                        aria-label="Remove field"
                      >
                        <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}

              <div className="meta-footer" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => addSchemaField()}
                  disabled={disabled}
                >
                  <i className="ri-add-line icon icon--sm" aria-hidden="true" />
                  <span>Add field</span>
                </button>
                {SCHEMA_PRESETS.filter(
                  (preset) =>
                    !settings.metadata_schema.some(
                      (existing) => existing.key.toLowerCase() === preset.key.toLowerCase(),
                    ),
                ).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    className="meta-suggest-btn"
                    onClick={() => addSchemaField(preset)}
                    disabled={disabled}
                  >
                    +{preset.key}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'editor' && (
          <section className="settings-section">
            <h2 className="section-heading">Editor</h2>
            <p className="section-desc">
              Synced across desktop and mobile sessions.
            </p>

            <div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Theme</div>
                  <div className="setting-row-desc">
                    Monochrome light or dark interface, or follow your device setting.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Theme">
                  {(['system', 'light', 'dark'] as ThemePreference[]).map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_theme === theme}
                      className={`segmented-btn${
                        settings.editor_theme === theme ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => {
                        updateField('editor_theme', theme);
                        applyThemePreference(theme, true);
                      }}
                      disabled={disabled}
                    >
                      {theme[0].toUpperCase() + theme.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Default desktop view</div>
                  <div className="setting-row-desc">
                    Initial layout on screens 960px and wider.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Default desktop view">
                  {(['write', 'split', 'preview'] as EditorDefaultView[]).map((view) => (
                    <button
                      key={view}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_default_view === view}
                      className={`segmented-btn${
                        settings.editor_default_view === view ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => updateField('editor_default_view', view)}
                      disabled={disabled}
                    >
                      {view[0].toUpperCase() + view.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Editor font size</div>
                  <div className="setting-row-desc">
                    Monospace text size in the Markdown writing pane.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Editor font size">
                  {FONT_SIZES.map((size) => (
                    <button
                      key={size}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_font_size === size}
                      className={`segmented-btn${
                        settings.editor_font_size === size ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => updateField('editor_font_size', size)}
                      disabled={disabled}
                    >
                      {size}px
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Tab indentation</div>
                  <div className="setting-row-desc">
                    Spaces inserted when pressing Tab in the editor.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Tab indentation">
                  {([2, 4] as const).map((spaces) => (
                    <button
                      key={spaces}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_tab_size === spaces}
                      className={`segmented-btn${
                        settings.editor_tab_size === spaces ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => updateField('editor_tab_size', spaces)}
                      disabled={disabled}
                    >
                      {spaces} spaces
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Inline Markdown highlight</div>
                  <div className="setting-row-desc">
                    Subtly emphasize headings, bold, italic, and inline code while typing.
                  </div>
                </div>
                <div
                  className="segmented"
                  role="radiogroup"
                  aria-label="Inline Markdown highlight"
                >
                  {[
                    { label: 'On', value: true },
                    { label: 'Off', value: false },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_highlight === opt.value}
                      className={`segmented-btn${
                        settings.editor_highlight === opt.value
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('editor_highlight', opt.value)}
                      disabled={disabled}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'prettier' && (
          <section className="settings-section">
            <h2 className="section-heading">Prettier</h2>
            <p className="section-desc">
              Markdown formatting options applied on <code>Cmd/Ctrl + S</code> without moving
              your cursor.
            </p>

            <div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Format on save</div>
                  <div className="setting-row-desc">
                    Run Prettier automatically when saving with Cmd/Ctrl + S.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Format on save">
                  {[
                    { label: 'On', value: true },
                    { label: 'Off', value: false },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={settings.editor_format_on_save === opt.value}
                      className={`segmented-btn${
                        settings.editor_format_on_save === opt.value
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('editor_format_on_save', opt.value)}
                      disabled={disabled}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Prose wrap</div>
                  <div className="setting-row-desc">
                    How Prettier handles line wrapping in Markdown paragraphs.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Prose wrap">
                  {(['preserve', 'always', 'never'] as PrettierProseWrap[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={settings.prettier_prose_wrap === mode}
                      className={`segmented-btn${
                        settings.prettier_prose_wrap === mode ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => updateField('prettier_prose_wrap', mode)}
                      disabled={disabled || !settings.editor_format_on_save}
                    >
                      {mode[0].toUpperCase() + mode.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Print width</div>
                  <div className="setting-row-desc">
                    Target maximum line length for wrapped prose and tables.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Print width">
                  {PRINT_WIDTHS.map((width) => (
                    <button
                      key={width}
                      type="button"
                      role="radio"
                      aria-checked={settings.prettier_print_width === width}
                      className={`segmented-btn${
                        settings.prettier_print_width === width ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => updateField('prettier_print_width', width)}
                      disabled={disabled || !settings.editor_format_on_save}
                    >
                      {width}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Single quotes</div>
                  <div className="setting-row-desc">
                    Prefer single quotes in frontmatter and formatted strings.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Single quotes">
                  {[
                    { label: 'Double', value: false },
                    { label: 'Single', value: true },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={settings.prettier_single_quote === opt.value}
                      className={`segmented-btn${
                        settings.prettier_single_quote === opt.value
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('prettier_single_quote', opt.value)}
                      disabled={disabled || !settings.editor_format_on_save}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'privacy' && (
          <section className="settings-section">
            <h2 className="section-heading">Privacy</h2>
            <p className="section-desc">
              Control guest access to this site and PostgreSQL RLS visibility for draft content.
            </p>

            <div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Guest access to this site</div>
                  <div className="setting-row-desc">
                    Allow unauthenticated guests to browse and read published content on this
                    site (read-only). Drafts remain strictly authenticated-only.
                  </div>
                </div>
                <div
                  className="segmented"
                  role="radiogroup"
                  aria-label="Guest access to this site"
                >
                  {[
                    { label: 'Blocked', value: false },
                    { label: 'Allowed', value: true },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={settings.guest_cms_access === opt.value}
                      className={`segmented-btn${
                        settings.guest_cms_access === opt.value
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('guest_cms_access', opt.value)}
                      disabled={disabled}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Expose drafts to guest API</div>
                  <div className="setting-row-desc">
                    Control whether unauthenticated (<code>anon</code>) database queries can
                    read draft rows (<code>is_published = false</code>) via PostgreSQL RLS.
                  </div>
                </div>
                <div
                  className="segmented"
                  role="radiogroup"
                  aria-label="Expose drafts to guest API"
                >
                  {[
                    { label: 'Hidden', value: false },
                    { label: 'Visible', value: true },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={settings.public_drafts_enabled === opt.value}
                      className={`segmented-btn${
                        settings.public_drafts_enabled === opt.value
                          ? ' segmented-btn--active'
                          : ''
                      }`}
                      onClick={() => updateField('public_drafts_enabled', opt.value)}
                      disabled={disabled}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'blog' && (
          <section className="settings-section">
            <h2 className="section-heading">Blog</h2>
            <p className="section-desc">
              Optional display name and public content URL for quick links on published entries.
            </p>

            <div className="settings-fields">
              <div className="field">
                <label htmlFor="site-title-input" className="field-label">
                  Site title
                </label>
                <input
                  id="site-title-input"
                  type="text"
                  className="input"
                  placeholder="contunty"
                  value={settings.site_title}
                  onChange={(e) => updateField('site_title', e.target.value)}
                  disabled={disabled}
                />
              </div>

              <div className="field">
                <label htmlFor="site-intro-input" className="field-label">
                  Main intro
                </label>
                <textarea
                  id="site-intro-input"
                  className="textarea-input"
                  style={{ fontFamily: 'var(--font-sans)', minHeight: 88 }}
                  placeholder="Short introduction displayed on the main page (Markdown supported)"
                  value={settings.site_intro}
                  onChange={(e) => updateField('site_intro', e.target.value)}
                  disabled={disabled}
                />
                <span className="field-hint">
                  Shown above the content list on <code>/</code> for both admin and guest visitors.
                </span>
              </div>

              <div className="field">
                <label htmlFor="site-url-input" className="field-label">
                  Public content base URL
                </label>
                <input
                  id="site-url-input"
                  type="url"
                  className="input input--mono"
                  placeholder="https://yourblog.com/posts"
                  value={settings.site_url}
                  onChange={(e) => updateField('site_url', e.target.value)}
                  disabled={disabled}
                />
                {previewPostUrl ? (
                  <span className="field-hint">
                    Published content links to <code>{previewPostUrl}</code>
                  </span>
                ) : (
                  <span className="field-hint">
                    Optional. When set, published content shows a direct View link.
                  </span>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'project' && isAdmin && (
          <section className="settings-section">
            <h2 className="section-heading">Project</h2>
            <p className="section-desc">
              Rename this project, update its URL slug (<code>/{project.slug}</code>), or
              permanently delete it and all its posts and settings.
            </p>

            {projectError && (
              <div className="notice notice--error" role="alert" style={{ marginBottom: 16 }}>
                {projectError}
              </div>
            )}

            <div className="settings-fields">
              <div className="field">
                <label htmlFor="project-edit-name" className="field-label">
                  Project name
                </label>
                <input
                  id="project-edit-name"
                  type="text"
                  className="input"
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setProjectSaved(false);
                  }}
                  disabled={projectSaving}
                />
              </div>

              <div className="field">
                <label htmlFor="project-edit-slug" className="field-label">
                  URL slug
                </label>
                <input
                  id="project-edit-slug"
                  type="text"
                  className="input input--mono"
                  value={projectSlugDraft}
                  onChange={(e) => {
                    setProjectSlugDraft(e.target.value);
                    setProjectSaved(false);
                  }}
                  disabled={projectSaving}
                />
                <span className="field-hint">
                  Accessible at <code>/{normalizeProjectSlug(projectSlugDraft) || project.slug}</code>
                </span>
              </div>

              <div className="field">
                <label htmlFor="project-edit-desc" className="field-label">
                  Description
                </label>
                <input
                  id="project-edit-desc"
                  type="text"
                  className="input"
                  value={projectDesc}
                  onChange={(e) => {
                    setProjectDesc(e.target.value);
                    setProjectSaved(false);
                  }}
                  disabled={projectSaving}
                />
              </div>

              <div className="settings-actions" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void handleSaveProject()}
                  disabled={projectSaving}
                >
                  {projectSaving ? 'Saving…' : 'Update project'}
                </button>
                {projectSaved && <span className="muted-caption">Saved.</span>}
              </div>
            </div>

            <div className="setting-row" style={{ marginTop: 28 }}>
              <div className="setting-row-copy">
                <div className="setting-row-title">Delete project</div>
                <div className="setting-row-desc">
                  Permanently deletes this project, all its content, and its settings.
                </div>
              </div>
              <div className="member-row-actions">
                {confirmDeleteProject ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      disabled={deletingProject}
                      onClick={() => void handleDeleteProject()}
                    >
                      {deletingProject ? 'Deleting…' : 'Confirm delete'}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={deletingProject}
                      onClick={() => setConfirmDeleteProject(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    onClick={() => setConfirmDeleteProject(true)}
                  >
                    Delete project
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'members' && isAdmin && (
          <section className="settings-section">
            <div className="members-header">
              <div>
                <h2 className="section-heading">Members &amp; signup approvals</h2>
                <p className="section-desc" style={{ marginBottom: 0 }}>
                  New signups start as pending and cannot read drafts or edit content until an
                  admin approves them.
                </p>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void loadMembersList()}
                disabled={membersLoading}
              >
                <i className="ri-refresh-line icon icon--sm" aria-hidden="true" />
                <span>{membersLoading ? 'Refreshing…' : 'Refresh'}</span>
              </button>
            </div>

            {membersError && (
              <div className="notice notice--error" role="alert" style={{ marginTop: 16 }}>
                {membersError}
              </div>
            )}

            <div className="members-group">
              <h3 className="members-group-title">
                Pending requests ({pendingMembers.length})
              </h3>
              {pendingMembers.length === 0 ? (
                <div className="notice">No pending signup requests.</div>
              ) : (
                <div className="members-list">
                  {pendingMembers.map((member) => {
                    const busy = memberBusyId === member.user_id;
                    return (
                      <div key={member.user_id} className="member-row">
                        <div className="member-row-info">
                          <div className="member-row-email">{member.email}</div>
                          <div className="member-row-meta">
                            Requested {formatUpdatedAt(member.created_at)}
                          </div>
                        </div>
                        <div className="member-row-actions">
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdateMember(member.user_id, { status: 'approved' })
                            }
                          >
                            <i className="ri-check-line icon icon--sm" aria-hidden="true" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdateMember(member.user_id, { status: 'rejected' })
                            }
                          >
                            <i className="ri-close-line icon icon--sm" aria-hidden="true" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="members-group">
              <h3 className="members-group-title">
                Approved members ({approvedMembers.length})
              </h3>
              <div className="members-list">
                {approvedMembers.map((member) => {
                  const isSelf = member.user_id === user?.id;
                  const isLastAdmin = member.role === 'admin' && approvedAdminCount <= 1;
                  const busy = memberBusyId === member.user_id;
                  return (
                    <div key={member.user_id} className="member-row">
                      <div className="member-row-info">
                        <div className="member-row-email">
                          <span>{member.email}</span>
                          {isSelf && <span className="member-tag">you</span>}
                        </div>
                        <div className="member-row-meta">
                          Joined {formatUpdatedAt(member.created_at)}
                        </div>
                      </div>
                      <div className="member-row-actions">
                        <div
                          className="segmented"
                          role="radiogroup"
                          aria-label={`Role for ${member.email}`}
                        >
                          {(['member', 'admin'] as MemberRole[]).map((role) => (
                            <button
                              key={role}
                              type="button"
                              role="radio"
                              aria-checked={member.role === role}
                              className={`segmented-btn${
                                member.role === role ? ' segmented-btn--active' : ''
                              }`}
                              disabled={busy || (isLastAdmin && role !== 'admin')}
                              onClick={() => void handleUpdateMember(member.user_id, { role })}
                            >
                              {role === 'admin' ? 'Admin' : 'Member'}
                            </button>
                          ))}
                        </div>
                        {!isSelf && (
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={busy || isLastAdmin}
                            onClick={() =>
                              void handleUpdateMember(member.user_id, { status: 'rejected' })
                            }
                            title="Revoke access"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {rejectedMembers.length > 0 && (
              <div className="members-group">
                <h3 className="members-group-title">
                  Declined / revoked ({rejectedMembers.length})
                </h3>
                <div className="members-list">
                  {rejectedMembers.map((member) => {
                    const busy = memberBusyId === member.user_id;
                    return (
                      <div key={member.user_id} className="member-row">
                        <div className="member-row-info">
                          <div className="member-row-email">{member.email}</div>
                          <div className="member-row-meta">
                            Updated {formatUpdatedAt(member.updated_at)}
                          </div>
                        </div>
                        <div className="member-row-actions">
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdateMember(member.user_id, { status: 'approved' })
                            }
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            disabled={busy}
                            onClick={() => void handleDeleteMember(member.user_id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab !== 'members' && activeTab !== 'project' && isAdmin && (
          <div className="settings-actions" style={{ marginTop: 0 }}>
            <button type="submit" className="btn btn--primary" disabled={disabled}>
              {saving ? (
                <span className="loading-inline">
                  <span className="spinner spinner--sm" aria-hidden="true" />
                  <span>Saving…</span>
                </span>
              ) : (
                <>
                  <i className="ri-check-line icon" aria-hidden="true" />
                  <span>Save settings</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={handleReset}
              disabled={disabled}
            >
              <i className="ri-restart-line icon" aria-hidden="true" />
              <span>Reset defaults</span>
            </button>
            {saved && <span className="muted-caption">Saved.</span>}
          </div>
        )}
      </form>
    </AppShell>
    </>
  );
}

export default function SettingsPage() {
  const params = useParams();
  const rawProject = params?.project;
  const projectSlug = Array.isArray(rawProject) ? rawProject[0] : (rawProject ?? '');

  return (
    <RequireAuth>
      <SettingsContent projectSlug={projectSlug} />
    </RequireAuth>
  );
}
