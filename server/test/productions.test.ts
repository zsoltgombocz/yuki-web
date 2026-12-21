import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adminRequestSchema,
  productionNewParamsSchema,
  productionReviewParamsSchema,
} from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const REVIEW = '/admin/productions/review';
const NEW = '/admin/productions/new';
const PROD = '01JPROD000000000000000001';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (body: unknown) => req(h.port, 'POST', REVIEW, { headers: write(), body });
const postNew = (body: unknown) => req(h.port, 'POST', NEW, { headers: write(), body });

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

describe('production reviews: access', () => {
  it('needs a session (401)', async () => {
    const r = await req(h.port, 'POST', REVIEW, {
      headers: sameOrigin(h.port),
      body: { id: PROD, decision: 'approve' },
    });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  it('refuses requests without the CSRF token or from another origin (403)', async () => {
    const body = { id: PROD, decision: 'approve' };
    const noCsrf = await req(h.port, 'POST', REVIEW, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body,
    });
    expect(noCsrf.status).toBe(403);
    const crossSite = await req(h.port, 'POST', REVIEW, {
      headers: { ...write(), 'sec-fetch-site': 'cross-site' },
      body,
    });
    expect(crossSite.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', REVIEW, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body,
    });
    expect(otherOrigin.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('is POST only', async () => {
    expect((await get(REVIEW)).status).toBe(405);
    expect((await get('/admin/productions/other')).status).toBe(404);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await post({ id: PROD, decision: 'approve' });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });
});

describe('POST /admin/productions/review', () => {
  it.each([
    [{ id: PROD, decision: 'start' }],
    [{ id: PROD, decision: 'start', note: 'Keep it under a minute.' }],
    [{ id: PROD, decision: 'approve' }],
    [{ id: PROD, decision: 'changes', note: 'Make the intro shorter.\nCite the tide table.' }],
    [{ id: PROD, decision: 'reject' }],
    [{ id: PROD, decision: 'reject', note: 'Not a topic for us.' }],
  ])(
    'writes a production_review request with %j without an authenticator code, kicks root and audits without the note',
    async (body) => {
      const r = await post(body);
      expect(r.status).toBe(202);
      const { id } = r.json<{ id: string }>();
      const [row] = rows();
      const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
      expect(parsed).toEqual({
        id,
        action: 'production_review',
        params: body,
        requested_by: 'owner',
        created_at: new Date(START).toISOString(),
        status: 'pending',
      });
      expect(productionReviewParamsSchema.safeParse(parsed.params).success).toBe(true);
      expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
        new Date(START).toISOString(),
      );
      const audit = h.deps.audit.list({ limit: 10 });
      expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
      expect(audit[0]?.detail).toBe(`production_review ${id} ${body.decision} ${PROD}`);
      expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    },
  );

  it.each([
    ['no decision', { id: PROD }],
    ['no id', { decision: 'approve' }],
    ['an unknown decision', { id: PROD, decision: 'publish' }],
    ['changes without a note', { id: PROD, decision: 'changes' }],
    ['changes with a blank note', { id: PROD, decision: 'changes', note: '  \n ' }],
    ['a too long note', { id: PROD, decision: 'changes', note: 'x'.repeat(2001) }],
    ['a numeric note', { id: PROD, decision: 'changes', note: 5 }],
    ['an empty id', { id: '', decision: 'approve' }],
    ['an id with a path', { id: '../etc', decision: 'approve' }],
    ['a too long id', { id: 'a'.repeat(65), decision: 'approve' }],
    ['a numeric id', { id: 7, decision: 'approve' }],
    ['an extra key', { id: PROD, decision: 'approve', revision: 2 }],
    ['an authenticator code', { id: PROD, decision: 'approve', totpCode: '123456' }],
    ['null', null],
    ['an array', [PROD, 'approve']],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      'production_review refused (invalid_params)',
    );
  });

  it('accepts a note of exactly 2000 characters', async () => {
    expect((await post({ id: PROD, decision: 'changes', note: 'x'.repeat(2000) })).status).toBe(
      202,
    );
  });

  it('refuses a body that is not JSON', async () => {
    const r = await req(h.port, 'POST', REVIEW, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify({ id: PROD, decision: 'approve' }),
    });
    expect(r.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });

  it('is busy for the same production while a review waits for root, not for another one', async () => {
    const first = await post({ id: PROD, decision: 'changes', note: 'shorter' });
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post({ id: PROD, decision: 'approve' });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `production_review refused (busy) ${PROD}`,
    );
    expect((await post({ id: 'another-production', decision: 'reject' })).status).toBe(202);
    expect(rows()).toHaveLength(2);

    writeResult(id, {
      action: 'production_review',
      status: 'applied',
      code: 'ok',
      message: `production ${PROD}: revising`,
      processedAt: new Date(START + 2_000).toISOString(),
    });
    expect((await post({ id: PROD, decision: 'approve' })).status).toBe(202);
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post({ id: PROD, decision: 'approve' })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post({ id: PROD, decision: 'approve' })).status).toBe(202);
  });

  it.each([
    ['unknown_production', 'no production with this id'],
    ['production_failed', 'the productions store refused the review'],
    ['invalid_request', 'approve is not allowed in state researching'],
  ])('shows a %s refusal with its message', async (code, message) => {
    const { id } = (await post({ id: PROD, decision: 'approve' })).json<{ id: string }>();
    writeResult(id, {
      action: 'production_review',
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

describe('POST /admin/productions/new', () => {
  const BODY = {
    title: 'Why tides <b>turn</b>',
    pitch: 'The moon, the sun and\na bay that is shaped just so.',
  };

  it('needs a session (401), the CSRF token and the same origin (403)', async () => {
    expect(
      (await req(h.port, 'POST', NEW, { headers: sameOrigin(h.port), body: BODY })).status,
    ).toBe(401);
    const noCsrf = await req(h.port, 'POST', NEW, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: BODY,
    });
    expect(noCsrf.status).toBe(403);
    const otherOrigin = await req(h.port, 'POST', NEW, {
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
      body: BODY,
    });
    expect(otherOrigin.status).toBe(403);
    const crossSite = await req(h.port, 'POST', NEW, {
      headers: { ...write(), 'sec-fetch-site': 'cross-site' },
      body: BODY,
    });
    expect(crossSite.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('is POST only', async () => {
    expect((await get(NEW)).status).toBe(405);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    const r = await postNew(BODY);
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('admin_not_configured');
    expect(rows()).toHaveLength(0);
  });

  it('writes a production_new request without an authenticator code, kicks root and audits without the title or pitch', async () => {
    const r = await postNew(BODY);
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    const parsed = adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') });
    expect(parsed).toEqual({
      id,
      action: 'production_new',
      params: BODY,
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(productionNewParamsSchema.safeParse(parsed.params).success).toBe(true);
    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );
    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
    expect(audit[0]?.detail).toBe(`production_new ${id}`);
    expect(audit[0]?.detail).not.toContain('tides');
    expect(audit[0]?.detail).not.toContain('moon');
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('accepts a title of exactly 120 and a pitch of exactly 600 characters', async () => {
    expect((await postNew({ title: 't'.repeat(120), pitch: 'p'.repeat(600) })).status).toBe(202);
  });

  it.each([
    ['no title', { pitch: 'about tides' }],
    ['no pitch', { title: 'Tides' }],
    ['an empty title', { title: '', pitch: 'about tides' }],
    ['an empty pitch', { title: 'Tides', pitch: '' }],
    ['a too long title', { title: 't'.repeat(121), pitch: 'about tides' }],
    ['a too long pitch', { title: 'Tides', pitch: 'p'.repeat(601) }],
    ['a numeric title', { title: 5, pitch: 'about tides' }],
    ['an extra key', { title: 'Tides', pitch: 'about tides', format: 'explainer' }],
    ['an authenticator code', { title: 'Tides', pitch: 'about tides', totpCode: '123456' }],
    ['null', null],
    ['an array', ['Tides', 'about tides']],
  ])('refuses %s (400) and audits the refusal', async (_label, body) => {
    const r = await postNew(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      'production_new refused (invalid_params)',
    );
  });

  it('is busy for the same title while it waits for root, not for another title', async () => {
    const first = await postNew(BODY);
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();
    const again = await postNew(BODY);
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('production_new refused (busy)');
    expect((await postNew({ title: 'Another one', pitch: 'x' })).status).toBe(202);
    writeResult(id, {
      action: 'production_new',
      status: 'applied',
      code: 'ok',
      message: 'production 01JPROD000000000000000009: researching',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    expect((await postNew(BODY)).status).toBe(202);
    const view = await get(`/admin/requests/${id}`);
    expect(
      view.json<{ status: string; result: { code: string; message: string } }>(),
    ).toMatchObject({
      status: 'applied',
      result: { code: 'ok', message: 'production 01JPROD000000000000000009: researching' },
    });
  });
});
