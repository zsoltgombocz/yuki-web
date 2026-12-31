import { randomInt } from 'node:crypto';
import type { AccountStore } from './account-store.js';
import type { AuditStore } from './audit-store.js';
import type { Clock } from './clock.js';
import { randomToken, sha256Hex } from './crypto-util.js';
import type { Logger } from './logger.js';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from './passwords.js';
import type { RateLimiter } from './rate-limiter.js';
import { err, ok, type Result } from './result.js';
import type { SessionStore, ValidSession } from './session-store.js';
import type { SetupPurpose, SetupTokenError, SetupTokenFile } from './setup-token.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp.js';

/** Failures in a row before the account locks. */
export const LOCKOUT_AFTER_FAILURES = 10;
/** How long a lockout lasts. */
export const LOCKOUT_MS = 15 * 60 * 1000;
/** How many recovery codes setup creates. */
export const RECOVERY_CODE_COUNT = 10;
/** How long a started enrolment (secret shown, not yet confirmed) stays valid. */
const ENROLMENT_TTL_MS = 30 * 60 * 1000;
/** How long a started authenticator change (new secret shown, not yet confirmed) stays valid. */
export const TOTP_CHANGE_TTL_MS = 10 * 60 * 1000;
const MAX_PASSWORD_LENGTH = 1024;

/** Who is asking (for the audit and rate limits). */
export interface ClientMeta {
  client: string;
  userAgent: string;
}

/** Why a login failed. */
export type LoginError =
  | { code: 'rate_limited'; retryAfterSeconds: number }
  | { code: 'locked'; retryAfterSeconds: number }
  | { code: 'invalid' }
  | { code: 'no_account' };

/** Why a setup step failed. */
export type SetupError =
  | { code: 'rate_limited'; retryAfterSeconds: number }
  | { code: 'token'; reason: SetupTokenError }
  | { code: 'unknown_enrolment' }
  | { code: 'weak_password' }
  | { code: 'bad_totp' }
  | { code: 'token_file' };

/** Why a TOTP step-up failed. */
export type StepUpError = 'no_account' | 'bad_code' | 'rate_limited';

/** Why a step of an authenticator change failed. */
export type TotpChangeError =
  | { code: 'rate_limited'; retryAfterSeconds: number }
  | { code: 'no_account' }
  | { code: 'wrong_password' }
  /** The current code (or recovery code) is wrong or was already used. */
  | { code: 'bad_code' }
  /** The change expired, was replaced, or belongs to another session. */
  | { code: 'unknown_enrolment' }
  /** The code from the new device does not match. */
  | { code: 'bad_totp' };

/** Why a password change failed. */
export type PasswordChangeError =
  | { code: 'rate_limited'; retryAfterSeconds: number }
  | { code: 'no_account' }
  /** The new password breaks the rule (length). */
  | { code: 'weak_password' }
  /** The new password is the current one. */
  | { code: 'same_password' }
  | { code: 'wrong_password' }
  /** The code (or recovery code) is wrong or was already used. */
  | { code: 'bad_code' };

/** A started authenticator change: show the new secret, then confirm with a code from the new device. */
export interface TotpChangeStart {
  enrolmentId: string;
  secret: string;
  otpauthUri: string;
  /** When the change expires (ms). */
  expiresAt: number;
}

/** A started TOTP enrolment: show the QR code and the secret, then confirm with a code. */
export interface Enrolment {
  enrolmentId: string;
  purpose: SetupPurpose;
  secret: string;
  otpauthUri: string;
}

/** What the Account page shows about the account (never a secret or a hash). */
export interface AccountInfo {
  /** When the password was last set (a change, or the setup). */
  passwordChangedAt: number;
  /** Unused recovery codes, of how many were made, and when they were made. */
  recoveryCodesLeft: number;
  recoveryCodesTotal: number;
  recoveryCodesAt: number;
}

/** Login, setup (and reset) and the TOTP step-up for admin actions. */
export interface AuthService {
  /** Whether the owner account exists. */
  hasAccount(): boolean;
  /** What the Account page shows, or null before setup. */
  accountInfo(): AccountInfo | null;
  /**
   * New recovery codes on their own: after a step-up (a current code, or a recovery code, which
   * is used up like any), the old codes stop working and the new ones are shown once. The
   * password, the authenticator and the sessions stay.
   */
  newRecoveryCodes(
    code: string,
    meta: ClientMeta,
  ): Result<{ recoveryCodes: string[] }, StepUpError>;
  /** Password login with the per-address rate limit and the account lockout. */
  login(
    password: string,
    meta: ClientMeta,
  ): Promise<Result<{ token: string; session: ValidSession }, LoginError>>;
  /** Checks the setup token and starts a TOTP enrolment (does not consume the token). */
  setupBegin(token: string, meta: ClientMeta): Result<Enrolment, SetupError>;
  /**
   * Finishes setup: re-checks the token, the password rule and the TOTP code, deletes the token
   * file, (re)creates the account and ends every session.
   * @returns the recovery codes, shown once.
   */
  setupComplete(
    input: { token: string; enrolmentId: string; password: string; totpCode: string },
    meta: ClientMeta,
  ): Promise<Result<{ recoveryCodes: string[]; purpose: SetupPurpose }, SetupError>>;
  /**
   * TOTP step-up for admin actions: a current TOTP code (each time step usable once, also across
   * logins and earlier step-ups) or an unused recovery code. Success, failure and rate limiting
   * go to the audit; the code never does.
   * @param purpose what the step-up confirms (e.g. `persona_apply`), for the audit
   */
  verifyStepUp(
    code: string,
    meta: ClientMeta,
    purpose?: string,
  ): Result<{ method: 'totp' | 'recovery' }, StepUpError>;
  /**
   * Starts replacing the authenticator: checks the password and a current code (or a recovery
   * code, replay-protected like a step-up), then creates a new secret bound to this session for
   * {@link TOTP_CHANGE_TTL_MS}. Nothing changes until {@link totpChangeComplete}.
   */
  totpChangeBegin(
    input: { password: string; code: string; sessionId: string },
    meta: ClientMeta,
  ): Promise<Result<TotpChangeStart, TotpChangeError>>;
  /**
   * Finishes the change with a code from the new device: replaces the secret, regenerates the
   * recovery codes and ends every other session (the one with `keepToken` stays).
   * @returns the new recovery codes, shown once.
   */
  totpChangeComplete(
    input: { enrolmentId: string; code: string; sessionId: string; keepToken: string },
    meta: ClientMeta,
  ): Result<{ recoveryCodes: string[]; sessionsEnded: number }, TotpChangeError>;
  /**
   * Changes the password: checks the new password against the setup rule, then the current
   * password, then a current code (or a recovery code, replay-protected like a step-up), stores
   * the new hash and ends every other session (the one with `keepToken` stays). Attempts share
   * the step-up rate limit; the passwords and the code are never recorded.
   */
  passwordChange(
    input: { currentPassword: string; newPassword: string; code: string; keepToken: string },
    meta: ClientMeta,
  ): Promise<Result<{ sessionsEnded: number }, PasswordChangeError>>;
}

/** Dependencies of {@link createAuthService}. */
export interface AuthServiceDeps {
  clock: Clock;
  logger: Logger;
  accounts: AccountStore;
  sessions: SessionStore;
  audit: AuditStore;
  setupToken: SetupTokenFile;
  /** 5 attempts per minute per client address. */
  loginLimiter: RateLimiter;
  /** Limits setup attempts per client address. */
  setupLimiter: RateLimiter;
  /** Limits TOTP step-up attempts per client address (5 per minute). */
  stepUpLimiter: RateLimiter;
  /** The account label in authenticator apps. */
  issuer?: string;
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newRecoveryCode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += RECOVERY_ALPHABET.charAt(randomInt(RECOVERY_ALPHABET.length));
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Normalizes a typed recovery code (case, spaces and dashes) and hashes it. */
export function hashRecoveryCode(code: string): string {
  return sha256Hex(code.toUpperCase().replace(/[\s-]/g, ''));
}

/** Creates the {@link AuthService}. */
export function createAuthService(deps: AuthServiceDeps): AuthService {
  const { clock, accounts, sessions, audit, setupToken, logger } = deps;
  const issuer = deps.issuer ?? 'Yuki web';
  const enrolments = new Map<string, { secret: string; createdAt: number }>();
  /** Started authenticator changes by id; at most one per session. */
  const changes = new Map<string, { secret: string; createdAt: number; sessionId: string }>();

  const record = (
    event: Parameters<AuditStore['record']>[0]['event'],
    meta: ClientMeta,
    detail: string | null = null,
  ): void => {
    audit.record({
      time: clock.now(),
      event,
      client: meta.client,
      userAgent: meta.userAgent,
      detail,
    });
  };

  const pruneEnrolments = (now: number): void => {
    for (const [id, e] of enrolments)
      if (e.createdAt + ENROLMENT_TTL_MS <= now) enrolments.delete(id);
  };

  const pruneChanges = (now: number): void => {
    for (const [id, c] of changes) if (c.createdAt + TOTP_CHANGE_TTL_MS <= now) changes.delete(id);
  };

  /**
   * Checks a current TOTP code (a time step later than any accepted before) or an unused
   * recovery code, and uses it up. The code itself is never recorded.
   */
  const useCode = (
    code: string,
    now: number,
  ): { ok: true; method: 'totp' | 'recovery'; detail: string } | { ok: false; failure: string } => {
    const account = accounts.get();
    if (account === null) return { ok: false, failure: 'no account' };
    const clean = code.trim();
    if (/^\d{6}$/.test(clean.replace(/\s/g, ''))) {
      const step = verifyTotp(account.totpSecret, clean, now);
      if (step !== null && (account.totpLastStep === null || step > account.totpLastStep)) {
        accounts.setTotpLastStep(step, now);
        return { ok: true, method: 'totp', detail: 'totp' };
      }
      return { ok: false, failure: step !== null ? 'code already used' : 'wrong code' };
    }
    if (
      clean.length >= 10 &&
      clean.length <= 20 &&
      accounts.useRecoveryCode(hashRecoveryCode(clean), now)
    )
      return {
        ok: true,
        method: 'recovery',
        detail: `recovery code (${accounts.remainingRecoveryCodes()} left)`,
      };
    return { ok: false, failure: 'wrong code' };
  };

  return {
    hasAccount: () => accounts.get() !== null,

    async login(password, meta) {
      const limited = deps.loginLimiter.hit(meta.client);
      if (!limited.allowed) {
        record('rate_limited', meta, 'login');
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      }
      const account = accounts.get();
      if (account === null) return err({ code: 'no_account' });
      const now = clock.now();
      if (account.lockedUntil !== null && account.lockedUntil > now) {
        record('locked', meta);
        return err({
          code: 'locked',
          retryAfterSeconds: Math.ceil((account.lockedUntil - now) / 1000),
        });
      }
      const streak = account.lockedUntil !== null ? 0 : account.failedStreak;
      const good =
        password.length > 0 &&
        password.length <= MAX_PASSWORD_LENGTH &&
        (await verifyPassword(password, account.passwordHash));
      const after = clock.now();
      if (!good) {
        const failed = streak + 1;
        if (failed >= LOCKOUT_AFTER_FAILURES) {
          accounts.setLoginState({ failedStreak: 0, lockedUntil: after + LOCKOUT_MS, now: after });
          record('failure', meta, `${failed} in a row`);
          record('lockout', meta, `${LOCKOUT_MS / 60000} minutes`);
          logger.warn('account locked after failed logins', {
            client: meta.client,
            failures: failed,
          });
          return err({ code: 'locked', retryAfterSeconds: LOCKOUT_MS / 1000 });
        }
        accounts.setLoginState({ failedStreak: failed, lockedUntil: null, now: after });
        record('failure', meta, `${failed} in a row`);
        return err({ code: 'invalid' });
      }
      accounts.setLoginState({ failedStreak: 0, lockedUntil: null, now: after });
      const created = sessions.create(meta);
      record('login', meta);
      return ok(created);
    },

    setupBegin(token, meta) {
      const limited = deps.setupLimiter.hit(meta.client);
      if (!limited.allowed)
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      const now = clock.now();
      const v = setupToken.verify(token, now);
      if (!v.ok) {
        record('setup_failure', meta, v.error);
        return err({ code: 'token', reason: v.error });
      }
      pruneEnrolments(now);
      while (enrolments.size >= 5) {
        const first = enrolments.keys().next();
        if (first.done === true) break;
        enrolments.delete(first.value);
      }
      const secret = generateTotpSecret();
      const enrolmentId = randomToken(16);
      enrolments.set(enrolmentId, { secret, createdAt: now });
      return ok({
        enrolmentId,
        purpose: v.value.purpose,
        secret,
        otpauthUri: otpauthUri(secret, 'owner', issuer),
      });
    },

    async setupComplete(input, meta) {
      const limited = deps.setupLimiter.hit(meta.client);
      if (!limited.allowed)
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      const now = clock.now();
      const first = setupToken.verify(input.token, now);
      if (!first.ok) {
        record('setup_failure', meta, first.error);
        return err({ code: 'token', reason: first.error });
      }
      pruneEnrolments(now);
      const enrolment = enrolments.get(input.enrolmentId);
      if (enrolment === undefined) return err({ code: 'unknown_enrolment' });
      if (
        input.password.length < MIN_PASSWORD_LENGTH ||
        input.password.length > MAX_PASSWORD_LENGTH
      ) {
        return err({ code: 'weak_password' });
      }
      const step = verifyTotp(enrolment.secret, input.totpCode, now);
      if (step === null) return err({ code: 'bad_totp' });

      const passwordHash = await hashPassword(input.password);

      // From here on everything is synchronous, so two requests cannot both use the token.
      const at = clock.now();
      const again = setupToken.verify(input.token, at);
      if (!again.ok) {
        record('setup_failure', meta, again.error);
        return err({ code: 'token', reason: again.error });
      }
      if (!enrolments.delete(input.enrolmentId)) return err({ code: 'unknown_enrolment' });
      if (!setupToken.consume()) {
        logger.error('could not delete the setup token file; setup refused');
        return err({ code: 'token_file' });
      }
      const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
      accounts.replace({
        passwordHash,
        totpSecret: enrolment.secret,
        recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
        now: at,
      });
      accounts.setTotpLastStep(step, at);
      const ended = sessions.revokeAll();
      enrolments.clear();
      const purpose = again.value.purpose;
      record(purpose, meta, ended > 0 ? `${ended} sessions ended` : null);
      logger.info('owner account set up', { purpose, sessionsEnded: ended });
      return ok({ recoveryCodes, purpose });
    },

    accountInfo() {
      const account = accounts.get();
      if (account === null) return null;
      const codes = accounts.recoveryCodeCount();
      return {
        passwordChangedAt: account.passwordChangedAt,
        recoveryCodesLeft: codes.left,
        recoveryCodesTotal: codes.total,
        recoveryCodesAt: account.recoveryCodesAt,
      };
    },
    newRecoveryCodes(code, meta) {
      const step = this.verifyStepUp(code, meta, 'new recovery codes');
      if (!step.ok) return step;
      const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
      accounts.replaceRecoveryCodes(recoveryCodes.map(hashRecoveryCode), clock.now());
      record('recovery_codes_new', meta, `${String(recoveryCodes.length)} new codes`);
      logger.info('new recovery codes made', { count: recoveryCodes.length });
      return ok({ recoveryCodes });
    },
    verifyStepUp(code, meta, purpose) {
      const why = purpose === undefined ? '' : ` for ${purpose}`;
      const limited = deps.stepUpLimiter.hit(meta.client);
      if (!limited.allowed) {
        record('rate_limited', meta, `step-up${why}`);
        return err('rate_limited');
      }
      if (accounts.get() === null) return err('no_account');
      const used = useCode(code, clock.now());
      if (used.ok) {
        record('step_up', meta, `${used.detail}${why}`);
        return ok({ method: used.method });
      }
      record('step_up_failure', meta, `${used.failure}${why}`);
      return err('bad_code');
    },

    async totpChangeBegin(input, meta) {
      const limited = deps.stepUpLimiter.hit(meta.client);
      if (!limited.allowed) {
        record('rate_limited', meta, 'authenticator change');
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      }
      const account = accounts.get();
      if (account === null) return err({ code: 'no_account' });
      const good =
        input.password.length > 0 &&
        input.password.length <= MAX_PASSWORD_LENGTH &&
        (await verifyPassword(input.password, account.passwordHash));
      if (!good) {
        record('totp_change_failure', meta, 'wrong password');
        return err({ code: 'wrong_password' });
      }
      // Checked after the password, so a wrong password does not use up a good code.
      const now = clock.now();
      const used = useCode(input.code, now);
      if (!used.ok) {
        record('totp_change_failure', meta, used.failure);
        return err({ code: 'bad_code' });
      }
      pruneChanges(now);
      for (const [id, c] of changes) if (c.sessionId === input.sessionId) changes.delete(id);
      while (changes.size >= 5) {
        const first = changes.keys().next();
        if (first.done === true) break;
        changes.delete(first.value);
      }
      const secret = generateTotpSecret();
      const enrolmentId = randomToken(16);
      changes.set(enrolmentId, { secret, createdAt: now, sessionId: input.sessionId });
      record('totp_change', meta, `started (confirmed with ${used.detail})`);
      return ok({
        enrolmentId,
        secret,
        otpauthUri: otpauthUri(secret, 'owner', issuer),
        expiresAt: now + TOTP_CHANGE_TTL_MS,
      });
    },

    totpChangeComplete(input, meta) {
      const limited = deps.stepUpLimiter.hit(meta.client);
      if (!limited.allowed) {
        record('rate_limited', meta, 'authenticator change');
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      }
      if (accounts.get() === null) return err({ code: 'no_account' });
      const now = clock.now();
      pruneChanges(now);
      const change = changes.get(input.enrolmentId);
      if (change?.sessionId !== input.sessionId) {
        record('totp_change_failure', meta, 'unknown or expired change');
        return err({ code: 'unknown_enrolment' });
      }
      const step = verifyTotp(change.secret, input.code, now);
      if (step === null) {
        // The change stays open: the next code from the new device can still finish it.
        record('totp_change_failure', meta, 'wrong code from the new authenticator');
        return err({ code: 'bad_totp' });
      }
      changes.delete(input.enrolmentId);
      const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
      accounts.replaceTotp({
        totpSecret: change.secret,
        totpLastStep: step,
        recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
        now,
      });
      const sessionsEnded = sessions.revokeOthers(input.keepToken);
      record(
        'totp_change',
        meta,
        `authenticator replaced, new recovery codes, ${sessionsEnded} other sessions ended`,
      );
      logger.info('authenticator replaced', { sessionsEnded });
      return ok({ recoveryCodes, sessionsEnded });
    },

    async passwordChange(input, meta) {
      const limited = deps.stepUpLimiter.hit(meta.client);
      if (!limited.allowed) {
        record('rate_limited', meta, 'password change');
        return err({ code: 'rate_limited', retryAfterSeconds: limited.retryAfterSeconds });
      }
      const account = accounts.get();
      if (account === null) return err({ code: 'no_account' });
      // The rule first: a refused new password neither tries the current one nor uses up a code.
      if (
        input.newPassword.length < MIN_PASSWORD_LENGTH ||
        input.newPassword.length > MAX_PASSWORD_LENGTH
      ) {
        record('password_change_failure', meta, 'new password too short or too long');
        return err({ code: 'weak_password' });
      }
      if (input.newPassword === input.currentPassword) {
        record('password_change_failure', meta, 'new password is the current one');
        return err({ code: 'same_password' });
      }
      const good =
        input.currentPassword.length > 0 &&
        input.currentPassword.length <= MAX_PASSWORD_LENGTH &&
        (await verifyPassword(input.currentPassword, account.passwordHash));
      if (!good) {
        record('password_change_failure', meta, 'wrong password');
        return err({ code: 'wrong_password' });
      }
      // Checked after the password, so a wrong password does not use up a good code.
      const used = useCode(input.code, clock.now());
      if (!used.ok) {
        record('password_change_failure', meta, used.failure);
        return err({ code: 'bad_code' });
      }
      const passwordHash = await hashPassword(input.newPassword);
      const now = clock.now();
      accounts.setPasswordHash(passwordHash, now);
      const sessionsEnded = sessions.revokeOthers(input.keepToken);
      record(
        'password_changed',
        meta,
        `confirmed with ${used.detail}, ${sessionsEnded} other sessions ended`,
      );
      logger.info('password changed', { sessionsEnded });
      return ok({ sessionsEnded });
    },
  };
}
