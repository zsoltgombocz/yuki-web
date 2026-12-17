import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import QRCode from 'qrcode';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatTime } from '../lib/format';
import { totpChangeDoneSchema, totpChangeStartSchema, type TotpChangeStart } from '../lib/schemas';
import { groupSecret, RecoveryCodes } from './recovery-codes';

type Step =
  | { name: 'confirm' }
  | { name: 'scan'; start: TotpChangeStart; qr: string | null }
  | { name: 'codes'; codes: string[]; sessionsEnded: number };

/**
 * Replaces the authenticator device in three steps: confirm with the password and a current
 * code (or a recovery code), scan the new secret and confirm it with a code from the new
 * device, then save the new recovery codes (shown once). Nothing changes before the last code
 * is accepted. A native modal `<dialog>`; it cannot be closed while the new codes are shown
 * until they are marked as saved.
 */
export function ChangeAuthenticatorDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void;
  /** Called once the new authenticator is in place (refresh sessions and audit). */
  onChanged: () => void;
}) {
  const auth = useAuth();
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ name: 'confirm' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const titleId = useId();
  const errorId = useId();
  const ids = { password: useId(), code: useId(), newCode: useId() };

  useEffect(() => {
    const d = ref.current;
    if (d === null) return;
    const opener = document.activeElement;
    if (!d.open) d.showModal();
    return () => {
      d.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const canClose = !busy && (step.name !== 'codes' || saved);

  const begin = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    postJson(
      '/auth/totp/change/begin',
      { password, totpCode: code.trim() },
      totpChangeStartSchema,
      auth.csrfToken,
    )
      .then(async (start) => {
        setPassword('');
        setCode('');
        setStep({ name: 'scan', start, qr: null });
        // A data: URL image (CSP img-src allows data:); no inline SVG markup is injected.
        const qr = await QRCode.toDataURL(start.otpauthUri, {
          margin: 1,
          width: 200,
          errorCorrectionLevel: 'M',
        });
        setStep((s) => (s.name === 'scan' && s.start === start ? { ...s, qr } : s));
      })
      .catch((err: unknown) => {
        setError(errorMessage(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const complete = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (busy || step.name !== 'scan') return;
    setBusy(true);
    setError(null);
    postJson(
      '/auth/totp/change/complete',
      { enrolmentId: step.start.enrolmentId, code: newCode.replace(/\s/g, '') },
      totpChangeDoneSchema,
      auth.csrfToken,
    )
      .then((done) => {
        setNewCode('');
        setStep({ name: 'codes', codes: done.recoveryCodes, sessionsEnded: done.sessionsEnded });
        onChanged();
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
      <p id={errorId} role="alert" className="text-red-600 dark:text-red-400">
        {error}
      </p>
    ) : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (canClose) onClose();
      }}
      className="m-auto w-full max-w-xl rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <div className="flex flex-col gap-4 p-5">
        <h2 id={titleId} className="text-base font-semibold">
          Change authenticator
        </h2>

        {step.name === 'confirm' && (
          <form onSubmit={begin} className="flex flex-col gap-3">
            <p className="text-zinc-600 dark:text-zinc-400">
              Confirm it is you with your password and a code from your current authenticator (or a
              recovery code if the old device is gone).
            </p>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.password} className="label">
                Password
              </label>
              <input
                id={ids.password}
                type="password"
                autoComplete="current-password"
                required
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={ids.code} className="label">
                Current authenticator code
              </label>
              <input
                id={ids.code}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={40}
                value={code}
                aria-describedby={error !== null ? errorId : undefined}
                aria-invalid={error !== null}
                onChange={(e) => {
                  setCode(e.target.value);
                }}
                className="font-mono tracking-widest"
              />
              <span className="text-xs text-zinc-500">
                The 6-digit code from the current app, or a recovery code.
              </span>
            </div>
            {errorLine}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || password === '' || code.trim() === ''}
              >
                {busy ? 'Checking…' : 'Continue'}
              </button>
            </div>
          </form>
        )}

        {step.name === 'scan' && (
          <form onSubmit={complete} className="flex flex-col gap-3">
            <p className="text-zinc-600 dark:text-zinc-400">
              Scan the code with the new authenticator app (TOTP, 6 digits, 30 seconds), or type the
              secret. Then enter a code from the new app. Until then the old authenticator keeps
              working. This step expires at {formatTime(step.start.expiresAt)}.
            </p>
            <div className="flex flex-wrap items-start gap-4">
              {step.qr !== null ? (
                <img
                  src={step.qr}
                  alt="QR code for the new authenticator app"
                  width={200}
                  height={200}
                  className="rounded-md bg-white p-1"
                />
              ) : (
                <div className="size-[200px] animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-800" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <div className="label mb-1">Secret</div>
                  <code className="block rounded-md bg-zinc-100 px-2 py-1.5 font-mono text-sm break-all select-all dark:bg-zinc-800">
                    {groupSecret(step.start.secret)}
                  </code>
                  <button
                    type="button"
                    className="btn mt-2 px-2 py-1 text-xs"
                    onClick={() => void navigator.clipboard.writeText(step.start.secret)}
                  >
                    Copy secret
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={ids.newCode} className="label">
                    Code from the new app
                  </label>
                  <input
                    id={ids.newCode}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    pattern="[0-9 ]{6,7}"
                    value={newCode}
                    aria-describedby={error !== null ? errorId : undefined}
                    aria-invalid={error !== null}
                    onChange={(e) => {
                      setNewCode(e.target.value);
                    }}
                    placeholder="123 456"
                    className="font-mono tracking-widest"
                  />
                </div>
              </div>
            </div>
            {errorLine}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || newCode.replace(/\s/g, '').length !== 6}
              >
                {busy ? 'Saving…' : 'Use the new authenticator'}
              </button>
            </div>
          </form>
        )}

        {step.name === 'codes' && (
          <div className="flex flex-col gap-3">
            <div
              role="alert"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
            >
              The new authenticator is in place. The old device and the old recovery codes no longer
              work.
              {step.sessionsEnded > 0 &&
                ` ${String(step.sessionsEnded)} other ${step.sessionsEnded === 1 ? 'session was' : 'sessions were'} signed out.`}
            </div>
            <p>
              These are your new recovery codes. Each works once in place of an authenticator code.
              They are shown <strong>only now</strong>: store them somewhere safe.
            </p>
            <RecoveryCodes codes={step.codes} />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => {
                  setSaved(e.target.checked);
                }}
              />
              I have saved these codes
            </label>
            <div className="flex justify-end">
              <button type="button" className="btn btn-primary" disabled={!saved} onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
