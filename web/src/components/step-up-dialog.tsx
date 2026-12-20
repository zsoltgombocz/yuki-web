import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { PERSONA_MAX_NOTE } from '../lib/persona';
import {
  codeBoxes,
  codeReady,
  normalizeCode,
  RECOVERY_MAX,
  TOTP_DIGITS,
  type StepUpMode,
} from '../lib/step-up';
import { IconCheck, IconKey } from './icons';

/**
 * The step-up dialog of every action that needs the authenticator (persona apply, rollback and
 * clean start, update, voicelab run): a summary, an optional note and the 6-digit code, or a
 * recovery code instead. A native modal `<dialog>`: focus moves into it, stays there, Escape
 * closes it and focus returns to the button that opened it.
 */
export function StepUpDialog({
  title,
  children,
  confirmLabel,
  withNote = false,
  confirmDisabled = false,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  withNote?: boolean;
  /** Keeps the confirm button disabled (an extra confirmation in `children` is not done yet). */
  confirmDisabled?: boolean;
  busy: boolean;
  /** The last error (rendered as text), or null. */
  error: string | null;
  onConfirm: (code: string, note: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<StepUpMode>('totp');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const codeId = useId();
  const noteId = useId();
  const errorId = useId();
  const hintId = useId();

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

  const ready = codeReady(code, mode);
  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (busy || confirmDisabled || !ready) return;
    onConfirm(code.trim(), note.trim());
  };
  const switchMode = (): void => {
    const next: StepUpMode = mode === 'totp' ? 'recovery' : 'totp';
    setMode(next);
    setCode('');
    // The field is re-created for the other kind of code; give it the focus back.
    window.setTimeout(() => codeRef.current?.focus(), 0);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="y-dialog"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <header className="flex items-start gap-3">
          <span className="y-cat-icon" data-cat="reply" aria-hidden="true">
            <IconKey className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15px] font-semibold">
              {title}
            </h2>
            <p className="text-[12px] text-muted">Step-up check · needs your authenticator</p>
          </div>
        </header>
        <div className="max-h-64 overflow-y-auto text-[13px] leading-relaxed">{children}</div>
        {withNote && (
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="text-[12px] font-medium text-muted">
              Note (optional)
            </label>
            <input
              id={noteId}
              type="text"
              maxLength={PERSONA_MAX_NOTE}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
              placeholder="What changed and why"
              className="y-control px-3"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={codeId} className="text-[12px] font-medium text-muted">
            {mode === 'totp' ? '6-digit code from your authenticator app' : 'Recovery code'}
          </label>
          {mode === 'totp' ? (
            <div className="relative w-fit">
              <input
                ref={codeRef}
                id={codeId}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                // The dialog was opened to type this code.
                autoFocus
                required
                maxLength={TOTP_DIGITS + 2}
                value={code}
                aria-describedby={error !== null ? `${hintId} ${errorId}` : hintId}
                aria-invalid={error !== null}
                onChange={(e) => {
                  setCode(normalizeCode(e.target.value, 'totp'));
                }}
                className="peer absolute inset-0 z-[1] size-full cursor-text border-0 bg-transparent p-0 text-transparent caret-transparent shadow-none outline-none selection:bg-transparent focus:ring-0"
              />
              <div className="y-code-row flex items-center gap-2" aria-hidden="true">
                {codeBoxes(code).map((b, i) => (
                  <span key={i} className="contents">
                    {i === 3 && <span className="text-subtle">–</span>}
                    <span className="y-code-box" data-active={b.active ? 'true' : undefined}>
                      {b.digit}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <input
              ref={codeRef}
              id={codeId}
              type="text"
              autoComplete="off"
              autoFocus
              required
              maxLength={RECOVERY_MAX}
              value={code}
              aria-describedby={error !== null ? `${hintId} ${errorId}` : hintId}
              aria-invalid={error !== null}
              onChange={(e) => {
                setCode(normalizeCode(e.target.value, 'recovery'));
              }}
              className="y-control px-3 font-mono tracking-widest"
            />
          )}
          <p id={hintId} className="text-[12px] text-muted">
            {mode === 'totp' ? 'Codes refresh every 30 s · ' : 'Each recovery code works once · '}
            <button type="button" className="y-link" onClick={switchMode}>
              {mode === 'totp' ? 'Use a recovery code' : 'Use the authenticator'}
            </button>
          </p>
        </div>
        {error !== null && (
          <p id={errorId} role="alert" className="y-request" data-tone="bad">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{error}</span>
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="y-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className="y-btn"
            data-variant="primary"
            disabled={busy || confirmDisabled || !ready}
          >
            <IconCheck className="size-4" />
            {busy ? 'Sending…' : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
