import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, promiseActionParamsSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const CLOSE = '/admin/promises/close';
const DROP = '/admin/promises/drop';
const PROMISE = '01JPROMISE0000000000000001';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (path: string, body: unknown) => req(h.port, 'POST', path, { headers: write(), body });

function rows(): Record<string, string>[] {
  const db = new Database(join(h.dataDir, 'requests.db'), { readonly: true });
  try {
    return db.prepare('SELECT * FROM requests').all() as Record<string, string>[];
  } catch {
    // No request was ever written, so there is no table yet.
    return [];
  } finally {
    db.close();
  }
}

function writeResult(id: string, body: Record<string, unknown>): void {
  mkdirSync(join(h.adminDir, 'results'), { recursive: true });
  writeFileSync(join(h.adminDir, 'results', `${id}.json`), JSON.stringify({ id, ...body }));
}

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

describe('promise requests: access', () => {
  it.each([CLOSE, DROP])('%s needs a session (401)', async (path) => {
    const r = await req(h.port, 'POST', path, {
      headers: sameOrigin(h.port),
      body: { id: PROMISE },
    });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it.each([CLOSE, DROP])(
    '%s refuses requests without the CSRF token or from another origin (403)',
    async (path) => {
      const body = { id: PROMISE };
      const noCsrf = await req(h.port, 'POST', path, {
        headers: { ...sameOrigin(h.port), cookie: auth.cookie },
        body,
      });
      expect(noCsrf.status).toBe(403);
      const crossSite = await req(h.port, 'POST', path, {
        headers: { ...write(), 'sec-fetch-site': 'cross-site' },
        body,
      });
      expect(crossSite.status).toBe(403);
      const otherOrigin = await req(h.port, 'POST', path, {
        headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
        body,
      });
      expect(otherOrigin.status).toBe(403);
      expect(rows()).toHaveLength(0);
    },
  );

  it('is POST only', async () => {
    expect((await get(CLOSE)).status).toBe(405);
    expect((await get(DROP)).status).toBe(405);
    expect((await get('/admin/promises/other')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post(DROP, { id: PROMISE });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/promises/close and /drop', () => {
  it.each([
    [CLOSE, 'promise_close'],
    [DROP, 'promise_drop'],
  ])(
    '%s writes a %s request with { id } without an authenticator code, kicks root and audits',
    async (path, action) => {
      const r = await post(path, { id: PROMISE });
      expect(r.status).toBe(202);
      const { id } = r.json<{ id: string }>();
      const [row] = rows();
      const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
      expect(parsed).toEqual({
        id,
        action,
        params: { id: PROMISE },
        requested_by: 'owner',
        created_at: new Date(START).toISOString(),
        status: 'pending',
      });
      expect(promiseActionParamsSchema.safeParse(parsed.params).success).toBe(true);
      expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
        new Date(START).toISOString(),
      );
      const audit = h.deps.audit.list({ limit: 10 });
      expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
      expect(audit[0]?.detail).toBe(`${action} ${id} ${PROMISE}`);
      expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    },
  );

  it.each([
    ['no id', {}],
    ['an empty id', { id: '' }],
    ['an id with a path', { id: '../etc' }],
    ['a too long id', { id: 'a'.repeat(65) }],
    ['an extra key', { id: PROMISE, reason: 'done' }],
    ['an authenticator code', { id: PROMISE, totpCode: '123456' }],
    ['null', null],
    ['an array', [PROMISE]],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(DROP, body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      'promise_drop refused (invalid_params)',
    );
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', CLOSE, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify({ id: PROMISE }),
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy for the same promise while a request waits for root, not for another one', async () => {
    const first = await post(CLOSE, { id: PROMISE });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post(DROP, { id: PROMISE });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `promise_drop refused (busy) ${PROMISE}`,
    );
    expect((await post(DROP, { id: 'another-promise' })).status).toBe(202);
    expect(rows()).toHaveLength(2);

    writeResult(id, {
      action: 'promise_close',
      status: 'applied',
      code: 'ok',
      message: 'promise closed',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ status: string; result: { code: string } }>()).toMatchObject({
      status: 'applied',
      result: { code: 'ok' },
    });
    expect((await post(DROP, { id: PROMISE })).status).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post(CLOSE, { id: PROMISE })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post(CLOSE, { id: PROMISE })).status).toBe(202);
  });

  it.each(['unknown_promise', 'promise_failed'])('shows a %s result', async (code) => {
    const { id } = (await post(DROP, { id: PROMISE })).json<{ id: string }>();
    writeResult(id, {
      action: 'promise_drop',
      status: code === 'unknown_promise' ? 'refused' : 'failed',
      code,
      message: 'no open promise with this id',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ result: { code: string } }>()).toMatchObject({ result: { code } });
  });
});
