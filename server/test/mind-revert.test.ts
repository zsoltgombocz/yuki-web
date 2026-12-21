import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, mindRevertParamsSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const REVERT = '/admin/mind/revert';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (body: unknown) => req(h.port, 'POST', REVERT, { headers: write(), body });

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

describe('undoing a mind event: access', () => {
  it('needs a session (401)', async () => {
    const r = await req(h.port, 'POST', REVERT, {
      headers: sameOrigin(h.port),
      body: { eventId: 12 },
    });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('refuses requests without the CSRF token or from another origin (403)', async () => {
    const body = { eventId: 12 };
    const noCsrf = await req(h.port, 'POST', REVERT, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body,
    });
    expect(noCsrf.status).toBe(403);
    const wrongCsrf = await req(h.port, 'POST', REVERT, {
      headers: { ...write(), 'x-csrf-token': 'not-the-token' },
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
    expect((await get('/admin/mind/other')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post({ eventId: 12 });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/mind/revert', () => {
  it('writes a mind_revert request with { eventId } without an authenticator code, kicks root and audits', async () => {
    const r = await post({ eventId: 42 });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'mind_revert',
      params: { eventId: 42 },
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(mindRevertParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
    expect(audit[0]?.detail).toBe(`mind_revert ${id} event 42`);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it.each([
    ['no event id', {}],
    ['a zero id', { eventId: 0 }],
    ['a negative id', { eventId: -1 }],
    ['a fraction', { eventId: 1.5 }],
    ['a string id', { eventId: '42' }],
    ['an id past the safe integers', { eventId: 9007199254740992 }],
    ['the memory revert shape', { id: '42', rev: 1 }],
    ['an extra key', { eventId: 42, reason: 'oops' }],
    ['an authenticator code', { eventId: 42, totpCode: '123456' }],
    ['null', null],
    ['an array', [42]],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('mind_revert refused (invalid_params)');
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', REVERT, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify({ eventId: 42 }),
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy for the same event while an undo waits for root, not for another one', async () => {
    const first = await post({ eventId: 42 });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post({ eventId: 42 });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('mind_revert refused (busy) event 42');
    expect((await post({ eventId: 43 })).status).toBe(202);
    expect(rows()).toHaveLength(2);

    writeResult(id, {
      action: 'mind_revert',
      status: 'applied',
      code: 'ok',
      message: 'event 42 undone (updated of n1)',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    expect((await post({ eventId: 42 })).status).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post({ eventId: 42 })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post({ eventId: 42 })).status).toBe(202);
  });

  it.each([
    ['unknown_event', 'no event 42'],
    ['not_revertible', 'event 42 (linked) cannot be undone'],
    ['revert_failed', 'the mind command failed'],
  ])('shows a %s refusal with its message', async (code, message) => {
    const { id } = (await post({ eventId: 42 })).json<{ id: string }>();
    writeResult(id, {
      action: 'mind_revert',
      status: code === 'revert_failed' ? 'failed' : 'refused',
      code,
      message,
      processedAt: new Date(START + 2_000).toISOString(),
    });
    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ status: string; result: { code: string; message: string } }>(),
    ).toMatchObject({ result: { code, message } });
  });
});
