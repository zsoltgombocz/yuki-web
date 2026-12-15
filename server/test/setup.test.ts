import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { totpCode } from '../src/totp.js';
import { verifyPassword } from '../src/passwords.js';
import { hashRecoveryCode } from '../src/auth-service.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  startHarness,
  writeSetupToken,
  type Harness,
} from './helpers.js';

const TOKEN = 'setup-token-abcdefghijklmnopqrstuvwxyz012345';
const PASSWORD = 'a very good passphrase';

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

async function begin(token = TOKEN) {
  return req(h.port, 'POST', '/auth/setup/begin', { headers: sameOrigin(h.port), body: { token } });
}

async function complete(
  enrolmentId: string,
  secret: string,
  opts: { token?: string; password?: string; code?: string } = {},
) {
  return req(h.port, 'POST', '/auth/setup/complete', {
    headers: sameOrigin(h.port),
    body: {
      token: opts.token ?? TOKEN,
      enrolmentId,
      password: opts.password ?? PASSWORD,
      totpCode: opts.code ?? totpCode(secret, h.clock.now()),
    },
  });
}

describe('setup token', () => {
  it('sets the password, enrols TOTP, returns 10 recovery codes once and deletes the file', async () => {
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const b = await begin();
    expect(b.status).toBe(200);
    const enrol = b.json<{
      enrolmentId: string;
      secret: string;
      otpauthUri: string;
      purpose: string;
    }>();
    expect(enrol.purpose).toBe('setup');
    expect(enrol.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(enrol.otpauthUri).toContain(`secret=${enrol.secret}`);

    const c = await complete(enrol.enrolmentId, enrol.secret);
    expect(c.status).toBe(200);
    const { recoveryCodes } = c.json<{ recoveryCodes: string[] }>();
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect(existsSync(join(h.dataDir, 'setup-token'))).toBe(false);

    const account = h.deps.accounts.get();
    expect(account).not.toBeNull();
    expect(await verifyPassword(PASSWORD, account!.passwordHash)).toBe(true);
    expect(account!.totpSecret).toBe(enrol.secret);
    // Recovery codes are stored hashed only.
    const stored = h.deps.db.prepare('SELECT code_hash FROM recovery_codes').all() as {
      code_hash: string;
    }[];
    expect(stored.map((r) => r.code_hash).sort()).toEqual(
      recoveryCodes.map(hashRecoveryCode).sort(),
    );
    expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0]);

    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit[0]?.event).toBe('setup');

    // Login works with the new password.
    const login = await req(h.port, 'POST', '/auth/login', {
      headers: sameOrigin(h.port),
      body: { password: PASSWORD },
    });
    expect(login.status).toBe(200);
  });

  it('works only once', async () => {
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const enrol = (await begin()).json<{ enrolmentId: string; secret: string }>();
    expect((await complete(enrol.enrolmentId, enrol.secret)).status).toBe(200);
    const again = await begin();
    expect(again.status).toBe(400);
    expect(again.json().error.code).toBe('setup_missing');
    expect(again.json().error.message).toContain('yukictl web setup');
    const second = await complete(enrol.enrolmentId, enrol.secret);
    expect(second.status).toBe(400);
  });

  it('refuses an expired token, also between begin and complete', async () => {
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const enrol = (await begin()).json<{ enrolmentId: string; secret: string }>();
    h.clock.advance(30 * 60_000);
    const c = await complete(enrol.enrolmentId, enrol.secret);
    expect(c.status).toBe(410);
    expect(c.json().error.code).toBe('setup_expired');
    expect(c.json().error.message).toContain('expired');
    expect(h.deps.accounts.get()).toBeNull();
    expect((await begin()).status).toBe(410);
  });

  it('refuses a wrong token and a missing file with clear errors', async () => {
    const missing = await begin();
    expect(missing.status).toBe(400);
    expect(missing.json().error.code).toBe('setup_missing');
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const wrong = await begin(`${TOKEN}x`);
    expect(wrong.status).toBe(400);
    expect(wrong.json().error.code).toBe('setup_wrong');
    expect(existsSync(join(h.dataDir, 'setup-token'))).toBe(true);
    expect(h.deps.audit.list({ limit: 5 }).map((e) => e.event)).toContain('setup_failure');
  });

  it('refuses a short password and a wrong TOTP code without consuming the token', async () => {
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const enrol = (await begin()).json<{ enrolmentId: string; secret: string }>();
    const short = await complete(enrol.enrolmentId, enrol.secret, { password: 'elevenchars' });
    expect(short.json().error.code).toBe('weak_password');
    const badCode = await complete(enrol.enrolmentId, enrol.secret, {
      code: '000000' === totpCode(enrol.secret, h.clock.now()) ? '111111' : '000000',
    });
    expect(badCode.json().error.code).toBe('bad_totp');
    expect(existsSync(join(h.dataDir, 'setup-token'))).toBe(true);
    expect((await complete(enrol.enrolmentId, enrol.secret)).status).toBe(200);
  });

  it('reset replaces the password and the TOTP secret and ends every session', async () => {
    const { cookie } = await createAccountAndLogin(h);
    expect((await req(h.port, 'GET', '/auth/sessions', { headers: { cookie } })).status).toBe(200);
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000, purpose: 'reset' });
    const enrol = (await begin()).json<{ enrolmentId: string; secret: string; purpose: string }>();
    expect(enrol.purpose).toBe('reset');
    const c = await complete(enrol.enrolmentId, enrol.secret, { password: 'the new passphrase!' });
    expect(c.status).toBe(200);
    expect(String(c.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await req(h.port, 'GET', '/auth/sessions', { headers: { cookie } })).status).toBe(401);
    expect(h.deps.accounts.get()!.totpSecret).toBe(enrol.secret);
    expect(h.deps.audit.list({ limit: 1 })[0]?.event).toBe('reset');
  });

  it('needs a same-origin request', async () => {
    writeSetupToken(h.dataDir, TOKEN, { expiresAt: h.clock.now() + 30 * 60_000 });
    const r = await req(h.port, 'POST', '/auth/setup/begin', {
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      body: { token: TOKEN },
    });
    expect(r.status).toBe(403);
  });
});
