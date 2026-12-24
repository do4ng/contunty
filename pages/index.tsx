import React, { useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useRouter } from '$sendary-router';
import { AppShell } from '../src/components/AppShell';
import { RequireAuth, useAuth } from '../src/lib/auth';
import { normalizeProjectSlug, validateProjectSlug } from '../src/lib/api';
import { useOrgSettings, useProjects } from '../src/lib/store';
import { formatUpdatedAt } from '../src/lib/template';

function ProjectsHubContent() {
  const router = useRouter();
  const { isApproved, isAdmin } = useAuth();
  const { orgSettings } = useOrgSettings(isApproved);
  const { projects, loaded, loading, refreshing, error, refresh, create } =
    useProjects(isApproved);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  const showSkeleton = !loaded && loading;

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
              {showSkeleton
                ? 'Loading projects…'
                : orgSettings.org_description
                  ? `${orgSettings.org_description} · ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`
                  : `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`}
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

        {showSkeleton ? (
          <div className="projects-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="project-card">
                <div>
                  <div className="ghost-block" style={{ width: '55%', height: 18 }} />
                  <div className="ghost-block" style={{ width: '32%', height: 12, marginTop: 8 }} />
                  <div className="ghost-block" style={{ width: '85%', height: 13, marginTop: 14 }} />
                </div>
                <div className="project-card-footer">
                  <span className="ghost-block" style={{ width: 90, height: 11 }} />
                </div>
              </div>
            ))}
          </div>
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
            {projects.map((project) => (
              <Link
                key={project.id}
                href={`/${encodeURIComponent(project.slug)}`}
                className="project-card"
              >
                <div>
                  <div className="project-card-head">
                    <h2 className="project-card-title">
                      {project.site_title || project.name}
                    </h2>
                    <i
                      className="ri-arrow-right-up-line icon icon--sm"
                      aria-hidden="true"
                      style={{ color: 'var(--ink-muted)' }}
                    />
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
            ))}
          </div>
        )}
      </AppShell>
    </>
  );
}

export default function ProjectsPage() {
  return (
    <RequireAuth allowGuest>
      <ProjectsHubContent />
    </RequireAuth>
  );
}
