import { describe, expect, it } from 'vitest';

// Local times, so the tests hold in any timezone.
const at = (y: number, mo: number, d: number, h = 12, mi = 0, s = 0): number =>
  new Date(y, mo - 1, d, h, mi, s).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();
const NOW = at(2026, 12, 20, 21, 42);

describe('activity feed', () => {
  it('names categories and badges refusals and failures', async () => {
    const { activityBadge, categoryInfo } = await import('../src/lib/activity-feed');
    expect(categoryInfo('result')).toEqual({ cat: 'reply', label: 'Replies' });
    expect(categoryInfo('something_new').label).toBe('something new');
    expect(activityBadge({ category: 'decision', type: 'outreach_refused', text: '' })).toEqual({
      tone: 'quiet',
      label: 'refused',
    });
    expect(activityBadge({ category: 'backup', type: 'backup_failed', text: '' })?.tone).toBe(
      'bad',
    );
    expect(activityBadge({ category: 'alert', type: 'budget', text: '' })?.label).toBe('alert');
    expect(activityBadge({ category: 'result', type: 'reply', text: 'Replied' })).toBeNull();
  });
});

describe('activity badges', () => {
  it('reads a failed backup as failed, even when its text says "refused"', async () => {
    const { activityBadge } = await import('../src/lib/activity-feed');
    expect(
      activityBadge({ category: 'backup', type: 'backup_failed', text: 'connection refused' }),
    ).toEqual({ tone: 'bad', label: 'failed' });
    expect(activityBadge({ category: 'memory', type: 'learned', text: 'she refused' })).toBeNull();
  });
});

describe('overview numbers', () => {
  it('counts conversations and messages for today and yesterday', async () => {
    const { turnStats } = await import('../src/lib/overview');
    const t = (min: number, lane: string, reply: string | null) =>
      ({ startedAt: iso(NOW - min * 60_000), lane, laneName: lane, reply }) as never;
    const s = turnStats(
      [
        t(5, 'a', 'hi'),
        t(30, 'a', 'yo'),
        t(60, 'b', null),
        t(60 * 23, 'a', 'old'),
        t(60 * 60, 'c', 'x'),
      ],
      false,
      NOW,
    );
    expect(s.today).toEqual({ conversations: 2, messages: 2 });
    expect(s.yesterday).toEqual({ conversations: 1, messages: 1 });
    expect(s.complete).toBe(true);
    expect(s.slots.length).toBe(8);
  });

  it('lays out the last 7 days of spend, oldest first', async () => {
    const { weekSpend } = await import('../src/lib/overview');
    const days = weekSpend(
      [
        { day: '2026-12-20', costUsd: 0.5 } as never,
        { day: '2026-12-20', costUsd: 0.25 } as never,
        { day: '2026-12-14', costUsd: 1 } as never,
        { day: '2026-12-01', costUsd: 9 } as never,
      ],
      NOW,
    );
    expect(days.map((d) => [d.day, d.usd])).toEqual([
      ['2026-12-14', 1],
      ['2026-12-15', 0],
      ['2026-12-16', 0],
      ['2026-12-17', 0],
      ['2026-12-18', 0],
      ['2026-12-19', 0],
      ['2026-12-20', 0.75],
    ]);
    expect(days.at(-1)?.today).toBe(true);
  });

  it('says how she is and how many things need the owner', async () => {
    const { overviewHeadline } = await import('../src/lib/overview');
    expect(overviewHeadline('Yuki', false, 0)).toBe('Yuki is well. Nothing needs you.');
    expect(overviewHeadline('Yuki', false, 1)).toBe('Yuki is well. One thing needs you.');
    expect(overviewHeadline('Yuki', false, 3)).toBe('Yuki is well. Three things need you.');
    expect(overviewHeadline('Yuki', true, 2)).toBe('Yuki is not answering.');
  });

  it('places mind nodes stably inside the box', async () => {
    const { constellation } = await import('../src/lib/overview');
    const nodes = Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, type: 'note', score: 0.5 }));
    const a = constellation(nodes, 280, 120);
    expect(constellation(nodes, 280, 120)).toEqual(a);
    expect(a.every((p) => p.x >= 0 && p.x <= 280 && p.y >= 0 && p.y <= 120)).toBe(true);
    const xs = new Set(a.map((p) => Math.round(p.x / 40)));
    expect(xs.size).toBeGreaterThan(3);
  });

  it('splits heartbeats by kind, other kinds together', async () => {
    const { heartbeatParts } = await import('../src/lib/overview');
    const parts = heartbeatParts({
      total: 9,
      counts: { promise: 2, roam: 3, odd: 4 },
      dominant: null,
    });
    expect(parts.map((p) => [p.key, p.value])).toEqual([
      ['promise', 2],
      ['roam', 3],
      ['inner', 0],
      ['rest', 0],
      ['other', 4],
    ]);
  });
});

describe('cost text', () => {
  it('uses three decimals, four below a tenth of a cent', async () => {
    const { costText } = await import('../src/components/kit/cost');
    expect(costText(0.004)).toBe('$0.004');
    expect(costText(0.0112)).toBe('$0.011');
    expect(costText(0.00042)).toBe('$0.0004');
    expect(costText(0)).toBe('$0.000');
    expect(costText(1.2)).toBe('$1.20');
  });
});
