import { z } from 'zod';

/*
 * Changing the password on the Account page: the same rule as setup and the reset command (at
 * least 12 characters), checked here first so the form can say what is wrong before sending; the
 * server checks again, with the current password and an authenticator code.
 */

/** The shortest password the server accepts (setup, reset and change). */
export const MIN_PASSWORD_LENGTH = 12;
/** The longest password the server accepts. */
export const MAX_PASSWORD_LENGTH = 1024;

/** The yuki-web endpoint that changes the password. */
export const PASSWORD_CHANGE_PATH = '/auth/password';

/** The answer of {@link PASSWORD_CHANGE_PATH}: how many other sessions were signed out. */
export const passwordChangeDoneSchema = z.object({ sessionsEnded: z.number() });
export type PasswordChangeDone = z.infer<typeof passwordChangeDoneSchema>;

/** What the change-password form holds. */
export interface PasswordChangeForm {
  currentPassword: string;
  newPassword: string;
  repeat: string;
  code: string;
}

/**
 * Why the form cannot be sent yet, or null when it can. Empty fields give a short prompt; the new
 * password must follow the rule, differ from the current one and be typed the same twice.
 */
export function passwordChangeProblem(f: PasswordChangeForm): string | null {
  if (f.currentPassword === '') return 'Enter your current password.';
  if (f.newPassword.length < MIN_PASSWORD_LENGTH)
    return `The new password needs at least ${String(MIN_PASSWORD_LENGTH)} characters.`;
  if (f.newPassword.length > MAX_PASSWORD_LENGTH)
    return `The new password can have at most ${String(MAX_PASSWORD_LENGTH)} characters.`;
  if (f.newPassword === f.currentPassword)
    return 'The new password is the same as the current one.';
  if (f.repeat !== f.newPassword) return 'The two new passwords do not match.';
  if (f.code.trim() === '') return 'Enter a code from your authenticator app (or a recovery code).';
  return null;
}

/** The line shown after a successful change. */
export function passwordChangedMessage(sessionsEnded: number): string {
  const ended =
    sessionsEnded === 0
      ? 'No other session was signed in.'
      : `${String(sessionsEnded)} other ${sessionsEnded === 1 ? 'session was' : 'sessions were'} signed out.`;
  return `Password changed. This browser stays signed in. ${ended}`;
}
