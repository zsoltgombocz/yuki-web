import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import {
  closedBadge,
  keptThisWeek,
  lastMovedText,
  recentlyClosedOf,
  type ClosedPromise,
  heartbeatKindLabel,
  heartbeatWarningOf,
  isPromisesUnsupported,
  oldestFirst,
  openPromiseListSchema,
  promiseActionPath,
  promiseBadges,
  groupPromises,
  promiseDue,
  promiseGroup,
  promiseHeadBadge,
  promisePersonLabel,
  type OpenPromise,
} from '../src/lib/promises';
import { statusSchema } from '../src/lib/schemas';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

const promise = (over: Partial<OpenPromise> = {}): OpenPromise => ({
  id: 'p1',
  content: 'send Morgan the recipe',
  person: { id: 'person-1', name: 'Morgan' },
  createdAt: '2026-12-10T10:00:00.000Z',
  status: 'open',
  dueAt: null,
  progressAt: '2026-12-10T10:00:00.000Z',
  heartbeatAt: null,
  stale: false,
  ...over,
});

describe('openPromiseListSchema', () => {
  it('reads the contract shape and ignores unknown fields', () => {
    expect(
      openPromiseListSchema.safeParse({ items: [{ ...promise(), extra: 1 }], future: true })
        .success,
    ).toBe(true);
    expect(openPromiseListSchema.safeParse({ items: [{ id: 'p1' }] }).success).toBe(false);
  });
});

describe('oldestFirst', () => {
  it('sorts by creation time, then id', () => {
    const items = [
      promise({ id: 'c', createdAt: '2026-12-12T00:00:00.000Z' }),
      promise({ id: 'b', createdAt: '2026-12-01T00:00:00.000Z' }),
      promise({ id: 'a', createdAt: '2026-12-12T00:00:00.000Z' }),
    ];
    expect(oldestFirst(items).map((p) => p.id)).toEqual(['b', 'a', 'c']);
    expect(items.map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('promisePersonLabel', () => {
  it('names the person, or nobody in particular', () => {
    expect(promisePersonLabel(promise())).toBe('Morgan');
    expect(promisePersonLabel(promise({ person: null }))).toBe('nobody in particular');
    expect(promisePersonLabel(promise({ person: { id: 'x', name: '  ' } }))).toBe(
      'nobody in particular',
    );
  });
});

describe('promiseBadges', () => {
  it('has none for a plain open promise', () => {
    expect(promiseBadges(promise(), NOW)).toEqual([]);
  });
  it('marks waiting, due and stale promises', () => {
    const labels = promiseBadges(
      promise({
        status: 'waiting_on_other',
        dueAt: '2026-12-17T12:00:00.000Z',
        stale: true,
        progressAt: '2026-12-05T12:00:00.000Z',
      }),
      NOW,
    ).map((b) => [b.label, b.tone]);
    expect(labels).toEqual([
      ['waiting on someone', 'info'],
      ['due in 2 d', 'neutral'],
      ['stale (no progress for 10 d)', 'warn'],
    ]);
  });
  it('warns when the due time has passed', () => {
    const [due] = promiseBadges(promise({ dueAt: '2026-12-15T09:00:00.000Z' }), NOW);
    expect(due).toMatchObject({ label: 'due 3 h ago', tone: 'warn' });
  });
});

describe('promise requests and older cores', () => {
  it('posts to the close and drop endpoints', () => {
    expect(promiseActionPath('close')).toBe('/admin/promises/close');
    expect(promiseActionPath('drop')).toBe('/admin/promises/drop');
  });
  it('treats 404 and 503 from the core as not supported', () => {
    expect(isPromisesUnsupported(new ApiError(404, 'not_found', 'x'))).toBe(true);
    expect(isPromisesUnsupported(new ApiError(503, 'unavailable', 'x'))).toBe(true);
    expect(isPromisesUnsupported(new ApiError(502, 'upstream_down', 'x'))).toBe(false);
    expect(isPromisesUnsupported(new Error('x'))).toBe(false);
  });
});

describe('heartbeatWarningOf', () => {
  const heartbeat = {
    total: 14,
    counts: { promise: 12, roam: 1, inner: 1, rest: 0 },
    dominant: { kind: 'promise', percent: 86 },
  };
  it('describes a dominant kind', () => {
    expect(heartbeatWarningOf({ heartbeat })).toEqual({
      kind: 'promise',
      percent: 86,
      total: 14,
      text: 'Working on promises took 86% of the last 14 heartbeats in 24 h.',
    });
  });
  it('is null when balanced, without a status, and on an older core', () => {
    expect(heartbeatWarningOf({ heartbeat: { ...heartbeat, dominant: null } })).toBeNull();
    expect(heartbeatWarningOf(undefined)).toBeNull();
    expect(heartbeatWarningOf({})).toBeNull();
  });
  it('names the kinds, and passes an unknown one through', () => {
    expect(heartbeatKindLabel('rest')).toBe('Resting');
    expect(heartbeatKindLabel('dream')).toBe('dream');
  });
  it('reads a status with and without the heartbeat balance', () => {
    const base = {
      contractVersion: '2.10.0',
      startedAt: '2026-12-15T10:00:00.000Z',
      uptimeSeconds: 10,
      mode: 'normal',
      lanes: [],
      queued: 0,
      running: 0,
      pendingProactive: 0,
      outboxPending: 0,
      budget: { day: '2026-12-15', spentUsd: 0, dailyUsd: 1, level: 'ok' },
      logStore: true,
      traces: true,
    };
    const old = statusSchema.safeParse(base);
    const current = statusSchema.safeParse({ ...base, contractVersion: '2.11.0', heartbeat });
    expect(old.success && old.data.heartbeat).toBe(undefined);
    expect(current.success && heartbeatWarningOf(current.data)?.percent).toBe(86);
  });
});

describe('promise groups', () => {
  const base = promise();
  it('puts stale first, then waiting (on someone or not due yet), else act now', () => {
    expect(promiseGroup({ ...base, stale: true, status: 'waiting_on_other' }, NOW)).toBe('stale');
    expect(promiseGroup({ ...base, status: 'waiting_on_other' }, NOW)).toBe('waiting');
    expect(promiseGroup({ ...base, dueAt: new Date(NOW + 3_600_000).toISOString() }, NOW)).toBe(
      'waiting',
    );
    expect(promiseGroup({ ...base, dueAt: new Date(NOW - 3_600_000).toISOString() }, NOW)).toBe(
      'now',
    );
    expect(promiseGroup(base, NOW)).toBe('now');
  });

  it('groups a list, each group oldest first', () => {
    const g = groupPromises(
      [
        { ...base, id: 'b', createdAt: '2026-12-10T00:00:00.000Z' },
        { ...base, id: 'a', createdAt: '2026-12-01T00:00:00.000Z' },
        { ...base, id: 's', stale: true },
        { ...base, id: 'w', status: 'waiting_on_other' },
      ],
      NOW,
    );
    expect(g.now.map((p) => p.id)).toEqual(['a', 'b']);
    expect(g.stale.map((p) => p.id)).toEqual(['s']);
    expect(g.waiting.map((p) => p.id)).toEqual(['w']);
  });

  it('labels the card and its due line', () => {
    const tenDaysAgo = new Date(NOW - 10 * 86_400_000).toISOString();
    expect(promiseHeadBadge({ ...base, stale: true, progressAt: tenDaysAgo }, NOW).label).toBe(
      'stale · 10 d',
    );
    expect(promiseHeadBadge({ ...base, status: 'waiting_on_other' }, NOW).label).toBe('waiting');
    expect(promiseHeadBadge(base, NOW)).toMatchObject({ label: 'ready', tone: 'ok' });
    expect(promiseDue({ dueAt: null }, NOW)).toEqual({ text: 'no date', late: false });
    expect(promiseDue({ dueAt: tenDaysAgo }, NOW)).toEqual({ text: '10 days late', late: true });
    expect(promiseDue({ dueAt: new Date(NOW + 2 * 3_600_000).toISOString() }, NOW).text).toBe(
      'due in 2 h',
    );
  });
});

describe('closed promises and last progress', () => {
  const closed = (over: Partial<ClosedPromise> = {}): ClosedPromise => ({
    id: 'c1',
    content: 'x',
    person: null,
    status: 'done',
    closedAt: '2026-12-14T10:00:00.000Z',
    runId: null,
    ...over,
  });

  it('says when a promise last moved', () => {
    expect(lastMovedText('2026-12-15T11:59:40.000Z', NOW)).toBe('last moved just now');
    expect(lastMovedText('2026-12-15T11:20:00.000Z', NOW)).toBe('last moved 40 min ago');
    expect(lastMovedText('2026-12-15T07:00:00.000Z', NOW)).toBe('last moved 5 h ago');
    expect(lastMovedText('2026-12-13T09:00:00.000Z', NOW)).toBe('last moved 2 d ago');
    expect(lastMovedText('nonsense', NOW)).toBe('last moved nonsense');
    // A clock a little ahead of the server is not "in the future".
    expect(lastMovedText('2026-12-15T12:00:30.000Z', NOW)).toBe('last moved just now');
  });

  it('names how a promise ended', () => {
    expect(closedBadge('done')).toEqual({ label: 'kept', tone: 'ok' });
    expect(closedBadge('dropped')).toEqual({ label: 'dropped', tone: 'quiet' });
    expect(closedBadge('expired')).toEqual({ label: 'expired', tone: 'quiet' });
  });

  it('uses the recently closed list only when the core sends it, newest first', () => {
    expect(recentlyClosedOf(undefined)).toBeNull();
    expect(recentlyClosedOf({})).toBeNull();
    expect(recentlyClosedOf({ recentlyClosed: [] })).toEqual([]);
    const list = recentlyClosedOf({
      recentlyClosed: [
        closed({ id: 'old', closedAt: '2026-12-10T10:00:00.000Z' }),
        closed({ id: 'new', closedAt: '2026-12-14T10:00:00.000Z' }),
      ],
    });
    expect(list?.map((c) => c.id)).toEqual(['new', 'old']);
  });

  it('counts the promises kept this week', () => {
    expect(
      keptThisWeek(
        [
          closed(),
          closed({ status: 'dropped' }),
          closed({ closedAt: '2026-12-01T10:00:00.000Z' }),
          closed({ closedAt: '2026-12-12T10:00:00.000Z' }),
        ],
        NOW,
      ),
    ).toBe(2);
  });

  it('parses a list from a newer core and from an older one', () => {
    const base = {
      id: 'p1',
      content: 'x',
      person: null,
      createdAt: '2026-12-10T10:00:00.000Z',
      status: 'open',
      dueAt: null,
      progressAt: '2026-12-10T10:00:00.000Z',
      heartbeatAt: null,
      stale: false,
    };
    const newer = openPromiseListSchema.parse({
      items: [{ ...base, runId: 'r1' }],
      recentlyClosed: [closed({ runId: 'r0' })],
    });
    expect(newer.items[0]?.runId).toBe('r1');
    expect(newer.recentlyClosed?.[0]?.runId).toBe('r0');
    const older = openPromiseListSchema.parse({ items: [base] });
    expect(older.items[0]?.runId).toBeUndefined();
    expect(older.recentlyClosed).toBeUndefined();
  });
});
