import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/clock.js';
import { createRateLimiter } from '../src/rate-limiter.js';
import { hashPassword } from '../src/passwords.js';
import { totpCode } from '../src/totp.js';
import { hashRecoveryCode } from '../src/auth-service.js';
import { req, sameOrigin, startHarness, type Harness } from './helpers.js';

const PASSWORD = 'correct horse battery';

describe('rate limiter', () => {
  it('allows 5 per minute per key and recovers as the window slides', () => {
    const clock = createManualClock(0);
    const rl = createRateLimiter({ clock, limit: 5, windowMs: 60_000 });
    for (let i = 0; i < 5; i++) {
      expect(rl.hit('a').allowed).toBe(true);
      clock.advance(1000);
    }
    const sixth = rl.hit('a');
    expect(sixth).toEqual({ allowed: false, retryAfterSeconds: 55 });
    expect(rl.hit('b').allowed).toBe(true);
    clock.advance(55_000);
    expect(rl.hit('a').allowed).toBe(true);
  });
});

describe('login', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await startHarness();
    h.deps.accounts.replace({
      passwordHash: await hashPassword(PASSWORD),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      recoveryCodeHashes: [hashRecoveryCode('ABCDE-FGHJK')],
      now: h.clock.now(),
    });
  });
  afterEach(async () => {
    await h.close();
  });

  const login = (password: string) =>
    req(h.port, 'POST', '/auth/login', { headers: sameOrigin(h.port), body: { password } });

  it('logs in with the password only and audits it', async () => {
    const r = await login(PASSWORD);
    expect(r.status).toBe(200);
    expect(r.json<{ state: string }>().state).toBe('authenticated');
    expect(h.deps.audit.list({ limit: 1 })[0]?.event).toBe('login');
  });

  it('allows 5 attempts per minute per client address', async () => {
    for (let i = 0; i < 5; i++) expect((await login('wrong password!')).status).toBe(401);
    const limited = await login(PASSWORD);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.event).toBe('rate_limited');
    h.clock.advance(60_000);
    expect((await login(PASSWORD)).status).toBe(200);
  });

  it('locks the account for 15 minutes after 10 failures in a row', async () => {
    for (let i = 0; i < 9; i++) {
      expect((await login('wrong password!')).status).toBe(401);
      h.clock.advance(15_000); // stay under the per-address limit
    }
    const tenth = await login('wrong password!');
    expect(tenth.status).toBe(423);
    expect(tenth.headers['retry-after']).toBe('900');
    expect(h.deps.audit.list({ limit: 2 }).map((e) => e.event)).toEqual(['lockout', 'failure']);

    h.clock.advance(60_000);
    const locked = await login(PASSWORD);
    expect(locked.status).toBe(423);
    expect(h.deps.audit.list({ limit: 1 })[0]?.event).toBe('locked');

    h.clock.advance(14 * 60_000);
    expect((await login(PASSWORD)).status).toBe(200);
    expect(h.deps.accounts.get()?.failedStreak).toBe(0);
  });

  it('a success resets the failure streak', async () => {
    for (let i = 0; i < 4; i++) await login('wrong password!');
    expect(h.deps.accounts.get()?.failedStreak).toBe(4);
    expect((await login(PASSWORD)).status).toBe(200);
    expect(h.deps.accounts.get()?.failedStreak).toBe(0);
  });

  it('shows the audit to a logged-in session only', async () => {
    await login('wrong password!');
    const ok = await login(PASSWORD);
    const cookie = String(ok.headers['set-cookie']).split(';')[0]!;
    expect((await req(h.port, 'GET', '/auth/audit')).status).toBe(401);
    const audit = await req(h.port, 'GET', '/auth/audit', { headers: { cookie } });
    expect(audit.status).toBe(200);
    expect(audit.json<{ items: { event: string }[] }>().items.map((e) => e.event)).toEqual([
      'login',
      'failure',
    ]);
  });

  it('says when there is no account yet', async () => {
    h.deps.db.prepare('DELETE FROM account').run();
    const r = await login(PASSWORD);
    expect(r.status).toBe(409);
    expect(r.json().error.message).toContain('yukictl web setup');
    expect((await req(h.port, 'GET', '/auth/session')).json<{ state: string }>().state).toBe(
      'no_account',
    );
  });
});

describe('TOTP step-up (for W2 admin actions)', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await startHarness();
    h.deps.accounts.replace({
      passwordHash: 'x',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      recoveryCodeHashes: [hashRecoveryCode('ABCDE-FGHJK')],
      now: h.clock.now(),
    });
  });
  afterEach(async () => {
    await h.close();
  });
  const meta = { client: '127.0.0.1', userAgent: 'test' };

  it('accepts a current code once (no replay) and refuses a wrong one', () => {
    const code = totpCode('JBSWY3DPEHPK3PXP', h.clock.now());
    expect(h.deps.auth.verifyStepUp(code, meta)).toEqual({ ok: true, value: { method: 'totp' } });
    expect(h.deps.auth.verifyStepUp(code, meta)).toEqual({ ok: false, error: 'bad_code' });
    h.clock.advance(30_000);
    expect(h.deps.auth.verifyStepUp(totpCode('JBSWY3DPEHPK3PXP', h.clock.now()), meta).ok).toBe(
      true,
    );
    expect(h.deps.auth.verifyStepUp('12345', meta)).toEqual({ ok: false, error: 'bad_code' });
  });

  it('accepts each recovery code once', () => {
    expect(h.deps.auth.verifyStepUp('abcde fghjk', meta)).toEqual({
      ok: true,
      value: { method: 'recovery' },
    });
    expect(h.deps.auth.verifyStepUp('ABCDE-FGHJK', meta).ok).toBe(false);
    expect(h.deps.accounts.remainingRecoveryCodes()).toBe(0);
  });
});
