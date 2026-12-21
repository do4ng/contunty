import React, { useEffect, useState } from 'react';
import { Head, Link } from 'sendary/components';
import { useRouter } from '$sendary-router';
import { useAuth } from '../src/lib/auth';

export default function LoginPage() {
  const { session, guestAccess, loading, configured, signIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && session) {
      void router.replace('/');
    }
  }, [loading, session, router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await signIn(email, password);
      if (result.error) {
        setError(result.error);
      } else {
        void router.replace('/');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Head>
        <title>Sign in - contunty</title>
      </Head>

      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>contunty</span>
          </div>

          <h1 className="login-heading">Sign in</h1>
          <p className="login-desc">Admin access for your personal blog.</p>

          {!configured && (
            <div className="notice notice--error" style={{ marginBottom: 20 }}>
              Supabase is not configured. Copy <code>.env.local.example</code> to{' '}
              <code>.env.local</code> and set <code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>.
            </div>
          )}

          {error && (
            <div className="notice notice--error" role="alert" style={{ marginBottom: 20 }}>
              {error}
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
                autoComplete="current-password"
                required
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
                  <span>Signing in…</span>
                </span>
              ) : (
                <>
                  <i className="ri-login-box-line icon" aria-hidden="true" />
                  <span>Sign in</span>
                </>
              )}
            </button>
          </form>

          {guestAccess && (
            <div className="login-guest-wrap">
              <Link href="/" className="btn" style={{ width: '100%', height: 38 }}>
                <i className="ri-eye-line icon" aria-hidden="true" />
                <span>View as guest</span>
              </Link>
            </div>
          )}

          <p className="login-guide">
            Need help with your account?{' '}
            <a
              href="https://contunty.vercel.app/c/admin-sign-in"
              target="_blank"
              rel="noopener noreferrer"
              className="login-footer-link"
            >
              Account guide
            </a>
          </p>

          <p className="login-footer">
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
