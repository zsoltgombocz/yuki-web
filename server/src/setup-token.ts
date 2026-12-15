import { readFileSync, unlinkSync } from 'node:fs';
import { z } from 'zod';
import { constantTimeEqual, sha256Hex } from './crypto-util.js';
import { err, ok, type Result } from './result.js';

/** What a setup token is for: first setup, or a password reset. Both (re)create the account. */
export type SetupPurpose = 'setup' | 'reset';

/**
 * The file root writes to `${YUKI_WEB_DATA}/setup-token` (owned by the web uid, mode 0600).
 * It holds only the token's SHA-256, never the token.
 */
export const setupTokenFileSchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  expiresAt: z.iso.datetime({ offset: true }),
  purpose: z.enum(['setup', 'reset']),
});

/** Why a setup token was refused. */
export type SetupTokenError = 'missing' | 'invalid_file' | 'expired' | 'wrong';

/** Human-readable messages for {@link SetupTokenError}. */
export const SETUP_TOKEN_MESSAGES: Record<SetupTokenError, string> = {
  missing:
    'No setup link is active. Run `sudo yukictl web setup` (or `sudo yukictl web reset-password`) on the server for a new one.',
  invalid_file: 'The setup token file is unreadable. Run `sudo yukictl web setup` again.',
  expired:
    'This setup link has expired (links last 30 minutes). Run `sudo yukictl web setup` again.',
  wrong: 'This setup link is not valid. Check that you copied the whole link, or create a new one.',
};

/** Access to the setup-token file. */
export interface SetupTokenFile {
  /**
   * Checks a token from the browser against the file: constant-time hash comparison and expiry.
   * Does not consume it.
   */
  verify(token: string, now: number): Result<{ purpose: SetupPurpose }, SetupTokenError>;
  /** Deletes the file (after a successful setup). @returns false when it could not be removed. */
  consume(): boolean;
}

/** Creates a {@link SetupTokenFile} for `path`. */
export function createSetupTokenFile(deps: { path: string }): SetupTokenFile {
  const { path } = deps;
  return {
    verify(token, now) {
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch (e) {
        return err((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid_file');
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return err('invalid_file');
      }
      const parsed = setupTokenFileSchema.safeParse(json);
      if (!parsed.success) return err('invalid_file');
      const hashOk = constantTimeEqual(sha256Hex(token), parsed.data.sha256.toLowerCase());
      if (!hashOk) return err('wrong');
      if (Date.parse(parsed.data.expiresAt) <= now) return err('expired');
      return ok({ purpose: parsed.data.purpose });
    },
    consume() {
      try {
        unlinkSync(path);
        return true;
      } catch {
        return false;
      }
    },
  };
}
