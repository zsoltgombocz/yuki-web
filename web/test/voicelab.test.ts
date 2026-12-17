import { describe, expect, it } from 'vitest';
import {
  defaultVariants,
  initialOrder,
  isCompleteOrder,
  localSpan,
  paramsKey,
  rankingReducer,
  ratingProgress,
  spanProblem,
  type BlindReport,
  type RankingState,
  type ReportSituation,
} from '../src/lib/voicelab';

const start: RankingState = { order: ['A', 'B', 'C'], dirty: false };

describe('rankingReducer', () => {
  it('moves a label up and down and marks the ranking dirty', () => {
    const up = rankingReducer(start, { type: 'move', label: 'C', delta: -1 });
    expect(up).toEqual({ order: ['A', 'C', 'B'], dirty: true });
    const down = rankingReducer(up, { type: 'move', label: 'A', delta: 1 });
    expect(down.order).toEqual(['C', 'A', 'B']);
  });

  it('changes nothing past either end or for an unknown label', () => {
    expect(rankingReducer(start, { type: 'move', label: 'A', delta: -1 })).toBe(start);
    expect(rankingReducer(start, { type: 'move', label: 'C', delta: 1 })).toBe(start);
    expect(rankingReducer(start, { type: 'move', label: 'Z', delta: 1 })).toBe(start);
  });

  it('moves to an index (drag and drop), clamped', () => {
    expect(rankingReducer(start, { type: 'moveTo', label: 'C', index: 0 }).order).toEqual([
      'C',
      'A',
      'B',
    ]);
    expect(rankingReducer(start, { type: 'moveTo', label: 'A', index: 9 }).order).toEqual([
      'B',
      'C',
      'A',
    ]);
    expect(rankingReducer(start, { type: 'moveTo', label: 'B', index: 1 })).toBe(start);
  });

  it('resets to a saved order and clears dirty', () => {
    const moved = rankingReducer(start, { type: 'move', label: 'B', delta: -1 });
    expect(rankingReducer(moved, { type: 'reset', order: ['C', 'B', 'A'] })).toEqual({
      order: ['C', 'B', 'A'],
      dirty: false,
    });
  });
});

const situation = (id: string, labels: string[]): ReportSituation => ({
  id,
  date: null,
  time: null,
  turn: '',
  lookFor: '',
  history: [],
  reference: null,
  cells: labels.map((label) => ({ label, reply: '', mood: null, expression: null, failed: false })),
});

describe('orders and progress', () => {
  it('starts from a valid saved ranking, else from the report order', () => {
    const s = situation('s1', ['B', 'A', 'C']);
    expect(initialOrder(s, undefined)).toEqual(['B', 'A', 'C']);
    expect(
      initialOrder(s, { situation: 's1', order: ['C', 'A', 'B'], note: null, updatedAt: 1 }),
    ).toEqual(['C', 'A', 'B']);
    expect(initialOrder(s, { situation: 's1', order: ['A'], note: null, updatedAt: 1 })).toEqual([
      'B',
      'A',
      'C',
    ]);
  });

  it('accepts only complete orders', () => {
    expect(isCompleteOrder(['A', 'B'], ['B', 'A'])).toBe(true);
    expect(isCompleteOrder(['A'], ['A', 'B'])).toBe(false);
    expect(isCompleteOrder(['A', 'A'], ['A', 'B'])).toBe(false);
    expect(isCompleteOrder(['A', 'C'], ['A', 'B'])).toBe(false);
  });

  it('counts rated situations and finds the first unrated one', () => {
    const report: BlindReport = {
      run: 'r',
      labels: ['A', 'B'],
      situations: [situation('s1', ['A', 'B']), situation('s2', ['A', 'B'])],
    };
    expect(ratingProgress(report, [])).toEqual({ rated: 0, total: 2, firstUnrated: 0 });
    expect(
      ratingProgress(report, [{ situation: 's1', order: ['B', 'A'], note: null, updatedAt: 1 }]),
    ).toEqual({ rated: 1, total: 2, firstUnrated: 1 });
  });
});

describe('new run form', () => {
  it('picks the usual comparison set when offered, else the first variant', () => {
    expect(defaultVariants(['a', 'sonnet-ref', 'gemma-tuned'])).toEqual([
      'gemma-tuned',
      'sonnet-ref',
    ]);
    expect(defaultVariants(['x', 'y'])).toEqual(['x']);
    expect(defaultVariants([])).toEqual([]);
  });

  it('checks the span on one day, start before end', () => {
    expect(spanProblem('2026-12-14', '18:00', '22:00')).toBeNull();
    expect(spanProblem('', '18:00', '22:00')).not.toBeNull();
    expect(spanProblem('2026-12-14', '18:00', '18:00')).not.toBeNull();
    expect(spanProblem('2026-12-14', '22:00', '18:00')).not.toBeNull();
    expect(localSpan('2026-12-14', '18:00', '22:00')).toEqual({
      from: '2026-12-14 18:00',
      to: '2026-12-14 22:00',
    });
  });

  it('keys params independent of variant order, and different for any change', () => {
    const p = { from: 'a', to: 'b', variants: ['x', 'y'], samples: 1, maxUsd: 2 };
    expect(paramsKey(p)).toBe(paramsKey({ ...p, variants: ['y', 'x'] }));
    expect(paramsKey(p)).not.toBe(paramsKey({ ...p, maxUsd: 3 }));
    expect(paramsKey(p)).not.toBe(paramsKey({ ...p, persona: [{ name: 'a.md', content: 'x' }] }));
  });
});
