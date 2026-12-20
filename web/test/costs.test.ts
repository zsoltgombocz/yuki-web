import { describe, expect, it } from 'vitest';
import {
  axisMax,
  dailyStacks,
  dayBefore,
  fallbacks,
  innerLifeMeter,
  modelTotals,
  originLabel,
  originRows,
  originSeries,
  roleSeries,
  spendBetween,
  topRuns,
} from '../src/lib/costs';
import type { CostItem, TurnSummary } from '../src/lib/schemas';

const NOW = new Date(2026, 11, 20, 21, 40).getTime();

const row = (day: string, role: string, model: string, costUsd: number, calls = 1): CostItem => ({
  day,
  role,
  model,
  calls,
  failedCalls: 0,
  inputTokens: 1000,
  cachedTokens: 0,
  outputTokens: 100,
  costUsd,
});

const run = (runId: string, costUsd: number, over: Partial<TurnSummary> = {}) =>
  ({
    runId,
    costUsd,
    startedAt: '2026-12-20T10:00:00.000Z',
    fallback: false,
    models: ['sonnet'],
    ...over,
  }) as TurnSummary;

const items = [
  row('2026-12-20', 'utility', 'haiku', 0.1),
  row('2026-12-20', 'chat', 'sonnet', 0.6),
  row('2026-12-19', 'chat', 'sonnet', 0.3),
  row('2026-12-19', 'background', 'sonnet', 0.4),
  row('2026-12-18', 'zeta', 'opus', 0.6),
];

describe('cost aggregation', () => {
  it('stacks the known roles first, then the rest by spend, with shares', () => {
    const s = roleSeries(items);
    expect(s.map((x) => x.role)).toEqual(['chat', 'background', 'utility', 'zeta']);
    expect(s.map((x) => x.layer)).toEqual([0, 1, 2, 3]);
    expect(s[0]?.percent).toBe(45);
  });

  it('has one stack per day, oldest first, zero for a day without spend', () => {
    const s = roleSeries(items);
    const days = dailyStacks(items, s, NOW, 4);
    expect(days.map((d) => d.day)).toEqual([
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(days[0]?.total).toBe(0);
    expect(days[3]?.today).toBe(true);
    expect(days[3]?.total).toBeCloseTo(0.7);
    expect(days[2]?.parts.find((p) => p.role === 'background')?.usd).toBeCloseTo(0.4);
  });

  it('sums per model, most expensive first, with shares', () => {
    const m = modelTotals(items);
    expect(m.map((x) => x.model)).toEqual(['sonnet', 'opus', 'haiku']);
    expect(m[0]?.calls).toBe(3);
    expect(m[0]?.tokens).toBe(3300);
    expect(m[0]?.share).toBeCloseTo(1.3 / 2);
  });

  it('sums spend between two local days', () => {
    expect(spendBetween(items, '2026-12-19', '2026-12-20')).toBeCloseTo(1.4);
    expect(dayBefore(NOW, 6)).toBe('2026-12-14');
  });

  it('lists the most expensive runs once each, without free ones', () => {
    const top = topRuns([run('a', 0.01), run('b', 0.5), run('a', 0.01), run('c', 0)], 5);
    expect(top.map((r) => r.runId)).toEqual(['b', 'a']);
  });

  it('counts runs that switched model by the model they ended on', () => {
    const fb = fallbacks([
      run('a', 0, { fallback: true, models: ['sonnet', 'haiku'] }),
      run('a', 0, { fallback: true, models: ['sonnet', 'haiku'] }),
      run('b', 0, { fallback: true, models: ['opus'] }),
      run('c', 0),
    ]);
    expect(fb.total).toBe(2);
    expect(fb.byModel.get('haiku')).toBe(1);
    expect(fb.byModel.get('sonnet')).toBeUndefined();
  });

  it('rounds the chart axis up to a readable step', () => {
    expect(axisMax(0)).toBe(1);
    expect(axisMax(2.6)).toBe(5);
    expect(axisMax(1.9)).toBe(2);
    expect(axisMax(0.31)).toBe(0.5);
  });
});

describe('spend by origin', () => {
  const byOrigin = [
    { day: '2026-12-20', origin: 'upkeep', calls: 1, costUsd: 0.1 },
    { day: '2026-12-20', origin: 'chat', calls: 4, costUsd: 0.5 },
    { day: '2026-12-20', origin: 'inner_life', calls: 3, costUsd: 0.4 },
    { day: '2026-12-19', origin: 'inner_life', calls: 1, costUsd: 0.2 },
    { day: '2026-12-19', origin: 'dreams', calls: 1, costUsd: 0.05 },
  ];

  it('is absent on an older core', () => {
    expect(originRows(undefined)).toBeNull();
    expect(originRows([])).toEqual([]);
  });

  it('names the origins', () => {
    expect(originLabel('inner_life')).toBe('inner life');
    expect(originLabel('chat')).toBe('chat');
    expect(originLabel('upkeep')).toBe('upkeep');
    expect(originLabel('some_new_origin')).toBe('some new origin');
  });

  it('stacks chat, inner life and upkeep in that order, newer origins after them', () => {
    const rows = originRows(byOrigin) ?? [];
    const series = originSeries(rows);
    expect(series.map((s) => s.role)).toEqual(['chat', 'inner life', 'upkeep', 'dreams']);
    expect(series.map((s) => s.layer)).toEqual([0, 1, 2, 3]);
    expect(series.map((s) => s.percent)).toEqual([40, 48, 8, 4]);
    const days = dailyStacks(rows, series, NOW, 2);
    expect(days.map((d) => d.day)).toEqual(['2026-12-19', '2026-12-20']);
    expect(days[1]?.parts.map((p) => p.usd)).toEqual([0.5, 0.4, 0.1, 0]);
    expect(days[1]?.total).toBeCloseTo(1);
    expect(days[0]?.parts.map((p) => p.usd)).toEqual([0, 0.2, 0, 0.05]);
  });
});

describe('the inner-life meter', () => {
  const meter = (spentUsd: number, capUsd: number) =>
    innerLifeMeter({ innerLife: { spentUsd, capUsd } });

  it('is absent when the core does not report it', () => {
    expect(innerLifeMeter(undefined)).toBeNull();
    expect(innerLifeMeter({})).toBeNull();
  });

  it('turns amber over 80 % of the cap and red at the cap', () => {
    expect(meter(0, 0.75)).toMatchObject({ percent: 0, fill: 0, tone: 'ok' });
    expect(meter(0.6, 0.75)).toMatchObject({ percent: 80, tone: 'ok' });
    expect(meter(0.61, 0.75)).toMatchObject({ percent: 81, tone: 'warn' });
    expect(meter(0.749, 0.75)).toMatchObject({ tone: 'warn' });
    expect(meter(0.75, 0.75)).toMatchObject({ percent: 100, fill: 1, tone: 'bad' });
    expect(meter(1.5, 0.75)).toMatchObject({ percent: 200, fill: 1, tone: 'bad' });
  });

  it('handles a zero cap', () => {
    expect(meter(0, 0)).toMatchObject({ percent: null, fill: 0, tone: 'ok' });
    expect(meter(0.01, 0)).toMatchObject({ percent: null, fill: 1, tone: 'bad' });
  });
});
