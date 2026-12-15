import { useEffect, useState, type SyntheticEvent } from 'react';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { enrolmentSchema, setupDoneSchema, type Enrolment } from '../lib/schemas';
import { AuthFrame } from './login';

const MIN_PASSWORD = 12;

/** Reads the setup token from the URL fragment once and removes it from the address bar. */
function takeTokenFromHash(): string {
  const token = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  if (token !== '') window.history.replaceState(null, '', window.location.pathname);
  return token;
}

/** Groups a base32 secret in fours for typing. */
function groupSecret(s: string): string {
  return s.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * First setup and password reset: `/setup#<token>` from `yukictl web setup` (or reset-password).
 * Sets the password, enrols TOTP and shows the recovery codes once.
 */
export function SetupPage() {
  const navigate = useNavigate();
  const auth = useAuth();
  const [token] = useState(takeTokenFromHash);
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    token === '' ? 'This page needs the full link printed by `sudo yukictl web setup`.' : null,
  );
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (token === '') return;
    const run = { cancelled: false };
    const cancelled = (): boolean => run.cancelled;
    postJson('/auth/setup/begin', { token }, enrolmentSchema)
      .then(async (e) => {
        if (cancelled()) return;
        setEnrolment(e);
        // A data: URL image (CSP img-src allows data:); no inline SVG markup is injected.
        const url = await QRCode.toDataURL(e.otpauthUri, {
          margin: 1,
          width: 220,
          errorCorrectionLevel: 'M',
        });
        if (!cancelled()) setQr(url);
      })
      .catch((err: unknown) => {
        if (!cancelled()) setError(errorMessage(err));
      });
    return () => {
      run.cancelled = true;
    };
  }, [token]);

  const passwordProblem =
    password.length > 0 && password.length < MIN_PASSWORD
      ? `At least ${MIN_PASSWORD} characters.`
      : confirm.length > 0 && confirm !== password
        ? 'The passwords do not match.'
        : null;

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (enrolment === null || passwordProblem !== null) return;
    setBusy(true);
    setError(null);
    postJson(
      '/auth/setup/complete',
      { token, enrolmentId: enrolment.enrolmentId, password, totpCode: code.replace(/\s/g, '') },
      setupDoneSchema,
    )
      .then((done) => {
        setCodes(done.recoveryCodes);
        setPassword('');
        setConfirm('');
      })
      .catch((err: unknown) => {
        setError(errorMessage(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (codes !== null) {
    return (
      <AuthFrame title="Save your recovery codes" wide>
        <p className="mb-4">
          Each code works once, in place of an authenticator code, for confirming admin actions.
          They are shown <strong>only now</strong>: store them somewhere safe.
        </p>
        <ol className="mb-4 grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5">
          {codes.map((c) => (
            <li
              key={c}
              className="rounded-md bg-zinc-100 px-2 py-1.5 text-center select-all dark:bg-zinc-800"
            >
              {c}
            </li>
          ))}
        </ol>
        <div className="mb-4 flex gap-2">
          <button
            type="button"
            className="btn"
            onClick={() => void navigator.clipboard.writeText(codes.join('\n'))}
          >
            Copy all
          </button>
        </div>
        <label className="mb-4 flex items-center gap-2">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => {
              setSaved(e.target.checked);
            }}
          />
          I have saved these codes
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!saved}
          onClick={() => {
            void auth.refresh().then(() => navigate('/', { replace: true }));
          }}
        >
          Continue to login
        </button>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={
        enrolment?.purpose === 'reset'
          ? 'Reset password and authenticator'
          : 'Set up the owner account'
      }
      wide
    >
      {error !== null && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          {error}
        </p>
      )}
      {enrolment === null ? (
        token !== '' && error === null && <p className="text-zinc-500">Checking the setup link…</p>
      ) : (
        <form onSubmit={submit} className="grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h2 className="font-semibold">1. Authenticator</h2>
            <p className="text-zinc-600 dark:text-zinc-400">
              Scan the code with an authenticator app (TOTP, 6 digits, 30 seconds), or type the
              secret.
            </p>
            {qr !== null ? (
              <img
                src={qr}
                alt="QR code for the authenticator app"
                width={220}
                height={220}
                className="rounded-md bg-white p-1"
              />
            ) : (
              <div className="size-[220px] animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-800" />
            )}
            <div>
              <div className="label mb-1">Secret</div>
              <code className="block rounded-md bg-zinc-100 px-2 py-1.5 font-mono text-sm break-all select-all dark:bg-zinc-800">
                {groupSecret(enrolment.secret)}
              </code>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="font-semibold">2. Password</h2>
            <label className="flex flex-col gap-1">
              <span className="label">New password (at least {MIN_PASSWORD} characters)</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">Repeat it</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                }}
              />
            </label>
            {passwordProblem !== null && (
              <p className="text-sm text-red-600 dark:text-red-400">{passwordProblem}</p>
            )}
            <h2 className="mt-2 font-semibold">3. Confirm</h2>
            <label className="flex flex-col gap-1">
              <span className="label">Code from the app</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                required
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                }}
                placeholder="123 456"
              />
            </label>
            <button
              type="submit"
              className="btn btn-primary mt-2"
              disabled={
                busy ||
                passwordProblem !== null ||
                password.length < MIN_PASSWORD ||
                confirm !== password
              }
            >
              {busy ? 'Saving…' : 'Create account'}
            </button>
            {enrolment.purpose === 'reset' && (
              <p className="text-xs text-zinc-500">
                This replaces the password and the authenticator and ends every session.
              </p>
            )}
          </div>
        </form>
      )}
    </AuthFrame>
  );
}
