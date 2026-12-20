import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, memoryRevertParamsSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const REVERT = '/admin/memories/revert';
const MEMORY = '01JMEMORY00000000000000001';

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

describe('memory revert: access', () => {
  it('needs a session (401)', async () => {
    const r = await req(h.port, 'POST', REVERT, {
      headers: sameOrigin(h.port),
      body: { id: MEMORY, rev: 2 },
    });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('refuses requests without the CSRF token or from another origin (403)', async () => {
    const body = { id: MEMORY, rev: 2 };
    const noCsrf = await req(h.port, 'POST', REVERT, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body,
    });
    expect(noCsrf.status).toBe(403);
    const wrongCsrf = await req(h.port, 'POST', REVERT, {
      headers: { ...write(), 'x-csrf-token': 'wrong' },
      body,
    });
    expect(wrongCsrf.status).toBe(403);
    const crossSite = await req(h.port, 'POST', REVERT, {
      headers: { ...write(), 'sec-fetch-site': 'cross-site' },
      body,
    });
    expect(crossSite.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', REVERT, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body,
    });
    expect(otherOrigin.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('is POST only', async () => {
    expect((await get(REVERT)).status).toBe(405);
    expect((await get('/admin/memories/other')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post(REVERT, { id: MEMORY, rev: 2 });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/memories/revert', () => {
  it('writes a memory_revert request with { id, rev } without an authenticator code, kicks root and audits', async () => {
    const r = await post(REVERT, { id: MEMORY, rev: 2 });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'memory_revert',
      params: { id: MEMORY, rev: 2 },
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(memoryRevertParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
    expect(audit[0]?.detail).toBe(`memory_revert ${id} ${MEMORY} rev 2`);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it.each([
    ['no id', { rev: 2 }],
    ['no rev', { id: MEMORY }],
    ['an empty id', { id: '', rev: 2 }],
    ['an id with a path', { id: '../etc', rev: 2 }],
    ['a too long id', { id: 'a'.repeat(65), rev: 2 }],
    ['rev 0', { id: MEMORY, rev: 0 }],
    ['a negative rev', { id: MEMORY, rev: -1 }],
    ['a fractional rev', { id: MEMORY, rev: 1.5 }],
    ['a rev as text', { id: MEMORY, rev: '2' }],
    ['a too high rev', { id: MEMORY, rev: 1_000_001 }],
    ['an extra key', { id: MEMORY, rev: 2, reason: 'oops' }],
    ['an authenticator code', { id: MEMORY, rev: 2, totpCode: '123456' }],
    ['null', null],
    ['an array', [MEMORY, 2]],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(REVERT, body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      'memory_revert refused (invalid_params)',
    );
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', REVERT, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify({ id: MEMORY, rev: 2 }),
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy for the same memory while a revert waits for root, not for another one', async () => {
    const first = await post(REVERT, { id: MEMORY, rev: 2 });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post(REVERT, { id: MEMORY, rev: 1 });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `memory_revert refused (busy) ${MEMORY}`,
    );
    expect((await post(REVERT, { id: 'another-memory', rev: 1 })).status).toBe(202);
    expect(rows()).toHaveLength(2);

    writeResult(id, {
      action: 'memory_revert',
      status: 'applied',
      code: 'ok',
      message: `memory ${MEMORY} reverted to rev 2`,
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ status: string; result: { code: string } }>()).toMatchObject({
      status: 'applied',
      result: { code: 'ok' },
    });
    expect((await post(REVERT, { id: MEMORY, rev: 1 })).status).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post(REVERT, { id: MEMORY, rev: 2 })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post(REVERT, { id: MEMORY, rev: 2 })).status).toBe(202);
  });

  it.each([
    ['unknown_memory', 'no revision 9 of this memory'],
    [
      'memory_failed',
      'rewrite_loses_lessons: reverting to rev 1 would leave out 1 distinct statement(s); lessons are never rewritten',
    ],
  ])('shows a %s refusal with its message', async (code, message) => {
    const { id } = (await post(REVERT, { id: MEMORY, rev: 1 })).json<{ id: string }>();
    writeResult(id, {
      action: 'memory_revert',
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
