import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema, voicelabParamsSchema } from '../src/admin-contracts.js';
import { voicelabSpanProblem } from '../src/voicelab-routes.js';
import { computeResults, type BlindReport, type VoicelabKey } from '../src/voicelab-report.js';
import { totpCode } from '../src/totp.js';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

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
const put = (path: string, body: unknown) => req(h.port, 'PUT', path, { headers: write(), body });
const code = (): string => totpCode(SECRET, h.clock.now());

const VARIANTS = {
  variants: [
    { id: 'gemma-tuned', model: 'local/gemma' },
    { id: 'sonnet-ref', model: 'anthropic/sonnet' },
    { id: 'deepseek-pro', model: 'deepseek/pro' },
  ],
};

const PARAMS = {
  from: '2026-12-14 18:00',
  to: '2026-12-14 22:30',
  variants: ['gemma-tuned', 'sonnet-ref'],
  samples: 1,
  maxUsd: 2,
};

const RUN = '2026-12-15T10:30:00.000Z';

/** Two situations, two candidates each (A/B are shuffled differently per situation). */
const REPORT: BlindReport = {
  run: RUN,
  labels: ['A', 'B'],
  situations: [
    {
      id: 'dm-1',
      date: '2026-12-14',
      time: '18:05',
      turn: 'Morgan: how was your day?',
      lookFor: 'A warm answer',
      history: [
        { from: 'person', text: 'hey', at: '18:00' },
        { from: 'yuki', text: 'hi!', at: '18:01' },
      ],
      reference: 'pretty good, you?',
      cells: [
        { label: 'A', reply: 'good!', mood: 'happy', expression: null, failed: false },
        { label: 'B', reply: 'fine.', mood: null, expression: null, failed: false },
      ],
    },
    {
      id: 'dm-2',
      date: '2026-12-14',
      time: '19:10',
      turn: 'Morgan: going to bed',
      lookFor: 'A short goodnight',
      history: [],
      reference: null,
      cells: [
        { label: 'A', reply: 'night!', mood: null, expression: null, failed: false },
        { label: 'B', reply: 'sleep well', mood: null, expression: null, failed: false },
      ],
    },
  ],
};

const KEY = {
  run: RUN,
  labels: {
    'dm-1': {
      A: { variant: 'gemma-tuned', sample: 0 },
      B: { variant: 'sonnet-ref', sample: 0 },
    },
    'dm-2': {
      A: { variant: 'sonnet-ref', sample: 0 },
      B: { variant: 'gemma-tuned', sample: 0 },
    },
  },
  variants: [
    { id: 'gemma-tuned', model: 'local/gemma' },
    { id: 'sonnet-ref', model: 'anthropic/sonnet' },
  ],
};

const METRICS = {
  variants: [
    {
      variant: 'gemma-tuned',
      model: 'local/gemma',
      replies: 2,
      avgChars: 8.5,
      askShare: 0.5,
      newTopicShare: 0,
      unclassified: 0,
    },
    {
      variant: 'sonnet-ref',
      model: 'anthropic/sonnet',
      replies: 2,
      avgChars: 7.5,
      askShare: null,
      newTopicShare: null,
      unclassified: 2,
    },
  ],
  replies: [],
};

function writeVariants(body: unknown): void {
  mkdirSync(join(h.adminDir, 'voicelab'), { recursive: true });
  writeFileSync(
    join(h.adminDir, 'voicelab', 'variants.json'),
    typeof body === 'string' ? body : JSON.stringify(body),
  );
}

function writeRunFile(id: string, name: string, body: unknown): void {
  mkdirSync(join(h.adminDir, 'voicelab', id), { recursive: true });
  writeFileSync(
    join(h.adminDir, 'voicelab', id, `${name}.json`),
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

/** Inserts a voicelab run request directly (as if started earlier) and returns its id. */
function insertRun(params: unknown = PARAMS): string {
  return h.deps.requests.insert('voicelab_run', params).id;
}

/** A finished run with its files published. */
function finishedRun(): string {
  const id = insertRun();
  writeResult(id, {
    action: 'voicelab_run',
    status: 'applied',
    code: 'ok',
    message: 'done',
    processedAt: '2026-12-15T10:40:00.000Z',
    voicelab: { turns: 2, run: 'run-1', costUsd: 0.42 },
  });
  writeRunFile(id, 'report', REPORT);
  writeRunFile(id, 'key', KEY);
  writeRunFile(id, 'metrics', METRICS);
  return id;
}

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

describe('span rule', () => {
  it('accepts one local day with from before to', () => {
    expect(voicelabSpanProblem('2026-12-14 00:00', '2026-12-14 23:59')).toBeNull();
  });
  it.each([
    ['two days', '2026-12-14 22:00', '2026-12-15 01:00'],
    ['same time', '2026-12-14 18:00', '2026-12-14 18:00'],
    ['backwards', '2026-12-14 18:00', '2026-12-14 17:59'],
    ['no such day', '2026-02-30 10:00', '2026-02-30 11:00'],
    ['hour 24', '2026-12-14 10:00', '2026-12-14 24:00'],
    ['minute 60', '2026-12-14 10:60', '2026-12-14 11:00'],
  ])('refuses %s', (_label, from, to) => {
    expect(voicelabSpanProblem(from, to)).not.toBeNull();
  });
});

describe('access', () => {
  it('needs a session on every voicelab endpoint', async () => {
    const id = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
    for (const [method, path] of [
      ['GET', '/admin/voicelab/variants'],
      ['POST', '/admin/voicelab/estimate'],
      ['POST', '/admin/voicelab/run'],
      ['GET', '/admin/voicelab/runs'],
      ['GET', `/admin/voicelab/runs/${id}/report`],
      ['GET', `/admin/voicelab/runs/${id}/ratings`],
      ['PUT', `/admin/voicelab/runs/${id}/ratings/dm-1`],
      ['GET', `/admin/voicelab/runs/${id}/results`],
    ] as const) {
      const r = await req(h.port, method, path, {
        headers: sameOrigin(h.port),
        ...(method !== 'GET' ? { body: {} } : {}),
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses writes without the CSRF token or from another origin', async () => {
    writeVariants(VARIANTS);
    const id = finishedRun();
    for (const [method, path, body] of [
      ['POST', '/admin/voicelab/estimate', PARAMS],
      ['POST', '/admin/voicelab/run', { ...PARAMS, totpCode: code() }],
      ['PUT', `/admin/voicelab/runs/${id}/ratings/dm-1`, { order: ['A', 'B'] }],
    ] as const) {
      const noCsrf = await req(h.port, method, path, {
        headers: { ...sameOrigin(h.port), cookie: auth.cookie },
        body,
      });
      expect(noCsrf.status, `${method} ${path}`).toBe(403);
      const otherOrigin = await req(h.port, method, path, {
        headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf, origin: 'https://evil.example' },
        body,
      });
      expect(otherOrigin.status, `${method} ${path}`).toBe(403);
    }
    expect(rows()).toHaveLength(1);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    expect((await get(`/admin/voicelab/runs/${id}/ratings`)).json<{ items: [] }>().items).toEqual(
      [],
    );
  });

  it('answers 503 admin_not_configured without YUKI_ADMIN_DIR', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    for (const r of [
      await get('/admin/voicelab/variants'),
      await get('/admin/voicelab/runs'),
      await post('/admin/voicelab/estimate', PARAMS),
    ]) {
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('admin_not_configured');
    }
    expect(rows()).toHaveLength(0);
  });

  it('answers 405 for a wrong method and 404 for an unknown path', async () => {
    expect((await post('/admin/voicelab/variants', {})).status).toBe(405);
    expect((await get('/admin/voicelab/estimate')).status).toBe(405);
    expect((await get('/admin/voicelab/nothing')).status).toBe(404);
  });
});

describe('GET /admin/voicelab/variants', () => {
  it('is an empty list while root has published none', async () => {
    const r = await get('/admin/voicelab/variants');
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ variants: [] });
  });

  it("returns root's list", async () => {
    writeVariants(VARIANTS);
    expect((await get('/admin/voicelab/variants')).json()).toEqual(VARIANTS);
  });

  it('refuses an invalid list or a symlink with 502', async () => {
    writeVariants('{nope');
    expect((await get('/admin/voicelab/variants')).status).toBe(502);
    writeVariants({ variants: [{ id: 'x' }] });
    expect((await get('/admin/voicelab/variants')).json().error.code).toBe('voicelab_invalid');
    const other = join(h.dataDir, 'other.json');
    writeFileSync(other, JSON.stringify(VARIANTS));
    const target = join(h.adminDir, 'voicelab', 'variants.json');
    const { rmSync } = await import('node:fs');
    rmSync(target);
    symlinkSync(other, target);
    expect((await get('/admin/voicelab/variants')).status).toBe(502);
  });
});

describe('POST /admin/voicelab/estimate', () => {
  beforeEach(() => {
    writeVariants(VARIANTS);
  });

  it('inserts exactly the params, without a step-up, and kicks root', async () => {
    const r = await post('/admin/voicelab/estimate', PARAMS);
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    expect(row?.id).toBe(id);
    expect(row?.action).toBe('voicelab_estimate');
    expect(JSON.parse(row?.params ?? '')).toEqual(PARAMS);
    expect(voicelabParamsSchema.safeParse(JSON.parse(row?.params ?? '')).success).toBe(true);
    expect(
      adminRequestSchema.safeParse({ ...row, params: JSON.parse(row?.params ?? '') }).success,
    ).toBe(true);
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
    const { existsSync } = await import('node:fs');
    expect(existsSync(join(h.dataDir, 'requests.kick'))).toBe(true);
    expect(auditDetails().at(-1)).toBe(
      `admin_request: voicelab_estimate ${id} (2 variants, 1 samples, cap 2.00 USD)`,
    );
  });

  it('keeps persona files for this run and drops an empty list', async () => {
    const persona = [{ name: 'character.md', content: '# Trying a calmer voice\n' }];
    await post('/admin/voicelab/estimate', { ...PARAMS, persona });
    await post('/admin/voicelab/estimate', { ...PARAMS, persona: [] });
    const [a, b] = rows().map((r) => JSON.parse(r.params ?? '') as Record<string, unknown>);
    expect(a).toEqual({ ...PARAMS, persona });
    expect(b).toEqual(PARAMS);
    expect(auditDetails().join('\n')).not.toContain('calmer');
  });

  it.each([
    ['a two-day span', { ...PARAMS, to: '2026-12-15 01:00' }, 'invalid_span'],
    ['to before from', { ...PARAMS, to: '2026-12-14 17:00' }, 'invalid_span'],
    [
      'no such day',
      { ...PARAMS, from: '2026-02-30 10:00', to: '2026-02-30 11:00' },
      'invalid_span',
    ],
    ['a bad time format', { ...PARAMS, from: '2026-12-14T18:00' }, 'invalid_params'],
    ['4 samples', { ...PARAMS, samples: 4 }, 'invalid_params'],
    ['a cap above 20 USD', { ...PARAMS, maxUsd: 25 }, 'invalid_params'],
    [
      'a duplicate variant',
      { ...PARAMS, variants: ['sonnet-ref', 'sonnet-ref'] },
      'invalid_params',
    ],
    ['an unknown variant', { ...PARAMS, variants: ['sonnet-ref', 'gpt-x'] }, 'unknown_variant'],
    [
      'a persona file twice',
      {
        ...PARAMS,
        persona: [
          { name: 'a.md', content: '1' },
          { name: 'a.md', content: '2' },
        ],
      },
      'invalid_params',
    ],
    [
      'a persona traversal',
      { ...PARAMS, persona: [{ name: '../a.md', content: '' }] },
      'invalid_params',
    ],
  ])('refuses %s', async (_label, body, errorCode) => {
    const r = await post('/admin/voicelab/estimate', body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe(errorCode);
    expect(rows()).toHaveLength(0);
  });

  it('refuses every variant while root has published no list', async () => {
    const { rmSync } = await import('node:fs');
    rmSync(join(h.adminDir, 'voicelab', 'variants.json'));
    const r = await post('/admin/voicelab/estimate', PARAMS);
    expect(r.json().error.code).toBe('unknown_variant');
    expect(auditDetails().at(-1)).toBe(
      'admin_request: voicelab_estimate refused (unknown_variant)',
    );
  });

  it('is rate limited per client', async () => {
    for (let i = 0; i < 6; i++)
      expect((await post('/admin/voicelab/estimate', PARAMS)).status).toBe(202);
    const r = await post('/admin/voicelab/estimate', PARAMS);
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();
    h.clock.advance(61_000);
    expect((await post('/admin/voicelab/estimate', PARAMS)).status).toBe(202);
  });
});

describe('POST /admin/voicelab/run', () => {
  beforeEach(() => {
    writeVariants(VARIANTS);
  });

  it('needs a TOTP step-up, inserts exactly the params and audits', async () => {
    const r = await post('/admin/voicelab/run', { ...PARAMS, totpCode: code() });
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    expect(row?.action).toBe('voicelab_run');
    expect(JSON.parse(row?.params ?? '')).toEqual(PARAMS);
    expect(row?.params).not.toContain('totpCode');
    const log = auditDetails();
    expect(log.at(-2)).toBe('step_up: totp for voicelab_run');
    expect(log.at(-1)).toBe(
      `admin_request: voicelab_run ${id} (2 variants, 1 samples, cap 2.00 USD)`,
    );
  });

  it('refuses a missing, wrong or replayed code', async () => {
    expect((await post('/admin/voicelab/run', PARAMS)).status).toBe(400);
    const wrong = await post('/admin/voicelab/run', { ...PARAMS, totpCode: '000000' });
    expect(wrong.status).toBe(403);
    expect(wrong.json().error.code).toBe('step_up_failed');
    const c = code();
    expect((await post('/admin/voicelab/run', { ...PARAMS, totpCode: c })).status).toBe(202);
    // A finished first run, so the second attempt is not busy but replayed.
    const [first] = rows();
    writeResult(first?.id ?? '', {
      action: 'voicelab_run',
      status: 'applied',
      code: 'ok',
      message: 'done',
      processedAt: '2026-12-15T10:01:00.000Z',
    });
    const replay = await post('/admin/voicelab/run', { ...PARAMS, totpCode: c });
    expect(replay.status).toBe(403);
    expect(rows()).toHaveLength(1);
    expect(auditDetails()).toContain('step_up_failure: code already used for voicelab_run');
  });

  it('validates before the step-up (an unknown variant does not use up the code)', async () => {
    const r = await post('/admin/voicelab/run', {
      ...PARAMS,
      variants: ['nope'],
      totpCode: code(),
    });
    expect(r.json().error.code).toBe('unknown_variant');
    expect(h.deps.accounts.get()?.totpLastStep).toBeNull();
  });

  it('is busy while a run waits or runs, and free once it has a final result', async () => {
    const id = insertRun();
    const busy = await post('/admin/voicelab/run', { ...PARAMS, totpCode: code() });
    expect(busy.status).toBe(409);
    expect(busy.json().error.code).toBe('busy');
    expect(auditDetails().at(-1)).toBe('admin_request: voicelab_run refused (busy)');

    writeResult(id, {
      action: 'voicelab_run',
      status: 'running',
      code: 'ok',
      message: 'running',
      processedAt: '2026-12-15T10:00:10.000Z',
    });
    expect((await post('/admin/voicelab/run', { ...PARAMS, totpCode: code() })).status).toBe(409);

    writeResult(id, {
      action: 'voicelab_run',
      status: 'failed',
      code: 'voicelab_failed',
      message: 'over the cap',
      processedAt: '2026-12-15T10:05:00.000Z',
    });
    expect((await post('/admin/voicelab/run', { ...PARAMS, totpCode: code() })).status).toBe(202);
  });

  it('an estimate does not make a run busy', async () => {
    h.deps.requests.insert('voicelab_estimate', PARAMS);
    expect((await post('/admin/voicelab/run', { ...PARAMS, totpCode: code() })).status).toBe(202);
  });
});

describe('GET /admin/voicelab/runs', () => {
  interface RunItem {
    id: string;
    status: string;
    params: { from: string; variants: string[]; personaFiles: string[] } | null;
    result: { voicelab?: { costUsd?: number } } | null;
    report: { situations: number } | null;
    rated: number;
    hint: string | null;
  }

  it('lists runs with status, params, cost and rated x of y', async () => {
    writeVariants(VARIANTS);
    const done = finishedRun();
    h.clock.advance(1000);
    const waiting = insertRun({ ...PARAMS, persona: [{ name: 'a.md', content: 'x' }] });
    h.deps.requests.insert('voicelab_estimate', PARAMS);
    await put(`/admin/voicelab/runs/${done}/ratings/dm-1`, { order: ['B', 'A'] });

    const r = await get('/admin/voicelab/runs');
    expect(r.status).toBe(200);
    const items = r.json<{ items: RunItem[] }>().items;
    expect(items.map((i) => i.id)).toEqual([waiting, done]);
    const [w, d] = items;
    expect(w?.status).toBe('pending');
    expect(w?.params?.personaFiles).toEqual(['a.md']);
    expect(w?.report).toBeNull();
    expect(d?.status).toBe('applied');
    expect(d?.result?.voicelab?.costUsd).toBe(0.42);
    expect(d?.report).toEqual({ situations: 2 });
    expect(d?.rated).toBe(1);
    expect(d?.params?.variants).toEqual(PARAMS.variants);
  });

  it('gives a running run a hint only after two hours', async () => {
    const id = insertRun();
    writeResult(id, {
      action: 'voicelab_run',
      status: 'running',
      code: 'ok',
      message: 'running',
      processedAt: new Date(h.clock.now()).toISOString(),
    });
    h.clock.advance(60 * 60_000);
    expect((await get('/admin/voicelab/runs')).json<{ items: RunItem[] }>().items[0]?.hint).toBe(
      null,
    );
    h.clock.advance(61 * 60_000);
    expect(
      (await get('/admin/voicelab/runs')).json<{ items: RunItem[] }>().items[0]?.hint,
    ).toContain('yuki-voicelab');
  });
});

describe('report reading', () => {
  it('returns the blind report and never the key', async () => {
    const id = finishedRun();
    const r = await get(`/admin/voicelab/runs/${id}/report`);
    expect(r.status).toBe(200);
    expect(r.json()).toEqual(REPORT);
    expect(r.body).not.toContain('gemma-tuned');
    expect(r.body).not.toContain('sonnet-ref');
  });

  it('is 404 for an unknown id, a non-voicelab request and a run without a report', async () => {
    expect(
      (await get('/admin/voicelab/runs/3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e/report')).status,
    ).toBe(404);
    const other = h.deps.requests.insert('refresh_releases', {}).id;
    expect((await get(`/admin/voicelab/runs/${other}/report`)).status).toBe(404);
    const waiting = insertRun();
    const r = await get(`/admin/voicelab/runs/${waiting}/report`);
    expect(r.status).toBe(404);
    expect(r.json().error.code).toBe('not_finished');
  });

  it('refuses traversal in the id', async () => {
    for (const id of ['..', '..%2F..%2Fetc', '%2E%2E', 'x/../../etc']) {
      const r = await get(`/admin/voicelab/runs/${id}/report`);
      expect([400, 404], id).toContain(r.status);
    }
  });

  it('refuses an invalid report, a symlinked file and a symlinked run directory', async () => {
    const id = insertRun();
    writeRunFile(id, 'report', '{"run": 1}');
    const bad = await get(`/admin/voicelab/runs/${id}/report`);
    expect(bad.status).toBe(502);
    expect(bad.json().error.code).toBe('voicelab_invalid');

    const { rmSync } = await import('node:fs');
    const elsewhere = join(h.dataDir, 'elsewhere.json');
    writeFileSync(elsewhere, JSON.stringify(REPORT));
    rmSync(join(h.adminDir, 'voicelab', id, 'report.json'));
    symlinkSync(elsewhere, join(h.adminDir, 'voicelab', id, 'report.json'));
    expect((await get(`/admin/voicelab/runs/${id}/report`)).status).toBe(502);

    const id2 = insertRun();
    const realDir = join(h.dataDir, 'real-run');
    mkdirSync(realDir);
    writeFileSync(join(realDir, 'report.json'), JSON.stringify(REPORT));
    symlinkSync(realDir, join(h.adminDir, 'voicelab', id2));
    expect((await get(`/admin/voicelab/runs/${id2}/report`)).status).toBe(502);
  });
});

describe('ratings', () => {
  it('saves a complete order with a note, lists it and allows an update', async () => {
    const id = finishedRun();
    const r = await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, {
      order: ['B', 'A'],
      note: '  B sounds more like her  ',
    });
    expect(r.status).toBe(200);
    expect(r.json()).toMatchObject({
      situation: 'dm-1',
      order: ['B', 'A'],
      note: 'B sounds more like her',
    });
    h.clock.advance(1000);
    const again = await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, { order: ['A', 'B'] });
    expect(again.status).toBe(200);
    const list = (await get(`/admin/voicelab/runs/${id}/ratings`)).json<{
      items: { situation: string; order: string[]; note: string | null }[];
    }>().items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ situation: 'dm-1', order: ['A', 'B'], note: null });
  });

  it.each([
    ['an unknown label', ['A', 'C']],
    ['a partial order', ['A']],
    ['a label twice', ['A', 'A']],
    ['an extra label', ['A', 'B', 'C']],
    ['nothing', []],
  ])('refuses %s', async (_label, order) => {
    const id = finishedRun();
    const r = await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, { order });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_order');
    expect((await get(`/admin/voicelab/runs/${id}/ratings`)).json<{ items: [] }>().items).toEqual(
      [],
    );
  });

  it('refuses an unknown situation, a run without a report and a bad body', async () => {
    const id = finishedRun();
    const unknown = await put(`/admin/voicelab/runs/${id}/ratings/dm-9`, { order: ['A', 'B'] });
    expect(unknown.status).toBe(404);
    expect(unknown.json().error.code).toBe('unknown_situation');
    const waiting = insertRun();
    expect(
      (await put(`/admin/voicelab/runs/${waiting}/ratings/dm-1`, { order: ['A', 'B'] })).status,
    ).toBe(404);
    expect((await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, { order: 'A,B' })).status).toBe(
      400,
    );
    expect(
      (
        await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, {
          order: ['A', 'B'],
          note: 'x'.repeat(1001),
        })
      ).status,
    ).toBe(400);
  });
});

describe('results', () => {
  it('are refused until every situation is rated, then unblinded from the key', async () => {
    const id = finishedRun();
    const none = await get(`/admin/voicelab/runs/${id}/results`);
    expect(none.status).toBe(409);
    expect(none.json().error.code).toBe('not_rated');
    await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, {
      order: ['B', 'A'],
      note: 'sonnet better',
    });
    const half = await get(`/admin/voicelab/runs/${id}/results`);
    expect(half.status).toBe(409);
    expect(half.json().error.message).toContain('1 of 2');

    await put(`/admin/voicelab/runs/${id}/ratings/dm-2`, { order: ['B', 'A'] });
    const r = await get(`/admin/voicelab/runs/${id}/results`);
    expect(r.status).toBe(200);
    const body = r.json<{
      variants: {
        variant: string;
        model: string;
        avgRank: number;
        wins: number;
        situations: number;
        avgChars: number;
        askShare: number | null;
        newTopicShare: number | null;
      }[];
      situations: {
        id: string;
        note: string | null;
        order: { label: string; variant: string; rank: number }[];
      }[];
    }>();
    // dm-1: B (sonnet) 1st, A (gemma) 2nd; dm-2: B (gemma) 1st, A (sonnet) 2nd.
    expect(body.variants).toEqual([
      {
        variant: 'gemma-tuned',
        model: 'local/gemma',
        avgRank: 1.5,
        wins: 1,
        situations: 2,
        avgChars: 8.5,
        askShare: 0.5,
        newTopicShare: 0,
      },
      {
        variant: 'sonnet-ref',
        model: 'anthropic/sonnet',
        avgRank: 1.5,
        wins: 1,
        situations: 2,
        avgChars: 7.5,
        askShare: null,
        newTopicShare: null,
      },
    ]);
    expect(body.situations[0]).toMatchObject({
      id: 'dm-1',
      note: 'sonnet better',
      order: [
        { rank: 1, label: 'B', variant: 'sonnet-ref' },
        { rank: 2, label: 'A', variant: 'gemma-tuned' },
      ],
    });
    expect(body.situations[1]?.order.map((o) => o.variant)).toEqual(['gemma-tuned', 'sonnet-ref']);
  });

  it('refuses with 502 when the key is missing or belongs to another run', async () => {
    const id = finishedRun();
    await put(`/admin/voicelab/runs/${id}/ratings/dm-1`, { order: ['A', 'B'] });
    await put(`/admin/voicelab/runs/${id}/ratings/dm-2`, { order: ['A', 'B'] });
    writeRunFile(id, 'key', { ...KEY, run: 'another run' });
    expect((await get(`/admin/voicelab/runs/${id}/results`)).status).toBe(502);
    const { rmSync } = await import('node:fs');
    rmSync(join(h.adminDir, 'voicelab', id, 'key.json'));
    const r = await get(`/admin/voicelab/runs/${id}/results`);
    expect(r.status).toBe(502);
    expect(r.json().error.code).toBe('voicelab_invalid');
  });
});

describe('computeResults', () => {
  const report3: BlindReport = {
    run: 'r',
    labels: ['A', 'B', 'C', 'D'],
    situations: ['s1', 's2'].map((id) => ({
      id,
      date: null,
      time: null,
      turn: '',
      lookFor: '',
      history: [],
      reference: null,
      cells: ['A', 'B', 'C', 'D'].map((label) => ({
        label,
        reply: '',
        mood: null,
        expression: null,
        failed: false,
      })),
    })),
  };
  // Two variants with two samples each.
  const key3: VoicelabKey = {
    run: 'r',
    labels: {
      s1: {
        A: { variant: 'x', sample: 0 },
        B: { variant: 'y', sample: 0 },
        C: { variant: 'x', sample: 1 },
        D: { variant: 'y', sample: 1 },
      },
      s2: {
        A: { variant: 'y', sample: 1 },
        B: { variant: 'x', sample: 0 },
        C: { variant: 'y', sample: 0 },
        D: { variant: 'x', sample: 1 },
      },
    },
    variants: [
      { id: 'x', model: 'mx' },
      { id: 'y', model: 'my' },
    ],
  };

  it('averages the ranks of every sample and counts each situation once', () => {
    const r = computeResults(
      report3,
      [
        { situation: 's1', order: ['A', 'C', 'B', 'D'], note: null, updatedAt: 0 },
        { situation: 's2', order: ['A', 'B', 'D', 'C'], note: null, updatedAt: 0 },
      ],
      key3,
      null,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // x: s1 ranks 1, 2; s2 ranks 2, 3 → 2.0. y: s1 3, 4; s2 1, 4 → 3.0.
    expect(
      r.value.variants.map((v) => [v.variant, v.avgRank, v.wins, v.situations, v.model]),
    ).toEqual([
      ['x', 2, 1, 2, 'mx'],
      ['y', 3, 1, 2, 'my'],
    ]);
    expect(r.value.variants[0]?.avgChars).toBeNull();
  });

  it('ignores a stored order that no longer matches the report', () => {
    const r = computeResults(
      report3,
      [
        { situation: 's1', order: ['A', 'B'], note: null, updatedAt: 0 },
        { situation: 's2', order: ['A', 'B', 'C', 'D'], note: null, updatedAt: 0 },
      ],
      key3,
      null,
    );
    expect(r).toEqual({ ok: false, error: { code: 'not_rated', rated: 1, total: 2 } });
  });
});
