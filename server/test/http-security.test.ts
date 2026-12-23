import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/clock.js';
import { openDatabase } from '../src/db.js';
import { createLogger, redact } from '../src/logger.js';
import { CONTENT_SECURITY_POLICY } from '../src/security-headers.js';
import { createSessionStore, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from '../src/session-store.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  startHarness,
  type Harness,
  type TestResponse,
} from './helpers.js';

function expectSecurityHeaders(r: TestResponse): void {
  expect(r.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
  expect(r.headers['content-security-policy']).toBe(
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  expect(r.headers['x-content-type-options']).toBe('nosniff');
  expect(r.headers['referrer-policy']).toBe('no-referrer');
  expect(r.headers['cross-origin-opener-policy']).toBe('same-origin');
}

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

describe('security headers', () => {
  it('are on HTML, static, API, auth, health and error responses', async () => {
    const { cookie } = await createAccountAndLogin(h);
    const responses = await Promise.all([
      req(h.port, 'GET', '/'),
      req(h.port, 'GET', '/runs/01ABC'),
      req(h.port, 'GET', '/assets/app.js'),
      req(h.port, 'GET', '/assets/missing.js'),
      req(h.port, 'GET', '/healthz'),
      req(h.port, 'GET', '/auth/session'),
      req(h.port, 'GET', '/api/v1/turns', { headers: { cookie } }),
      req(h.port, 'GET', '/api/v1/turns'),
      req(h.port, 'GET', '/api/v1/nope', { headers: { cookie } }),
      req(h.port, 'DELETE', '/api/v1/turns', { headers: { cookie } }),
      req(h.port, 'POST', '/auth/login', { body: { password: 'x' } }),
      req(h.port, 'PUT', '/'),
    ]);
    expect(responses.map((r) => r.status)).toEqual([
      200, 200, 200, 404, 200, 200, 200, 401, 404, 405, 403, 405,
    ]);
    for (const r of responses) expectSecurityHeaders(r);
  });

  it('are on the incompatible-contract error page and on 500s', async () => {
    h.setStatus(() => Promise.resolve({ ok: true, value: '3.0.0' }));
    await h.deps.contract.check();
    const page = await req(h.port, 'GET', '/');
    expect(page.status).toBe(503);
    expectSecurityHeaders(page);
  });

  it('the HTML shell has no inline script or style', async () => {
    const r = await req(h.port, 'GET', '/activity');
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.body).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(r.body).not.toMatch(/<style/i);
    expect(r.body).not.toMatch(/\sstyle=/i);
  });

  it('refuses path traversal out of public/', async () => {
    const r = await req(h.port, 'GET', '/assets/..%2f..%2fetc%2fpasswd');
    expect(r.status).toBe(404);
  });
});

describe('session cookie', () => {
  it('has __Host- prefix, Secure, HttpOnly, SameSite=Strict and Path=/', async () => {
    const { hashPassword } = await import('../src/passwords.js');
    h.deps.accounts.replace({
      passwordHash: await hashPassword('correct horse battery'),
      totpSecret: 'A',
      recoveryCodeHashes: [],
      now: 0,
    });
    const r = await req(h.port, 'POST', '/auth/login', {
      headers: sameOrigin(h.port),
      body: { password: 'correct horse battery' },
    });
    const cookie = r.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^__Host-yuki_session=[A-Za-z0-9_-]{43};/);
    const attrs = cookie.split(';').map((s) => s.trim());
    expect(attrs).toContain('Secure');
    expect(attrs).toContain('HttpOnly');
    expect(attrs).toContain('SameSite=Strict');
    expect(attrs).toContain('Path=/');
    expect(cookie).not.toMatch(/Domain=/i);
    // The raw token is not stored, only its hash.
    const token = cookie.split(';')[0]!.split('=')[1]!;
    expect(JSON.stringify(h.deps.db.prepare('SELECT * FROM sessions').all())).not.toContain(token);
  });

  it('expires after 12 h idle and after 7 days absolute', () => {
    const clock = createManualClock(0);
    const sessions = createSessionStore({ db: openDatabase(':memory:'), clock });
    const a = sessions.create({ client: 'x', userAgent: 'y' });
    clock.advance(SESSION_IDLE_MS - 1000);
    expect(sessions.validate(a.token)).not.toBeNull();
    clock.advance(SESSION_IDLE_MS - 1000);
    expect(sessions.validate(a.token)).not.toBeNull();
    clock.advance(SESSION_IDLE_MS);
    expect(sessions.validate(a.token)).toBeNull();

    const b = sessions.create({ client: 'x', userAgent: 'y' });
    for (let t = 0; t < SESSION_ABSOLUTE_MS - 3_600_000; t += 3_600_000) {
      clock.advance(3_600_000);
      expect(sessions.validate(b.token)).not.toBeNull();
    }
    clock.advance(3_600_000);
    expect(sessions.validate(b.token)).toBeNull();
  });
});

describe('CSRF and Origin checks', () => {
  it('a session write needs the CSRF header and a same-origin request', async () => {
    const { cookie, csrf } = await createAccountAndLogin(h);
    const post = (headers: Record<string, string>) =>
      req(h.port, 'POST', '/auth/logout-all', { headers: { cookie, ...headers } });
    expect((await post({ ...sameOrigin(h.port) })).status).toBe(403); // no CSRF header
    expect((await post({ ...sameOrigin(h.port), 'x-csrf-token': 'wrong' })).status).toBe(403);
    expect((await post({ 'x-csrf-token': csrf })).status).toBe(403); // no Origin, no Sec-Fetch-Site
    expect((await post({ 'x-csrf-token': csrf, origin: 'https://evil.example' })).status).toBe(403);
    expect((await post({ 'x-csrf-token': csrf, origin: 'null' })).status).toBe(403);
    expect(
      (
        await post({
          'x-csrf-token': csrf,
          'sec-fetch-site': 'cross-site',
          origin: `http://127.0.0.1:${h.port}`,
        })
      ).status,
    ).toBe(403);
    expect((await post({ 'x-csrf-token': csrf, 'sec-fetch-site': 'same-site' })).status).toBe(403);
    // Origin alone (older browsers) is accepted when it matches the Host.
    expect(
      (await post({ 'x-csrf-token': csrf, origin: `http://127.0.0.1:${h.port}` })).status,
    ).toBe(200);
  });

  it('login needs a same-origin request', async () => {
    const r = await req(h.port, 'POST', '/auth/login', {
      headers: { origin: 'https://evil.example' },
      body: { password: 'x' },
    });
    expect(r.status).toBe(403);
    const r2 = await req(h.port, 'POST', '/auth/login', { body: { password: 'x' } });
    expect(r2.status).toBe(403);
  });

  it('writes are POST only', async () => {
    const { cookie } = await createAccountAndLogin(h);
    expect((await req(h.port, 'GET', '/auth/logout', { headers: { cookie } })).status).toBe(405);
    expect((await req(h.port, 'GET', '/auth/login')).status).toBe(405);
  });

  it('logout ends this session; logout-all ends every session', async () => {
    const a = await createAccountAndLogin(h);
    const b = await req(h.port, 'POST', '/auth/login', {
      headers: sameOrigin(h.port),
      body: { password: 'correct horse battery' },
    });
    const bCookie = String(b.headers['set-cookie']).split(';')[0]!;
    const sessions = await req(h.port, 'GET', '/auth/sessions', { headers: { cookie: a.cookie } });
    expect(sessions.json<{ items: unknown[] }>().items).toHaveLength(2);

    const out = await req(h.port, 'POST', '/auth/logout', {
      headers: { cookie: a.cookie, 'x-csrf-token': a.csrf, ...sameOrigin(h.port) },
    });
    expect(out.status).toBe(200);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    expect(
      (await req(h.port, 'GET', '/auth/sessions', { headers: { cookie: a.cookie } })).status,
    ).toBe(401);
    expect(
      (await req(h.port, 'GET', '/auth/sessions', { headers: { cookie: bCookie } })).status,
    ).toBe(200);

    const c = await createAccountAndLogin(h);
    await req(h.port, 'POST', '/auth/logout-all', {
      headers: { cookie: c.cookie, 'x-csrf-token': c.csrf, ...sameOrigin(h.port) },
    });
    expect(
      (await req(h.port, 'GET', '/auth/sessions', { headers: { cookie: bCookie } })).status,
    ).toBe(401);
    expect(h.deps.audit.list({ limit: 1 })[0]?.event).toBe('logout_all');
  });
});

describe('logging', () => {
  it('never logs passwords, tokens or cookies', async () => {
    const { cookie } = await createAccountAndLogin(h, 'secret passphrase 123');
    await req(h.port, 'GET', '/api/v1/turns?q=hello', { headers: { cookie } });
    const all = h.logs.join('');
    expect(all).not.toContain('secret passphrase 123');
    expect(all).not.toContain(cookie.split('=')[1]);
    expect(all).not.toContain('test-owner-token');
    expect(all).toContain('"path":"/api/v1/turns"');
  });

  it('redacts secret-looking keys', () => {
    expect(
      redact({ password: 'p', nested: { apiToken: 't', cookie: 'c', ok: 1 }, body: 'b' }),
    ).toEqual({
      password: '[redacted]',
      nested: { apiToken: '[redacted]', cookie: '[redacted]', ok: 1 },
      body: '[redacted]',
    });
    const lines: string[] = [];
    createLogger({ clock: createManualClock(0), write: (l) => lines.push(l) }).info('x', {
      authorization: 'Bearer abc',
    });
    expect(lines[0]).not.toContain('abc');
  });
});
