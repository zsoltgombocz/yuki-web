import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import {
  alertStripItems,
  attentionItems,
  budgetExceeded,
  budgetNear,
  isOffline,
  navBadges,
  type AttentionInput,
} from '../src/lib/attention';
import type { BackupStatus } from '../src/lib/backup';
import type { OpenPromise } from '../src/lib/promises';
import type { Releases } from '../src/lib/releases';
import type { Status } from '../src/lib/schemas';

const NOW = Date.parse('2026-12-20T21:00:00.000Z');

const status = (over: Partial<Status> = {}): Status => ({
  contractVersion: '2.12.0',
  version: '0.10.2',
  startedAt: '2026-12-14T17:00:00.000Z',
  uptimeSeconds: 100,
  mode: 'private',
  lanes: [],
  queued: 0,
  running: 0,
  pendingProactive: 0,
  outboxPending: 0,
  budget: { day: '2026-12-20', spentUsd: 0.84, dailyUsd: 2.5, level: 'ok' },
  logStore: true,
  traces: true,
  ...over,
});

const promise = (over: Partial<OpenPromise> = {}): OpenPromise => ({
  id: 'p1',
  content: 'Send Morgan the tide-pool article',
  person: { id: 'discord:1', name: 'Morgan' },
  createdAt: '2026-12-01T10:00:00.000Z',
  status: 'open',
  dueAt: null,
  progressAt: '2026-12-12T10:00:00.000Z',
  heartbeatAt: null,
  stale: false,
  ...over,
});

const backup = (ok: boolean): BackupStatus => ({
  lastRunAt: '2026-12-20T03:17:00.000Z',
  local: { exportFiles: 3 },
  jobs: [],
  targets: [
    {
      name: 'homelab',
      backup: ok
        ? { at: '2026-12-20T03:17:00.000Z', ok: true }
        : { at: '2026-12-20T03:17:00.000Z', ok: false, error: 'connection refused' },
      check: null,
      restoreTest: null,
    },
  ],
});

const releases = (version: string): Releases => ({
  fetchedAt: '2026-12-20T10:00:00.000Z',
  installed: { core: '0.10.2', web: '0.7.2' },
  releases: [
    {
      tag: `v${version}`,
      version,
      publishedAt: '2026-12-20T09:00:00.000Z',
      notes: '## Fixed\nHeartbeat balance warnings',
      web: null,
      installable: true,
    },
  ],
});

const input = (over: Partial<AttentionInput> = {}): AttentionInput => ({
  status: status(),
  statusError: null,
  backup: backup(true),
  promises: [promise()],
  releases: releases('0.10.2'),
  now: NOW,
  ...over,
});

describe('attention items', () => {
  it('is empty when all is well', () => {
    expect(attentionItems(input())).toEqual([]);
    expect(navBadges(input())).toEqual({});
  });

  it('reports a failed backup with its target, time and error', () => {
    const items = attentionItems(input({ backup: backup(false) }));
    expect(items.map((i) => i.key)).toEqual(['backup']);
    expect(items[0]?.title).toBe('Backup to homelab failed');
    expect(items[0]?.detail).toBe('18 h ago · connection refused');
    expect(items[0]?.to).toBe('/backup');
  });

  it('a failed scheduled backup job warns until a later backup reached every target', () => {
    const failedJob = {
      ...backup(true),
      jobs: [{ name: 'backup', lastRunAt: '2026-12-20T03:17:00.000Z', outcome: 'failed' }],
    };
    // The last good copy is from the failed run's time (not later): it warns.
    expect(attentionItems(input({ backup: failedJob })).map((i) => i.title)).toEqual([
      'A backup job failed',
    ]);
    // A backup by hand afterwards reached homelab: the warning is gone.
    const later = {
      ...failedJob,
      targets: failedJob.targets.map((t) => ({
        ...t,
        backup: { at: '2026-12-20T08:00:00.000Z', ok: true },
      })),
    };
    expect(attentionItems(input({ backup: later }))).toEqual([]);
    expect(navBadges(input({ backup: later }))).toEqual({});
  });

  it('reports stale promises, the budget, the heartbeat balance and an update', () => {
    const items = attentionItems(
      input({
        promises: [promise({ stale: true }), promise({ id: 'p2' })],
        status: status({
          budget: { day: '2026-12-20', spentUsd: 2.1, dailyUsd: 2.5, level: 'soft' },
          heartbeat: {
            total: 14,
            counts: { promise: 10 },
            dominant: { kind: 'promise', percent: 71 },
          },
        }),
        releases: releases('0.10.3'),
      }),
    );
    expect(items.map((i) => i.key)).toEqual(['heartbeat', 'promises', 'budget-near', 'update']);
    expect(items.find((i) => i.key === 'promises')?.detail).toBe(
      'Send Morgan the tide-pool article · no progress for 8 days',
    );
    expect(items.find((i) => i.key === 'heartbeat')?.to).toBe('/promises');
    expect(items.find((i) => i.key === 'update')?.title).toBe('Update available · 0.10.3');
  });

  it('says the daemon is offline only when the status failed for a reason other than the session', () => {
    expect(isOffline(new ApiError(502, 'bad_gateway', 'x'))).toBe(true);
    expect(isOffline(new TypeError('fetch failed'))).toBe(true);
    expect(isOffline(new ApiError(401, 'unauthorized', 'x'))).toBe(false);
    expect(isOffline(null)).toBe(false);
    const items = attentionItems(
      input({ status: undefined, statusError: new ApiError(502, 'bad_gateway', 'x') }),
    );
    expect(items[0]?.key).toBe('offline');
  });

  it('tells an exceeded budget from a nearly used one', () => {
    const over = status({ budget: { day: 'd', spentUsd: 2.61, dailyUsd: 2.5, level: 'exceeded' } });
    expect(budgetExceeded(over)).toBe(true);
    expect(budgetNear(over)).toBe(false);
    const near = status({ budget: { day: 'd', spentUsd: 2.0, dailyUsd: 2.5, level: 'ok' } });
    expect(budgetNear(near)).toBe(true);
    expect(budgetExceeded(near)).toBe(false);
  });
});

describe('alert strip', () => {
  it('shows only what is wrong: offline, budget exceeded, backup failed, heartbeat imbalance', () => {
    const items = attentionItems(
      input({
        backup: backup(false),
        promises: [promise({ stale: true })],
        releases: releases('0.10.3'),
        status: status({
          budget: { day: 'd', spentUsd: 3, dailyUsd: 2.5, level: 'exceeded' },
          heartbeat: { total: 10, counts: {}, dominant: { kind: 'roam', percent: 80 } },
        }),
      }),
    );
    expect(alertStripItems(items).map((i) => i.key)).toEqual(['budget', 'backup', 'heartbeat']);
  });

  it('is empty for stale promises, a nearly used budget or an update alone', () => {
    const items = attentionItems(
      input({
        promises: [promise({ stale: true })],
        releases: releases('0.10.3'),
        status: status({ budget: { day: 'd', spentUsd: 2.2, dailyUsd: 2.5, level: 'soft' } }),
      }),
    );
    expect(items.length).toBe(3);
    expect(alertStripItems(items)).toEqual([]);
  });
});

describe('sidebar badges', () => {
  it('counts stale promises, marks a failed backup and a new release', () => {
    expect(
      navBadges(
        input({
          promises: [promise({ stale: true }), promise({ id: 'p2', stale: true })],
          backup: backup(false),
          releases: releases('0.10.3'),
        }),
      ),
    ).toEqual({
      '/promises': { tone: 'warn', text: '2', title: '2 stale promises' },
      '/backup': { tone: 'bad', text: '!', title: 'Backup failed' },
      '/update': { tone: 'new', text: 'new', title: 'Update available' },
    });
  });

  it('shows nothing for data an older core does not serve', () => {
    expect(
      navBadges(input({ promises: undefined, backup: undefined, releases: undefined })),
    ).toEqual({});
  });
});

describe('navigation', () => {
  it('groups the pages, People and Memory included', async () => {
    const { NAV_GROUPS, navPages } = await import('../src/lib/nav');
    expect(NAV_GROUPS.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Live', ['Overview', 'Activity', 'Runs', 'Heartbeats', 'Mind', 'Productions', 'Analysis']],
      ['Memory & people', ['Promises', 'People', 'Talk sessions', 'Memory']],
      [
        'Operations',
        ['Costs', 'Jobs & reminders', 'Logs', 'Backup', 'Update', 'Settings', 'Doctor', 'Export'],
      ],
      ['Persona', ['Persona', 'Voicelab']],
    ]);
    expect(navPages().some((p) => p.label === 'People')).toBe(true);
    expect(navPages().some((p) => p.label === 'Memory')).toBe(true);
  });

  it('builds breadcrumbs and picks the top-bar tools per page', async () => {
    const { breadcrumb, topBarTools } = await import('../src/lib/nav');
    expect(breadcrumb('/')).toEqual([{ label: 'Overview' }]);
    expect(breadcrumb('/runs/01MA9QX4ABCDEF')).toEqual([
      { label: 'Runs', to: '/runs' },
      { label: '01MA9QX4…' },
    ]);
    expect(breadcrumb('/nowhere')).toEqual([{ label: 'Not found' }]);
    expect(breadcrumb('/search')).toEqual([{ label: 'Search' }]);
    expect(breadcrumb('/people')).toEqual([{ label: 'People' }]);
    expect(topBarTools('/logs')).toEqual({ search: true, dates: true });
    expect(topBarTools('/runs')).toEqual({ search: false, dates: true });
    expect(topBarTools('/mind')).toEqual({ search: false, dates: false });
  });
});
