import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adminRequestSchema,
  contentApproveParamsSchema,
  contentDecideParamsSchema,
  contentEditParamsSchema,
  contentImageParamsSchema,
  contentNewParamsSchema,
  contentPlanParamsSchema,
  contentPublishParamsSchema,
} from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const ITEM = '01JCONT000000000000000001';
const VERSION = '01JVERS000000000000000002';
const APPROVAL = '01JAPPR000000000000000003';
const HASH = 'ab'.repeat(32);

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

/** Every content route with a valid body, its action, params schema and audit detail. */
const ROUTES = [
  {
    path: '/admin/content/new',
    action: 'content_new',
    body: { kind: 'thread', platforms: ['x'], title: 'Why tides <b>turn</b>', pitch: 'The moon' },
    schema: contentNewParamsSchema,
    detail: 'thread',
  },
  {
    path: '/admin/content/decide',
    action: 'content_decide',
    body: { id: ITEM, decision: 'changes', note: 'Shorter, and cite the tide table.' },
    schema: contentDecideParamsSchema,
    detail: `changes ${ITEM}`,
  },
  {
    path: '/admin/content/approve',
    action: 'content_approve',
    body: { id: ITEM, versionId: VERSION, hash: HASH },
    schema: contentApproveParamsSchema,
    detail: `${ITEM} ${VERSION}`,
  },
  {
    path: '/admin/content/edit',
    action: 'content_edit',
    body: {
      id: ITEM,
      baseVersionId: VERSION,
      posts: [{ text: 'Tides turn twice a day.' }, { text: 'Here is why.' }],
      imageBrief: 'chibi at the shore',
    },
    schema: contentEditParamsSchema,
    detail: `${ITEM} on ${VERSION}`,
  },
  {
    path: '/admin/content/publish',
    action: 'content_publish',
    body: {
      id: ITEM,
      approvalId: APPROVAL,
      platform: 'x',
      url: 'https://x.com/someone/status/1874000000000000000',
    },
    schema: contentPublishParamsSchema,
    detail: `${ITEM} x`,
  },
  {
    path: '/admin/content/plan',
    action: 'content_plan',
    body: { id: ITEM, day: '2026-12-30' },
    schema: contentPlanParamsSchema,
    detail: `${ITEM} 2026-12-30`,
  },
  {
    path: '/admin/content/image',
    action: 'content_image',
    body: { id: ITEM, image: { mime: 'image/png', data: 'iVBORw0KGgoA' } },
    schema: contentImageParamsSchema,
    detail: `${ITEM} image/png 9 bytes`,
  },
] as const;

describe('content requests: access', () => {
  it.each(ROUTES)('$path needs a session, the CSRF token and the same origin', async (r) => {
    expect(
      (await req(h.port, 'POST', r.path, { headers: sameOrigin(h.port), body: r.body })).status,
    ).toBe(401);
    const noCsrf = await req(h.port, 'POST', r.path, {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: r.body,
    });
    expect(noCsrf.status).toBe(403);
    const crossSite = await req(h.port, 'POST', r.path, {
      headers: { ...write(), 'sec-fetch-site': 'cross-site' },
      body: r.body,
    });
    expect(crossSite.status).toBe(403);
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

  it('answers 404 for another content path', async () => {
    expect((await post('/admin/content/delete', { id: ITEM })).status).toBe(404);
    expect((await get('/admin/content/other')).status).toBe(404);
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

  it.each(ROUTES)('$path refuses a body that is not JSON', async (r) => {
    const res = await req(h.port, 'POST', r.path, {
      headers: { ...write(), 'content-type': 'text/plain' },
      body: JSON.stringify(r.body),
    });
    expect(res.status).toBe(415);
    expect(rows()).toHaveLength(0);
  });
});

describe('content requests: filing', () => {
  it.each(ROUTES)(
    '$path writes a $action request without an authenticator code, kicks root and audits without free text',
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
      const audit = h.deps.audit.list({ limit: 10 });
      expect(audit.map((a) => a.event)).toEqual(['admin_request', 'login']);
      expect(audit[0]?.detail).toBe(`${r.action} ${id} ${r.detail}`);
      for (const text of ['tides', 'moon', 'Shorter', 'Tides turn', 'chibi', 'x.com/someone'])
        expect(audit[0]?.detail).not.toContain(text);
      expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    },
  );

  it('sends the approval with exactly the version and hash it was given', async () => {
    expect((await post('/admin/content/approve', ROUTES[2].body)).status).toBe(202);
    expect(JSON.parse(rows()[0]?.params ?? '')).toEqual({
      id: ITEM,
      versionId: VERSION,
      hash: HASH,
    });
  });

  it('keeps the base version of an edit', async () => {
    expect((await post('/admin/content/edit', ROUTES[3].body)).status).toBe(202);
    expect(JSON.parse(rows()[0]?.params ?? '')).toMatchObject({ baseVersionId: VERSION });
  });

  it('accepts a picture of 1.4 MB, clears a plan with null and removes a picture with null', async () => {
    const data = 'A'.repeat(1_866_668);
    expect(
      (await post('/admin/content/image', { id: ITEM, image: { mime: 'image/webp', data } }))
        .status,
    ).toBe(202);
    writeResult(rows()[0]?.id ?? '', {
      action: 'content_image',
      status: 'applied',
      code: 'ok',
      message: 'picture attached',
      finished_at: new Date(START).toISOString(),
    });
    expect((await post('/admin/content/plan', { id: 'other1', day: null })).status).toBe(202);
    expect((await post('/admin/content/image', { id: 'other2', image: null })).status).toBe(202);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toContain('other2 removed');
  });

  it('empties the pictures of requests root can no longer run before a new picture is filed', async () => {
    const data = 'A'.repeat(1000);
    expect(
      (await post('/admin/content/image', { id: 'old1', image: { mime: 'image/png', data } }))
        .status,
    ).toBe(202);
    h.clock.advance(26 * 60 * 60 * 1000);
    auth = await createAccountAndLogin(h);
    expect(
      (await post('/admin/content/image', { id: 'new1', image: { mime: 'image/png', data } }))
        .status,
    ).toBe(202);
    const byId = new Map(
      rows().map((r) => [
        (JSON.parse(r.params ?? '{}') as { id: string }).id,
        JSON.parse(r.params ?? '{}') as { image: { data: string } },
      ]),
    );
    expect(byId.get('old1')?.image.data).toBe('');
    expect(byId.get('new1')?.image.data).toBe(data);
    expect(contentImageParamsSchema.safeParse(byId.get('old1')).success).toBe(false);
  });

  it('accepts a thread of 25 posts of 4000 characters (larger than the usual body limit)', async () => {
    const posts = Array.from({ length: 25 }, () => ({ text: 'é'.repeat(4000) }));
    const res = await post('/admin/content/edit', { id: ITEM, baseVersionId: VERSION, posts });
    expect(res.status).toBe(202);
  });

  it.each([
    ['/admin/content/new', 'no kind', { platforms: ['x'], title: 'T', pitch: 'p' }],
    [
      '/admin/content/new',
      'a video',
      { kind: 'short_video', platforms: ['x'], title: 'T', pitch: 'p' },
    ],
    ['/admin/content/new', 'no platform', { kind: 'post', platforms: [], title: 'T', pitch: 'p' }],
    [
      '/admin/content/new',
      'a too long title',
      { kind: 'post', platforms: ['x'], title: 't'.repeat(121), pitch: 'p' },
    ],
    [
      '/admin/content/new',
      'a too long pitch',
      { kind: 'post', platforms: ['x'], title: 'T', pitch: 'p'.repeat(601) },
    ],
    ['/admin/content/decide', 'changes without a note', { id: ITEM, decision: 'changes' }],
    [
      '/admin/content/decide',
      'changes with a blank note',
      { id: ITEM, decision: 'changes', note: ' \n ' },
    ],
    ['/admin/content/decide', 'an unknown decision', { id: ITEM, decision: 'approve' }],
    ['/admin/content/decide', 'an id with a path', { id: '../etc', decision: 'reject' }],
    [
      '/admin/content/decide',
      'an authenticator code',
      { id: ITEM, decision: 'reject', totpCode: '123456' },
    ],
    ['/admin/content/approve', 'no hash', { id: ITEM, versionId: VERSION }],
    [
      '/admin/content/approve',
      'an uppercase hash',
      { id: ITEM, versionId: VERSION, hash: 'AB'.repeat(32) },
    ],
    ['/admin/content/approve', 'no version', { id: ITEM, hash: HASH }],
    ['/admin/content/edit', 'no base version', { id: ITEM, posts: [{ text: 'a' }] }],
    ['/admin/content/edit', 'no posts', { id: ITEM, baseVersionId: VERSION, posts: [] }],
    [
      '/admin/content/edit',
      'an empty post',
      { id: ITEM, baseVersionId: VERSION, posts: [{ text: '' }] },
    ],
    [
      '/admin/content/publish',
      'a URL on another host',
      { id: ITEM, approvalId: APPROVAL, platform: 'x', url: 'https://evil.example/x.com/status/1' },
    ],
    [
      '/admin/content/publish',
      'a lookalike host',
      { id: ITEM, approvalId: APPROVAL, platform: 'x', url: 'https://x.com.evil.example/status/1' },
    ],
    [
      '/admin/content/publish',
      'plain http',
      { id: ITEM, approvalId: APPROVAL, platform: 'x', url: 'http://x.com/someone/status/1' },
    ],
    [
      '/admin/content/publish',
      'another platform',
      {
        id: ITEM,
        approvalId: APPROVAL,
        platform: 'bluesky',
        url: 'https://x.com/someone/status/1',
      },
    ],
    [
      '/admin/content/publish',
      'no approval',
      { id: ITEM, platform: 'x', url: 'https://x.com/someone/status/1' },
    ],
    ['/admin/content/plan', 'a day in another format', { id: ITEM, day: '30.12.2026' }],
    ['/admin/content/plan', 'no day', { id: ITEM }],
    ['/admin/content/image', 'a GIF', { id: ITEM, image: { mime: 'image/gif', data: 'R0lGODlh' } }],
    [
      '/admin/content/image',
      'a data URL instead of base64',
      { id: ITEM, image: { mime: 'image/png', data: 'data:image/png;base64,iVBORw0KGgo=' } },
    ],
    [
      '/admin/content/image',
      'a picture over 1.4 MB',
      { id: ITEM, image: { mime: 'image/png', data: 'A'.repeat(1_866_672) } },
    ],
    ['/admin/content/decide', 'null', null],
    ['/admin/content/approve', 'an array', [ITEM, VERSION, HASH]],
  ])('%s refuses %s (400) and audits the refusal', async (path, _label, body) => {
    const res = await post(path, body);
    expect(res.status).toBe(400);
    expect(res.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
    const action = `content_${path.split('/').pop() ?? ''}`;
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(`${action} refused (invalid_params)`);
  });

  it('is busy for the same item while any request about it waits for root, not for another item', async () => {
    const first = await post('/admin/content/approve', ROUTES[2].body);
    expect(first.status).toBe(202);
    const { id } = first.json<{ id: string }>();

    const again = await post('/admin/content/decide', { id: ITEM, decision: 'reject' });
    expect(again.status).toBe(409);
    expect(again.json().error.code).toBe('busy');
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `content_decide refused (busy) ${ITEM}`,
    );
    expect(
      (await post('/admin/content/decide', { id: 'another', decision: 'reject' })).status,
    ).toBe(202);

    writeResult(id, {
      action: 'content_approve',
      status: 'refused',
      code: 'stale',
      message: 'the version changed since you read it',
      processedAt: new Date(START + 2_000).toISOString(),
    });
    expect((await post('/admin/content/decide', { id: ITEM, decision: 'reject' })).status).toBe(
      202,
    );
  });

  it('does not stay busy forever when root never answers', async () => {
    expect((await post('/admin/content/decide', { id: ITEM, decision: 'defer' })).status).toBe(202);
    h.clock.advance(15 * 60 * 1000 + 1);
    expect((await post('/admin/content/decide', { id: ITEM, decision: 'accept' })).status).toBe(
      202,
    );
  });

  it('is busy for a new item with the same title while it waits, not for another title', async () => {
    const body = ROUTES[0].body;
    expect((await post('/admin/content/new', body)).status).toBe(202);
    const again = await post('/admin/content/new', body);
    expect(again.status).toBe(409);
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe('content_new refused (busy)');
    expect((await post('/admin/content/new', { ...body, title: 'Another' })).status).toBe(202);
  });

  it.each([
    ['stale', 'the version changed since you read it'],
    ['unknown_content', 'no content item with this id'],
    ['not_allowed', 'approve is not allowed in status drafting'],
    ['content_failed', 'the mind store refused it'],
    ['invalid_request', 'the params do not match'],
  ])('shows a %s refusal with its message', async (code, message) => {
    const { id } = (await post('/admin/content/approve', ROUTES[2].body)).json<{ id: string }>();
    writeResult(id, {
      action: 'content_approve',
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
