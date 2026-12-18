import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adminRequestSchema,
  personaEpochNewParamsSchema,
  personaEpochRevertParamsSchema,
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

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

const ROUTES = [
  ['/admin/persona/epoch', { name: 'Morgan' }],
  ['/admin/persona/epoch/revert', { epochId: 'ep-20261215-1' }],
] as const;

describe('persona epoch requests: access', () => {
  it('needs a session (401)', async () => {
    for (const [path, params] of ROUTES) {
      const r = await req(h.port, 'POST', path, {
        headers: sameOrigin(h.port),
        body: { ...params, totpCode: code() },
      });
      expect(r.status, path).toBe(401);
    }
  });

  it('refuses requests without the CSRF token or from another origin (403), keeping the code', async () => {
    for (const [path, params] of ROUTES) {
      const body = { ...params, totpCode: code() };
      const noCsrf = await req(h.port, 'POST', path, {
        headers: { ...sameOrigin(h.port), cookie: auth.cookie },
        body,
      });
      expect(noCsrf.status).toBe(403);
      const wrongCsrf = await req(h.port, 'POST', path, {
        headers: { ...write(), 'x-csrf-token': 'nope' },
        body,
      });
      expect(wrongCsrf.status).toBe(403);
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

  it('is POST only', async () => {
    for (const [path] of ROUTES) expect((await get(path)).status).toBe(405);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    for (const [path, params] of ROUTES) {
      const r = await post(path, { ...params, totpCode: code() });
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('persona_not_configured');
    }
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/persona/epoch', () => {
  it('steps up, writes a persona_epoch_new request with the confirmed name, kicks root and audits', async () => {
    const r = await post('/admin/persona/epoch', { name: 'Morgan', totpCode: code() });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'persona_epoch_new',
      params: { name: 'Morgan' },
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(personaEpochNewParamsSchema.safeParse(parsed.params).success).toBe(true);

    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'step_up', 'login']);
    expect(audit[0]?.detail).toBe(`persona_epoch_new ${id} for "Morgan"`);
    expect(audit[1]?.detail).toBe('totp for persona_epoch_new');

    // The request list shows the name.
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ summary: unknown; status: string }>()).toMatchObject({
      status: 'pending',
      summary: { name: 'Morgan' },
    });
  });

  it.each([
    ['an empty name', { name: '' }],
    ['a name over 40 characters', { name: 'n'.repeat(41) }],
    ['a name that is not text', { name: ['Morgan'] }],
  ])('refuses %s (400) without consuming the code', async (_label, params) => {
    const r = await post('/admin/persona/epoch', { ...params, totpCode: code() });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('needs a TOTP code: none is 400, a wrong or replayed one is 403', async () => {
    expect((await post('/admin/persona/epoch', { totpCode: code() })).status).toBe(400);
    expect((await post('/admin/persona/epoch', { name: 'Morgan' })).status).toBe(400);
    const good = code();
    const wrong = good === '000000' ? '111111' : '000000';
    const bad = await post('/admin/persona/epoch', { name: 'Morgan', totpCode: wrong });
    expect(bad.status).toBe(403);
    expect(bad.json().error.code).toBe('step_up_failed');
    expect(rows()).toHaveLength(0);

    expect((await post('/admin/persona/epoch', { name: 'Morgan', totpCode: good })).status).toBe(
      202,
    );
    const replay = await post('/admin/persona/epoch', { name: 'Morgan', totpCode: good });
    expect(replay.status).toBe(403);
    expect(rows()).toHaveLength(1);
  });

  it('shows root’s epoch result with the counts', async () => {
    const r = await post('/admin/persona/epoch', { name: 'Morgan', totpCode: code() });
    const { id } = r.json<{ id: string }>();
    const result = {
      id,
      action: 'persona_epoch_new',
      status: 'applied',
      code: 'ok',
      message: 'epoch started for Morgan: 12 memories, 3 share items, 2 notes archived',
      processedAt: new Date(START + 5_000).toISOString(),
      epoch: {
        id: 'ep-1',
        startedAt: new Date(START + 5_000).toISOString(),
        name: 'Morgan',
        memories: 12,
        shares: 3,
        notes: 2,
      },
    };
    mkdirSync(join(h.adminDir, 'results'), { recursive: true });
    writeFileSync(join(h.adminDir, 'results', `${id}.json`), JSON.stringify(result));
    const view = await get(`/admin/requests/${id}`);
    expect(view.status).toBe(200);
    expect(view.json<{ status: string; result: unknown }>()).toMatchObject({
      status: 'applied',
      result: { epoch: { memories: 12, shares: 3, notes: 2 } },
    });
  });
});

describe('POST /admin/persona/epoch/revert', () => {
  it('steps up and writes a persona_epoch_revert request naming the epoch', async () => {
    const r = await post('/admin/persona/epoch/revert', {
      epochId: 'ep-20261215-1',
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed.action).toBe('persona_epoch_revert');
    expect(parsed.params).toEqual({ epochId: 'ep-20261215-1' });
    expect(personaEpochRevertParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `persona_epoch_revert ${id} of "ep-20261215-1"`,
    );
  });

  it.each([
    ['an empty id', { epochId: '' }],
    ['an id over 40 characters', { epochId: 'e'.repeat(41) }],
    ['an id that is not text', { epochId: 5 }],
  ])('refuses %s (400)', async (_label, params) => {
    const r = await post('/admin/persona/epoch/revert', { ...params, totpCode: code() });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
  });

  it('refuses a wrong code (403)', async () => {
    const good = code();
    const r = await post('/admin/persona/epoch/revert', {
      epochId: 'ep-1',
      totpCode: good === '000000' ? '111111' : '000000',
    });
    expect(r.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });
});
