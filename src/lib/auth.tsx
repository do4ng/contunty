import React, { useEffect, useSyncExternalStore } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useRouter } from '$sendary-router';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { clearDataStore } from './store';

interface AuthState {
  session: Session | null;
  user: User | null;
  guestAccess: boolean;
  loading: boolean;
  configured: boolean;
}

interface AuthStore {
  getState: () => AuthState;
  subscribe: (listener: () => void) => () => void;
  ensureInitialized: () => void;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

declare global {
  var __CONTUNTY_AUTH_STORE__: AuthStore | undefined;
}

const SERVER_SNAPSHOT: AuthState = {
  session: null,
  user: null,
  guestAccess: false,
  loading: true,
  configured: isSupabaseConfigured(),
};

function createAuthStore(): AuthStore {
  const configured = isSupabaseConfigured();
  let state: AuthState = {
    session: null,
    user: null,
    guestAccess: false,
    loading: true,
    configured,
  };
  let initialized = false;
  const listeners = new Set<() => void>();

  function emit(patch: Partial<AuthState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener();
    }
  }

  async function checkGuestAccess(): Promise<boolean> {
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.rpc('is_guest_cms_enabled');
      if (error) return false;
      return data === true;
    } catch {
      return false;
    }
  }

  function ensureInitialized() {
    if (typeof window === 'undefined' || initialized) return;
    initialized = true;

    if (!configured) {
      emit({ loading: false });
      return;
    }

    const supabase = getSupabaseClient();

    supabase.auth.onAuthStateChange((_event, nextSession) => {
      emit({
        session: nextSession,
        user: nextSession?.user ?? null,
      });
    });

    void (async () => {
      try {
        const {
          data: { session: existingSession },
        } = await supabase.auth.getSession();

        if (existingSession) {
          emit({
            session: existingSession,
            user: existingSession.user,
            guestAccess: false,
            loading: false,
          });
          return;
        }

        const guestAllowed = await checkGuestAccess();
        emit({
          session: null,
          user: null,
          guestAccess: guestAllowed,
          loading: false,
        });
      } catch {
        emit({ loading: false });
      }
    })();
  }

  async function signIn(email: string, password: string): Promise<{ error: string | null }> {
    if (!configured) {
      return {
        error:
          'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
      };
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: error.message };
    }

    emit({
      session: data.session,
      user: data.session?.user ?? null,
      guestAccess: false,
    });
    return { error: null };
  }

  async function signOut(): Promise<void> {
    if (!configured) return;
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    clearDataStore();
    const guestAllowed = await checkGuestAccess();
    emit({ session: null, user: null, guestAccess: guestAllowed });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ensureInitialized,
    signIn,
    signOut,
  };
}

function getAuthStore(): AuthStore {
  if (typeof window === 'undefined') {
    return {
      getState: () => SERVER_SNAPSHOT,
      subscribe: () => () => {},
      ensureInitialized: () => {},
      signIn: async () => ({ error: 'Auth is only available in the browser.' }),
      signOut: async () => {},
    };
  }

  if (!globalThis.__CONTUNTY_AUTH_STORE__) {
    globalThis.__CONTUNTY_AUTH_STORE__ = createAuthStore();
  }

  return globalThis.__CONTUNTY_AUTH_STORE__;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    getAuthStore().ensureInitialized();
  }, []);

  return <>{children}</>;
}

export function useAuth() {
  const store = getAuthStore();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getState,
    () => SERVER_SNAPSHOT,
  );

  useEffect(() => {
    store.ensureInitialized();
  }, [store]);

  return {
    ...snapshot,
    isGuest: !snapshot.session && snapshot.guestAccess,
    signIn: store.signIn,
    signOut: store.signOut,
  };
}

export function RequireAuth({
  allowGuest = false,
  children,
}: {
  allowGuest?: boolean;
  children: React.ReactNode;
}) {
  const { session, guestAccess, loading, configured } = useAuth();
  const router = useRouter();
  const allowed = Boolean(session) || (allowGuest && guestAccess);

  useEffect(() => {
    if (loading) return;
    if (!configured || !allowed) {
      void router.replace('/login');
    }
  }, [loading, configured, allowed, router]);

  if (loading || !allowed) {
    return (
      <div className="auth-gate" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        <span className="muted-caption">Verifying session…</span>
      </div>
    );
  }

  return <>{children}</>;
}
