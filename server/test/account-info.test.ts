import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccountStore } from '../src/account-store.js';
import { hashRecoveryCode } from '../src/auth-service.js';
import { openDatabase } from '../src/db.js';
import { totpCode } from '../src/totp.js';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

const SECRET = 'JBSWY3DPEHPK3PXP';
const PASSWORD = 'correct horse battery';

let h: Harness;
let auth: { cookie: string; csrf: string };

const headers = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const code = (): string => totpCode(SECRET, h.clock.now());
const info = () => req(h.port, 'GET', '/auth/account', { headers: { cookie: auth.cookie } });

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h, PASSWORD);
  const ins = h.deps.db.prepare('INSERT INTO recovery_codes (code_hash) VALUES (?)');
  for (const c of ['AAAAA-BBBBB', 'CCCCC-DDDDD', 'EEEEE-FFFFF']) ins.run(hashRecoveryCode(c));
});
afterEach(async () => {
  await h.close();
});

describe('the account page facts', () => {
  it('needs a session and tells codes left of made and when the password was set, never a secret', async () => {
    const anon = await req(h.port, 'GET', '/auth/account');
    expect(anon.status).toBe(401);
    const setAt = h.clock.now();
    h.deps.accounts.useRecoveryCode(hashRecoveryCode('AAAAA-BBBBB'), setAt);
    const res = await info();
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({
      passwordChangedAt: setAt,
      recoveryCodesLeft: 2,
      recoveryCodesTotal: 3,
      recoveryCodesAt: setAt,
    });
    expect(res.body).not.toContain(SECRET);
  });

  it('an account from before the change dates falls back to its creation time', () => {
    const db = openDatabase(':memory:');
    db.prepare(
      `INSERT INTO account (id, password_hash, totp_secret, failed_streak, created_at, updated_at)
       VALUES (1, 'x', 'y', 0, 1000, 2000)`,
    ).run();
    const account = createAccountStore({ db }).get();
    expect(account?.passwordChangedAt).toBe(1000);
    expect(account?.recoveryCodesAt).toBe(1000);
    db.close();
  });
});

describe('new recovery codes on their own', () => {
  it('needs the CSRF token and a current code; replaces every code and keeps the session', async () => {
    const noCsrf = await req(h.port, 'POST', '/auth/recovery-codes', {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: { totpCode: code() },
    });
    expect(noCsrf.status).toBe(403);
    const wrong = await req(h.port, 'POST', '/auth/recovery-codes', {
      headers: headers(),
      body: { totpCode: '000000' },
    });
    expect(wrong.status).toBe(403);
    expect(wrong.json<{ error: { code: string } }>().error.code).toBe('step_up_failed');

    h.clock.advance(60_000);
    const res = await req(h.port, 'POST', '/auth/recovery-codes', {
      headers: headers(),
      body: { totpCode: code() },
    });
    expect(res.status).toBe(200);
    const codes = res.json<{ recoveryCodes: string[] }>().recoveryCodes;
    expect(codes).toHaveLength(10);
    // The old codes stop working; the new ones are counted from now.
    expect(h.deps.accounts.useRecoveryCode(hashRecoveryCode('CCCCC-DDDDD'), h.clock.now())).toBe(
      false,
    );
    const after = (await info()).json<{ recoveryCodesLeft: number; recoveryCodesAt: number }>();
    expect(after.recoveryCodesLeft).toBe(10);
    expect(after.recoveryCodesAt).toBe(h.clock.now());
    // The audit says new codes were made, never the codes themselves.
    const audit = h.deps.audit.list({ limit: 20 }).map((a) => `${a.event} ${a.detail ?? ''}`);
    expect(audit.some((l) => l.startsWith('recovery_codes_new'))).toBe(true);
    expect(audit.join('\n')).not.toContain(codes[0] ?? 'none');
  });
});
