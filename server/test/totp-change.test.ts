import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashRecoveryCode, TOTP_CHANGE_TTL_MS } from '../src/auth-service.js';
import { totpCode } from '../src/totp.js';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

const OLD_SECRET = 'JBSWY3DPEHPK3PXP';
const PASSWORD = 'correct horse battery';
const OLD_RECOVERY = 'ABCDE-FGHJK';

let h: Harness;
let auth: { cookie: string; csrf: string };

const headers = (a = auth): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: a.cookie,
  'x-csrf-token': a.csrf,
});
const post = (path: string, body: unknown, a = auth) =>
  req(h.port, 'POST', path, { headers: headers(a), body });
const oldCode = (): string => totpCode(OLD_SECRET, h.clock.now());

interface Start {
  enrolmentId: string;
  secret: string;
  otpauthUri: string;
  expiresAt: number;
}

async function begin(body: Partial<{ password: string; totpCode: string }> = {}, a = auth) {
  return post('/auth/totp/change/begin', { password: PASSWORD, totpCode: oldCode(), ...body }, a);
}

async function complete(enrolmentId: string, code: string, a = auth) {
  return post('/auth/totp/change/complete', { enrolmentId, code }, a);
}

/** Logs in again from another browser. */
async function secondLogin(): Promise<{ cookie: string; csrf: string }> {
  const res = await req(h.port, 'POST', '/auth/login', {
    headers: sameOrigin(h.port),
    body: { password: PASSWORD },
  });
  const cookie = (res.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
  return { cookie, csrf: res.json<{ csrfToken: string }>().csrfToken };
}

const auditDetails = (): string[] =>
  h.deps.audit
    .list({ limit: 50 })
    .map((a) => `${a.event}: ${a.detail ?? ''}`)
    .reverse();

/** A step-up as an admin action does it (its own client key, so the HTTP calls' limit is untouched). */
const stepUp = (code: string) =>
  h.deps.auth.verifyStepUp(code, { client: 'step-up-check', userAgent: 'test' }, 'test');

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h, PASSWORD);
  h.deps.db
    .prepare('INSERT INTO recovery_codes (code_hash) VALUES (?)')
    .run(hashRecoveryCode(OLD_RECOVERY));
});
afterEach(async () => {
  await h.close();
});

describe('change authenticator: begin', () => {
  it('needs a session, the CSRF token and the same origin', async () => {
    const anon = await req(h.port, 'POST', '/auth/totp/change/begin', {
      headers: sameOrigin(h.port),
      body: { password: PASSWORD, totpCode: oldCode() },
    });
    expect(anon.status).toBe(401);
    const noCsrf = await req(h.port, 'POST', '/auth/totp/change/begin', {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: { password: PASSWORD, totpCode: oldCode() },
    });
    expect(noCsrf.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', '/auth/totp/change/begin', {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body: { password: PASSWORD, totpCode: oldCode() },
    });
    expect(otherOrigin.status).toBe(403);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('returns a new secret and otpauth URI after the password and a current code', async () => {
    const r = await begin();
    expect(r.status).toBe(200);
    const s = r.json<Start>();
    expect(s.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(s.secret).not.toBe(OLD_SECRET);
    expect(s.otpauthUri).toContain(`secret=${s.secret}`);
    expect(s.expiresAt).toBe(h.clock.now() + TOTP_CHANGE_TTL_MS);
    // Nothing changed yet.
    expect(h.deps.accounts.get()?.totpSecret).toBe(OLD_SECRET);
    expect(auditDetails().at(-1)).toBe('totp_change: started (confirmed with totp)');
  });

  it('accepts a recovery code instead of a current code, once', async () => {
    expect((await begin({ totpCode: OLD_RECOVERY })).status).toBe(200);
    expect((await begin({ totpCode: OLD_RECOVERY })).status).toBe(403);
  });

  it('refuses a wrong password without using up the code', async () => {
    const c = oldCode();
    const r = await begin({ password: 'not the password', totpCode: c });
    expect(r.status).toBe(403);
    expect(r.json().error.code).toBe('wrong_password');
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    expect((await begin({ totpCode: c })).status).toBe(200);
    expect(auditDetails()).toContain('totp_change_failure: wrong password');
  });

  it('refuses a wrong code and a replayed code', async () => {
    const wrong = await begin({ totpCode: '000000' });
    expect(wrong.status).toBe(403);
    expect(wrong.json().error.code).toBe('step_up_failed');
    const c = oldCode();
    expect((await begin({ totpCode: c })).status).toBe(200);
    const replay = await begin({ totpCode: c });
    expect(replay.status).toBe(403);
    expect(auditDetails()).toContain('totp_change_failure: code already used');
  });

  it('is rate limited', async () => {
    for (let i = 0; i < 5; i++) await begin({ totpCode: '000000' });
    const r = await begin();
    expect(r.status).toBe(429);
    expect(auditDetails().at(-1)).toBe('rate_limited: authenticator change');
  });

  it('never logs or audits the password, the codes or the secret', async () => {
    const c = oldCode();
    const s = (await begin({ totpCode: c })).json<Start>();
    const newCode = totpCode(s.secret, h.clock.now());
    const done = await complete(s.enrolmentId, newCode);
    const codes = done.json<{ recoveryCodes: string[] }>().recoveryCodes;
    const everything = [...h.logs, ...auditDetails()].join('\n');
    for (const secret of [PASSWORD, c, s.secret, newCode, s.enrolmentId, ...codes])
      expect(everything).not.toContain(secret);
  });
});

describe('change authenticator: complete', () => {
  it('swaps the secret, regenerates recovery codes and ends only the other sessions', async () => {
    const other = await secondLogin();
    expect(h.deps.sessions.list()).toHaveLength(2);
    const s = (await begin()).json<Start>();
    h.clock.advance(30_000);
    const newCode = totpCode(s.secret, h.clock.now());
    const r = await complete(s.enrolmentId, newCode);
    expect(r.status).toBe(200);
    const { recoveryCodes, sessionsEnded } = r.json<{
      recoveryCodes: string[];
      sessionsEnded: number;
    }>();
    expect(recoveryCodes).toHaveLength(10);
    expect(sessionsEnded).toBe(1);

    // This browser stays signed in; the other one is out.
    const mine = await req(h.port, 'GET', '/auth/session', { headers: { cookie: auth.cookie } });
    expect(mine.json<{ state: string }>().state).toBe('authenticated');
    const theirs = await req(h.port, 'GET', '/auth/session', { headers: { cookie: other.cookie } });
    expect(theirs.json<{ state: string }>().state).toBe('anonymous');

    const account = h.deps.accounts.get();
    expect(account?.totpSecret).toBe(s.secret);
    // The code that confirmed the new device cannot be used again.
    expect(stepUp(newCode).ok).toBe(false);
    h.clock.advance(30_000);
    // The old device and the old recovery code no longer work; the new ones do.
    expect(stepUp(oldCode()).ok).toBe(false);
    expect(stepUp(OLD_RECOVERY).ok).toBe(false);
    expect(stepUp(totpCode(s.secret, h.clock.now())).ok).toBe(true);
    expect(stepUp(recoveryCodes[0] ?? '').ok).toBe(true);
    expect(auditDetails()).toContain(
      'totp_change: authenticator replaced, new recovery codes, 1 other sessions ended',
    );
  });

  it('refuses a wrong code from the new device and keeps the change open', async () => {
    const s = (await begin()).json<Start>();
    const wrong = await complete(s.enrolmentId, totpCode(OLD_SECRET, h.clock.now() + 90_000));
    expect(wrong.status).toBe(400);
    expect(wrong.json().error.code).toBe('bad_totp');
    expect(h.deps.accounts.get()?.totpSecret).toBe(OLD_SECRET);
    expect(auditDetails()).toContain('totp_change_failure: wrong code from the new authenticator');
    expect((await complete(s.enrolmentId, totpCode(s.secret, h.clock.now()))).status).toBe(200);
  });

  it('expires after 10 minutes', async () => {
    const s = (await begin()).json<Start>();
    h.clock.advance(TOTP_CHANGE_TTL_MS);
    const r = await complete(s.enrolmentId, totpCode(s.secret, h.clock.now()));
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('unknown_enrolment');
    expect(h.deps.accounts.get()?.totpSecret).toBe(OLD_SECRET);
  });

  it('can only be finished by the session that started it, and only once', async () => {
    const other = await secondLogin();
    const s = (await begin()).json<Start>();
    const elsewhere = await complete(s.enrolmentId, totpCode(s.secret, h.clock.now()), other);
    expect(elsewhere.status).toBe(400);
    expect(elsewhere.json().error.code).toBe('unknown_enrolment');
    expect((await complete(s.enrolmentId, totpCode(s.secret, h.clock.now()))).status).toBe(200);
    h.clock.advance(30_000);
    const again = await complete(s.enrolmentId, totpCode(s.secret, h.clock.now()));
    expect(again.json().error.code).toBe('unknown_enrolment');
  });

  it('a new begin replaces the earlier change of the same session', async () => {
    const first = (await begin()).json<Start>();
    h.clock.advance(30_000);
    const second = (await begin()).json<Start>();
    expect(
      (await complete(first.enrolmentId, totpCode(first.secret, h.clock.now()))).json().error.code,
    ).toBe('unknown_enrolment');
    expect(
      (await complete(second.enrolmentId, totpCode(second.secret, h.clock.now()))).status,
    ).toBe(200);
  });
});
