import { describe, expect, it } from 'vitest';
import { hashPassword, SCRYPT_PARAMS, verifyPassword } from '../src/passwords.js';

describe('scrypt passwords', () => {
  it('round-trips and rejects a wrong password', async () => {
    const stored = await hashPassword('a long passphrase for Morgan');
    expect(await verifyPassword('a long passphrase for Morgan', stored)).toBe(true);
    expect(await verifyPassword('a long passphrase for Taylor', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  it('uses N=2^15, r=8, p=1, a 32-byte salt and a 64-byte key', async () => {
    const stored = await hashPassword('another passphrase');
    const [scheme, n, r, p, salt, key] = stored.split('$');
    expect(scheme).toBe('scrypt');
    expect(Number(n)).toBe(32768);
    expect(Number(r)).toBe(SCRYPT_PARAMS.r);
    expect(Number(p)).toBe(SCRYPT_PARAMS.p);
    expect(Buffer.from(salt!, 'base64')).toHaveLength(32);
    expect(Buffer.from(key!, 'base64')).toHaveLength(64);
  });

  it('salts every hash differently', async () => {
    expect(await hashPassword('same password here')).not.toBe(
      await hashPassword('same password here'),
    );
  });

  it('refuses malformed stored values', async () => {
    expect(await verifyPassword('x', 'plain')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$a$b$c$d$e')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$32768$8$1$AAAA$')).toBe(false);
  });
});
