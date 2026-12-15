import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** scrypt parameters (N = 2^15, r = 8, p = 1, 32-byte salt, 64-byte key). */
export const SCRYPT_PARAMS = { N: 2 ** 15, r: 8, p: 1, saltBytes: 32, keyBytes: 64 } as const;

/** The minimum password length. */
export const MIN_PASSWORD_LENGTH = 12;

// N=2^15, r=8 needs 32 MiB; Node's default maxmem is exactly 32 MiB, so allow more headroom.
const MAXMEM = 256 * SCRYPT_PARAMS.N * SCRYPT_PARAMS.r;

function derive(
  password: string,
  salt: Buffer,
  params: { N: number; r: number; p: number },
  len: number,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, len, { ...params, maxmem: MAXMEM }, (e, key) => {
      if (e) reject(e);
      else resolve(key);
    });
  });
}

/**
 * Hashes a password with scrypt. The result is self-describing:
 * `scrypt$N$r$p$<salt b64>$<key b64>`.
 */
export async function hashPassword(password: string): Promise<string> {
  const { N, r, p, saltBytes, keyBytes } = SCRYPT_PARAMS;
  const salt = randomBytes(saltBytes);
  const key = await derive(password, salt, { N, r, p }, keyBytes);
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** Checks a password against a {@link hashPassword} result, comparing in constant time. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nS, rS, pS, saltS, keyS] = parts as [string, string, string, string, string, string];
  const N = Number(nS);
  const r = Number(rS);
  const p = Number(pS);
  if (![N, r, p].every((x) => Number.isSafeInteger(x) && x > 0)) return false;
  const salt = Buffer.from(saltS, 'base64');
  const expected = Buffer.from(keyS, 'base64');
  if (expected.length === 0) return false;
  const key = await derive(password, salt, { N, r, p }, expected.length);
  return timingSafeEqual(key, expected);
}
