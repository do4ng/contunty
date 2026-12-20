import React, { useEffect, useState } from 'react';
import { Link } from 'sendary/components';
import { usePathname, useRouter } from '$sendary-router';
import { useAuth } from '../lib/auth';
import {
  applyThemePreference,
  getStoredThemePreference,
  resolveTheme,
} from '../lib/theme';

interface AppShellProps {
  siteTitle?: string;
  children: React.ReactNode;
}

export function AppShell({ siteTitle = 'contunty', children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, signOut } = useAuth();
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    setResolvedTheme(resolveTheme(getStoredThemePreference()));
  }, []);

  function handleToggleTheme() {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    setResolvedTheme(applyThemePreference(next, true));
  }

  async function handleSignOut() {
    await signOut();
    void router.replace('/login');
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>{siteTitle}</span>
          </Link>

          <nav className="nav-group" aria-label="Primary">
            <Link
              href="/"
              className={`nav-link${pathname === '/' ? ' nav-link--active' : ''}`}
            >
              Posts
            </Link>
            {session ? (
              <>
                <Link
                  href="/write"
                  className={`nav-link${pathname === '/write' ? ' nav-link--active' : ''}`}
                >
                  Write
                </Link>
                <Link
                  href="/images"
                  className={`nav-link${pathname === '/images' ? ' nav-link--active' : ''}`}
                >
                  Images
                </Link>
                <Link
                  href="/settings"
                  className={`nav-link${pathname === '/settings' ? ' nav-link--active' : ''}`}
                >
                  Settings
                </Link>
                <Link
                  href="/guide"
                  className={`nav-link${pathname === '/guide' ? ' nav-link--active' : ''}`}
                >
                  Guide
                </Link>
                <button type="button" className="nav-button" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <Link href="/login" className="nav-link">
                Sign in
              </Link>
            )}
            <button
              type="button"
              className="nav-button"
              onClick={handleToggleTheme}
              title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={
                resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
            >
              <i
                className={`${resolvedTheme === 'dark' ? 'ri-sun-line' : 'ri-moon-line'} icon`}
                aria-hidden="true"
              />
            </button>
          </nav>
        </div>
      </header>

      <main className="page-container">{children}</main>
    </div>
  );
}
