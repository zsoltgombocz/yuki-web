import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { PERSONA_MAX_NOTE } from '../lib/persona';

/**
 * The confirm dialog of an admin action: a summary, an optional note and the TOTP step-up code
 * (or a recovery code). A native modal `<dialog>`: focus moves into it, stays there, Escape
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
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const titleId = useId();
  const codeId = useId();
  const noteId = useId();
  const errorId = useId();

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

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (busy || confirmDisabled || code.trim() === '') return;
    onConfirm(code.trim(), note.trim());
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <div className="max-h-64 overflow-y-auto">{children}</div>
        {withNote && (
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="label">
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
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor={codeId} className="label">
            Authenticator code
          </label>
          <input
            id={codeId}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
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
            The 6-digit code from your authenticator app, or a recovery code.
          </span>
        </div>
        {error !== null && (
          <p id={errorId} role="alert" className="text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || confirmDisabled || code.trim() === ''}
          >
            {busy ? 'Sending…' : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
