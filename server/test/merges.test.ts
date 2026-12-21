import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, mergeActionParamsSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const APPLY = '/admin/merges/apply';
const REJECT = '/admin/merges/reject';
const MERGE = '01JMERGE000000000000000001';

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

describe('merge requests: access', () => {
  it.each([APPLY, REJECT])('%s needs a session (401)', async (path) => {
    const r = await req(h.port, 'POST', path, {
      headers: sameOrigin(h.port),
      body: { id: MERGE },
    });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it.each([APPLY, REJECT])(
    '%s refuses requests without the CSRF token or from another origin (403)',
    async (path) => {
      const body = { id: MERGE };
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
    expect((await get(APPLY)).status).toBe(405);
    expect((await get(REJECT)).status).toBe(405);
    expect((await get('/admin/merges/other')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post(APPLY, { id: MERGE });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/merges/apply and /reject', () => {
  it.each([
    [APPLY, 'merge_apply'],
    [REJECT, 'merge_reject'],
  ])(
    '%s writes a %s request with { id } without an authenticator code, kicks root and audits',
    async (path, action) => {
      const r = await post(path, { id: MERGE });
      expect(r.status).toBe(202);
      const { id } = r.json<{ id: string }>();
      const [row] = rows();
      const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
      expect(parsed).toEqual({
        id,
        action,
        params: { id: MERGE },
        requested_by: 'owner',
        created_at: new Date(START).toISOString(),
        status: 'pending',
      });
      expect(mergeActionParamsSchema.safeParse(parsed.params).success).toBe(true);
      expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
        new Date(START).toISOString(),
      );
      const audit = h.deps.audit.list({ limit: 10 });
      expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
      expect(audit[0]?.detail).toBe(`${action} ${id} ${MERGE}`);
      expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    },
  );

  it.each([
    ['no id', {}],
    ['an empty id', { id: '' }],
    ['an id with a path', { id: '../etc' }],
    ['a too long id', { id: 'a'.repeat(65) }],
    ['a numeric id', { id: 7 }],
    ['an extra key', { id: MERGE, reason: 'oops' }],
    ['an authenticator code', { id: MERGE, totpCode: '123456' }],
    ['null', null],
    ['an array', [MERGE]],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(APPLY, body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('merge_apply refused (invalid_params)');
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', REJECT, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify({ id: MERGE }),
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy for the same proposal while a request waits for root, not for another one', async () => {
    const first = await post(APPLY, { id: MERGE });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post(REJECT, { id: MERGE });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(`merge_reject refused (busy) ${MERGE}`);
    expect((await post(APPLY, { id: 'another-merge' })).status).toBe(202);
    expect(rows()).toHaveLength(2);

    writeResult(id, {
      action: 'merge_apply',
      status: 'applied',
      code: 'ok',
      message: `merge ${MERGE} applied`,
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ status: string; result: { code: string } }>()).toMatchObject({
      status: 'applied',
      result: { code: 'ok' },
    });
    expect((await post(REJECT, { id: MERGE })).status).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post(APPLY, { id: MERGE })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post(APPLY, { id: MERGE })).status).toBe(202);
  });

  it.each([
    ['unknown_merge', 'no open merge proposal with this id'],
    ['merge_failed', 'the kept memory is archived'],
  ])('shows a %s refusal with its message', async (code, message) => {
    const { id } = (await post(APPLY, { id: MERGE })).json<{ id: string }>();
    writeResult(id, {
      action: 'merge_apply',
      status: 'refused',
      code,
      message,
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ status: string; result: { code: string; message: string } }>(),
    ).toMatchObject({ status: 'refused', result: { code, message } });
  });
});
