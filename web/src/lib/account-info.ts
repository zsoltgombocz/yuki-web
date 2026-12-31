import { z } from 'zod';
import type { StatusTone } from './runs';

/*
 * What the Account page shows about the account beyond the sessions: when the password was last
 * set, and how many recovery codes are left of the set made last (yuki-web's own server; never a
 * secret or a hash). New recovery codes on their own need an authenticator code.
 */

/** The yuki-web endpoint with the account's dates and recovery code count. */
export const ACCOUNT_INFO_PATH = '/auth/account';
/** The yuki-web endpoint that makes new recovery codes (with a step-up code). */
export const RECOVERY_CODES_PATH = '/auth/recovery-codes';

export const accountInfoSchema = z.object({
  passwordChangedAt: z.number(),
  recoveryCodesLeft: z.number().int().nonnegative(),
  recoveryCodesTotal: z.number().int().nonnegative(),
  recoveryCodesAt: z.number(),
});
export type AccountInfo = z.infer<typeof accountInfoSchema>;

/** The answer of {@link RECOVERY_CODES_PATH}: the new codes, shown once. */
export const newRecoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });

/** "7 of 10 left", with a tone: none left is bad, three or fewer a warning. */
export function recoveryCodesLeft(
  info: Pick<AccountInfo, 'recoveryCodesLeft' | 'recoveryCodesTotal'>,
): {
  label: string;
  tone: StatusTone;
} {
  const left = info.recoveryCodesLeft;
  if (info.recoveryCodesTotal === 0) return { label: 'none made', tone: 'warn' };
  return {
    label: `${String(left)} of ${String(info.recoveryCodesTotal)} left`,
    tone: left === 0 ? 'bad' : left <= 3 ? 'warn' : 'ok',
  };
}
