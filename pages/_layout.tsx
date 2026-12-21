import { useEffect, type ReactNode } from 'react';
import { AuthProvider } from '../src/lib/auth';
import { applyThemePreference, getStoredThemePreference } from '../src/lib/theme';
import '../src/styles/global.css';

interface SendaryClientRouter {
  routes: Array<{ path: string; renderMode?: string }>;
  data: Map<string, unknown>;
  goto: (href: string) => Promise<unknown>;
  prefetch: (url: string) => Promise<void>;
  preload: (page: unknown) => void;
  preloadAllPages: () => void;
  findPage: (url: string) => { path: string; renderMode?: string } | undefined;
  __contuntyCachePatched?: boolean;
}

function normalizeClientKey(href: string): string {
  try {
    const parsed = new URL(href, window.location.origin);
    const cleaned = parsed.pathname.replace(/\/+$/, '');
    return cleaned || '/';
  } catch {
    return href;
  }
}

function enableAggressiveRouteCaching() {
  const router = (window as { _sendary_router?: SendaryClientRouter })._sendary_router;
  if (!router || router.__contuntyCachePatched) return;
  router.__contuntyCachePatched = true;

  // Treat /c/[id] as client-cached during SPA navigation so Sendary never blocks
  // on a redundant /_sendary/data network round-trip (direct loads still run full SSR).
  const contentRoute = router.routes.find((r) => r.path === '/c/[id]');
  if (contentRoute) {
    contentRoute.renderMode = 'ssg';
  }

  const originalGoto = router.goto.bind(router);
  router.goto = async (href: string) => {
    const key = normalizeClientKey(href);
    if (key.startsWith('/c/') && !router.data.has(key)) {
      router.data.set(key, { props: {} });
    }
    return originalGoto(href);
  };

  const originalPrefetch = router.prefetch.bind(router);
  router.prefetch = async (url: string) => {
    const key = normalizeClientKey(url);
    if (key.startsWith('/c/')) {
      const page = router.findPage(key);
      if (page) router.preload(page);
      if (!router.data.has(key)) {
        router.data.set(key, { props: {} });
      }
      return;
    }
    return originalPrefetch(url);
  };

  // Warm all route JS chunks in idle time so tab/page moves never wait on bundle downloads
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(() => router.preloadAllPages(), { timeout: 1500 });
  } else {
    window.setTimeout(() => router.preloadAllPages(), 800);
  }
}

export default function Layout({ children }: { children: ReactNode }) {
  useEffect(() => {
    const pref = getStoredThemePreference();
    applyThemePreference(pref, false);
    enableAggressiveRouteCaching();

    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const current = getStoredThemePreference();
      if (current === 'system') {
        applyThemePreference('system', false);
      }
    };
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, []);

  return <AuthProvider>{children}</AuthProvider>;
}
