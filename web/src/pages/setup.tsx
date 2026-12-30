import { useEffect, useState, type SyntheticEvent } from 'react';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { enrolmentSchema, setupDoneSchema, type Enrolment } from '../lib/schemas';
import { AuthFrame } from './login';
import { groupSecret, RecoveryCodes } from '../components/recovery-codes';

const MIN_PASSWORD = 12;

/** Reads the setup token from the URL fragment once and removes it from the address bar. */
function takeTokenFromHash(): string {
  const token = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  if (token !== '') window.history.replaceState(null, '', window.location.pathname);
  return token;
}

/**
 * First setup and password reset: `/setup#<token>` from `yukictl web setup` (or reset-password).
 * Four steps in one card: scan the authenticator, choose the password, confirm with a code (the
 * one request that creates the account), and save the recovery codes, shown once.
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
  const [step, setStep] = useState<1 | 2 | 3>(1);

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

  const errorLine =
    error !== null ? (
      <p role="alert" className="y-request" data-tone="bad">
        <span className="y-request-dot" aria-hidden="true" />
        <span className="text-fg">{error}</span>
      </p>
    ) : null;

  if (codes !== null) {
    return (
      <AuthFrame title="Save your recovery codes">
        <SetupSteps at={4} />
        <p className="y-m">
          Each code works once, in place of an authenticator code, for confirming admin actions.
          Without them and without your phone, you cannot get back in. They are shown{' '}
          <strong className="text-fg">only now</strong>: store them somewhere safe.
        </p>
        <RecoveryCodes codes={codes} />
        <label className="y-chk">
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
          className="y-btn"
          data-variant="primary"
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

  const title =
    enrolment?.purpose === 'reset'
      ? 'Reset password and authenticator'
      : 'Set up the owner account';
  if (enrolment === null)
    return (
      <AuthFrame title={title}>
        {errorLine}
        {token !== '' && error === null && (
          <div role="status" aria-label="Checking the setup link" className="y-skr">
            <span className="y-sk" data-w="2" />
            <span className="y-sk" data-w="3" />
            <span className="sr-only">Checking the setup link…</span>
          </div>
        )}
      </AuthFrame>
    );

  const passwordOk =
    passwordProblem === null && password.length >= MIN_PASSWORD && confirm === password;

  return (
    <AuthFrame title={title}>
      <SetupSteps at={step} />
      {step === 1 && (
        <>
          <p className="y-m">
            Scan this with an authenticator app on your phone (TOTP, 6 digits, 30 seconds).
          </p>
          {qr !== null ? (
            <img
              src={qr}
              alt="QR code for the authenticator app"
              width={168}
              height={168}
              className="y-qr size-[168px]"
            />
          ) : (
            <span
              className="y-sk block size-[168px]"
              role="status"
              aria-label="Making the QR code"
            />
          )}
          <details className="y-fold">
            <summary>I cannot scan it</summary>
            <p className="mt-2 text-[13px]">Type this secret into the app instead:</p>
            <code className="y-code mt-1.5 block break-all select-all">
              {groupSecret(enrolment.secret)}
            </code>
          </details>
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            onClick={() => {
              setStep(2);
            }}
          >
            I scanned it
          </button>
        </>
      )}
      {step === 2 && (
        <form
          className="flex flex-col gap-[18px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (passwordOk) setStep(3);
          }}
        >
          <label className="y-lab">
            New password
            <input
              type="password"
              autoComplete="new-password"
              required
              autoFocus
              minLength={MIN_PASSWORD}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
              className="y-control px-3"
            />
          </label>
          <label className="y-lab">
            The same password again
            <input
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              aria-invalid={confirm.length > 0 && confirm !== password}
              onChange={(e) => {
                setConfirm(e.target.value);
              }}
              className="y-control px-3"
            />
          </label>
          {passwordProblem !== null ? (
            <p className="y-err text-[13px]" role="alert">
              {passwordProblem}
            </p>
          ) : (
            <p className="y-d">At least {MIN_PASSWORD} characters. A sentence works well.</p>
          )}
          <div className="y-acts">
            <button type="submit" className="y-btn" data-variant="primary" disabled={!passwordOk}>
              Go on
            </button>
            <button
              type="button"
              className="y-btn"
              data-variant="ghost"
              onClick={() => {
                setStep(1);
              }}
            >
              Back
            </button>
          </div>
        </form>
      )}
      {step === 3 && (
        <form onSubmit={submit} className="flex flex-col gap-[18px]">
          {errorLine}
          <label className="y-lab">
            Type the code your authenticator shows now
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              required
              autoFocus
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
              }}
              placeholder="123 456"
              className="y-control h-12 px-3 text-center font-mono text-[20px] tracking-[0.3em]"
            />
          </label>
          {enrolment.purpose === 'reset' && (
            <p className="y-d">
              This replaces the password and the authenticator and ends every session.
            </p>
          )}
          <div className="y-acts">
            <button
              type="submit"
              className="y-btn"
              data-variant="primary"
              aria-busy={busy ? 'true' : undefined}
              disabled={busy || !passwordOk || code.replace(/\s/g, '').length < 6}
            >
              {busy ? 'Saving…' : 'Create account'}
            </button>
            <button
              type="button"
              className="y-btn"
              data-variant="ghost"
              disabled={busy}
              onClick={() => {
                setStep(2);
              }}
            >
              Back
            </button>
          </div>
        </form>
      )}
    </AuthFrame>
  );
}

/** The setup's four steps, the ones done in green and the current one bold. */
export function SetupSteps({ at }: { at: 1 | 2 | 3 | 4 }) {
  const steps = ['Authenticator', 'Password', 'Confirm', 'Recovery codes'];
  return (
    <ol className="y-steps" aria-label="Setup steps">
      {steps.map((label, i) => {
        const n = i + 1;
        const text = `${String(n)}. ${label}`;
        return n === at ? (
          <li key={label} aria-current="step">
            <b>{text}</b>
          </li>
        ) : (
          <li key={label} data-done={n < at ? 'true' : undefined}>
            {text}
            {n < at && <span className="sr-only"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}
