import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Hex SHA-256 of a UTF-8 string. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** `n` random bytes as base64url (no padding). */
export function randomToken(n = 32): string {
  return randomBytes(n).toString('base64url');
}

/**
 * Compares two strings in constant time (for equal lengths; differing lengths return false
 * after a dummy comparison so the timing does not reveal where they differ).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) {
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}
