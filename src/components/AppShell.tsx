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

const MOBILE_NAV_ITEMS = [
  { href: '/', label: 'Content', icon: 'ri-file-list-2-line', activeIcon: 'ri-file-list-2-fill' },
  { href: '/write', label: 'Write', icon: 'ri-edit-2-line', activeIcon: 'ri-edit-2-fill' },
  { href: '/images', label: 'Images', icon: 'ri-image-line', activeIcon: 'ri-image-fill' },
  {
    href: '/settings',
    label: 'Settings',
    icon: 'ri-settings-3-line',
    activeIcon: 'ri-settings-3-fill',
  },
  { href: '/guide', label: 'Guide', icon: 'ri-book-open-line', activeIcon: 'ri-book-open-fill' },
] as const;

export function AppShell({ siteTitle = 'contunty', children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isApproved, signOut } = useAuth();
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
    <div className={`shell${isApproved ? ' shell--has-tabbar' : ''}`}>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-text">{siteTitle}</span>
          </Link>

          <nav className="nav-group" aria-label="Primary">
            <Link
              href="/"
              className={`nav-link nav-link--desktop${pathname === '/' ? ' nav-link--active' : ''}`}
            >
              Content
            </Link>
            {isApproved ? (
              <>
                <Link
                  href="/write"
                  className={`nav-link nav-link--desktop${pathname === '/write' ? ' nav-link--active' : ''}`}
                >
                  Write
                </Link>
                <Link
                  href="/images"
                  className={`nav-link nav-link--desktop${pathname === '/images' ? ' nav-link--active' : ''}`}
                >
                  Images
                </Link>
                <Link
                  href="/settings"
                  className={`nav-link nav-link--desktop${pathname === '/settings' ? ' nav-link--active' : ''}`}
                >
                  Settings
                </Link>
                <Link
                  href="/guide"
                  className={`nav-link nav-link--desktop${pathname === '/guide' ? ' nav-link--active' : ''}`}
                >
                  Guide
                </Link>
                <button type="button" className="nav-button" onClick={handleSignOut}>
                  <i className="ri-logout-box-r-line icon nav-mobile-icon" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </>
            ) : (
              <Link href="/login" className="nav-link">
                Sign in
              </Link>
            )}
            <button
              type="button"
              className="nav-button nav-icon-btn"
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

      {isApproved && (
        <nav className="mobile-tabbar" aria-label="Mobile navigation">
          {MOBILE_NAV_ITEMS.map((item) => {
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
