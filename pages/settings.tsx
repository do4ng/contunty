import React, { useEffect, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { AppShell } from '../src/components/AppShell';
import { RequireAuth, useAuth } from '../src/lib/auth';
import { DEFAULT_ORG_SETTINGS } from '../src/lib/api';
import { useOrgSettings } from '../src/lib/store';
import { applyThemePreference } from '../src/lib/theme';
import type { OrgSettings, ThemePreference } from '../src/types/database';

function OrgSettingsContent() {
  const { isApproved, isAdmin } = useAuth();
  const { orgSettings: stored, loaded, loading, save } = useOrgSettings(isApproved);
  const [draft, setDraft] = useState<OrgSettings>(stored);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (loaded && !dirtyRef.current) {
      setDraft(stored);
    }
  }, [loaded, stored]);

  function updateField<K extends keyof OrgSettings>(key: K, value: OrgSettings[K]) {
    dirtyRef.current = true;
    setSaved(false);
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function handleReset() {
    dirtyRef.current = true;
    setSaved(false);
    setDraft(DEFAULT_ORG_SETTINGS);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const persisted = await save(draft);
      dirtyRef.current = false;
      setDraft(persisted);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save organization settings.');
    } finally {
      setSaving(false);
    }
  }

  const disabled = loading || saving || !isAdmin;

  return (
    <>
      <Head>
        <title>{`Organization Settings - ${stored.org_name}`}</title>
      </Head>
      <AppShell>
        <div className="page-header">
          <div>
            <h1 className="page-title">Organization Settings</h1>
            <p className="page-subtitle">
              Workspace-wide identity and defaults shared across all projects.
            </p>
          </div>
          {isAdmin && (
            <Link href="/members" className="btn btn--sm">
              <i className="ri-team-line icon icon--sm" aria-hidden="true" />
              <span>Manage members</span>
            </Link>
          )}
        </div>

        {!isAdmin && (
          <div className="notice" style={{ marginBottom: 24 }}>
            Organization settings are managed by admins. You have read-only access here.
          </div>
        )}

        {error && (
          <div className="notice notice--error" role="alert" style={{ marginBottom: 24 }}>
            {error}
          </div>
        )}

        <form className="settings-stack" onSubmit={handleSubmit}>
          <section className="settings-section">
            <h2 className="section-heading">General</h2>
            <p className="section-desc">
              Displayed in the top navigation bar and on the Projects hub.
            </p>

            <div className="settings-fields">
              <div className="field">
                <label htmlFor="org-name-input" className="field-label">
                  Organization name
                </label>
                <input
                  id="org-name-input"
                  type="text"
                  className="input"
                  placeholder="contunty"
                  value={draft.org_name}
                  onChange={(e) => updateField('org_name', e.target.value)}
                  disabled={disabled}
                />
              </div>

              <div className="field">
                <label htmlFor="org-desc-input" className="field-label">
                  Organization description
                </label>
                <textarea
                  id="org-desc-input"
                  className="textarea-input"
                  style={{ fontFamily: 'var(--font-sans)', minHeight: 84 }}
                  placeholder="Optional subtitle displayed on the Projects hub"
                  value={draft.org_description}
                  onChange={(e) => updateField('org_description', e.target.value)}
                  disabled={disabled}
                />
              </div>
            </div>
          </section>

          <section className="settings-section">
            <h2 className="section-heading">Appearance</h2>
            <p className="section-desc">
              Default interface theme for organization-level pages.
            </p>

            <div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <div className="setting-row-title">Default theme</div>
                  <div className="setting-row-desc">
                    Monochrome light or dark interface, or follow your device setting.
                  </div>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Default theme">
                  {(['system', 'light', 'dark'] as ThemePreference[]).map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      role="radio"
                      aria-checked={draft.default_theme === theme}
                      className={`segmented-btn${
                        draft.default_theme === theme ? ' segmented-btn--active' : ''
                      }`}
                      onClick={() => {
                        updateField('default_theme', theme);
                        applyThemePreference(theme, true);
                      }}
                      disabled={disabled}
                    >
                      {theme[0].toUpperCase() + theme.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {isAdmin && (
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

export default function OrgSettingsPage() {
  return (
    <RequireAuth>
      <OrgSettingsContent />
    </RequireAuth>
  );
}
