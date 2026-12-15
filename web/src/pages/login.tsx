import { useState, type SyntheticEvent, type ReactNode } from 'react';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';

/** The centred frame of the login and setup screens. */
export function AuthFrame({
  title,
  children,
  wide,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <main className={`card w-full p-6 sm:p-8 ${wide === true ? 'max-w-2xl' : 'max-w-sm'}`}>
        <div className="mb-6 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-9" />
          <div>
            <h1 className="text-lg font-semibold">{title}</h1>
            <p className="text-xs text-zinc-500">Yuki web console</p>
          </div>
        </div>
        {children}
      </main>
    </div>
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
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="label">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
          />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || password === ''}>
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
      <p className="mb-3">There is no owner account yet. On the server, run:</p>
      <pre className="pre mb-3 rounded-md bg-zinc-100 p-3 dark:bg-zinc-800">
        sudo yukictl web setup
      </pre>
      <p className="text-zinc-500">
        It prints a one-time link (valid for 30 minutes) that opens the setup page.
      </p>
    </AuthFrame>
  );
}
