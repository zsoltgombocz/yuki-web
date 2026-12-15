import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, personaApplyParamsSchema } from '../src/admin-contracts.js';
import { createManualClock } from '../src/clock.js';
import { createRequestStore, REQUESTS_TABLE_SQL } from '../src/request-store.js';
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
const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');
const HISTORY_ID = '20261215T093000Z-1a2b3c';

interface LiveBody {
  files: { name: string; content: string; sha256: string; bytes: number }[];
  base: Record<string, string>;
  skipped: { name: string; reason: string }[];
}

interface RequestBody {
  id: string;
  status: string;
  action: string;
  summary: { files?: string[]; note?: string; historyId?: string };
  result: { status: string; code: string } | null;
  resultError: { code: string; message: string } | null;
  hint: string | null;
}

let h: Harness;
let auth: { cookie: string; csrf: string };

/** Headers of a logged-in same-origin write. */
const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const get = (path: string) => req(h.port, 'GET', path, { headers: { cookie: auth.cookie } });
const post = (path: string, body: unknown) => req(h.port, 'POST', path, { headers: write(), body });
const code = (): string => totpCode(SECRET, h.clock.now());

function persona(files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(h.personaDir, name), content);
}

async function live(): Promise<LiveBody> {
  const r = await get('/admin/persona');
  expect(r.status).toBe(200);
  return r.json<LiveBody>();
}

function rows(): unknown[] {
  const db = new Database(join(h.dataDir, 'requests.db'), { readonly: true });
  try {
    return db.prepare('SELECT * FROM requests').all();
  } finally {
    db.close();
  }
}

function saveVersion(id: string, files: Record<string, string>): void {
  const dir = join(h.adminDir, 'persona-history', id);
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
}

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
  persona({ 'character.md': '# Yuki\nCalm.\n', 'rules.yaml': 'quiet_hours: 23-7\n' });
});
afterEach(async () => {
  await h.close();
});

describe('access', () => {
  it('needs a session (401) on every admin endpoint', async () => {
    for (const [method, path] of [
      ['GET', '/admin/persona'],
      ['GET', '/admin/persona/history'],
      ['GET', `/admin/persona/history/${HISTORY_ID}`],
      ['GET', '/admin/requests'],
      ['POST', '/admin/persona/apply'],
      ['POST', '/admin/persona/rollback'],
    ] as const) {
      const r = await req(h.port, method, path, {
        headers: sameOrigin(h.port),
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses POSTs without the CSRF token or from another origin (403), before anything else', async () => {
    const base = (await live()).base;
    const body = {
      files: [{ name: 'character.md', content: 'new' }],
      base,
      totpCode: code(),
    };
    for (const path of ['/admin/persona/apply', '/admin/persona/rollback']) {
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
        headers: {
          cookie: auth.cookie,
          'x-csrf-token': auth.csrf,
          origin: 'https://evil.example',
        },
        body,
      });
      expect(otherOrigin.status).toBe(403);
    }
    expect(rows()).toHaveLength(0);
    // The TOTP code was not consumed by the refused requests.
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('writes are POST only', async () => {
    expect((await get('/admin/persona/apply')).status).toBe(405);
    const put = await req(h.port, 'PUT', '/admin/persona', { headers: write(), body: {} });
    expect(put.status).toBe(405);
    expect((await get('/admin/nope')).status).toBe(404);
  });

  it('answers 503 persona_not_configured when the directories are not set', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    for (const r of [
      await get('/admin/persona'),
      await get('/admin/persona/history'),
      await get(`/admin/persona/history/${HISTORY_ID}`),
      await post('/admin/persona/apply', { files: [], base: {}, totpCode: '1' }),
      await post('/admin/persona/rollback', { historyId: HISTORY_ID, base: {}, totpCode: '1' }),
    ]) {
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('persona_not_configured');
      expect(r.json().error.message).toContain('sudo yukictl web enable');
    }
    // The request list still works.
    expect((await get('/admin/requests')).status).toBe(200);
  });
});

describe('GET /admin/persona', () => {
  it('lists top-level regular files with content, hash and size', async () => {
    const body = await live();
    expect(body.files.map((f) => f.name)).toEqual(['character.md', 'rules.yaml']);
    expect(body.files[0]).toEqual({
      name: 'character.md',
      content: '# Yuki\nCalm.\n',
      sha256: sha('# Yuki\nCalm.\n'),
      bytes: 13,
    });
    expect(body.base).toEqual({
      'character.md': sha('# Yuki\nCalm.\n'),
      'rules.yaml': sha('quiet_hours: 23-7\n'),
    });
  });

  it('skips symlinks, oversized files, other names and directories', async () => {
    writeFileSync(join(h.dataDir, 'outside.md'), 'secret');
    symlinkSync(join(h.dataDir, 'outside.md'), join(h.personaDir, 'link.md'));
    writeFileSync(join(h.personaDir, 'big.md'), 'x'.repeat(256 * 1024 + 1));
    writeFileSync(join(h.personaDir, 'max.md'), 'x'.repeat(256 * 1024));
    writeFileSync(join(h.personaDir, 'notes.txt'), 'nope');
    writeFileSync(join(h.personaDir, '.hidden.md'), 'nope');
    mkdirSync(join(h.personaDir, 'dir.md'));
    mkdirSync(join(h.personaDir, 'sub'));
    writeFileSync(join(h.personaDir, 'sub', 'inner.md'), 'nope');
    const body = await live();
    expect(body.files.map((f) => f.name)).toEqual(['character.md', 'max.md', 'rules.yaml']);
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(body.skipped).toEqual(
      expect.arrayContaining([
        { name: 'big.md', reason: 'too_large' },
        { name: 'link.md', reason: 'symlink' },
        { name: 'dir.md', reason: 'not_regular' },
      ]),
    );
    // The oversized file is still part of the live set root compares `base` with.
    expect(Object.keys(body.base).sort()).toEqual([
      'big.md',
      'character.md',
      'max.md',
      'rules.yaml',
    ]);
  });
});

describe('POST /admin/persona/apply', () => {
  it('validates, steps up, inserts a contract row, kicks root and audits', async () => {
    const base = (await live()).base;
    const r = await post('/admin/persona/apply', {
      files: [
        { name: 'character.md', content: '# Yuki\nWarm.\n' },
        { name: 'new.yaml', content: 'a: 1\n' },
      ],
      base,
      note: '  warmer  ',
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();

    const [row] = rows() as Record<string, string>[];
    expect(row).toBeDefined();
    const parsed = adminRequestSchema.parse({
      ...row,
      params: JSON.parse(row?.params ?? ''),
    });
    expect(parsed).toEqual({
      id,
      action: 'persona_apply',
      params: {
        files: [
          { name: 'character.md', content: '# Yuki\nWarm.\n' },
          { name: 'new.yaml', content: 'a: 1\n' },
        ],
        base,
        note: 'warmer',
      },
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(personaApplyParamsSchema.safeParse(parsed.params).success).toBe(true);

    expect(readFileSync(join(h.dataDir, 'requests.kick'), 'utf8').trim()).toBe(
      new Date(START).toISOString(),
    );

    const audit = h.deps.audit.list({ limit: 10 });
    expect(audit.map((a) => a.event)).toEqual(['admin_request', 'step_up', 'login']);
    expect(audit[0]?.detail).toBe(`persona_apply ${id} (2 files)`);
    expect(audit[1]?.detail).toBe('totp for persona_apply');

    // Nothing of the content or the code reaches the logs.
    const logs = h.logs.join('\n');
    expect(logs).toContain('admin request created');
    expect(logs).not.toContain('Warm');
    expect(logs).not.toContain('warmer');

    // The live files are untouched: root applies.
    expect(readFileSync(join(h.personaDir, 'character.md'), 'utf8')).toBe('# Yuki\nCalm.\n');
  });

  it('creates requests.db 0600 in journal_mode DELETE with the exact table', async () => {
    const base = (await live()).base;
    expect(
      (
        await post('/admin/persona/apply', {
          files: [{ name: 'character.md', content: 'x' }],
          base,
          totpCode: code(),
        })
      ).status,
    ).toBe(202);
    const file = join(h.dataDir, 'requests.db');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(existsSync(`${file}-wal`)).toBe(false);
    expect(existsSync(`${file}-journal`)).toBe(false);
    const db = new Database(file, { readonly: true });
    try {
      expect(db.pragma('journal_mode', { simple: true })).toBe('delete');
      const sql = db
        .prepare<[], { sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'requests'")
        .get();
      expect(sql?.sql).toBe(REQUESTS_TABLE_SQL);
    } finally {
      db.close();
    }
  });

  it('refuses a stale base (409) without consuming the code', async () => {
    const base = (await live()).base;
    persona({ 'rules.yaml': 'changed: true\n' });
    const r = await post('/admin/persona/apply', {
      files: [{ name: 'character.md', content: 'x' }],
      base,
      totpCode: code(),
    });
    expect(r.status).toBe(409);
    expect(r.json().error.code).toBe('stale');
    // A missing or extra name is stale too.
    const { 'rules.yaml': _dropped, ...partial } = base;
    const r2 = await post('/admin/persona/apply', {
      files: [{ name: 'character.md', content: 'x' }],
      base: partial,
      totpCode: code(),
    });
    expect(r2.status).toBe(409);
    expect(rows()).toHaveLength(0);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('refuses a request whose files are all identical to the live ones', async () => {
    const base = (await live()).base;
    const r = await post('/admin/persona/apply', {
      files: [
        { name: 'character.md', content: '# Yuki\nCalm.\n' },
        { name: 'rules.yaml', content: 'quiet_hours: 23-7\n' },
      ],
      base,
      totpCode: code(),
    });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('no_changes');
    expect(rows()).toHaveLength(0);
  });

  it.each([
    ['a bad name', [{ name: '../escape.md', content: 'x' }]],
    ['a sub dir', [{ name: 'sub/x.md', content: 'x' }]],
    ['a wrong extension', [{ name: 'x.json', content: 'x' }]],
    ['an oversized file', [{ name: 'x.md', content: 'x'.repeat(256 * 1024 + 1) }]],
    ['no files', []],
    [
      'a duplicate',
      [
        { name: 'x.md', content: 'a' },
        { name: 'x.md', content: 'b' },
      ],
    ],
    ['21 files', Array.from({ length: 21 }, (_, i) => ({ name: `f${i}.md`, content: 'x' }))],
  ])('refuses %s (400)', async (_label, files) => {
    const base = (await live()).base;
    const r = await post('/admin/persona/apply', { files, base, totpCode: code() });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
  });

  it('refuses a long note and a body without a code', async () => {
    const base = (await live()).base;
    const files = [{ name: 'character.md', content: 'x' }];
    const long = await post('/admin/persona/apply', {
      files,
      base,
      note: 'n'.repeat(201),
      totpCode: code(),
    });
    expect(long.status).toBe(400);
    expect((await post('/admin/persona/apply', { files, base })).status).toBe(400);
  });

  it('refuses params over 2 MiB', async () => {
    const files = Array.from({ length: 9 }, (_, i) => ({
      name: `f${i}.md`,
      content: 'x'.repeat(250 * 1024),
    }));
    const base = (await live()).base;
    const r = await post('/admin/persona/apply', { files, base, totpCode: code() });
    expect(r.status).toBe(413);
    expect(rows()).toHaveLength(0);
  });

  it('refuses a wrong code and a replayed time step, and audits both', async () => {
    const base = (await live()).base;
    const files = [{ name: 'character.md', content: 'x' }];
    const good = code();
    const wrong = good === '000000' ? '111111' : '000000';
    const r1 = await post('/admin/persona/apply', { files, base, totpCode: wrong });
    expect(r1.status).toBe(403);
    expect(r1.json().error.code).toBe('step_up_failed');

    expect((await post('/admin/persona/apply', { files, base, totpCode: good })).status).toBe(202);
    // Same step again (also 10 s later, still inside the step): refused.
    h.clock.advance(10_000);
    const replay = await post('/admin/persona/apply', { files, base, totpCode: good });
    expect(replay.status).toBe(403);
    expect(rows()).toHaveLength(1);
    // The next step works.
    h.clock.advance(30_000);
    expect((await post('/admin/persona/apply', { files, base, totpCode: code() })).status).toBe(
      202,
    );

    const events = h.deps.audit
      .list({ limit: 20 })
      .map((a) => `${a.event}: ${a.detail ?? ''}`)
      .reverse();
    expect(events).toEqual([
      'login: ',
      'step_up_failure: wrong code for persona_apply',
      'step_up: totp for persona_apply',
      expect.stringMatching(/^admin_request: persona_apply [0-9a-f-]{36} \(1 files\)$/),
      'step_up_failure: code already used for persona_apply',
      'step_up: totp for persona_apply',
      expect.stringMatching(/^admin_request: persona_apply /),
    ]);
    expect(h.logs.join('\n')).not.toContain(good);
  });

  it('rate-limits step-up attempts (5 per minute) and audits it', async () => {
    const base = (await live()).base;
    const files = [{ name: 'character.md', content: 'x' }];
    for (let i = 0; i < 5; i++) {
      const r = await post('/admin/persona/apply', { files, base, totpCode: '999999x' });
      expect(r.status).toBe(403);
    }
    const limited = await post('/admin/persona/apply', { files, base, totpCode: code() });
    expect(limited.status).toBe(429);
    expect(h.deps.audit.list({ limit: 1 })[0]).toMatchObject({
      event: 'rate_limited',
      detail: 'step-up for persona_apply',
    });
    h.clock.advance(60_000);
    expect((await post('/admin/persona/apply', { files, base, totpCode: code() })).status).toBe(
      202,
    );
  });
});

describe('request store', () => {
  it('writes the kick file only after the row is committed', () => {
    const dir = h.dataDir;
    const file = join(dir, 'kick-order.db');
    let seen = -1;
    const store = createRequestStore({
      clock: createManualClock(START),
      file,
      kickFile: join(dir, 'kick-order.kick'),
      writeKick: () => {
        const other = new Database(file, { readonly: true });
        try {
          seen =
            other.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM requests').get()?.n ?? -1;
        } finally {
          other.close();
        }
      },
    });
    const { kicked } = store.insert('persona_apply', { files: [], base: {} });
    store.close();
    expect(kicked).toBe(true);
    expect(seen).toBe(1);
  });

  it('reports a failed kick without losing the request', () => {
    const store = createRequestStore({
      clock: createManualClock(START),
      file: ':memory:',
      kickFile: join(h.dataDir, 'missing-dir', 'requests.kick'),
    });
    const r = store.insert('persona_apply', {});
    expect(r.kicked).toBe(false);
    expect(store.get(r.id)?.status).toBe('pending');
    store.close();
  });
});

describe('history', () => {
  it('a missing index is an empty history; an invalid one is a 502', async () => {
    expect((await get('/admin/persona/history')).json()).toEqual({ versions: [] });
    mkdirSync(join(h.adminDir, 'persona-history'), { recursive: true });
    writeFileSync(join(h.adminDir, 'persona-history', 'index.json'), '{"versions": [{"id": 1}]}');
    const bad = await get('/admin/persona/history');
    expect(bad.status).toBe(502);
    expect(bad.json().error.code).toBe('history_invalid');
    writeFileSync(join(h.adminDir, 'persona-history', 'index.json'), 'not json');
    expect((await get('/admin/persona/history')).status).toBe(502);
  });

  it('returns a valid index', async () => {
    saveVersion(HISTORY_ID, { 'character.md': 'old' });
    const index = {
      versions: [
        {
          id: HISTORY_ID,
          createdAt: '2026-12-15T09:30:00.000Z',
          requestId: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
          action: 'persona_apply',
          files: [{ name: 'character.md', sha256: sha('old'), bytes: 3 }],
        },
      ],
    };
    writeFileSync(join(h.adminDir, 'persona-history', 'index.json'), JSON.stringify(index));
    expect((await get('/admin/persona/history')).json()).toEqual(index);
  });

  it('returns a version with its files, skipping symlinks', async () => {
    saveVersion(HISTORY_ID, { 'character.md': 'old', 'rules.yaml': 'r: 1\n' });
    writeFileSync(join(h.dataDir, 'secret.md'), 'secret');
    symlinkSync(
      join(h.dataDir, 'secret.md'),
      join(h.adminDir, 'persona-history', HISTORY_ID, 'link.md'),
    );
    const r = await get(`/admin/persona/history/${HISTORY_ID}`);
    expect(r.status).toBe(200);
    expect(r.json<{ id: string; files: { name: string }[] }>()).toEqual({
      id: HISTORY_ID,
      files: [
        { name: 'character.md', content: 'old', sha256: sha('old'), bytes: 3 },
        { name: 'rules.yaml', content: 'r: 1\n', sha256: sha('r: 1\n'), bytes: 5 },
      ],
    });
    expect(r.body).not.toContain('secret');
  });

  it('refuses traversal and malformed ids', async () => {
    mkdirSync(join(h.adminDir, 'persona-history'), { recursive: true });
    for (const id of [
      '..%2F..%2Fpersona',
      '20261215T093000Z-1a2b3c%2F..',
      '20261215T093000Z-1A2B3C',
      'index.json',
    ]) {
      const r = await get(`/admin/persona/history/${id}`);
      expect(r.status, id).toBe(400);
      expect(r.json().error.code).toBe('bad_id');
    }
    // Dot segments are normalized away by the URL parser and never reach the file system.
    expect((await get('/admin/persona/history/..')).status).toBe(404);
    expect((await get('/admin/persona/history/%2e%2e')).status).toBe(404);
    expect((await get(`/admin/persona/history/${HISTORY_ID}`)).status).toBe(404);
  });

  it('does not follow a symlinked version directory', async () => {
    mkdirSync(join(h.adminDir, 'persona-history'), { recursive: true });
    symlinkSync(h.personaDir, join(h.adminDir, 'persona-history', HISTORY_ID));
    const r = await get(`/admin/persona/history/${HISTORY_ID}`);
    expect(r.status).toBe(404);
  });
});

describe('POST /admin/persona/rollback', () => {
  it('creates a rollback request after the step-up', async () => {
    saveVersion(HISTORY_ID, { 'character.md': 'old' });
    const base = (await live()).base;
    const r = await post('/admin/persona/rollback', {
      historyId: HISTORY_ID,
      base,
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const [row] = rows() as Record<string, string>[];
    expect(row?.action).toBe('persona_rollback');
    expect(JSON.parse(row?.params ?? '')).toEqual({ historyId: HISTORY_ID, base });
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `persona_rollback ${r.json<{ id: string }>().id} to ${HISTORY_ID}`,
    );
  });

  it('refuses an unknown version, a stale base, an identical version and a wrong code', async () => {
    const base = (await live()).base;
    const unknown = await post('/admin/persona/rollback', {
      historyId: HISTORY_ID,
      base,
      totpCode: code(),
    });
    expect(unknown.status).toBe(404);
    expect(unknown.json().error.code).toBe('unknown_history');

    saveVersion(HISTORY_ID, {
      'character.md': '# Yuki\nCalm.\n',
      'rules.yaml': 'quiet_hours: 23-7\n',
    });
    const same = await post('/admin/persona/rollback', {
      historyId: HISTORY_ID,
      base,
      totpCode: code(),
    });
    expect(same.status).toBe(400);
    expect(same.json().error.code).toBe('no_changes');

    const other = '20261215T080000Z-abcdef';
    saveVersion(other, { 'character.md': 'old' });
    const stale = await post('/admin/persona/rollback', {
      historyId: other,
      base: { 'character.md': sha('nope') },
      totpCode: code(),
    });
    expect(stale.status).toBe(409);

    const bad = await post('/admin/persona/rollback', {
      historyId: '../x',
      base,
      totpCode: code(),
    });
    expect(bad.status).toBe(400);

    const wrong = await post('/admin/persona/rollback', {
      historyId: other,
      base,
      totpCode: '12345',
    });
    expect(wrong.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });
});

describe('request status', () => {
  async function apply(): Promise<string> {
    const base = (await live()).base;
    const r = await post('/admin/persona/apply', {
      files: [{ name: 'character.md', content: 'x' }],
      base,
      note: 'a note',
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    return r.json<{ id: string }>().id;
  }

  function writeResult(id: string, body: unknown): void {
    mkdirSync(join(h.adminDir, 'results'), { recursive: true });
    writeFileSync(join(h.adminDir, 'results', `${id}.json`), JSON.stringify(body));
  }

  it('is pending, then shows root result', async () => {
    const id = await apply();
    const pending = await get(`/admin/requests/${id}`);
    expect(pending.json<RequestBody>()).toMatchObject({
      id,
      action: 'persona_apply',
      status: 'pending',
      summary: { files: ['character.md'], note: 'a note' },
      result: null,
      resultError: null,
      hint: null,
    });
    expect(pending.body).not.toContain('"content"');

    writeResult(id, {
      id,
      action: 'persona_apply',
      status: 'applied',
      code: 'ok',
      message: 'Applied.',
      processedAt: '2026-12-15T10:00:30.000Z',
      historyId: HISTORY_ID,
      changed: ['character.md'],
      restarted: true,
    });
    const done = await get(`/admin/requests/${id}`);
    expect(done.json<RequestBody>()).toMatchObject({
      status: 'applied',
      result: { status: 'applied', code: 'ok' },
      hint: null,
    });

    const list = await get('/admin/requests');
    expect(list.json<{ items: RequestBody[] }>().items.map((i) => i.id)).toEqual([id]);
  });

  it('lists newest first', async () => {
    const first = await apply();
    h.clock.advance(31_000);
    const second = await apply();
    const list = await get('/admin/requests');
    expect(list.json<{ items: RequestBody[] }>().items.map((i) => i.id)).toEqual([second, first]);
  });

  it('reports an invalid result file as result_invalid without crashing', async () => {
    const id = await apply();
    writeResult(id, { id, status: 'applied' });
    const r = await get(`/admin/requests/${id}`);
    expect(r.status).toBe(200);
    expect(r.json<RequestBody>()).toMatchObject({
      status: 'pending',
      result: null,
      resultError: { code: 'result_invalid' },
    });
    // A result for another id is not accepted either.
    writeResult(id, {
      id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
      action: 'persona_apply',
      status: 'applied',
      code: 'ok',
      message: 'ok',
      processedAt: '2026-12-15T10:00:30.000Z',
    });
    expect((await get(`/admin/requests/${id}`)).json<RequestBody>().resultError?.code).toBe(
      'result_invalid',
    );
    writeFileSync(join(h.adminDir, 'results', `${id}.json`), '{{{');
    expect((await get(`/admin/requests/${id}`)).json<RequestBody>().resultError?.code).toBe(
      'result_invalid',
    );
  });

  it('hints at the processor when a request stays pending for 3 minutes', async () => {
    const id = await apply();
    h.clock.advance(3 * 60_000 + 1);
    const r = await get(`/admin/requests/${id}`);
    expect(r.json<RequestBody>().hint).toContain('systemctl status yuki-admin.path');
  });

  it('404 for unknown or malformed ids', async () => {
    expect((await get('/admin/requests/3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e')).status).toBe(404);
    expect((await get('/admin/requests/..%2F..%2Fweb.db')).status).toBe(404);
  });
});
