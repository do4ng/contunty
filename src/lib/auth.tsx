import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useRouter } from '$sendary-router';
import { getMyMember } from './api';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { clearDataStore, getDataStore } from './store';
import type { Member, MemberStatus } from '../types/database';

interface AuthState {
  session: Session | null;
  user: User | null;
  member: Member | null;
  memberLoading: boolean;
  guestAccess: boolean;
  projectGuestAccess: Record<string, boolean>;
  loading: boolean;
  configured: boolean;
}

export interface SignUpResult {
  error: string | null;
  needsEmailConfirm?: boolean;
  status?: MemberStatus;
}

interface AuthStore {
  getState: () => AuthState;
  subscribe: (listener: () => void) => () => void;
  ensureInitialized: () => void;
  checkProjectGuestAccess: (projectSlug: string) => Promise<boolean>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<SignUpResult>;
  refreshMember: () => Promise<Member | null>;
  signOut: () => Promise<void>;
}

declare global {
  var __CONTUNTY_AUTH_STORE__: AuthStore | undefined;
}

const SERVER_SNAPSHOT: AuthState = {
  session: null,
  user: null,
  member: null,
  memberLoading: false,
  guestAccess: false,
  projectGuestAccess: {},
  loading: true,
  configured: isSupabaseConfigured(),
};

export const ACCESS_TOKEN_COOKIE = 'contunty_access_token';
const GUEST_ACCESS_CACHE_KEY = 'contunty_guest_access';

export interface ServerAuthState {
  isAuthenticated: boolean;
  guestAccess: boolean;
}

function syncAccessTokenCookie(token: string | null, expiresAt?: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  if (!token) {
    document.cookie = `${ACCESS_TOKEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    return;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const rawMaxAge =
    typeof expiresAt === 'number' && expiresAt > nowSec ? expiresAt - nowSec : 3600;
  const maxAge = Math.max(0, Math.min(3600, rawMaxAge));
  document.cookie = `${ACCESS_TOKEN_COOKIE}=${encodeURIComponent(
    token,
  )}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function readCachedGuestAccess(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(GUEST_ACCESS_CACHE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeCachedGuestAccess(allowed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (allowed) {
      window.localStorage.setItem(GUEST_ACCESS_CACHE_KEY, 'true');
    } else {
      window.localStorage.removeItem(GUEST_ACCESS_CACHE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

function createAuthStore(): AuthStore {
  const configured = isSupabaseConfigured();
  const cachedGuestAccess = configured && readCachedGuestAccess();
  let state: AuthState = {
    session: null,
    user: null,
    member: null,
    memberLoading: false,
    guestAccess: cachedGuestAccess,
    projectGuestAccess: {},
    loading: true,
    configured,
  };
  let initialized = false;
  const listeners = new Set<() => void>();
  const projectGuestInFlight = new Map<string, Promise<boolean>>();

  function emit(patch: Partial<AuthState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener();
    }
  }

  async function fetchMemberSafe(userId: string): Promise<Member | null> {
    try {
      return await getMyMember(userId);
    } catch {
      return null;
    }
  }

  async function checkGuestAccess(projectSlug?: string): Promise<boolean> {
    if (projectSlug) {
      if (projectSlug in state.projectGuestAccess) {
        return state.projectGuestAccess[projectSlug];
      }
      const existing = projectGuestInFlight.get(projectSlug);
      if (existing) return existing;
    }

    const run = (async () => {
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.rpc('is_guest_cms_enabled', {
          target_project_slug: projectSlug ?? null,
        });
        if (error) return false;
        const allowed = data === true;
        if (!projectSlug) {
          writeCachedGuestAccess(allowed);
        } else {
          emit({
            projectGuestAccess: {
              ...state.projectGuestAccess,
              [projectSlug]: allowed,
            },
          });
        }
        return allowed;
      } catch {
        return false;
      } finally {
        if (projectSlug) {
          projectGuestInFlight.delete(projectSlug);
        }
      }
    })();

    if (projectSlug) {
      projectGuestInFlight.set(projectSlug, run);
    }
    return run;
  }

  function ensureInitialized() {
    if (typeof window === 'undefined' || initialized) return;
    initialized = true;

    if (!configured) {
      emit({ loading: false });
      return;
    }

    const supabase = getSupabaseClient();

    supabase.auth.onAuthStateChange((event, nextSession) => {
      const wasApproved = state.member?.status === 'approved';
      syncAccessTokenCookie(nextSession?.access_token ?? null, nextSession?.expires_at);
      if (event === 'SIGNED_OUT' || !nextSession) {
        clearDataStore();
        emit({
          session: null,
          user: null,
          member: null,
          memberLoading: false,
        });
        return;
      }

      const sameUserLoaded = state.member?.user_id === nextSession.user.id;
      emit({
        session: nextSession,
        user: nextSession.user,
        memberLoading: !sameUserLoaded,
      });

      void fetchMemberSafe(nextSession.user.id).then((member) => {
        if (state.session?.user.id !== nextSession.user.id) return;
        const approved = member?.status === 'approved';
        if (approved && !wasApproved) {
          void getDataStore()
            .loadProjects(true, true)
            .catch(() => {});
        }
        emit({
          member,
          memberLoading: false,
          ...(approved ? { guestAccess: false } : {}),
        });
      });
    });

    if (cachedGuestAccess) {
      void getDataStore()
        .loadProjects(false)
        .catch(() => {});
    }

    void (async () => {
      try {
        const guestPromise = checkGuestAccess();
        const sessionRes = await supabase.auth.getSession();

        const existingSession = sessionRes.data.session;
        syncAccessTokenCookie(
          existingSession?.access_token ?? null,
          existingSession?.expires_at,
        );

        if (existingSession) {
          void getDataStore()
            .loadProjects(true, cachedGuestAccess)
            .catch(() => {});

          const member = await fetchMemberSafe(existingSession.user.id);
          const approved = member?.status === 'approved';

          if (approved) {
            emit({
              session: existingSession,
              user: existingSession.user,
              member,
              memberLoading: false,
              guestAccess: false,
              loading: false,
            });
            return;
          }

          const guestAllowed = await guestPromise;
          if (guestAllowed) {
            void getDataStore()
              .loadProjects(false, true)
              .catch(() => {});
          } else {
            clearDataStore();
          }

          emit({
            session: existingSession,
            user: existingSession.user,
            member,
            memberLoading: false,
            guestAccess: guestAllowed,
            loading: false,
          });
          return;
        }

        const guestAllowed = await guestPromise;
        if (guestAllowed) {
          void getDataStore()
            .loadProjects(false)
            .catch(() => {});
        } else if (cachedGuestAccess) {
          clearDataStore();
        }

        emit({
          session: null,
          user: null,
          member: null,
          memberLoading: false,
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

    syncAccessTokenCookie(data.session?.access_token ?? null, data.session?.expires_at);
    const member = data.session?.user ? await fetchMemberSafe(data.session.user.id) : null;
    const approved = member?.status === 'approved';

    emit({
      session: data.session,
      user: data.session?.user ?? null,
      member,
      memberLoading: false,
      ...(approved ? { guestAccess: false } : {}),
    });

    if (approved) {
      void getDataStore()
        .loadProjects(true, true)
        .catch(() => {});
    }
    return { error: null };
  }

  async function signUp(email: string, password: string): Promise<SignUpResult> {
    if (!configured) {
      return {
        error:
          'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
      };
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: error.message };
    }

    if (data.session?.user) {
      syncAccessTokenCookie(data.session.access_token, data.session.expires_at);
      const member = await fetchMemberSafe(data.session.user.id);
      const approved = member?.status === 'approved';

      emit({
        session: data.session,
        user: data.session.user,
        member,
        memberLoading: false,
        ...(approved ? { guestAccess: false } : {}),
      });

      if (approved) {
        void getDataStore()
          .loadProjects(true, true)
          .catch(() => {});
      }

      return {
        error: null,
        needsEmailConfirm: false,
        status: member?.status ?? 'pending',
      };
    }

    return {
      error: null,
      needsEmailConfirm: true,
      status: 'pending',
    };
  }

  async function refreshMember(): Promise<Member | null> {
    if (!configured || !state.session?.user) return null;
    const member = await fetchMemberSafe(state.session.user.id);
    const approved = member?.status === 'approved';

    emit({
      member,
      memberLoading: false,
      ...(approved ? { guestAccess: false } : {}),
    });

    if (approved) {
      void getDataStore()
        .loadProjects(true, true)
        .catch(() => {});
    }

    return member;
  }

  async function signOut(): Promise<void> {
    if (!configured) return;
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    syncAccessTokenCookie(null);
    clearDataStore();
    const guestAllowed = await checkGuestAccess();
    emit({
      session: null,
      user: null,
      member: null,
      memberLoading: false,
      guestAccess: guestAllowed,
      projectGuestAccess: {},
    });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ensureInitialized,
    checkProjectGuestAccess: (projectSlug: string) => checkGuestAccess(projectSlug),
    signIn,
    signUp,
    refreshMember,
    signOut,
  };
}

function getAuthStore(): AuthStore {
  if (typeof window === 'undefined') {
    return {
      getState: () => SERVER_SNAPSHOT,
      subscribe: () => () => {},
      ensureInitialized: () => {},
      checkProjectGuestAccess: async () => false,
      signIn: async () => ({ error: 'Auth is only available in the browser.' }),
      signUp: async () => ({ error: 'Auth is only available in the browser.' }),
      refreshMember: async () => null,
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

  const isApproved = Boolean(snapshot.session && snapshot.member?.status === 'approved');
  const isAdmin = Boolean(isApproved && snapshot.member?.role === 'admin');
  const isPending = Boolean(
    snapshot.session &&
      !snapshot.memberLoading &&
      (!snapshot.member || snapshot.member.status === 'pending'),
  );
  const isRejected = Boolean(
    snapshot.session && !snapshot.memberLoading && snapshot.member?.status === 'rejected',
  );

  return {
    ...snapshot,
    isApproved,
    isAdmin,
    isPending,
    isRejected,
    isGuest: !isApproved && snapshot.guestAccess,
    checkProjectGuestAccess: store.checkProjectGuestAccess,
    signIn: store.signIn,
    signUp: store.signUp,
    refreshMember: store.refreshMember,
    signOut: store.signOut,
  };
}

export function RequireAuth({
  allowGuest = false,
  projectSlug,
  initialAuth,
  fallback,
  children,
}: {
  allowGuest?: boolean;
  projectSlug?: string;
  initialAuth?: ServerAuthState;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const {
    isApproved,
    guestAccess,
    projectGuestAccess,
    loading,
    configured,
    checkProjectGuestAccess,
  } = useAuth();
  const router = useRouter();
  const cachedProjectGuest =
    projectSlug && projectSlug in projectGuestAccess
      ? projectGuestAccess[projectSlug]
      : undefined;
  const [projectGuestState, setProjectGuestState] = useState<{
    slug: string | null;
    allowed: boolean;
    checking: boolean;
  }>({
    slug: null,
    allowed: false,
    checking: false,
  });

  const needsProjectGuestCheck = Boolean(
    allowGuest &&
      projectSlug &&
      cachedProjectGuest === undefined &&
      !loading &&
      !isApproved &&
      configured,
  );

  useEffect(() => {
    if (!needsProjectGuestCheck || !projectSlug) return;
    let active = true;
    setProjectGuestState({ slug: projectSlug, allowed: false, checking: true });
    void checkProjectGuestAccess(projectSlug).then((allowed) => {
      if (!active) return;
      setProjectGuestState({ slug: projectSlug, allowed, checking: false });
    });
    return () => {
      active = false;
    };
  }, [needsProjectGuestCheck, projectSlug, checkProjectGuestAccess]);

  const projectGuestResolved =
    !projectSlug ||
    cachedProjectGuest !== undefined ||
    projectGuestState.slug === projectSlug;
  const effectiveGuestAllowed = projectSlug
    ? cachedProjectGuest !== undefined
      ? cachedProjectGuest
      : projectGuestResolved && projectGuestState.allowed
    : guestAccess;

  const checkingProjectGuest = Boolean(
    needsProjectGuestCheck && (!projectGuestResolved || projectGuestState.checking),
  );

  const serverAllowed = Boolean(
    initialAuth && (initialAuth.isAuthenticated || (allowGuest && initialAuth.guestAccess)),
  );
  const clientAllowed = isApproved || (allowGuest && effectiveGuestAllowed);
  const isBusy = loading || checkingProjectGuest;
  const allowed = isBusy ? serverAllowed || clientAllowed : clientAllowed;

  useEffect(() => {
    if (isBusy) return;
    if (!configured || !clientAllowed) {
      void router.replace('/login');
    }
  }, [isBusy, configured, clientAllowed, router]);

  if (!allowed && isBusy) {
    if (fallback) {
      return <>{fallback}</>;
    }
    return (
      <div className="shell" aria-busy="true">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="brand">
              <span className="ghost-block" style={{ width: 72, height: 14 }} />
            </div>
            <div className="loading-inline">
              <span className="spinner spinner--sm" aria-hidden="true" />
              <span className="muted-caption">Loading…</span>
            </div>
          </div>
        </header>
        <main className="page-container">
          <div className="page-header">
            <div>
              <div className="ghost-block" style={{ width: 120, height: 22 }} />
              <div className="ghost-block" style={{ width: 180, height: 12, marginTop: 8 }} />
            </div>
          </div>
          <ul className="post-list">
            {[58, 42, 50, 36].map((w, i) => (
              <li key={i} className="post-row">
                <div className="post-row-main">
                  <div className="ghost-block ghost-title" style={{ width: `${w}%` }} />
                  <div className="post-row-meta">
                    <span className="ghost-block ghost-meta" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </main>
      </div>
    );
  }

  if (!allowed) {
    return null;
  }

  return <>{children}</>;
}
