import { describe, expect, it } from 'vitest';
import {
  clockTime,
  dayLabel,
  daysAgoStartIso,
  daysBetween,
  groupByDay,
  relativeTime,
  todayStartIso,
} from '../src/lib/time';

// Local times, so the tests hold in any timezone.
const at = (y: number, mo: number, d: number, h = 12, mi = 0, s = 0): number =>
  new Date(y, mo - 1, d, h, mi, s).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();
const NOW = at(2026, 12, 20, 21, 42);

describe('relative times', () => {
  it('reads minutes and hours today', () => {
    expect(relativeTime(iso(NOW - 10_000), NOW)).toBe('just now');
    expect(relativeTime(iso(NOW - 12 * 60_000), NOW)).toBe('12 min ago');
    expect(relativeTime(iso(at(2026, 12, 20, 14, 13)), NOW)).toBe('7 h ago');
  });

  it('says yesterday with the clock time, then the weekday, then the date', () => {
    expect(relativeTime(iso(at(2026, 12, 19, 21, 40)), NOW)).toBe('yesterday 21:40');
    expect(relativeTime(iso(at(2026, 12, 17, 9, 5)), NOW)).toBe('Thu 09:05');
    expect(relativeTime(iso(at(2026, 12, 13, 9, 5)), NOW)).toBe('Sun, Dec 13');
  });

  it('reads a time ahead of the clock as "in …" and keeps unreadable input', () => {
    expect(relativeTime(iso(NOW + 5 * 60_000), NOW)).toBe('in 5 min');
    expect(relativeTime('not a time', NOW)).toBe('not a time');
  });

  it('counts calendar days, not 24-hour spans', () => {
    expect(daysBetween(at(2026, 12, 19, 23, 59), at(2026, 12, 20, 0, 1))).toBe(1);
    expect(daysBetween(at(2026, 12, 20, 0, 1), at(2026, 12, 20, 23, 59))).toBe(0);
  });

  it('formats clock times and day starts', () => {
    expect(clockTime(iso(at(2026, 12, 20, 7, 3)))).toBe('07:03');
    expect(Date.parse(todayStartIso(NOW))).toBe(at(2026, 12, 20, 0, 0));
    expect(Date.parse(daysAgoStartIso(NOW, 6))).toBe(at(2026, 12, 14, 0, 0));
  });
});

describe('day separators', () => {
  it('labels today and yesterday', () => {
    expect(dayLabel(at(2026, 12, 20, 9), NOW)).toBe('Today · Sun, Dec 20');
    expect(dayLabel(at(2026, 12, 19, 9), NOW)).toBe('Yesterday · Sat, Dec 19');
    expect(dayLabel(at(2026, 12, 17, 9), NOW)).toBe('Thu, Dec 17');
  });

  it('groups a newest-first list into runs of the same day, keeping the order', () => {
    const items = [
      { id: 'a', t: iso(at(2026, 12, 20, 21)) },
      { id: 'b', t: iso(at(2026, 12, 20, 8)) },
      { id: 'c', t: iso(at(2026, 12, 19, 23)) },
      { id: 'd', t: 'broken' },
      { id: 'e', t: iso(at(2026, 12, 17, 10)) },
    ];
    const groups = groupByDay(items, (i) => i.t, NOW);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id).join('')])).toEqual([
      ['Today · Sun, Dec 20', 'ab'],
      ['Yesterday · Sat, Dec 19', 'cd'],
      ['Thu, Dec 17', 'e'],
    ]);
  });

  it('returns nothing for an empty list', () => {
    expect(groupByDay([], () => '', NOW)).toEqual([]);
  });
});

describe('date range presets', () => {
  it('turns presets into local days and recognises them back', async () => {
    const { presetRange, rangePreset } = await import('../src/lib/date-range');
    expect(presetRange('today', NOW)).toEqual({ from: '2026-12-20', to: '' });
    expect(presetRange('7d', NOW)).toEqual({ from: '2026-12-14', to: '' });
    expect(presetRange('any', NOW)).toEqual({ from: '', to: '' });
    expect(rangePreset('2026-12-14', '', NOW)).toBe('7d');
    expect(rangePreset('2026-12-14', '2026-12-20', NOW)).toBe('7d');
    expect(rangePreset('2026-12-01', '2026-12-05', NOW)).toBe('custom');
    expect(rangePreset('', '', NOW)).toBe('any');
  });
});
