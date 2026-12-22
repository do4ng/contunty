import { useEffect, type ReactNode } from 'react';
import { AuthProvider } from '../src/lib/auth';
import { applyThemePreference, getStoredThemePreference } from '../src/lib/theme';
import '../src/styles/global.css';

export default function Layout({ children }: { children: ReactNode }) {
  useEffect(() => {
    const pref = getStoredThemePreference();
    applyThemePreference(pref, false);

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
