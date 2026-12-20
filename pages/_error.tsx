import { Head, Link } from 'sendary/components';

interface ErrorPageProps {
  status?: number;
  message?: string;
}

export default function ErrorPage({ status = 404, message }: ErrorPageProps) {
  return (
    <>
      <Head>
        <title>{status} - contunty</title>
      </Head>
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>contunty</span>
          </div>
          <h1 className="login-heading">{status}</h1>
          <p className="login-desc">{message || 'The requested page could not be found.'}</p>
          <Link href="/" className="btn">
            Back to posts
          </Link>
        </div>
      </div>
    </>
  );
}
