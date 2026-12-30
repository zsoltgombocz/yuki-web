import { useState, type SyntheticEvent, type ReactNode } from 'react';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';

/** The centred card of the login and setup screens: the brand, then the screen's title. */
export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="y-solo">
      <div className="y-card">
        <div className="y-line">
          <span className="y-logo" aria-hidden="true">
            Y
          </span>
          <b className="y-big">Yuki admin</b>
        </div>
        <h1 className="y-t">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** Password login. */
export function LoginPage() {
  const auth = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    auth
      .login(password)
      .catch((err: unknown) => {
        setError(errorMessage(err));
        setPassword('');
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <AuthFrame title="Log in">
      <form onSubmit={submit} className="flex flex-col gap-[18px]">
        {error !== null && (
          <p role="alert" className="y-request" data-tone="bad">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{error}</span>
          </p>
        )}
        <label className="y-lab">
          Password
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            aria-invalid={error !== null}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            className="y-control px-3"
          />
        </label>
        <button
          type="submit"
          className="y-btn"
          data-variant="primary"
          aria-busy={busy ? 'true' : undefined}
          disabled={busy || password === ''}
        >
          {busy ? 'Checking…' : 'Log in'}
        </button>
      </form>
    </AuthFrame>
  );
}

/** Shown before the owner account exists. */
export function NoAccountPage() {
  return (
    <AuthFrame title="Not set up yet">
      <p className="y-m">
        This is the first start: there is no owner account yet. On the server, run:
      </p>
      <pre className="y-code">sudo yukictl web setup</pre>
      <p className="y-m">
        It prints a one-time link (valid for 30 minutes) that opens the setup page.
      </p>
    </AuthFrame>
  );
}
