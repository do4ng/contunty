import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'sendary/components';
import { usePathname, useRouter } from '$sendary-router';
import { useAuth } from '../lib/auth';
import { useDataStore, useOrgSettings } from '../lib/store';
import {
  applyThemePreference,
  getStoredThemePreference,
  resolveTheme,
} from '../lib/theme';
import type { Project } from '../types/database';

interface AppShellProps {
  siteTitle?: string;
  project?: Project | null;
  children: React.ReactNode;
}

function getUserInitial(email?: string | null): string {
  const trimmed = (email ?? '').trim();
  if (!trimmed) return 'U';
  return trimmed[0].toUpperCase();
}

export function AppShell({ siteTitle, project, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, member, isApproved, isAdmin, signOut } = useAuth();
  const { orgSettings } = useOrgSettings(isApproved);
  const storeState = useDataStore();
  const projects = storeState.projects;
  const orgName = orgSettings.org_name || 'contunty';

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);

  const projectMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setResolvedTheme(resolveTheme(getStoredThemePreference()));
  }, []);

  useEffect(() => {
    setProjectMenuOpen(false);
    setAvatarMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!projectMenuOpen && !avatarMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (
        projectMenuOpen &&
        projectMenuRef.current &&
        target &&
        !projectMenuRef.current.contains(target)
      ) {
        setProjectMenuOpen(false);
      }
      if (
        avatarMenuOpen &&
        avatarMenuRef.current &&
        target &&
        !avatarMenuRef.current.contains(target)
      ) {
        setAvatarMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProjectMenuOpen(false);
        setAvatarMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [projectMenuOpen, avatarMenuOpen]);

  function handleToggleTheme() {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    setResolvedTheme(applyThemePreference(next, true));
  }

  async function handleSignOut() {
    setAvatarMenuOpen(false);
    await signOut();
    void router.replace('/login');
  }

  const projectBase = project ? `/${encodeURIComponent(project.slug)}` : '';
  const projectLabel = siteTitle?.trim() || project?.name || 'Project';

  const mobileNavItems = project
    ? ([
        {
          href: projectBase,
          label: 'Content',
          icon: 'ri-file-list-2-line',
          activeIcon: 'ri-file-list-2-fill',
        },
        {
          href: `${projectBase}/write`,
          label: 'Write',
          icon: 'ri-edit-2-line',
          activeIcon: 'ri-edit-2-fill',
        },
        {
          href: `${projectBase}/images`,
          label: 'Images',
          icon: 'ri-image-line',
          activeIcon: 'ri-image-fill',
        },
        {
          href: `${projectBase}/settings`,
          label: 'Settings',
          icon: 'ri-settings-3-line',
          activeIcon: 'ri-settings-3-fill',
        },
        {
          href: '/guide',
          label: 'Guide',
          icon: 'ri-book-open-line',
          activeIcon: 'ri-book-open-fill',
        },
      ] as const)
    : [];

  return (
    <div className={`shell${isApproved && project ? ' shell--has-tabbar' : ''}`}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <Link href="/" className="brand" title="All projects">
              <span className="brand-mark" aria-hidden="true" />
              <span className="brand-text">{orgName}</span>
            </Link>

            {project && (
              <>
                <span className="brand-sep" aria-hidden="true">
                  /
                </span>
                <div className="project-switcher" ref={projectMenuRef}>
                  <button
                    type="button"
                    className="project-switcher-btn"
                    aria-haspopup="menu"
                    aria-expanded={projectMenuOpen}
                    onClick={() => setProjectMenuOpen((v) => !v)}
                  >
                    <span className="project-switcher-name">{projectLabel}</span>
                    <i
                      className="ri-expand-up-down-line icon icon--sm"
                      aria-hidden="true"
                    />
                  </button>

                  {projectMenuOpen && (
                    <div className="nav-menu nav-menu--left" role="menu">
                      <div className="nav-menu-label">Projects</div>
                      {projects.map((item) => {
                        const isCurrent = item.id === project.id;
                        return (
                          <Link
                            key={item.id}
                            href={`/${encodeURIComponent(item.slug)}`}
                            role="menuitem"
                            className={`nav-menu-item${
                              isCurrent ? ' nav-menu-item--active' : ''
                            }`}
                            onClick={() => setProjectMenuOpen(false)}
                          >
                            <span className="nav-menu-item-main">
                              <span className="nav-menu-item-title">
                                {item.site_title || item.name}
                              </span>
                              <span className="nav-menu-item-sub">/{item.slug}</span>
                            </span>
                            {isCurrent && (
                              <i
                                className="ri-check-line icon icon--sm"
                                aria-hidden="true"
                              />
                            )}
                          </Link>
                        );
                      })}
                      <div className="content-menu-divider" />
                      <Link
                        href="/"
                        role="menuitem"
                        className="nav-menu-item"
                        onClick={() => setProjectMenuOpen(false)}
                      >
                        <i
                          className="ri-folders-line icon icon--sm"
                          aria-hidden="true"
                        />
                        <span>All projects</span>
                      </Link>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <nav className="nav-group" aria-label="Primary">
            {project ? (
              <>
                <Link
                  href={projectBase}
                  className={`nav-link nav-link--desktop${
                    pathname === projectBase ? ' nav-link--active' : ''
                  }`}
                >
                  Content
                </Link>
                {isApproved && (
                  <>
                    <Link
                      href={`${projectBase}/write`}
                      className={`nav-link nav-link--desktop${
                        pathname === `${projectBase}/write` ? ' nav-link--active' : ''
                      }`}
                    >
                      Write
                    </Link>
                    <Link
                      href={`${projectBase}/images`}
                      className={`nav-link nav-link--desktop${
                        pathname === `${projectBase}/images` ? ' nav-link--active' : ''
                      }`}
                    >
                      Images
                    </Link>
                    <Link
                      href={`${projectBase}/settings`}
                      className={`nav-link nav-link--desktop${
                        pathname === `${projectBase}/settings` ? ' nav-link--active' : ''
                      }`}
                    >
                      Settings
                    </Link>
                    <Link
                      href="/guide"
                      className={`nav-link nav-link--desktop${
                        pathname === '/guide' ? ' nav-link--active' : ''
                      }`}
                    >
                      Guide
                    </Link>
                  </>
                )}
              </>
            ) : (
              <>
                <Link
                  href="/"
                  className={`nav-link nav-link--desktop${
                    pathname === '/' ? ' nav-link--active' : ''
                  }`}
                >
                  Projects
                </Link>
                {isAdmin && (
                  <Link
                    href="/members"
                    className={`nav-link nav-link--desktop${
                      pathname === '/members' ? ' nav-link--active' : ''
                    }`}
                  >
                    Members
                  </Link>
                )}
                {isApproved && (
                  <Link
                    href="/settings"
                    className={`nav-link nav-link--desktop${
                      pathname === '/settings' ? ' nav-link--active' : ''
                    }`}
                  >
                    Settings
                  </Link>
                )}
                {isApproved && (
                  <Link
                    href="/guide"
                    className={`nav-link nav-link--desktop${
                      pathname === '/guide' ? ' nav-link--active' : ''
                    }`}
                  >
                    Guide
                  </Link>
                )}
              </>
            )}

            <button
              type="button"
              className="nav-button nav-icon-btn"
              onClick={handleToggleTheme}
              title={
                resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              aria-label={
                resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
            >
              <i
                className={`${resolvedTheme === 'dark' ? 'ri-sun-line' : 'ri-moon-line'} icon`}
                aria-hidden="true"
              />
            </button>

            {user ? (
              <div className="nav-avatar-wrap" ref={avatarMenuRef}>
                <button
                  type="button"
                  className="nav-avatar nav-avatar--user"
                  aria-haspopup="menu"
                  aria-expanded={avatarMenuOpen}
                  aria-label="Account menu"
                  title={user.email ?? 'Account'}
                  onClick={() => setAvatarMenuOpen((v) => !v)}
                >
                  <span>{getUserInitial(user.email)}</span>
                </button>

                {avatarMenuOpen && (
                  <div className="nav-menu nav-menu--right" role="menu">
                    <div className="avatar-menu-header">
                      <div className="avatar-menu-email">{user.email}</div>
                      {member && (
                        <span className="member-tag">
                          {isAdmin ? 'Admin' : member.role}
                        </span>
                      )}
                    </div>
                    <div className="content-menu-divider" />
                    <Link
                      href="/"
                      role="menuitem"
                      className="nav-menu-item"
                      onClick={() => setAvatarMenuOpen(false)}
                    >
                      <i
                        className="ri-folders-line icon icon--sm"
                        aria-hidden="true"
                      />
                      <span>Projects</span>
                    </Link>
                    {isAdmin && (
                      <Link
                        href="/members"
                        role="menuitem"
                        className="nav-menu-item"
                        onClick={() => setAvatarMenuOpen(false)}
                      >
                        <i
                          className="ri-team-line icon icon--sm"
                          aria-hidden="true"
                        />
                        <span>Members</span>
                      </Link>
                    )}
                    {isApproved && (
                      <Link
                        href="/settings"
                        role="menuitem"
                        className="nav-menu-item"
                        onClick={() => setAvatarMenuOpen(false)}
                      >
                        <i
                          className="ri-settings-3-line icon icon--sm"
                          aria-hidden="true"
                        />
                        <span>Org settings</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="nav-menu-item nav-menu-item--danger"
                      onClick={() => void handleSignOut()}
                    >
                      <i
                        className="ri-logout-box-r-line icon icon--sm"
                        aria-hidden="true"
                      />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href="/login"
                className="nav-avatar nav-avatar--guest"
                title="Sign in"
                aria-label="Sign in"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  aria-hidden="true"
                  className="guest-avatar-svg"
                >
                  <circle cx="12" cy="8.5" r="3.5" fill="currentColor" />
                  <path
                    d="M5 19.5c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5"
                    fill="currentColor"
                  />
                </svg>
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="page-container">{children}</main>

      {isApproved && project && (
        <nav className="mobile-tabbar" aria-label="Mobile navigation">
          {mobileNavItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`mobile-tabbar-item${isActive ? ' mobile-tabbar-item--active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <i
                  className={`${isActive ? item.activeIcon : item.icon} mobile-tabbar-icon`}
                  aria-hidden="true"
                />
                <span className="mobile-tabbar-label">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
