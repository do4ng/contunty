import React, { useEffect, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useRouter } from '$sendary-router';
import { AppShell } from '../src/components/AppShell';
import { RequireAuth, useAuth } from '../src/lib/auth';
import { normalizeProjectSlug, validateProjectSlug } from '../src/lib/api';
import { useOrgSettings, useProjects } from '../src/lib/store';
import { formatUpdatedAt } from '../src/lib/template';

const URL_SPLIT_REGEX = /(https?:\/\/[^\s]+)/g;
const TRAILING_PUNCT_REGEX = /[.,!?;:)\]]+$/;

function renderTextWithLinks(text: string): React.ReactNode {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, index) => {
    if (!part) return null;
    if (part.startsWith('https://') || part.startsWith('http://')) {
      const trailingMatch = part.match(TRAILING_PUNCT_REGEX);
      const trailing = trailingMatch ? trailingMatch[0] : '';
      const url = trailing ? part.slice(0, -trailing.length) : part;
      return (
        <React.Fragment key={index}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-link"
          >
            {url}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function ProjectsGridSkeleton() {
  return (
    <div className="projects-grid" aria-busy="true" aria-label="Loading projects">
      {[0, 1, 2].map((i) => (
        <div key={i} className="project-card">
          <div className="project-card-link">
            <div>
              <div className="ghost-block" style={{ width: '55%', height: 18 }} />
              <div className="ghost-block" style={{ width: '32%', height: 12, marginTop: 8 }} />
              <div className="ghost-block" style={{ width: '85%', height: 13, marginTop: 14 }} />
            </div>
            <div className="project-card-footer">
              <span className="ghost-block" style={{ width: 90, height: 11 }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ProjectsHubSkeleton() {
  return (
    <AppShell>
      <div className="page-header">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="page-subtitle">
            <span className="ghost-block ghost-subtitle" aria-label="Loading projects" />
          </p>
        </div>
      </div>
      <ProjectsGridSkeleton />
    </AppShell>
  );
}

function ProjectsHubContent() {
  const router = useRouter();
  const { isApproved, isAdmin, loading: authLoading } = useAuth();
  const { orgSettings, ready: orgReady } = useOrgSettings(isApproved);
  const { projects, resolved: projectsResolved, loading, refreshing, error, refresh, create } =
    useProjects(isApproved);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [copiedProjectId, setCopiedProjectId] = useState<string | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuProjectId) return;

    function handlePointerDown(event: MouseEvent) {
      if (!openMenuRef.current?.contains(event.target as Node | null)) {
        setOpenMenuProjectId(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpenMenuProjectId(null);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuProjectId]);

  async function handleCopyProjectId(projectId: string) {
    try {
      await navigator.clipboard.writeText(projectId);
      setCopiedProjectId(projectId);
      window.setTimeout(() => {
        setCopiedProjectId((curr) => (curr === projectId ? null : curr));
      }, 1500);
    } catch {
      // Ignore clipboard error
    }
  }

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      setSlug(normalizeProjectSlug(value));
    }
  }

  function handleSlugChange(value: string) {
    setSlugTouched(true);
    setSlug(value);
  }

  function resetForm() {
    setName('');
    setSlug('');
    setSlugTouched(false);
    setDescription('');
    setFormError(null);
    setCreating(false);
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Project name is required.');
      return;
    }

    const normalizedSlug = normalizeProjectSlug(slug || trimmedName);
    const slugErr = validateProjectSlug(normalizedSlug);
    if (slugErr) {
      setFormError(slugErr);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const created = await create({
        name: trimmedName,
        slug: normalizedSlug,
        description: description.trim(),
      });
      resetForm();
      void router.push(`/${encodeURIComponent(created.slug)}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  }

  const subtitleLoading = authLoading || (!orgReady && !error) || (!projectsResolved && !error);
  const gridLoading = authLoading || (!projectsResolved && !error);

  return (
    <>
      <Head>
        <title>{`Projects - ${orgSettings.org_name}`}</title>
      </Head>
      <AppShell>
        <div className="page-header">
          <div>
            <h1 className="page-title">Projects</h1>
            <p className="page-subtitle">
              {subtitleLoading ? (
                <span className="ghost-block ghost-subtitle" aria-label="Loading projects" />
              ) : orgSettings.org_description ? (
                <>
                  {renderTextWithLinks(orgSettings.org_description)}
                  {` · ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`}
                </>
              ) : (
                `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`
              )}
            </p>
          </div>
          <div className="post-row-actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => void refresh()}
              disabled={refreshing || loading}
              title="Refresh projects"
            >
              <i className="ri-refresh-line icon" aria-hidden="true" />
              <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setCreating((v) => !v)}
              >
                <i
                  className={`${creating ? 'ri-close-line' : 'ri-add-line'} icon`}
                  aria-hidden="true"
                />
                <span>{creating ? 'Cancel' : 'New project'}</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="notice notice--error" role="alert" style={{ marginBottom: 20 }}>
            {error}
          </div>
        )}

        {creating && isAdmin && (
          <form className="project-create-card" onSubmit={handleCreate}>
            <h2 className="section-heading">Create project</h2>
            <p className="section-desc" style={{ marginBottom: 16 }}>
              Each project has its own content, directories, images, and settings at{' '}
              <code>/{normalizeProjectSlug(slug || name) || 'slug'}</code>.
            </p>

            {formError && (
              <div className="notice notice--error" role="alert" style={{ marginBottom: 14 }}>
                {formError}
              </div>
            )}

            <div className="settings-fields">
              <div className="project-create-grid">
                <div className="field">
                  <label htmlFor="project-name-input" className="field-label">
                    Project name
                  </label>
                  <input
                    id="project-name-input"
                    type="text"
                    className="input"
                    placeholder="My Blog"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    disabled={submitting}
                    autoFocus
                  />
                </div>

                <div className="field">
                  <label htmlFor="project-slug-input" className="field-label">
                    URL slug
                  </label>
                  <input
                    id="project-slug-input"
                    type="text"
                    className="input input--mono"
                    placeholder="my-blog"
                    value={slug}
                    onChange={(e) => handleSlugChange(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="project-desc-input" className="field-label">
                  Description (optional)
                </label>
                <input
                  id="project-desc-input"
                  type="text"
                  className="input"
                  placeholder="Short description for this project"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="settings-actions" style={{ marginTop: 4 }}>
                <button type="submit" className="btn btn--primary" disabled={submitting}>
                  {submitting ? 'Creating…' : 'Create project'}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={resetForm}
                  disabled={submitting}
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}

        {gridLoading ? (
          <ProjectsGridSkeleton />
        ) : projects.length === 0 ? (
          <div className="empty-state">
            <p>No projects available yet.</p>
            {isAdmin && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setCreating(true)}
              >
                <i className="ri-add-line icon" aria-hidden="true" />
                <span>Create your first project</span>
              </button>
            )}
          </div>
        ) : (
          <div className="projects-grid">
            {projects.map((project) => {
              const menuOpen = openMenuProjectId === project.id;
              const isCopied = copiedProjectId === project.id;
              const encodedSlug = encodeURIComponent(project.slug);
              return (
                <div
                  key={project.id}
                  className={`project-card${menuOpen ? ' project-card--menu-open' : ''}`}
                >
                  <Link href={`/${encodedSlug}`} className="project-card-link">
                    <div>
                      <div className="project-card-head">
                        <h2 className="project-card-title">
                          {project.site_title || project.name}
                        </h2>
                      </div>
                      <div className="project-card-slug">/{project.slug}</div>
                      {(project.site_intro || project.description) && (
                        <p className="project-card-desc">
                          {project.site_intro || project.description}
                        </p>
                      )}
                    </div>
                    <div className="project-card-footer">
                      <span>Updated {formatUpdatedAt(project.updated_at)}</span>
                    </div>
                  </Link>

                  <div
                    className="project-card-menu"
                    ref={menuOpen ? openMenuRef : undefined}
                  >
                    <button
                      type="button"
                      className="project-card-menu-btn"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-label={`Project options for ${project.site_title || project.name}`}
                      onClick={() =>
                        setOpenMenuProjectId((curr) => (curr === project.id ? null : project.id))
                      }
                    >
                      <i className="ri-more-2-fill icon icon--sm" aria-hidden="true" />
                    </button>

                    {menuOpen && (
                      <div className="nav-menu nav-menu--right" role="menu">
                        {isApproved && (
                          <Link
                            href={`/${encodedSlug}/settings`}
                            className="nav-menu-item"
                            role="menuitem"
                            onClick={() => setOpenMenuProjectId(null)}
                          >
                            <i className="ri-settings-3-line icon icon--sm" aria-hidden="true" />
                            <span>Settings</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          className="nav-menu-item"
                          role="menuitem"
                          onClick={() => void handleCopyProjectId(project.id)}
                        >
                          <i
                            className={`${isCopied ? 'ri-check-line' : 'ri-file-copy-line'} icon icon--sm`}
                            aria-hidden="true"
                          />
                          <span>{isCopied ? 'Copied project ID' : 'Copy project ID'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AppShell>
    </>
  );
}

export default function ProjectsPage() {
  return (
    <RequireAuth allowGuest fallback={<ProjectsHubSkeleton />}>
      <ProjectsHubContent />
    </RequireAuth>
  );
}
