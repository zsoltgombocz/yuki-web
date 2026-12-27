import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adminRequestSchema,
  askAnswerParamsSchema,
  capabilityDecideParamsSchema,
  mindTransitionParamsSchema,
  modeSetParamsSchema,
} from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const NODE = '01JNODE000000000000000001';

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

/** Every monitor route with a valid body, its action, params schema and audit detail. */
const ROUTES = [
  {
    path: '/admin/mind/transition',
    action: 'mind_transition',
    body: { nodeId: NODE, to: 'delivered', from: 'fulfilled', reason: 'Told Morgan in person' },
    schema: mindTransitionParamsSchema,
    detail: `${NODE} fulfilled -> delivered`,
  },
  {
    path: '/admin/capabilities/decide',
    action: 'capability_decide',
    body: { id: NODE, decision: 'grant', note: 'Use it for the tide charts only' },
    schema: capabilityDecideParamsSchema,
    detail: `grant ${NODE}`,
  },
  {
    path: '/admin/asks/answer',
    action: 'ask_answer',
    body: { askId: NODE, text: 'Yes, Taylor likes the blue one better.' },
    schema: askAnswerParamsSchema,
    detail: NODE,
  },
  {
    path: '/admin/mode',
    action: 'mode_set',
    body: { paused: true, minutes: 60 },
    schema: modeSetParamsSchema,
    detail: 'paused=true minutes=60',
  },
] as const;

describe('monitor requests: access', () => {
  it.each(ROUTES)('$path needs a session, the CSRF token and the same origin', async (r) => {
    expect(
      (await req(h.port, 'POST', r.path, { headers: sameOrigin(h.port), body: r.body })).status,
    ).toBe(401);
    const noCsrf = await req(h.port, 'POST', r.path, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: r.body,
    });
    expect(noCsrf.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', r.path, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body: r.body,
    });
    expect(otherOrigin.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it.each(ROUTES)('$path is POST only', async (r) => {
    expect((await get(r.path)).status).toBe(405);
  });

  it.each(ROUTES)('$path answers 503 when the admin directory is not configured', async (r) => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const res = await post(r.path, r.body);
    expect(res.status).toBe(503);
    expect(res.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('monitor requests: filing', () => {
  it.each(ROUTES)(
    '$path writes a $action request with exactly its params and audits without free text',
    async (r) => {
      const res = await post(r.path, r.body);
      expect(res.status).toBe(202);
      const { id } = res.json<{ id: string }>();
      const [row] = rows();
      const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
      expect(parsed).toEqual({
        id,
        action: r.action,
        params: r.body,
        requested_by: 'owner',
        created_at: new Date(START).toISOString(),
        status: 'pending',
      });
      expect(r.schema.safeParse(parsed.params).success).toBe(true);
      expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
        new Date(START).toISOString(),
      );
      const audit = h.deps.audit.list({ limit: 1 });
      expect(audit[0]?.detail).toBe(`${r.action} ${id} ${r.detail}`);
      for (const text of ['Morgan', 'tide', 'Taylor', 'blue'])
        expect(audit[0]?.detail).not.toContain(text);
    },
  );

  it.each([
    ['/admin/mind/transition', 'no target status', { nodeId: NODE }],
    ['/admin/mind/transition', 'an uppercase status', { nodeId: NODE, to: 'Delivered' }],
    ['/admin/mind/transition', 'a path as id', { nodeId: '../x', to: 'closed' }],
    ['/admin/mind/transition', 'an empty reason', { nodeId: NODE, to: 'closed', reason: '' }],
    [
      '/admin/mind/transition',
      'a too long reason',
      { nodeId: NODE, to: 'closed', reason: 'r'.repeat(301) },
    ],
    ['/admin/capabilities/decide', 'an unknown decision', { id: NODE, decision: 'allow' }],
    [
      '/admin/capabilities/decide',
      'a too long note',
      { id: NODE, decision: 'decline', note: 'n'.repeat(501) },
    ],
    ['/admin/asks/answer', 'an empty answer', { askId: NODE, text: '' }],
    ['/admin/asks/answer', 'a too long answer', { askId: NODE, text: 'a'.repeat(4001) }],
    ['/admin/asks/answer', 'an extra key', { askId: NODE, text: 'yes', totpCode: '123456' }],
    ['/admin/mode', 'neither mode nor paused', { minutes: 30 }],
    ['/admin/mode', 'an unknown mode', { mode: 'loud' }],
    ['/admin/mode', 'too many minutes', { paused: true, minutes: 10081 }],
    ['/admin/mode', 'null', null],
  ])('%s refuses %s (400) and audits the refusal', async (path, _label, body) => {
    const res = await post(path, body);
    expect(res.status).toBe(400);
    expect(res.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toMatch(/ refused \(invalid_params\)$/);
  });

  it('is busy for the same node while a request waits for root, not for another node', async () => {
    const first = await post('/admin/mind/transition', { nodeId: NODE, to: 'closed' });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();
    const again = await post('/admin/mind/transition', { nodeId: NODE, to: 'dropped' });
    expect(again.status).toBe(409);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `mind_transition refused (busy) ${NODE}`,
    );
    expect((await post('/admin/mind/transition', { nodeId: 'other', to: 'closed' })).status).toBe(
      202,
    );
    writeResult(id, {
      action: 'mind_transition',
      status: 'refused',
      code: 'invalid_transition',
      message: 'closed is not a move from delivered',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    expect((await post('/admin/mind/transition', { nodeId: NODE, to: 'dropped' })).status).toBe(
      202,
    );
    const view = await get(`/admin/requests/${id}`);
    expect(view.json<{ result: { code: string } }>().result.code).toBe('invalid_transition');
  });

  it('takes one mode change at a time, and not forever', async () => {
    expect((await post('/admin/mode', { mode: 'quiet' })).status).toBe(202);
    expect((await post('/admin/mode', { paused: false })).status).toBe(409);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post('/admin/mode', { paused: false })).status).toBe(202);
  });
});
