import type { CostSummary } from './schemas';

/*
 * Cost by kind (contract 2.43.0): the core counts spend per recorded purpose (`reply`,
 * `mind_step`, `research`, `image_generate`, `nightly_consolidate`, …); the page groups them into
 * a few kinds the owner reads at a glance. A purpose the page does not know counts as Other, so
 * nothing is lost when the core records a new one.
 */

export type CostPurposeRow = NonNullable<CostSummary['byPurpose']>[number];
export type CostModelRow = NonNullable<CostSummary['byModel']>[number];

export const COST_KINDS = ['talking', 'thinking', 'research', 'posts', 'upkeep', 'other'] as const;
export type CostKind = (typeof COST_KINDS)[number];

export const COST_KIND_LABEL: Record<CostKind, string> = {
  talking: 'Talking',
  thinking: 'Thinking',
  research: 'Research',
  posts: 'Posts & pictures',
  upkeep: 'Upkeep',
  other: 'Other',
};

/** What each kind covers, in words (shown under the list). */
export const COST_KIND_NOTE: Record<CostKind, string> = {
  talking: 'her replies and voice, and the checks on them',
  thinking: 'her mind’s steps, thought ticks and heartbeats',
  research: 'looking things up and reading',
  posts: 'drafting, checking and picturing posts',
  upkeep: 'nightly and weekly tidying, summaries',
  other: 'anything the page does not know yet',
};

/** The kind a recorded purpose belongs to. */
export function purposeKind(purpose: string): CostKind {
  const p = purpose.toLowerCase();
  if (
    p.startsWith('nightly') ||
    p.startsWith('weekly') ||
    p.startsWith('segment_') ||
    p.startsWith('fact') ||
    p.startsWith('consolidat') ||
    p.startsWith('summar') ||
    p.startsWith('mind_vector') ||
    p.startsWith('embed') ||
    p.startsWith('mind_impact')
  )
    return 'upkeep';
  if (p.startsWith('research') || p.startsWith('web_') || p.startsWith('read')) return 'research';
  if (
    p.startsWith('content') ||
    p.startsWith('image') ||
    p === 'caption' ||
    p.startsWith('caption') ||
    p.startsWith('post') ||
    p.startsWith('production') ||
    p.startsWith('video') ||
    p.startsWith('x_')
  )
    return 'posts';
  if (
    p.startsWith('mind_') ||
    p.startsWith('heartbeat') ||
    p.startsWith('thought') ||
    p.startsWith('reflect') ||
    p.startsWith('dream') ||
    p.startsWith('inner')
  )
    return 'thinking';
  if (
    p === 'reply' ||
    p.startsWith('reply') ||
    p.startsWith('talk') ||
    p.startsWith('outreach') ||
    p.startsWith('speech') ||
    p.startsWith('transcri') ||
    p.startsWith('voice') ||
    p.endsWith('_classify') ||
    p.endsWith('_guard') ||
    p.startsWith('classif') ||
    p.startsWith('attention') ||
    p.startsWith('closing') ||
    p.startsWith('filter')
  )
    return 'talking';
  return 'other';
}

export interface CostKindRow {
  kind: CostKind;
  costUsd: number;
  calls: number;
  failedCalls: number;
  /** Share of the whole range's spend, 0 to 1. */
  share: number;
  /** The purposes in it, most expensive first. */
  purposes: CostPurposeRow[];
}

/** The purposes grouped into kinds, most expensive kind first; kinds with no calls are left out. */
export function costByKind(rows: readonly CostPurposeRow[]): CostKindRow[] {
  const total = rows.reduce((t, r) => t + r.costUsd, 0);
  const out = new Map<CostKind, CostKindRow>();
  for (const r of rows) {
    const kind = purposeKind(r.purpose);
    const k = out.get(kind) ?? {
      kind,
      costUsd: 0,
      calls: 0,
      failedCalls: 0,
      share: 0,
      purposes: [],
    };
    k.costUsd += r.costUsd;
    k.calls += r.calls;
    k.failedCalls += r.failedCalls;
    k.purposes.push(r);
    out.set(kind, k);
  }
  return [...out.values()]
    .map((k) => ({
      ...k,
      share: total > 0 ? k.costUsd / total : 0,
      purposes: [...k.purposes].sort((a, b) => b.costUsd - a.costUsd),
    }))
    .sort(
      (a, b) => b.costUsd - a.costUsd || COST_KINDS.indexOf(a.kind) - COST_KINDS.indexOf(b.kind),
    );
}

/** A purpose as words: `mind_step` → `mind step`. */
export function purposeLabel(purpose: string): string {
  return purpose.replace(/_/g, ' ');
}

/** A median answer time in words: `850 ms`, `2.4 s`; `—` when none. */
export function answerTime(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${String(Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** The first day of this month, as `YYYY-MM-DD` local, and how many days of it have passed. */
export function monthSoFar(now: number): { days: number } {
  return { days: new Date(now).getDate() };
}
