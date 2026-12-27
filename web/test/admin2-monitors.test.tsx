import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { BackupStatus } from '../src/lib/backup';
import {
  capUse,
  failedJobs,
  formatRate,
  modelErrorRates,
  spendByDay,
  systemTiles,
  turnHealth,
} from '../src/lib/health';
import {
  activeConversations,
  activityLine,
  frontTiles,
  mergeTimeline,
  mindEventLine,
  thoughtLine,
} from '../src/lib/live';
import { contentInReview, needsYouBadge, needsYouItems } from '../src/lib/needs-you';
import type { AdminRequest } from '../src/lib/persona';
import type { Releases } from '../src/lib/releases';
import type { CostItem, Job, Status, TurnSummary } from '../src/lib/schemas';
import { SystemTileView } from '../src/pages/health';

// Local times, so the tests hold in any timezone.
const at = (y: number, mo: number, d: number, h = 12, mi = 0): number =>
  new Date(y, mo - 1, d, h, mi).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();
const day = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const NOW = at(2026, 12, 27, 18, 0);
const DAY = 86_400_000;

const status = (over: Partial<Status> = {}): Status => ({
  contractVersion: '2.34.0',
  version: '0.26.1',
  startedAt: iso(NOW - 3_600_000),
  uptimeSeconds: 3600,
  mode: 'private',
  lanes: [],
  queued: 0,
  running: 0,
  pendingProactive: 0,
  outboxPending: 0,
  budget: { day: day(NOW), spentUsd: 1, dailyUsd: 2.5, level: 'ok' },
  logStore: true,
  traces: true,
  ...over,
});

const cost = (d: string, model: string, usd: number, calls = 10, failed = 0): CostItem => ({
  day: d,
  role: 'chat',
  model,
  calls,
  failedCalls: failed,
  inputTokens: 0,
  cachedTokens: 0,
  outputTokens: 0,
  costUsd: usd,
});

const turn = (over: Partial<TurnSummary>): TurnSummary => ({
  runId: 'r1',
  startedAt: iso(NOW - 60_000),
  endedAt: null,
  kind: 'chat',
  lane: 'discord:dm:1',
  laneName: 'DM Morgan',
  person: 'discord:1',
  personName: 'Morgan',
  outcome: 'replied',
  models: [],
  fallback: false,
  tools: [],
  latencyMs: 100,
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  costUsd: 0,
  error: null,
  question: null,
  reply: null,
  replyMessageId: null,
  replyPlatformMessageId: null,
  hasTrace: false,
  ...over,
});

const backup = (lastRunMs: number | null, ok = true): BackupStatus => ({
  lastRunAt: lastRunMs === null ? null : iso(lastRunMs),
  local: { exportFiles: 3 },
  jobs: [],
  targets:
    lastRunMs === null
      ? []
      : [
          {
            name: 'homelab',
            backup: ok
              ? { at: iso(lastRunMs), ok: true }
              : { at: iso(lastRunMs), ok: false, error: 'refused' },
            check: null,
            restoreTest: null,
          },
        ],
});

const releases = (installed: string, newest: string): Releases => ({
  fetchedAt: iso(NOW - 3_600_000),
  installed: { core: installed, web: null },
  releases: [
    {
      tag: `v${newest}`,
      version: newest,
      publishedAt: iso(NOW - DAY),
      notes: '## Fixed\nThings',
      web: null,
      installable: true,
    },
  ],
});

const job = (name: string, lastOutcome: string | null): Job => ({
  name,
  lastRunAt: iso(NOW - 3_600_000),
  lastOutcome,
  state: {},
});

const doctorRun = (checks: { name: string; ok: boolean; warn?: boolean }[]): AdminRequest =>
  ({
    id: 'q1',
    action: 'doctor_run',
    createdAt: iso(NOW - 2 * 3_600_000),
    result: {
      processedAt: iso(NOW - 2 * 3_600_000),
      message: '',
      checks: checks.map((c) => ({ detail: '', ...c })),
    },
    resultError: null,
    hint: null,
  }) as unknown as AdminRequest;

describe('Health: spend', () => {
  it('sums spend per local day for 7 or 30 days, today last', () => {
    const items = [
      cost(day(NOW), 'a', 0.5),
      cost(day(NOW), 'b', 0.25),
      cost(day(NOW - 2 * DAY), 'a', 1),
      cost(day(NOW - 20 * DAY), 'a', 3),
    ];
    const week = spendByDay(items, NOW, 7);
    expect(week).toHaveLength(7);
    expect(week[6]).toMatchObject({ day: day(NOW), usd: 0.75, today: true });
    expect(week[4]?.usd).toBe(1);
    expect(week.reduce((s, d) => s + d.usd, 0)).toBe(1.75);
    const month = spendByDay(items, NOW, 30);
    expect(month.reduce((s, d) => s + d.usd, 0)).toBe(4.75);
  });

  it('reads today against the cap, amber from 80 % and red at the cap', () => {
    expect(capUse(status().budget)).toMatchObject({ percent: 40, tone: 'ok' });
    expect(capUse({ ...status().budget, spentUsd: 2.1 }).tone).toBe('warn');
    expect(capUse({ ...status().budget, spentUsd: 2.5 }).tone).toBe('bad');
    expect(capUse({ ...status().budget, level: 'exceeded' }).tone).toBe('bad');
    expect(capUse({ ...status().budget, dailyUsd: 0 }).percent).toBeNull();
  });
});

describe('Health: model errors', () => {
  it('computes failure rates per model over the last days, worst first', () => {
    const items = [
      cost(day(NOW), 'flaky', 0, 20, 4),
      cost(day(NOW - DAY), 'flaky', 0, 20, 0),
      cost(day(NOW), 'steady', 0, 100, 1),
      cost(day(NOW - 10 * DAY), 'flaky', 0, 50, 50),
    ];
    const r = modelErrorRates(items, day(NOW - 6 * DAY));
    expect(r.models.map((m) => [m.model, m.calls, m.failed])).toEqual([
      ['flaky', 40, 4],
      ['steady', 100, 1],
    ]);
    expect(r.total).toMatchObject({ calls: 140, failed: 5 });
    expect(formatRate(r.models[0]?.rate ?? 0)).toBe('10 %');
    expect(formatRate(0.0123)).toBe('1.2 %');
    expect(formatRate(0)).toBe('0 %');
  });

  it('counts failed and fallback turns in the window', () => {
    const turns = [
      turn({ runId: 'a', outcome: 'replied' }),
      turn({ runId: 'b', outcome: 'error' }),
      turn({ runId: 'c', outcome: 'replied', fallback: true }),
      turn({ runId: 'd', outcome: 'replied', error: 'timeout' }),
      turn({ runId: 'old', outcome: 'error', startedAt: iso(NOW - 2 * DAY) }),
    ];
    expect(turnHealth(turns, NOW - DAY)).toEqual({ turns: 4, failed: 2, fallbacks: 1 });
  });
});

describe('Health: system tiles', () => {
  it('builds the backup, update, jobs and doctor tiles from fixture data', () => {
    const tiles = systemTiles({
      backup: backup(NOW - 3 * 3_600_000),
      releases: releases('0.26.1', '0.27.0'),
      coreVersion: '0.26.1',
      jobs: [job('nightly', 'ok'), job('backup', 'failed'), job('weekly', null)],
      doctor: doctorRun([
        { name: 'a', ok: true },
        { name: 'b', ok: true, warn: true },
      ]),
      now: NOW,
    });
    expect(tiles.map((t) => [t.key, t.tone, t.to])).toEqual([
      ['backup', 'ok', '/backup'],
      ['update', 'warn', '/update'],
      ['jobs', 'bad', '/jobs'],
      ['doctor', 'warn', '/doctor'],
    ]);
    expect(tiles[1]?.value).toBe('0.27.0 available');
    expect(tiles[1]?.detail).toBe('Running 0.26.1.');
    expect(tiles[2]).toMatchObject({ value: '1', detail: 'backup' });
    expect(tiles[3]?.value).toBe('1 warnings');
  });

  it('says current, failed and unknown plainly', () => {
    const tiles = systemTiles({
      backup: backup(NOW - DAY, false),
      releases: releases('0.27.0', '0.27.0'),
      coreVersion: '0.27.0',
      jobs: [job('nightly', 'ok')],
      doctor: null,
      now: NOW,
    });
    expect(tiles[0]?.tone).toBe('bad');
    expect(tiles[1]).toMatchObject({ value: '0.27.0', tone: 'ok', detail: 'Up to date.' });
    expect(tiles[2]).toMatchObject({ value: '0', tone: 'ok' });
    expect(tiles[3]).toMatchObject({ value: 'not run', tone: 'quiet' });
    const unknown = systemTiles({
      backup: undefined,
      releases: undefined,
      coreVersion: undefined,
      jobs: undefined,
      doctor: undefined,
      now: NOW,
    });
    expect(unknown.every((t) => t.tone === 'quiet' && t.value === '—')).toBe(true);
    expect(failedJobs(undefined)).toEqual([]);
  });

  it('renders a tile as a link to its page with no buttons', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SystemTileView
          tile={{
            key: 'backup',
            label: 'Last backup',
            value: '3h ago',
            detail: 'Backed up 3h ago',
            tone: 'ok',
            to: '/backup',
          }}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('href="/backup"');
    expect(html).not.toContain('<button');
  });
});

describe('Live: conversations stitched from turns', () => {
  const min = (n: number): string => iso(NOW - n * 60_000);
  const turns = [
    turn({ runId: 'm1', startedAt: min(25), question: 'hi', reply: 'hey Morgan' }),
    turn({ runId: 'm2', startedAt: min(10), question: 'how are you', reply: 'good!' }),
    turn({ runId: 'm3', startedAt: min(2), question: 'and the tide pools?', reply: null }),
    turn({
      runId: 't1',
      startedAt: min(5),
      lane: 'discord:guild:9',
      laneName: '#general',
      person: 'discord:2',
      personName: null,
      question: null,
      reply: 'morning all',
      kind: 'proactive',
    }),
    turn({ runId: 'hb', startedAt: min(1), kind: 'heartbeat', lane: null, laneName: '' }),
    turn({ runId: 'old', startedAt: min(45), question: 'yesterday', reply: 'yes' }),
  ];

  it('groups the last 30 minutes by lane, newest conversation first', () => {
    const cs = activeConversations(turns, NOW);
    expect(cs.map((c) => [c.lane, c.turns, c.lastRunId])).toEqual([
      ['discord:dm:1', 3, 'm3'],
      ['discord:guild:9', 1, 't1'],
    ]);
    expect(cs[0]?.people).toEqual(['Morgan']);
    expect(cs[1]?.people).toEqual([]);
  });

  it('keeps the last few messages, oldest first, theirs and hers in order', () => {
    const [dm] = activeConversations(turns, NOW, 30 * 60_000, 4);
    expect(dm?.messages.map((m) => [m.from, m.text])).toEqual([
      ['her', 'hey Morgan'],
      ['them', 'how are you'],
      ['her', 'good!'],
      ['them', 'and the tide pools?'],
    ]);
    expect(dm?.messages[3]?.who).toBe('Morgan');
    expect(dm?.messages.every((m) => m.runId.startsWith('m'))).toBe(true);
  });

  it('has nothing when no turn carries a message in the window', () => {
    expect(activeConversations([turns[4]!, turns[5]!], NOW)).toEqual([]);
  });
});

describe('Live: fronts and timeline', () => {
  it('lists busy lanes first, then the lanes that moved in the last day', () => {
    const tiles = frontTiles(
      status({
        lanes: [
          { lane: 'a', laneName: 'DM Taylor', state: 'idle', queued: 0 },
          { lane: 'b', laneName: '#general', state: 'running', queued: 2 },
        ],
        now: {
          running: [],
          lanes: [
            { lane: 'a', laneName: 'DM Taylor', lastMessageAt: iso(NOW - 60_000) },
            { lane: 'c', laneName: 'DM Morgan', lastMessageAt: iso(NOW - 3_600_000) },
          ],
          jobRunning: null,
          research: null,
        },
      }),
    );
    expect(tiles.map((t) => [t.lane, t.state])).toEqual([
      ['b', 'running'],
      ['a', 'idle'],
      ['c', 'idle'],
    ]);
  });

  it('merges activity, thoughts and live mind events newest first, each once', () => {
    const activity = activityLine({
      id: 1,
      time: iso(NOW - 5 * 60_000),
      category: 'result',
      type: 'reply',
      lane: 'a',
      runId: 'r1',
      text: 'Replied to Morgan',
      link: null,
    });
    const thought = thoughtLine({
      id: 't1',
      ts: iso(NOW - 60_000),
      text: 'tide pools again',
      mood: null,
      nodeIds: [],
      runId: null,
      visibility: { kind: 'public' },
    });
    const live = mindEventLine({
      id: 9,
      ts: iso(NOW - 2 * 60_000),
      nodeId: 'n1',
      type: 'created',
      data: { title: 'Tide pools' },
      runId: null,
      visibility: { kind: 'public' },
    });
    expect(live?.text).toBe('created: Tide pools');
    expect(
      mindEventLine({
        id: 10,
        ts: iso(NOW),
        nodeId: 'n1',
        type: 'score',
        data: {},
        runId: null,
        visibility: { kind: 'public' },
      }),
    ).toBeNull();
    const merged = mergeTimeline([
      [live].flatMap((l) => (l === null ? [] : [l])),
      [activity],
      [thought, thought],
    ]);
    expect(merged.map((e) => e.source)).toEqual(['thought', 'mind', 'activity']);
    expect(mergeTimeline([[activity, thought]], 1)).toHaveLength(1);
  });
});

describe('Needs you', () => {
  const base = {
    status: status(),
    statusError: null,
    backup: backup(NOW - 3_600_000),
    promises: [],
    releases: undefined,
    now: NOW,
  };

  it('is empty when nothing waits', () => {
    const items = needsYouItems(base);
    expect(items).toEqual([]);
    expect(needsYouBadge(items)).toBeNull();
  });

  it('adds content in review and open merges to the attention items, worst first', () => {
    const items = needsYouItems({
      ...base,
      backup: backup(NOW - 3_600_000, false),
      merges: [{ status: 'open' }, { status: 'open' }, { status: 'applied' }],
      content: {
        items: [
          { id: 'c1', title: 'A thread on tide pools', status: 'review' },
          { id: 'c2', title: 'Posted', status: 'published' },
        ],
        counts: { review: 3, published: 1 },
      },
    });
    expect(items.map((i) => i.key)).toEqual(['backup', 'content', 'merges']);
    const content = items.find((i) => i.key === 'content');
    expect(content?.title).toBe('3 content items wait for your review');
    expect(content?.to).toBe('/content?content=c1');
    expect(items.find((i) => i.key === 'merges')?.title).toBe('2 memory merges proposed');
    expect(needsYouBadge(items)).toEqual({ count: 3, tone: 'bad' });
  });

  it('counts stale promises and an update; content falls back to the loaded items', () => {
    const items = needsYouItems({
      ...base,
      promises: [
        {
          id: 'p1',
          content: 'Send Taylor the article',
          person: null,
          createdAt: iso(NOW - 20 * DAY),
          status: 'open',
          dueAt: null,
          progressAt: iso(NOW - 10 * DAY),
          heartbeatAt: null,
          stale: true,
        },
      ],
      releases: releases('0.26.1', '0.27.0'),
    });
    expect(items.map((i) => i.key)).toEqual(['promises', 'update']);
    expect(needsYouBadge(items)).toEqual({ count: 2, tone: 'warn' });
    expect(
      contentInReview({ items: [{ id: 'x', title: 'x', status: 'review' }], counts: {} }),
    ).toBe(1);
    expect(contentInReview(undefined)).toBe(0);
  });
});
