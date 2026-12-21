import React, { useEffect, useRef, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useRouter } from '$sendary-router';
import { useAuth } from '../src/lib/auth';

type AuthMode = 'signin' | 'signup';

export default function LoginPage() {
  const {
    session,
    user,
    isApproved,
    isPending,
    isRejected,
    memberLoading,
    guestAccess,
    loading,
    configured,
    signIn,
    signUp,
    refreshMember,
    signOut,
  } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [guestPopoverOpen, setGuestPopoverOpen] = useState(false);
  const guestWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!loading && isApproved) {
      void router.replace('/');
    }
  }, [loading, isApproved, router]);

  useEffect(() => {
    if (guestAccess) {
      setGuestPopoverOpen(false);
    }
  }, [guestAccess]);

  useEffect(() => {
    if (!guestPopoverOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (!guestWrapRef.current?.contains(event.target as Node | null)) {
        setGuestPopoverOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setGuestPopoverOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [guestPopoverOpen]);

  function toggleMode() {
    setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'));
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const result = await signIn(email, password);
        if (result.error) {
          setError(result.error);
        }
      } else {
        const result = await signUp(email, password);
        if (result.error) {
          setError(result.error);
        } else if (result.needsEmailConfirm) {
          setNotice('Account created. Confirm your email, then wait for admin approval.');
          setPassword('');
          setMode('signin');
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckStatus() {
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await refreshMember();
      if (updated?.status === 'approved') {
        void router.replace('/');
      } else if (updated?.status === 'rejected') {
        setError('Your access request was declined.');
      } else {
        setNotice('Still pending admin approval.');
      }
    } finally {
      setChecking(false);
    }
  }

  const awaitingApproval =
    !loading && !memberLoading && !submitting && Boolean(session) && (isPending || isRejected);

  return (
    <>
      <Head>
        <title>{mode === 'signup' ? 'Request access - contunty' : 'Sign in - contunty'}</title>
      </Head>

      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>contunty</span>
          </div>

          {awaitingApproval ? (
            <>
              <h1 className="login-heading">
                {isRejected ? 'Access denied' : 'Pending approval'}
              </h1>
              <p className="login-desc">
                {isRejected
                  ? `Access for ${user?.email ?? 'this account'} was declined.`
                  : `${user?.email ?? 'Your account'} is waiting for admin approval.`}
              </p>

              {error && (
                <div className="notice notice--error" role="alert" style={{ marginBottom: 16 }}>
                  {error}
                </div>
              )}

              {notice && (
                <div className="notice" role="status" style={{ marginBottom: 16 }}>
                  {notice}
                </div>
              )}

              <div className="form-stack" style={{ gap: 10 }}>
                {!isRejected && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void handleCheckStatus()}
                    disabled={checking}
                    style={{ width: '100%', height: 38 }}
                  >
                    {checking ? (
                      <span className="loading-inline">
                        <span className="spinner spinner--sm" aria-hidden="true" />
                        <span>Checking…</span>
                      </span>
                    ) : (
                      <span>Check status</span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  className="btn"
                  onClick={() => void signOut()}
                  style={{ width: '100%', height: 38 }}
                >
                  <span>Sign out</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="login-heading">
                {mode === 'signup' ? 'Request access' : 'Sign in'}
              </h1>
              {mode === 'signup' && (
                <p className="login-desc">New accounts require admin approval.</p>
              )}

              {!configured && (
                <div className="notice notice--error" style={{ marginBottom: 16 }}>
                  Supabase is not configured. Set <code>VITE_SUPABASE_URL</code> and{' '}
                  <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code>.
                </div>
              )}

              {error && (
                <div className="notice notice--error" role="alert" style={{ marginBottom: 16 }}>
                  {error}
                </div>
              )}

              {notice && (
                <div className="notice" role="status" style={{ marginBottom: 16 }}>
                  {notice}
                </div>
              )}

              <form className="form-stack" onSubmit={handleSubmit}>
                <div className="field">
                  <label htmlFor="login-email" className="field-label">
                    Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    className="input"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting || loading}
                  />
                </div>

                <div className="field">
                  <label htmlFor="login-password" className="field-label">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    className="input"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'signup' ? 6 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting || loading}
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={submitting || loading || !configured}
                  style={{ width: '100%', height: 38, marginTop: 4 }}
                >
                  {submitting ? (
                    <span className="loading-inline">
                      <span className="spinner spinner--sm" aria-hidden="true" />
                      <span>{mode === 'signup' ? 'Requesting…' : 'Signing in…'}</span>
                    </span>
                  ) : (
                    <span>{mode === 'signup' ? 'Request access' : 'Sign in'}</span>
                  )}
                </button>
              </form>

              <p className="login-switch">
                {mode === 'signup' ? 'Already have an account? ' : 'Need an account? '}
                <button type="button" className="login-switch-btn" onClick={toggleMode}>
                  {mode === 'signup' ? 'Sign in' : 'Request access'}
                </button>
              </p>
            </>
          )}

          <div className="login-guest-wrap" ref={guestWrapRef}>
            {guestAccess ? (
              <Link href="/" className="btn" style={{ width: '100%', height: 38 }}>
                <i className="ri-eye-line icon" aria-hidden="true" />
                <span>View as guest</span>
              </Link>
            ) : (
              <div
                className="login-guest-locked-wrap"
                onMouseEnter={() => setGuestPopoverOpen(true)}
                onMouseLeave={() => setGuestPopoverOpen(false)}
              >
                <button
                  type="button"
                  className="btn login-guest-btn--locked"
                  aria-disabled="true"
                  aria-expanded={guestPopoverOpen}
                  aria-describedby={guestPopoverOpen ? 'guest-locked-popover' : undefined}
                  onClick={() => setGuestPopoverOpen((prev) => !prev)}
                  onFocus={() => setGuestPopoverOpen(true)}
                  onBlur={(e) => {
                    if (!guestWrapRef.current?.contains(e.relatedTarget as Node | null)) {
                      setGuestPopoverOpen(false);
                    }
                  }}
                  style={{ width: '100%', height: 38 }}
                >
                  <i className="ri-lock-line icon" aria-hidden="true" />
                  <span>View as guest</span>
                </button>

                {guestPopoverOpen && (
                  <div
                    id="guest-locked-popover"
                    className="login-guest-popover"
                    role="tooltip"
                  >
                    <i className="ri-lock-2-line icon icon--sm" aria-hidden="true" />
                    <span>Sign in is required to view this site. Guest access is disabled.</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="login-footer">
            <a
              href="https://contunty.vercel.app/c/admin-sign-in"
              target="_blank"
              rel="noopener noreferrer"
              className="login-footer-link"
            >
              Account guide
            </a>
            <span className="login-footer-sep" aria-hidden="true">
              ·
            </span>
            Made with ✨{' '}
            <a
              href="https://github.com/do4ng/contunty"
              target="_blank"
              rel="noopener noreferrer"
              className="login-footer-link"
            >
              contunty.
            </a>
          </p>
        </div>
      </div>
    </>
  );
}
