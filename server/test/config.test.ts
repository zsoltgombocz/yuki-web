import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adminRequestSchema,
  configApplyParamsSchema,
  configRollbackParamsSchema,
} from '../src/admin-contracts.js';
import { totpCode } from '../src/totp.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const SECRET = 'JBSWY3DPEHPK3PXP';
const BASE = 'b'.repeat(64);
const HISTORY_ID = '20261215T093000Z-1a2b3c';
const REQUEST_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (path: string, body: unknown) => req(h.port, 'POST', path, { headers: write(), body });
const code = (): string => totpCode(SECRET, h.clock.now());

const change = { path: ['llm', 'budget', 'daily_usd'], value: 2.5 };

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

function saveVersion(id: string, text: string): void {
  const dir = join(h.adminDir, 'config-history', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'config.yaml'), text);
}

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

describe('config endpoints: access', () => {
  it('needs a session (401) on every config endpoint', async () => {
    for (const [method, path] of [
      ['GET', '/admin/config/history'],
      ['GET', `/admin/config/history/${HISTORY_ID}`],
      ['POST', '/admin/config/apply'],
      ['POST', '/admin/config/rollback'],
    ] as const) {
      const r = await req(h.port, method, path, {
        headers: sameOrigin(h.port),
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses POSTs without the CSRF token or from another origin (403)', async () => {
    saveVersion(HISTORY_ID, 'timezone: UTC\n');
    for (const [path, body] of [
      ['/admin/config/apply', { base: BASE, changes: [change], totpCode: code() }],
      ['/admin/config/rollback', { historyId: HISTORY_ID, base: BASE, totpCode: code() }],
    ] as const) {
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
    }
    expect(rows()).toHaveLength(0);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('writes are POST only; history is GET only', async () => {
    expect((await get('/admin/config/apply')).status).toBe(405);
    expect((await get('/admin/config/rollback')).status).toBe(405);
    expect((await post('/admin/config/history', {})).status).toBe(405);
    expect((await get('/admin/config/nope')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    for (const r of [
      await get('/admin/config/history'),
      await get(`/admin/config/history/${HISTORY_ID}`),
      await post('/admin/config/apply', { base: BASE, changes: [change], totpCode: '1' }),
      await post('/admin/config/rollback', { historyId: HISTORY_ID, base: BASE, totpCode: '1' }),
    ]) {
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('admin_not_configured');
    }
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/config/apply', () => {
  it('files a config_apply request with typed changes after the step-up, and audits it', async () => {
    const r = await post('/admin/config/apply', {
      base: BASE,
      changes: [change, { path: ['debug', 'traces'], value: false }],
      note: '  cheaper days  ',
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toMatchObject({
      id,
      action: 'config_apply',
      created_at: new Date(START).toISOString(),
      params: {
        base: BASE,
        changes: [change, { path: ['debug', 'traces'], value: false }],
        note: 'cheaper days',
      },
    });
    expect(configApplyParamsSchema.safeParse(parsed.params).success).toBe(true);
    const audit = h.deps.audit.list({ limit: 5 });
    expect(audit.some((a) => a.detail === `config_apply ${id} (2 changes)`)).toBe(true);

    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ action: string; status: string; summary: { keys?: string[] } }>(),
    ).toMatchObject({
      action: 'config_apply',
      status: 'pending',
      summary: { keys: ['llm.budget.daily_usd', 'debug.traces'] },
    });
  });

  it('files the whole file in YAML mode', async () => {
    const r = await post('/admin/config/apply', {
      base: BASE,
      yaml: 'timezone: Europe/Berlin\n',
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    expect(JSON.parse(rows()[0]?.params ?? '')).toEqual({
      base: BASE,
      yaml: 'timezone: Europe/Berlin\n',
    });
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ summary: { wholeFile?: boolean } }>().summary.wholeFile).toBe(true);
  });

  it('needs a valid authenticator code (403) and consumes nothing on bad params', async () => {
    const wrong = await post('/admin/config/apply', {
      base: BASE,
      changes: [change],
      totpCode: '000000',
    });
    expect([403, 429]).toContain(wrong.status);
    const missing = await post('/admin/config/apply', { base: BASE, changes: [change] });
    expect(missing.status).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it.each([
    ['both changes and yaml', { base: BASE, changes: [change], yaml: 'a: 1\n' }],
    ['neither changes nor yaml', { base: BASE }],
    ['a bad base', { base: 'nope', changes: [change] }],
    ['no changes', { base: BASE, changes: [] }],
    ['an empty path', { base: BASE, changes: [{ path: [], value: 1 }] }],
    ['a negative index', { base: BASE, changes: [{ path: ['a', -1], value: 1 }] }],
    ['remove: false', { base: BASE, changes: [{ path: ['a'], remove: false }] }],
    ['an extra key in a change', { base: BASE, changes: [{ ...change, force: true }] }],
    ['an empty yaml', { base: BASE, yaml: '' }],
    ['a long note', { base: BASE, changes: [change], note: 'x'.repeat(201) }],
  ])('refuses %s (400) before the step-up', async (_label, body) => {
    const r = await post('/admin/config/apply', { ...body, totpCode: code() });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      'config_apply refused (invalid_params)',
    );
  });

  it('is busy while a config request waits for root, and free again once root answered', async () => {
    const first = await post('/admin/config/apply', {
      base: BASE,
      changes: [change],
      totpCode: code(),
    });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();
    h.clock.advance(30_000);

    const busy = await post('/admin/config/apply', {
      base: BASE,
      changes: [change],
      totpCode: code(),
    });
    expect(busy.status).toBe(409);
    expect(busy.json().error.code).toBe('busy');
    saveVersion(HISTORY_ID, 'timezone: UTC\n');
    const busyRollback = await post('/admin/config/rollback', {
      historyId: HISTORY_ID,
      base: BASE,
      totpCode: code(),
    });
    expect(busyRollback.status).toBe(409);
    expect(rows()).toHaveLength(1);

    writeResult(id, {
      action: 'config_apply',
      status: 'failed',
      code: 'rolled_back',
      message: 'the daemon did not come back within 60 s; the previous config is back',
      processedAt: new Date(START + 60_000).toISOString(),
      rolledBack: true,
      paths: ['llm.budget.daily_usd'],
      historyId: HISTORY_ID,
    });
    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ status: string; result: { code: string; rolledBack: boolean } }>(),
    ).toMatchObject({ status: 'failed', result: { code: 'rolled_back', rolledBack: true } });

    h.clock.advance(30_000);
    expect(
      (await post('/admin/config/apply', { base: BASE, changes: [change], totpCode: code() }))
        .status,
    ).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect(
      (await post('/admin/config/apply', { base: BASE, changes: [change], totpCode: code() }))
        .status,
    ).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect(
      (await post('/admin/config/apply', { base: BASE, changes: [change], totpCode: code() }))
        .status,
    ).toBe(202);
  });

  it('shows the config result codes and their problems', async () => {
    const { id } = (
      await post('/admin/config/apply', { base: BASE, changes: [change], totpCode: code() })
    ).json<{ id: string }>();
    writeResult(id, {
      action: 'config_apply',
      status: 'refused',
      code: 'read_only_key',
      message: 'these keys can only be changed on the server',
      processedAt: new Date(START + 2_000).toISOString(),
      problems: ['web.port'],
    });
    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ status: string; result: { code: string; problems: string[] } }>(),
    ).toMatchObject({
      status: 'refused',
      result: { code: 'read_only_key', problems: ['web.port'] },
    });
  });
});

describe('POST /admin/config/rollback', () => {
  it('files a rollback request after the step-up', async () => {
    saveVersion(HISTORY_ID, 'timezone: UTC\n');
    const r = await post('/admin/config/rollback', {
      historyId: HISTORY_ID,
      base: BASE,
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const params: unknown = JSON.parse(rows()[0]?.params ?? '');
    expect(params).toEqual({ historyId: HISTORY_ID, base: BASE });
    expect(configRollbackParamsSchema.safeParse(params).success).toBe(true);
    expect(rows()[0]?.action).toBe('config_rollback');
  });

  it('refuses an unknown version (404) and a malformed id (400)', async () => {
    const unknown = await post('/admin/config/rollback', {
      historyId: HISTORY_ID,
      base: BASE,
      totpCode: code(),
    });
    expect(unknown.status).toBe(404);
    expect(unknown.json().error.code).toBe('unknown_history');
    const bad = await post('/admin/config/rollback', {
      historyId: '../persona',
      base: BASE,
      totpCode: code(),
    });
    expect(bad.status).toBe(400);
    expect(bad.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
  });
});

describe('config history', () => {
  it('a missing index is an empty history; an invalid one is a 502', async () => {
    expect((await get('/admin/config/history')).json()).toEqual({ versions: [] });
    mkdirSync(join(h.adminDir, 'config-history'), { recursive: true });
    writeFileSync(join(h.adminDir, 'config-history', 'index.json'), '{"versions": [{"id": 1}]}');
    const bad = await get('/admin/config/history');
    expect(bad.status).toBe(502);
    expect(bad.json().error.code).toBe('history_invalid');
  });

  it('lists the saved versions and serves the text of one', async () => {
    const index = {
      versions: [
        {
          id: HISTORY_ID,
          createdAt: '2026-12-15T09:30:00.000Z',
          requestId: REQUEST_ID,
          action: 'config_apply',
          sha256: BASE,
          paths: ['llm.budget.daily_usd'],
          note: 'cheaper days',
        },
      ],
    };
    mkdirSync(join(h.adminDir, 'config-history'), { recursive: true });
    writeFileSync(join(h.adminDir, 'config-history', 'index.json'), JSON.stringify(index));
    expect((await get('/admin/config/history')).json()).toEqual(index);
    saveVersion(HISTORY_ID, '# Morgan and Taylor test\ntimezone: UTC\n');
    const one = await get(`/admin/config/history/${HISTORY_ID}`);
    expect(one.status).toBe(200);
    expect(one.json()).toEqual({
      id: HISTORY_ID,
      text: '# Morgan and Taylor test\ntimezone: UTC\n',
    });
  });

  it('refuses traversal and malformed ids', async () => {
    mkdirSync(join(h.adminDir, 'config-history'), { recursive: true });
    for (const id of [
      '..%2F..%2Fpersona',
      '20261215T093000Z-1a2b3c%2F..',
      '20261215T093000Z-1A2B3C',
      'index.json',
    ]) {
      const r = await get(`/admin/config/history/${id}`);
      expect(r.status, id).toBe(400);
      expect(r.json().error.code).toBe('bad_id');
    }
    expect((await get('/admin/config/history/..')).status).toBe(404);
    expect((await get('/admin/config/history/%2e%2e')).status).toBe(404);
    expect((await get(`/admin/config/history/${HISTORY_ID}`)).status).toBe(404);
  });

  it('does not follow a symlinked version directory or file', async () => {
    mkdirSync(join(h.adminDir, 'config-history'), { recursive: true });
    symlinkSync(h.personaDir, join(h.adminDir, 'config-history', HISTORY_ID));
    expect((await get(`/admin/config/history/${HISTORY_ID}`)).status).toBe(404);
    const other = '20261215T093001Z-1a2b3c';
    mkdirSync(join(h.adminDir, 'config-history', other));
    writeFileSync(join(h.dataDir, 'outside.yaml'), 'secret: 1\n');
    symlinkSync(
      join(h.dataDir, 'outside.yaml'),
      join(h.adminDir, 'config-history', other, 'config.yaml'),
    );
    const r = await get(`/admin/config/history/${other}`);
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('secret');
  });
});
