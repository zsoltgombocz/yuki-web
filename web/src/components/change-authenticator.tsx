import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import QRCode from 'qrcode';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatTime } from '../lib/format';
import { totpChangeDoneSchema, totpChangeStartSchema, type TotpChangeStart } from '../lib/schemas';
import { IconCheck, IconCopy, IconKey } from './icons';
import { groupSecret, RecoveryCodes } from './recovery-codes';
import { StepUpDialog } from './step-up-dialog';

type Step =
  | { name: 'confirm' }
  | { name: 'scan'; start: TotpChangeStart; qr: string | null }
  | { name: 'codes'; codes: string[]; sessionsEnded: number };

/**
 * Replaces the authenticator device in three steps: confirm with the password and a current
 * code (or a recovery code) in the shared step-up dialog, scan the new secret and confirm it with
 * a code from the new device, then save the new recovery codes (shown once). Nothing changes
 * before the last code is accepted. Native modal `<dialog>`s; the last one cannot be closed while
 * the new codes are shown until they are marked as saved.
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
  const [newCode, setNewCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const titleId = useId();
  const errorId = useId();
  const ids = { password: useId(), newCode: useId() };
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirming = step.name === 'confirm';

  // The step-up dialog focuses its code field; the password comes first.
  useEffect(() => {
    if (confirming) passwordRef.current?.focus();
  }, [confirming]);

  // The scan and codes steps share one dialog, opened when the step-up dialog closed.
  useEffect(() => {
    if (confirming) return;
    const d = ref.current;
    if (d === null) return;
    const opener = document.activeElement;
    if (!d.open) d.showModal();
    return () => {
      d.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [confirming]);

  const canClose = !busy && (step.name !== 'codes' || saved);

  const begin = (code: string): void => {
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
      <p id={errorId} role="alert" className="y-request" data-tone="bad">
        <span className="y-request-dot" aria-hidden="true" />
        <span className="text-fg">{error}</span>
      </p>
    ) : null;

  if (step.name === 'confirm')
    return (
      <StepUpDialog
        title="Change authenticator"
        confirmLabel={busy ? 'Checking…' : 'Continue'}
        confirmDisabled={password === ''}
        busy={busy}
        error={error}
        onConfirm={(code) => {
          begin(code);
        }}
        onClose={onClose}
      >
        <div className="flex flex-col gap-3">
          <p className="text-muted">
            Confirm it is you with your password and a code from your current authenticator (or a
            recovery code if the old device is gone). Nothing changes until the new app’s first code
            is accepted.
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.password} className="text-[12px] font-medium text-muted">
              Password
            </label>
            <input
              ref={passwordRef}
              id={ids.password}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
              className="y-control px-3"
            />
          </div>
        </div>
      </StepUpDialog>
    );

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (canClose) onClose();
      }}
      className="y-dialog max-w-xl"
    >
      <div className="flex flex-col gap-4 p-5">
        <header className="flex items-start gap-3">
          <span className="y-cat-icon" data-cat="reply" aria-hidden="true">
            <IconKey className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15px] font-semibold">
              Change authenticator
            </h2>
            <p className="text-[12px] text-muted">
              {step.name === 'scan'
                ? 'Step 2 of 3 · scan the new code'
                : 'Step 3 of 3 · save the new recovery codes'}
            </p>
          </div>
        </header>

        {step.name === 'scan' && (
          <form onSubmit={complete} className="flex flex-col gap-3">
            <p className="text-[13px] text-muted">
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
                <div className="y-skeleton size-[200px]" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <div className="mb-1 text-[12px] font-medium text-muted">Secret</div>
                  <code className="block rounded-lg border border-line bg-control px-2.5 py-1.5 font-mono text-[13px] break-all select-all">
                    {groupSecret(step.start.secret)}
                  </code>
                  <button
                    type="button"
                    className="y-btn mt-2"
                    data-size="sm"
                    onClick={() => void navigator.clipboard.writeText(step.start.secret)}
                  >
                    <IconCopy className="size-3.5" />
                    Copy secret
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={ids.newCode} className="text-[12px] font-medium text-muted">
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
                    className="y-control px-3 font-mono tracking-widest"
                  />
                </div>
              </div>
            </div>
            {errorLine}
            <div className="flex justify-end gap-2">
              <button type="button" className="y-btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button
                type="submit"
                className="y-btn"
                data-variant="primary"
                disabled={busy || newCode.replace(/\s/g, '').length !== 6}
              >
                <IconCheck className="size-4" />
                {busy ? 'Saving…' : 'Use the new authenticator'}
              </button>
            </div>
          </form>
        )}

        {step.name === 'codes' && (
          <div className="flex flex-col gap-3">
            <div role="alert" className="y-request" data-tone="warn">
              <span className="y-request-dot" aria-hidden="true" />
              <span className="text-fg">
                The new authenticator is in place. The old device and the old recovery codes no
                longer work.
                {step.sessionsEnded > 0 &&
                  ` ${String(step.sessionsEnded)} other ${step.sessionsEnded === 1 ? 'session was' : 'sessions were'} signed out.`}
              </span>
            </div>
            <p className="text-[13px]">
              These are your new recovery codes. Each works once in place of an authenticator code.
              They are shown <strong>only now</strong>: store them somewhere safe.
            </p>
            <RecoveryCodes codes={step.codes} />
            <label className="flex items-center gap-2 text-[13px]">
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
              <button
                type="button"
                className="y-btn"
                data-variant="primary"
                disabled={!saved}
                onClick={onClose}
              >
                <IconCheck className="size-4" />
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
