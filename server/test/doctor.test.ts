import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const RUN = '/admin/doctor/run';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (body: unknown) => req(h.port, 'POST', RUN, { headers: write(), body });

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

describe('doctor run: access', () => {
  it('needs a session (401)', async () => {
    const r = await req(h.port, 'POST', RUN, { headers: sameOrigin(h.port), body: {} });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('refuses requests without the CSRF token or from another origin (403)', async () => {
    const noCsrf = await req(h.port, 'POST', RUN, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: {},
    });
    expect(noCsrf.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', RUN, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body: {},
    });
    expect(otherOrigin.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('is POST only', async () => {
    expect((await get(RUN)).status).toBe(405);
    expect((await get('/admin/doctor')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post({});
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/doctor/run', () => {
  it('writes a doctor_run request with {} without an authenticator code, kicks root and audits', async () => {
    const r = await post({});
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'doctor_run',
      params: {},
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
    expect(audit[0]?.detail).toBe(`doctor_run ${id}`);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it.each([
    ['a parameter', { verbose: true }],
    ['an authenticator code', { totpCode: '123456' }],
    ['null', null],
    ['an array', []],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('doctor_run refused (invalid_params)');
  });

  it('is busy while a run waits for root, and shows the checks when it is done', async () => {
    const { id } = (await post({})).json<{ id: string }>();
    const again = await post({});
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('doctor_run refused (busy)');

    const checks = [
      { name: 'daemon running', ok: true },
      { name: 'backup recent', ok: true, warn: true, detail: 'last backup 3 days ago' },
      { name: 'api reachable', ok: false, detail: 'connection refused' },
    ];
    writeResult(id, {
      action: 'doctor_run',
      status: 'applied',
      code: 'ok',
      message: '2 passed, 1 failed, 1 warning(s)',
      processedAt: new Date(START + 20_000).toISOString(),
      checks,
      doctor: { passed: 2, failed: ['api reachable'] },
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json()).toMatchObject({
      status: 'applied',
      result: { code: 'ok', checks, doctor: { passed: 2, failed: ['api reachable'] } },
    });
    expect((await post({})).status).toBe(202);
  });

  it('lists only the doctor runs when the requests list is asked for that action', async () => {
    const { id } = (await post({})).json<{ id: string }>();
    const other = await req(h.port, 'POST', '/admin/backup/run', { headers: write(), body: {} });
    expect(other.status).toBe(202);
    const all = await get('/admin/requests');
    expect(all.json<{ items: unknown[] }>().items).toHaveLength(2);
    const only = await get('/admin/requests?action=doctor_run&limit=5');
    expect(only.status).toBe(200);
    expect(only.json<{ items: { id: string; action: string }[] }>().items).toEqual([
      expect.objectContaining({ id, action: 'doctor_run' }),
    ]);
    expect((await get('/admin/requests?action=no_such_action')).status).toBe(400);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post({})).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post({})).status).toBe(202);
  });
});
