import { describe, expect, it } from 'vitest';
import { groupCosts } from '../src/components/costs-view';
import { withQuery } from '../src/lib/api';
import { dayEndIso, dayStartIso, toApiParams } from '../src/lib/filters';
import { inclusiveDays } from '../src/pages/export';

describe('URL filters to API parameters', () => {
  it('turns local days into since (inclusive) and until (exclusive, next day)', () => {
    const since = dayStartIso('2026-12-01');
    const until = dayEndIso('2026-12-01');
    expect(since).toBe(new Date(2026, 11, 1).toISOString());
    expect(until).toBe(new Date(2026, 11, 2).toISOString());
    expect(dayStartIso('12/01/2026')).toBeUndefined();
    expect(dayStartIso('')).toBeUndefined();
  });

  it('maps from/to and passes the rest, dropping empty values', () => {
    const p = toApiParams(
      { from: '2026-12-01', to: '', q: 'hello', lane: '', category: 'decision' },
      ['from', 'to', 'q', 'lane', 'category'],
    );
    expect(p).toEqual({
      since: new Date(2026, 11, 1).toISOString(),
      q: 'hello',
      category: 'decision',
    });
  });

  it('builds query strings without empty parameters', () => {
    expect(withQuery('/api/v1/turns', { q: 'a b', lane: '', cursor: null, limit: 20 })).toBe(
      '/api/v1/turns?q=a+b&limit=20',
    );
    expect(withQuery('/api/v1/status')).toBe('/api/v1/status');
  });
});

describe('export range', () => {
  it('counts days inclusively', () => {
    expect(inclusiveDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(inclusiveDays('2026-12-01', '2026-12-31')).toBe(31);
    expect(inclusiveDays('2026-12-02', '2026-12-01')).toBe(0);
  });
});

describe('cost grouping', () => {
  it('groups by day (newest first) and role, merging models', () => {
    const row = { calls: 1, failedCalls: 0, inputTokens: 10, cachedTokens: 0, outputTokens: 5 };
    const g = groupCosts([
      { day: '2026-12-01', role: 'chat', model: 'a', costUsd: 1, ...row },
      { day: '2026-12-01', role: 'chat', model: 'b', costUsd: 2, ...row },
      { day: '2026-12-02', role: 'utility', model: 'c', costUsd: 0.5, ...row },
    ]);
    expect(g.map((d) => d.day)).toEqual(['2026-12-02', '2026-12-01']);
    expect(g[1]?.total).toBe(3);
    expect(g[1]?.roles).toEqual([
      { role: 'chat', costUsd: 3, calls: 2, failed: 0, tokens: 30, models: ['a', 'b'] },
    ]);
  });
});
