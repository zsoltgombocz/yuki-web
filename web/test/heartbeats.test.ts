import { describe, expect, it } from 'vitest';
import {
  beatsWithRuns,
  decisionLabel,
  decisionSummary,
  groupCounts,
  hourKey,
  hourStart,
  hourStrip,
  mostlyGroup,
  outreachKindLabel,
  parseHeartbeatState,
  weekRows,
  type Beat,
} from '../src/lib/heartbeats';
import type { TurnSummary } from '../src/lib/schemas';

// Local times, so the tests hold in any time zone.
const at = (d: number, h: number, m = 13) => new Date(2026, 11, d, h, m).getTime();
const iso = (d: number, h: number, m = 13) => new Date(at(d, h, m)).toISOString();
const NOW = at(20, 21, 40);

const state = {
  kinds_log: [
    { at: iso(20, 9), kind: 'research', group: 'roam' },
    { at: iso(20, 8), kind: 'reflect', group: 'inner' },
    { at: iso(20, 10), kind: 'promise', group: 'promise' },
    { at: 'not a time', kind: 'x', group: 'roam' },
    { kind: 'missing at' },
    { at: iso(20, 11), kind: 'walk', group: 'something_new' },
    { at: iso(20, 11, 50), kind: 'rest', group: 'rest' },
  ],
  outreach: [
    { hour: '2026-12-20T09', runId: 'r9', decision: 'none', reason: 'He is at work.' },
    {
      hour: '2026-12-20T10',
      runId: 'r10',
      decision: 'outreach',
      person: 'discord:1',
      kind: 'check_in',
      reason: 'kept quiet otherwise',
      outreach_reason: 'Ask how the trip went.',
      pooled: true,
    },
    { hour: '2026-12-20T11', decision: 'rejected', rule: 'quiet_hours', reason: 'no reason given' },
    { hour: '2026-12-20T12', decision: 'maybe' },
  ],
};

describe('heartbeat log', () => {
  it('reads the kinds log oldest first and skips what it cannot read', () => {
    const { beats } = parseHeartbeatState(state);
    expect(beats.map((b) => b.kind)).toEqual(['reflect', 'research', 'promise', 'walk', 'rest']);
    expect(beats.find((b) => b.kind === 'walk')?.group).toBe('other');
  });

  it('reads outreach decisions newest first, preferring her reason to write', () => {
    const { outreach } = parseHeartbeatState(state);
    expect(outreach.map((o) => o.hour)).toEqual([
      '2026-12-20T11',
      '2026-12-20T10',
      '2026-12-20T09',
    ]);
    expect(outreach[1]).toMatchObject({
      decision: 'outreach',
      person: 'discord:1',
      kind: 'check_in',
      reason: 'Ask how the trip went.',
      pooled: true,
    });
    expect(outreach[0]?.reason).toBeNull();
    expect(outreach[0]?.rule).toBe('quiet_hours');
  });

  it('is empty for a state without a log (an older core)', () => {
    expect(parseHeartbeatState(undefined)).toEqual({ beats: [], outreach: [] });
    expect(parseHeartbeatState({ kinds_log: 'x', outreach: {} })).toEqual({
      beats: [],
      outreach: [],
    });
  });
});

describe('hour strip', () => {
  const { beats, outreach } = parseHeartbeatState(state);
  const cells = hourStrip(beats, outreach, NOW);

  it('has 24 hours coloured by the hour’s last heartbeat', () => {
    expect(cells).toHaveLength(24);
    expect(cells[8]?.group).toBe('inner');
    expect(cells[9]?.group).toBe('roam');
    expect(cells[11]?.group).toBe('rest');
    expect(cells[11]?.beats).toHaveLength(2);
    expect(cells[3]?.group).toBeNull();
  });

  it('marks the hours ahead of the clock and the current one', () => {
    expect(cells[21]?.current).toBe(true);
    expect(cells[21]?.future).toBe(false);
    expect(cells[22]?.future).toBe(true);
    expect(cells[20]?.future).toBe(false);
  });

  it('puts each outreach decision on its hour', () => {
    expect(cells[10]?.outreach?.decision).toBe('outreach');
    expect(cells[9]?.outreach?.decision).toBe('none');
    expect(cells[12]?.outreach).toBeNull();
  });

  it('shows yesterday without future hours', () => {
    const y = hourStrip(beats, outreach, NOW, 1);
    expect(y.every((c) => !c.future && !c.current && c.group === null)).toBe(true);
  });

  it('fills hours the log does not cover from heartbeat runs, as other', () => {
    const run = (startedAt: string) => ({ startedAt }) as TurnSummary;
    const all = beatsWithRuns(beats, [run(iso(20, 9, 20)), run(iso(19, 15))]);
    expect(all).toHaveLength(beats.length + 1);
    expect(hourStrip(all, [], NOW, 1)[15]?.group).toBe('other');
  });

  it('keys hours the way the core writes them', () => {
    expect(hourKey(new Date(2026, 11, 20), 9)).toBe('2026-12-20T09');
    expect(hourStart('2026-12-20T09')).toBe(new Date(2026, 11, 20, 9).getTime());
    expect(Number.isNaN(hourStart('soon'))).toBe(true);
  });
});

describe('week view', () => {
  it('has the last 7 days, oldest first, and flags a day one kind took over', () => {
    const beats = Array.from({ length: 8 }, (_, i): Beat => ({
      at: at(17, 8 + i),
      kind: i < 6 ? 'research' : 'rest',
      group: i < 6 ? 'roam' : 'rest',
    }));
    const rows = weekRows(beats, [], NOW);
    expect(rows).toHaveLength(7);
    expect(rows[6]?.today).toBe(true);
    const thu = rows.find((r) => r.day === '2026-12-17');
    expect(thu?.total).toBe(8);
    expect(thu?.dominant).toEqual({ group: 'roam', count: 6, percent: 75 });
    expect(rows.filter((r) => r.dominant !== null)).toHaveLength(1);
  });

  it('does not flag a day with too few heartbeats', () => {
    const beats = [1, 2, 3].map((i) => ({ at: at(18, 8 + i), kind: 'r', group: 'roam' as const }));
    expect(weekRows(beats, [], NOW).every((r) => r.dominant === null)).toBe(true);
  });
});

describe('labels', () => {
  it('counts and names', () => {
    const { beats, outreach } = parseHeartbeatState(state);
    const counts = groupCounts(beats);
    expect(counts).toEqual({ promise: 1, roam: 1, inner: 1, rest: 1, other: 1 });
    expect(mostlyGroup(counts)).toBe('promise');
    expect(mostlyGroup(groupCounts([]))).toBeNull();
    expect(decisionSummary(outreach)).toBe('1 written · 1 held back · 1 refused');
    expect(decisionLabel('rejected')).toEqual({ label: 'refused by a rule', tone: 'bad' });
    expect(outreachKindLabel('follow_up')).toBe('follow-up');
    expect(outreachKindLabel('ask_opinion')).toBe('ask opinion');
  });
});
