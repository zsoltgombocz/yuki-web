import { useId, useState, type SyntheticEvent } from 'react';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_CHANGE_PATH,
  passwordChangeDoneSchema,
  passwordChangedMessage,
  passwordChangeProblem,
  type PasswordChangeForm,
} from '../lib/password-change';

const EMPTY: PasswordChangeForm = { currentPassword: '', newPassword: '', repeat: '', code: '' };

/** One labelled field of the form. */
function Field({
  id,
  label,
  hint,
  ...input
}: {
  id: string;
  label: string;
  hint?: string;
  type: 'password' | 'text';
  autoComplete: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: 'numeric' | 'text';
  minLength?: number;
  maxLength?: number;
}) {
  const hintId = `${id}-hint`;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <input
        id={id}
        type={input.type}
        autoComplete={input.autoComplete}
        inputMode={input.inputMode}
        minLength={input.minLength}
        maxLength={input.maxLength}
        spellCheck={false}
        value={input.value}
        aria-describedby={hint !== undefined ? hintId : undefined}
        onChange={(e) => {
          input.onChange(e.target.value);
        }}
        className="y-control px-3"
      />
      {hint !== undefined && (
        <p id={hintId} className="y-d">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * The Account page's "Change password" form (opened under the password with "Change it"): the current password, the new one twice and an
 * authenticator code (or a recovery code). The server checks all of them again, stores the new
 * password and signs every other session out; this browser stays signed in. A lost password
 * still needs the reset command on the server.
 */
export function ChangePasswordCard({ onChanged }: { onChanged?: () => void }) {
  const auth = useAuth();
  const [form, setForm] = useState<PasswordChangeForm>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const ids = { current: useId(), next: useId(), repeat: useId(), code: useId(), error: useId() };
  const problem = passwordChangeProblem(form);
  const set = (patch: Partial<PasswordChangeForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDone(null);
  };

  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    setTouched(true);
    if (busy || problem !== null) return;
    setBusy(true);
    setError(null);
    setDone(null);
    postJson(
      PASSWORD_CHANGE_PATH,
      {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
        totpCode: form.code.trim(),
      },
      passwordChangeDoneSchema,
      auth.csrfToken,
    )
      .then((r) => {
        setForm(EMPTY);
        setTouched(false);
        setDone(passwordChangedMessage(r.sessionsEnded));
        onChanged?.();
      })
      .catch((err: unknown) => {
        // Every code is used once: clear it so the next try takes a fresh one.
        setForm((f) => ({ ...f, code: '' }));
        setError(errorMessage(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const shownProblem = touched ? problem : null;
  return (
    <section
      className="mt-1 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-4"
      aria-label="Change password"
    >
      <p className="y-m">
        With your current password and an authenticator code. Every other session is signed out;
        this one stays.
      </p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            id={ids.current}
            label="Current password"
            type="password"
            autoComplete="current-password"
            maxLength={1024}
            value={form.currentPassword}
            onChange={(currentPassword) => {
              set({ currentPassword });
            }}
          />
          <Field
            id={ids.next}
            label="New password"
            hint={`At least ${String(MIN_PASSWORD_LENGTH)} characters`}
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={1024}
            value={form.newPassword}
            onChange={(newPassword) => {
              set({ newPassword });
            }}
          />
          <Field
            id={ids.repeat}
            label="Repeat the new password"
            type="password"
            autoComplete="new-password"
            maxLength={1024}
            value={form.repeat}
            onChange={(repeat) => {
              set({ repeat });
            }}
          />
          <Field
            id={ids.code}
            label="Authenticator code"
            hint="6 digits, or a recovery code"
            type="text"
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={40}
            value={form.code}
            onChange={(code) => {
              set({ code });
            }}
          />
        </div>
        <div className="y-acts">
          <button
            type="submit"
            className="y-btn"
            data-variant="primary"
            aria-busy={busy ? 'true' : undefined}
            disabled={busy}
            aria-describedby={shownProblem !== null || error !== null ? ids.error : undefined}
          >
            {busy ? 'Changing…' : 'Change password'}
          </button>
          {shownProblem !== null && error === null && (
            <p id={ids.error} className="y-err text-[13px]" role="alert">
              {shownProblem}
            </p>
          )}
        </div>
        {error !== null && (
          <p id={ids.error} role="alert" className="y-request" data-tone="bad">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{error}</span>
          </p>
        )}
        {done !== null && (
          <p role="status" className="y-request" data-tone="ok">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{done}</span>
          </p>
        )}
      </form>
    </section>
  );
}
