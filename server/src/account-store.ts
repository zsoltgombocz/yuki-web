import { z } from 'zod';
import type { Db } from './db.js';

/** The single owner account. */
export interface Account {
  passwordHash: string;
  totpSecret: string;
  /** The last TOTP step accepted (replay protection), or null. */
  totpLastStep: number | null;
  /** Failed logins in a row. */
  failedStreak: number;
  /** Locked until this time (ms), or null. */
  lockedUntil: number | null;
  createdAt: number;
  updatedAt: number;
}

/** Storage of the owner account and its recovery codes in web.db. */
export interface AccountStore {
  /** The account, or null before setup. */
  get(): Account | null;
  /**
   * Creates or replaces the account (setup and reset): new password and TOTP secret, cleared
   * lockout, recovery codes replaced by `recoveryCodeHashes`.
   */
  replace(input: {
    passwordHash: string;
    totpSecret: string;
    recoveryCodeHashes: readonly string[];
    now: number;
  }): void;
  /**
   * Replaces the TOTP secret (a new authenticator device): the last accepted step becomes the
   * step the new device confirmed with, and the recovery codes are replaced. The password stays.
   */
  replaceTotp(input: {
    totpSecret: string;
    totpLastStep: number;
    recoveryCodeHashes: readonly string[];
    now: number;
  }): void;
  /** Replaces the password hash (a password change); the TOTP secret and recovery codes stay. */
  setPasswordHash(passwordHash: string, now: number): void;
  /** Records the outcome of a login attempt. */
  setLoginState(state: { failedStreak: number; lockedUntil: number | null; now: number }): void;
  /** Stores the last accepted TOTP step. */
  setTotpLastStep(step: number, now: number): void;
  /** Marks a recovery code used. @returns false when the hash is unknown or already used. */
  useRecoveryCode(codeHash: string, now: number): boolean;
  /** How many recovery codes are still unused. */
  remainingRecoveryCodes(): number;
}

const rowSchema = z.object({
  password_hash: z.string(),
  totp_secret: z.string(),
  totp_last_step: z.number().int().nullable(),
  failed_streak: z.number().int(),
  locked_until: z.number().int().nullable(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});

/** Creates an {@link AccountStore} over web.db. */
export function createAccountStore(deps: { db: Db }): AccountStore {
  const { db } = deps;
  return {
    get() {
      const row: unknown = db.prepare('SELECT * FROM account WHERE id = 1').get();
      if (row === undefined) return null;
      const r = rowSchema.parse(row);
      return {
        passwordHash: r.password_hash,
        totpSecret: r.totp_secret,
        totpLastStep: r.totp_last_step,
        failedStreak: r.failed_streak,
        lockedUntil: r.locked_until,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    replace({ passwordHash, totpSecret, recoveryCodeHashes, now }) {
      db.transaction(() => {
        db.prepare('DELETE FROM account').run();
        db.prepare(
          `INSERT INTO account (id, password_hash, totp_secret, totp_last_step, failed_streak, locked_until, created_at, updated_at)
           VALUES (1, ?, ?, NULL, 0, NULL, ?, ?)`,
        ).run(passwordHash, totpSecret, now, now);
        db.prepare('DELETE FROM recovery_codes').run();
        const ins = db.prepare('INSERT INTO recovery_codes (code_hash) VALUES (?)');
        for (const h of recoveryCodeHashes) ins.run(h);
      })();
    },
    replaceTotp({ totpSecret, totpLastStep, recoveryCodeHashes, now }) {
      db.transaction(() => {
        db.prepare(
          'UPDATE account SET totp_secret = ?, totp_last_step = ?, updated_at = ? WHERE id = 1',
        ).run(totpSecret, totpLastStep, now);
        db.prepare('DELETE FROM recovery_codes').run();
        const ins = db.prepare('INSERT INTO recovery_codes (code_hash) VALUES (?)');
        for (const h of recoveryCodeHashes) ins.run(h);
      })();
    },
    setPasswordHash(passwordHash, now) {
      db.prepare('UPDATE account SET password_hash = ?, updated_at = ? WHERE id = 1').run(
        passwordHash,
        now,
      );
    },
    setLoginState({ failedStreak, lockedUntil, now }) {
      db.prepare(
        'UPDATE account SET failed_streak = ?, locked_until = ?, updated_at = ? WHERE id = 1',
      ).run(failedStreak, lockedUntil, now);
    },
    setTotpLastStep(step, now) {
      db.prepare('UPDATE account SET totp_last_step = ?, updated_at = ? WHERE id = 1').run(
        step,
        now,
      );
    },
    useRecoveryCode(codeHash, now) {
      const res = db
        .prepare('UPDATE recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL')
        .run(now, codeHash);
      return res.changes === 1;
    },
    remainingRecoveryCodes() {
      const row = db
        .prepare<[], { n: number }>(
          'SELECT COUNT(*) AS n FROM recovery_codes WHERE used_at IS NULL',
        )
        .get();
      return row?.n ?? 0;
    },
  };
}
