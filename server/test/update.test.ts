import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, updateParamsSchema } from '../src/admin-contracts.js';
import { compareVersions } from '../src/admin-routes.js';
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

interface RequestBody {
  id: string;
  action: string;
  status: string;
  summary: { tag?: string };
  result: Record<string, unknown> | null;
  resultError: { code: string } | null;
  hint: string | null;
}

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

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag,
  version: tag.slice(1),
  publishedAt: '2026-12-14T10:00:00Z',
  notes: `## ${tag}\n\n- Something new`,
  web: '0.2.0',
  installable: true,
  ...extra,
});

const LIST = {
  fetchedAt: '2026-12-15T09:30:00.000Z',
  installed: { core: '0.2.3', web: '0.1.1' },
  releases: [
    release('v0.4.0', { installable: false }),
    release('v0.3.0'),
    release('v0.2.3'),
    release('v0.2.2'),
  ],
};

function writeReleases(body: unknown): void {
  writeFileSync(
    join(h.adminDir, 'releases.json'),
    typeof body === 'string' ? body : JSON.stringify(body),
  );
}

function writeResult(id: string, body: Record<string, unknown>): void {
  mkdirSync(join(h.adminDir, 'results'), { recursive: true });
  writeFileSync(join(h.adminDir, 'results', `${id}.json`), JSON.stringify({ id, ...body }));
}

function rows(): Record<string, string>[] {
  const db = new Database(join(h.dataDir, 'requests.db'), { readonly: true });
  try {
    return db.prepare('SELECT * FROM requests').all() as Record<string, string>[];
  } finally {
    db.close();
  }
}

const auditDetails = (): string[] =>
  h.deps.audit
    .list({ limit: 50 })
    .map((a) => `${a.event}: ${a.detail ?? ''}`)
    .reverse();

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

describe('compareVersions', () => {
  it('orders numerically and accepts a leading v', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v0.2.3', '0.2.3')).toBe(0);
    expect(compareVersions('0.2.3', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('dev', '0.2.3')).toBeNull();
  });
});

describe('access', () => {
  it('needs a session on every release endpoint', async () => {
    for (const [method, path] of [
      ['GET', '/admin/releases'],
      ['POST', '/admin/releases/refresh'],
      ['POST', '/admin/update'],
    ] as const) {
      const r = await req(h.port, method, path, {
        headers: sameOrigin(h.port),
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses POSTs without the CSRF token or from another origin', async () => {
    writeReleases(LIST);
    for (const [path, body] of [
      ['/admin/releases/refresh', {}],
      ['/admin/update', { tag: 'v0.3.0', totpCode: code() }],
    ] as const) {
      const noCsrf = await req(h.port, 'POST', path, {
        headers: { ...sameOrigin(h.port), cookie: auth.cookie },
        body,
      });
      expect(noCsrf.status).toBe(403);
      const otherOrigin = await req(h.port, 'POST', path, {
        headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
        body,
      });
      expect(otherOrigin.status).toBe(403);
    }
    expect(rows()).toHaveLength(0);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('answers 503 admin_not_configured without YUKI_ADMIN_DIR', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    for (const r of [
      await get('/admin/releases'),
      await post('/admin/releases/refresh', {}),
      await post('/admin/update', { tag: 'v0.3.0', totpCode: '123456' }),
    ]) {
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('admin_not_configured');
      expect(r.json().error.message).toContain('sudo yukictl web enable');
    }
  });

  it('the release endpoints have fixed methods', async () => {
    expect((await get('/admin/update')).status).toBe(405);
    expect((await get('/admin/releases/refresh')).status).toBe(405);
    expect((await post('/admin/releases', {})).status).toBe(405);
  });
});

describe('GET /admin/releases', () => {
  it('is empty while root has not written a list', async () => {
    const r = await get('/admin/releases');
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ fetchedAt: null, installed: null, releases: [] });
  });

  it('returns a valid list', async () => {
    writeReleases({ ...LIST, error: 'GitHub answered 403' });
    const r = await get('/admin/releases');
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ ...LIST, error: 'GitHub answered 403' });
  });

  it('refuses an invalid list with 502 releases_invalid', async () => {
    for (const bad of [
      '{{{',
      { ...LIST, releases: [release('v0.3.0', { tag: '../x' })] },
      { ...LIST, extra: 1 },
      { releases: [] },
    ]) {
      writeReleases(bad);
      const r = await get('/admin/releases');
      expect(r.status).toBe(502);
      expect(r.json().error.code).toBe('releases_invalid');
    }
  });
});

describe('POST /admin/releases/refresh', () => {
  it('inserts refresh_releases with {} without a step-up, kicks root and audits', async () => {
    const r = await post('/admin/releases/refresh', {});
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    expect(adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') })).toEqual({
      id,
      action: 'refresh_releases',
      params: {},
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    expect(auditDetails().at(-1)).toBe(`admin_request: refresh_releases ${id}`);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('allows one refresh per 30 seconds', async () => {
    expect((await post('/admin/releases/refresh', {})).status).toBe(202);
    const limited = await post('/admin/releases/refresh', {});
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('30');
    h.clock.advance(30_001);
    expect((await post('/admin/releases/refresh', {})).status).toBe(202);
    expect(rows()).toHaveLength(2);
  });
});

describe('POST /admin/update', () => {
  beforeEach(() => {
    writeReleases(LIST);
  });

  it('steps up, inserts exactly { tag }, kicks root and audits', async () => {
    const r = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toMatchObject({ id, action: 'update', params: { tag: 'v0.3.0' } });
    expect(row?.params).toBe('{"tag":"v0.3.0"}');
    expect(updateParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    expect(auditDetails().slice(-2)).toEqual([
      'step_up: totp for update',
      `admin_request: update ${id} to v0.3.0`,
    ]);
    const logs = h.logs.join('\n');
    expect(logs).toContain('admin request created');
    expect(logs).not.toContain('Something new');
  });

  it.each([
    ['malformed tag', { tag: '0.3.0' }, 400, 'invalid_params', '(invalid_params)'],
    ['tag with a path', { tag: '../v0.3.0' }, 400, 'invalid_params', '(invalid_params)'],
    ['no tag', {}, 400, 'invalid_params', '(invalid_params)'],
    ['tag not in the list', { tag: 'v9.9.9' }, 409, 'unknown_tag', '(unknown_tag) v9.9.9'],
    ['not installable', { tag: 'v0.4.0' }, 409, 'not_installable', '(not_installable) v0.4.0'],
    ['the installed release', { tag: 'v0.2.3' }, 409, 'not_newer', '(not_newer) v0.2.3'],
    ['an older release', { tag: 'v0.2.2' }, 409, 'not_newer', '(not_newer) v0.2.2'],
  ] as const)('refuses %s and audits it', async (_label, body, status, errCode, detail) => {
    const r = await post('/admin/update', { ...body, totpCode: code() });
    expect(r.status).toBe(status);
    expect(r.json().error.code).toBe(errCode);
    expect(rows()).toHaveLength(0);
    expect(auditDetails().at(-1)).toBe(`admin_request: update refused ${detail}`);
    // The code was not consumed.
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('refuses every tag while root has no list yet', async () => {
    writeReleases('');
    const invalid = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(invalid.status).toBe(502);
    await h.close();
    h = await startHarness();
    auth = await createAccountAndLogin(h);
    const r = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(r.status).toBe(409);
    expect(r.json().error.code).toBe('unknown_tag');
  });

  it('refuses a wrong code and a replayed time step, and audits both', async () => {
    const good = code();
    const wrong = good === '000000' ? '111111' : '000000';
    const r1 = await post('/admin/update', { tag: 'v0.3.0', totpCode: wrong });
    expect(r1.status).toBe(403);
    expect(r1.json().error.code).toBe('step_up_failed');
    expect(rows()).toHaveLength(0);

    const ok = await post('/admin/update', { tag: 'v0.3.0', totpCode: good });
    expect(ok.status).toBe(202);
    const { id } = ok.json<{ id: string }>();
    // Let root finish so the replay is not refused as busy.
    writeResult(id, {
      action: 'update',
      status: 'refused',
      code: 'not_newer',
      message: 'm',
      processedAt: '2026-12-15T10:00:05.000Z',
    });
    h.clock.advance(10_000);
    const replay = await post('/admin/update', { tag: 'v0.3.0', totpCode: good });
    expect(replay.status).toBe(403);
    expect(rows()).toHaveLength(1);
    expect(auditDetails().slice(1)).toEqual([
      'step_up_failure: wrong code for update',
      'step_up: totp for update',
      `admin_request: update ${id} to v0.3.0`,
      'step_up_failure: code already used for update',
    ]);
    expect(h.logs.join('\n')).not.toContain(good);
  });

  it('refuses another update while one is pending or running (409 busy)', async () => {
    const first = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    h.clock.advance(30_000);
    const pending = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(pending.status).toBe(409);
    expect(pending.json().error.code).toBe('busy');
    expect(auditDetails().at(-1)).toBe('admin_request: update refused (busy) v0.3.0');

    writeResult(id, {
      action: 'update',
      status: 'running',
      code: 'ok',
      message: 'Updating.',
      processedAt: '2026-12-15T10:00:10.000Z',
      from: '0.2.3',
      to: 'v0.3.0',
    });
    h.clock.advance(30_000);
    expect((await post('/admin/update', { tag: 'v0.3.0', totpCode: code() })).status).toBe(409);

    writeResult(id, {
      action: 'update',
      status: 'failed',
      code: 'rolled_back',
      message: 'Rolled back.',
      processedAt: '2026-12-15T10:04:00.000Z',
      from: '0.2.3',
      to: 'v0.3.0',
      rolledBack: true,
    });
    h.clock.advance(30_000);
    expect((await post('/admin/update', { tag: 'v0.3.0', totpCode: code() })).status).toBe(202);
    expect(rows()).toHaveLength(2);
  });

  it('a pending update older than a day no longer blocks (root expires it)', async () => {
    expect((await post('/admin/update', { tag: 'v0.3.0', totpCode: code() })).status).toBe(202);
    h.clock.advance(24 * 60 * 60 * 1000 + 1);
    auth = await createAccountAndLogin(h);
    expect((await post('/admin/update', { tag: 'v0.3.0', totpCode: code() })).status).toBe(202);
  });
});

describe('update request status', () => {
  async function update(): Promise<string> {
    writeReleases(LIST);
    const r = await post('/admin/update', { tag: 'v0.3.0', totpCode: code() });
    expect(r.status).toBe(202);
    return r.json<{ id: string }>().id;
  }

  it('passes running, steps, doctor and rolledBack through, with the tag as summary', async () => {
    const id = await update();
    const pending = (await get(`/admin/requests/${id}`)).json<RequestBody>();
    expect(pending).toMatchObject({
      action: 'update',
      status: 'pending',
      summary: { tag: 'v0.3.0' },
      result: null,
    });

    const running = {
      action: 'update',
      status: 'running',
      code: 'ok',
      message: 'Updating to v0.3.0.',
      processedAt: '2026-12-15T10:00:10.000Z',
      from: '0.2.3',
      to: 'v0.3.0',
    };
    writeResult(id, running);
    // Far past the pending hint: a running update gets no "processor not running" hint.
    h.clock.advance(10 * 60_000);
    const r1 = (await get(`/admin/requests/${id}`)).json<RequestBody>();
    expect(r1).toMatchObject({ status: 'running', result: { id, ...running }, hint: null });

    // After half an hour it points at the installer unit instead.
    h.clock.advance(25 * 60_000);
    expect((await get(`/admin/requests/${id}`)).json<RequestBody>().hint).toContain(
      'systemctl status yuki-update',
    );

    const final = {
      action: 'update',
      status: 'failed',
      code: 'rolled_back',
      message: 'Doctor failed; restored 0.2.3. Backup: /var/backups/yuki/pre-update.tar.gz',
      processedAt: '2026-12-15T10:05:00.000Z',
      from: '0.2.3',
      to: 'v0.3.0',
      steps: [
        { name: 'backup', ok: true },
        { name: 'install', ok: true },
        { name: 'doctor', ok: false },
        { name: 'rollback', ok: true },
      ],
      doctor: { passed: 11, failed: ['api', 'discord'] },
      rolledBack: true,
    };
    writeResult(id, final);
    const done = (await get(`/admin/requests/${id}`)).json<RequestBody>();
    expect(done).toMatchObject({ status: 'failed', result: { id, ...final }, hint: null });

    const list = (await get('/admin/requests')).json<{ items: RequestBody[] }>();
    expect(list.items[0]).toMatchObject({ id, status: 'failed', summary: { tag: 'v0.3.0' } });
  });

  it('lists refresh requests and leaves out rows of unknown actions', async () => {
    const r = await post('/admin/releases/refresh', {});
    const { id } = r.json<{ id: string }>();
    const db = new Database(join(h.dataDir, 'requests.db'));
    db.prepare(
      "INSERT INTO requests VALUES ('3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e', 'future_action', '{}', 'owner', '2026-12-15T10:00:00.000Z', 'pending')",
    ).run();
    db.close();
    const list = (await get('/admin/requests')).json<{ items: RequestBody[] }>();
    expect(list.items.map((i) => [i.id, i.action])).toEqual([[id, 'refresh_releases']]);
  });
});
