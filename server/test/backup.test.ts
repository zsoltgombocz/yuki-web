import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, backupRunParamsSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const PATH = '/admin/backup/run';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (body: unknown) => req(h.port, 'POST', PATH, { headers: write(), body });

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

describe('backup request: access', () => {
  it('needs a session (401)', async () => {
    const r = await req(h.port, 'POST', PATH, { headers: sameOrigin(h.port), body: {} });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('refuses requests without the CSRF token or from another origin (403)', async () => {
    const noCsrf = await req(h.port, 'POST', PATH, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: {},
    });
    expect(noCsrf.status).toBe(403);
    const wrongCsrf = await req(h.port, 'POST', PATH, {
      headers: { ...write(), 'x-csrf-token': 'nope' },
      body: {},
    });
    expect(wrongCsrf.status).toBe(403);
    const crossSite = await req(h.port, 'POST', PATH, {
      headers: { ...write(), 'sec-fetch-site': 'cross-site' },
      body: {},
    });
    expect(crossSite.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', PATH, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body: {},
    });
    expect(otherOrigin.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('is POST only', async () => {
    expect((await get(PATH)).status).toBe(405);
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

describe('POST /admin/backup/run', () => {
  it('writes a backup_run request with {} without an authenticator code, kicks root and audits', async () => {
    const r = await post({});
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'backup_run',
      params: {},
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(backupRunParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );

    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
    expect(audit[0]?.detail).toBe(`backup_run ${id}`);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();

    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ action: string; status: string }>()).toMatchObject({
      action: 'backup_run',
      status: 'pending',
    });
  });

  it.each([
    ['an extra key', { force: true }],
    ['an authenticator code', { totpCode: '123456' }],
    ['null', null],
    ['an array', []],
    ['a string', 'run'],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('backup_run refused (invalid_params)');
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', PATH, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: '{}',
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy while a backup request waits for root, and free again once root answered', async () => {
    const first = await post({});
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const busy = await post({});
    expect(busy.status).toBe(409);
    expect(busy.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('backup_run refused (busy)');
    expect(rows()).toHaveLength(1);

    writeResult(id, {
      action: 'backup_run',
      status: 'applied',
      code: 'ok',
      message: 'backup started; its result appears on the backup page and in the activity log',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ status: string; result: { code: string } }>()).toMatchObject({
      status: 'applied',
      result: { code: 'ok' },
    });
    expect((await post({})).status).toBe(202);
    expect(rows()).toHaveLength(2);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post({})).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post({})).status).toBe(202);
  });

  it('shows a backup_failed result', async () => {
    const { id } = (await post({})).json<{ id: string }>();
    writeResult(id, {
      action: 'backup_run',
      status: 'failed',
      code: 'backup_failed',
      message: 'the backup could not be started',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ status: string; result: { code: string } }>()).toMatchObject({
      status: 'failed',
      result: { code: 'backup_failed' },
    });
  });
});

describe('POST /admin/backup/check and /admin/backup/restore-test', () => {
  const postTo = (path: string) => req(h.port, 'POST', path, { headers: write(), body: {} });

  it('write backup_check and backup_restore_test requests; one backup step waits at a time', async () => {
    const check = await postTo('/admin/backup/check');
    expect(check.status).toBe(202);
    expect(rows().map((r) => r.action)).toEqual(['backup_check']);
    // The check still waits for root: neither a restore test nor a backup is filed meanwhile.
    const test = await postTo('/admin/backup/restore-test');
    expect(test.status).toBe(409);
    expect(test.json().error.code).toBe('busy');
    expect((await post({})).status).toBe(409);
    writeResult(check.json<{ id: string }>().id, { status: 'applied', code: 'ok' });
    const again = await postTo('/admin/backup/restore-test');
    expect(again.status).toBe(202);
    expect(rows().map((r) => r.action)).toEqual(['backup_check', 'backup_restore_test']);
    expect((await get('/admin/backup/check')).status).toBe(405);
  });
});
