import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashRecoveryCode } from '../src/auth-service.js';
import { totpCode } from '../src/totp.js';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

const SECRET = 'JBSWY3DPEHPK3PXP';
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'Morgan walks the tide line at dawn';
const RECOVERY = 'ABCDE-FGHJK';
const PATH = '/auth/password';

let h: Harness;
let auth: { cookie: string; csrf: string };

const headers = (a = auth): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: a.cookie,
  'x-csrf-token': a.csrf,
});
const code = (): string => totpCode(SECRET, h.clock.now());

function change(
  body: Partial<{ currentPassword: string; newPassword: string; totpCode: string }> = {},
  a = auth,
) {
  return req(h.port, 'POST', PATH, {
    headers: headers(a),
    body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, totpCode: code(), ...body },
  });
}

function login(password: string) {
  return req(h.port, 'POST', '/auth/login', {
    headers: sameOrigin(h.port),
    body: { password },
  });
}

/** Logs in again from another browser. */
async function secondLogin(): Promise<{ cookie: string; csrf: string }> {
  const res = await login(PASSWORD);
  const cookie = (res.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
  return { cookie, csrf: res.json<{ csrfToken: string }>().csrfToken };
}

const auditDetails = (): string[] =>
  h.deps.audit
    .list({ limit: 50 })
    .map((a) => `${a.event}: ${a.detail ?? ''}`)
    .reverse();

const hash = (): string | undefined => h.deps.accounts.get()?.passwordHash;

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h, PASSWORD);
  h.deps.db
    .prepare('INSERT INTO recovery_codes (code_hash) VALUES (?)')
    .run(hashRecoveryCode(RECOVERY));
});
afterEach(async () => {
  await h.close();
});

describe('change password: access', () => {
  it('needs a session, the CSRF token and the same origin', async () => {
    const before = hash();
    const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, totpCode: code() };
    const anon = await req(h.port, 'POST', PATH, { headers: sameOrigin(h.port), body });
    expect(anon.status).toBe(401);
    const noCsrf = await req(h.port, 'POST', PATH, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body,
    });
    expect(noCsrf.status).toBe(403);
    const wrongCsrf = await req(h.port, 'POST', PATH, {
      headers: { ...headers(), 'x-csrf-token': 'wrong' },
      body,
    });
    expect(wrongCsrf.status).toBe(403);
    const crossSite = await req(h.port, 'POST', PATH, {
      headers: { ...headers(), 'sec-fetch-site': 'cross-site' },
      body,
    });
    expect(crossSite.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', PATH, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body,
    });
    expect(otherOrigin.status).toBe(403);
    expect(hash()).toBe(before);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('is POST only', async () => {
    const r = await req(h.port, 'GET', PATH, { headers: { cookie: auth.cookie } });
    expect(r.status).toBe(405);
  });

  it('refuses a malformed body', async () => {
    const r = await req(h.port, 'POST', PATH, {
      headers: headers(),
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(r.status).toBe(400);
  });
});

describe('change password: refusals', () => {
  it('refuses a wrong current password without using up the code', async () => {
    const before = hash();
    const c = code();
    const r = await change({ currentPassword: 'not the password', totpCode: c });
    expect(r.status).toBe(403);
    expect(r.json().error.code).toBe('wrong_password');
    expect(hash()).toBe(before);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    expect(auditDetails()).toContain('password_change_failure: wrong password');
  });

  it('refuses a wrong code and a replayed code', async () => {
    const before = hash();
    const wrong = await change({ totpCode: '000000' });
    expect(wrong.status).toBe(403);
    expect(wrong.json().error.code).toBe('step_up_failed');
    expect(hash()).toBe(before);

    // Use the current step for a step-up first, then try it again here.
    const c = code();
    expect(h.deps.auth.verifyStepUp(c, { client: 'elsewhere', userAgent: 'test' }).ok).toBe(true);
    const replay = await change({ totpCode: c });
    expect(replay.status).toBe(403);
    expect(replay.json().error.code).toBe('step_up_failed');
    expect(hash()).toBe(before);
    expect(auditDetails()).toContain('password_change_failure: code already used');
  });

  it.each([
    ['too short', 'short pass'],
    ['too long', 'x'.repeat(1025)],
  ])('refuses a %s new password before checking anything else', async (_label, newPassword) => {
    const before = hash();
    const r = await change({ newPassword });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe(newPassword.length > 1024 ? 'bad_request' : 'weak_password');
    expect(hash()).toBe(before);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('refuses the current password as the new one', async () => {
    const r = await change({ newPassword: PASSWORD });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('same_password');
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('is rate limited', async () => {
    for (let i = 0; i < 5; i++) await change({ currentPassword: 'not the password' });
    const r = await change();
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();
    expect(auditDetails().at(-1)).toBe('rate_limited: password change');
  });
});

describe('change password: success', () => {
  it('stores the new password, ends only the other sessions and audits it', async () => {
    const other = await secondLogin();
    expect(h.deps.sessions.list()).toHaveLength(2);
    const before = hash();

    const r = await change();
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ sessionsEnded: 1 });
    expect(hash()).not.toBe(before);
    expect(hash()?.startsWith('scrypt$')).toBe(true);
    expect(h.deps.accounts.get()?.totpLastStep).not.toBeNull();

    // This browser stays logged in; the other one is logged out.
    const mine = await req(h.port, 'GET', '/auth/session', { headers: { cookie: auth.cookie } });
    expect(mine.json()).toMatchObject({ state: 'authenticated' });
    const theirs = await req(h.port, 'GET', '/auth/session', { headers: { cookie: other.cookie } });
    expect(theirs.json()).toMatchObject({ state: 'anonymous' });

    expect((await login(PASSWORD)).status).toBe(401);
    expect((await login(NEW_PASSWORD)).status).toBe(200);
    expect(auditDetails()).toContain(
      'password_changed: confirmed with totp, 1 other sessions ended',
    );
  });

  it('accepts a recovery code instead of the authenticator code', async () => {
    const r = await change({ totpCode: RECOVERY });
    expect(r.status).toBe(200);
    expect(h.deps.accounts.remainingRecoveryCodes()).toBe(0);
    expect((await login(NEW_PASSWORD)).status).toBe(200);
  });

  it('never logs or audits the passwords or the code', async () => {
    const c = code();
    expect((await change({ totpCode: c })).status).toBe(200);
    await change({ currentPassword: 'a wrong guess here', totpCode: '000000' });
    const everything = [...h.logs, ...auditDetails()].join('\n');
    for (const secret of [PASSWORD, NEW_PASSWORD, c, 'a wrong guess here'])
      expect(everything).not.toContain(secret);
  });
});
