import { localDay } from './format';
import type { CostItem, TurnSummary } from './schemas';

/*
 * The Costs page's numbers, from `GET /api/v1/costs` (spend per local day, role and model) and the
 * runs list (the most expensive runs and the calls that switched model). Pure functions, so the
 * chart and tables are tested without a browser.
 */

/** The roles in the order the chart stacks them; anything else comes after, by spend. */
const ROLE_ORDER = ['chat', 'background', 'utility', 'vision'];

/** A role's place in the stack and its colour slot (`y-cost-0` … `y-cost-5`). */
export interface RoleSeries {
  role: string;
  usd: number;
  /** Share of the whole range, 0–100. */
  percent: number;
  layer: number;
}

/** The roles of the cost rows: the known ones first, then the rest by spend; six colour slots. */
export function roleSeries(items: readonly CostItem[]): RoleSeries[] {
  const byRole = new Map<string, number>();
  for (const it of items) byRole.set(it.role, (byRole.get(it.role) ?? 0) + it.costUsd);
  const total = [...byRole.values()].reduce((s, v) => s + v, 0);
  const roles = [...byRole.keys()].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a);
    const ib = ROLE_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return (byRole.get(b) ?? 0) - (byRole.get(a) ?? 0);
  });
  return roles.map((role, i) => {
    const usd = byRole.get(role) ?? 0;
    return {
      role,
      usd,
      percent: total > 0 ? Math.round((usd / total) * 100) : 0,
      layer: Math.min(i, 5),
    };
  });
}

/** One day of the stacked chart. */
export interface DayStack {
  day: string;
  /** `Dec 5`. */
  label: string;
  today: boolean;
  total: number;
  /** Spend per role, in the series order (zero for a role without spend that day). */
  parts: { role: string; usd: number; layer: number }[];
}

/** The last `days` local days (oldest first), each with its spend per role. */
export function dailyStacks(
  items: readonly CostItem[],
  series: readonly RoleSeries[],
  now: number,
  days: number,
): DayStack[] {
  const byDayRole = new Map<string, number>();
  for (const it of items) {
    const k = `${it.day}\u0000${it.role}`;
    byDayRole.set(k, (byDayRole.get(k) ?? 0) + it.costUsd);
  }
  const d = new Date(now);
  const out: DayStack[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    const day = localDay(date);
    const parts = series.map((s) => ({
      role: s.role,
      usd: byDayRole.get(`${day}\u0000${s.role}`) ?? 0,
      layer: s.layer,
    }));
    out.push({
      day,
      label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      today: i === 0,
      total: parts.reduce((s, p) => s + p.usd, 0),
      parts,
    });
  }
  return out;
}

/** A model's spend over the range. */
export interface ModelTotal {
  model: string;
  calls: number;
  failed: number;
  tokens: number;
  usd: number;
  /** Share of the range's spend, 0–1. */
  share: number;
}

/** Spend per model, most expensive first. */
export function modelTotals(items: readonly CostItem[]): ModelTotal[] {
  const m = new Map<string, Omit<ModelTotal, 'share'>>();
  for (const it of items) {
    const t = m.get(it.model) ?? { model: it.model, calls: 0, failed: 0, tokens: 0, usd: 0 };
    t.calls += it.calls;
    t.failed += it.failedCalls;
    t.tokens += it.inputTokens + it.outputTokens;
    t.usd += it.costUsd;
    m.set(it.model, t);
  }
  const total = [...m.values()].reduce((s, t) => s + t.usd, 0);
  return [...m.values()]
    .map((t) => ({ ...t, share: total > 0 ? t.usd / total : 0 }))
    .sort((a, b) => b.usd - a.usd || a.model.localeCompare(b.model));
}

/** Total spend of the rows whose local day is within `[from, to]` (inclusive `YYYY-MM-DD`). */
export function spendBetween(items: readonly CostItem[], from: string, to: string): number {
  return items.filter((it) => it.day >= from && it.day <= to).reduce((s, it) => s + it.costUsd, 0);
}

/** The local day `n` days before `now`'s day, as `YYYY-MM-DD`. */
export function dayBefore(now: number, n: number): string {
  const d = new Date(now);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n));
}

/** The most expensive runs, at most `n`, each once (runs may come from several lists). */
export function topRuns(runs: readonly TurnSummary[], n: number): TurnSummary[] {
  const seen = new Set<string>();
  return [...runs]
    .sort((a, b) => b.costUsd - a.costUsd || (a.startedAt < b.startedAt ? 1 : -1))
    .filter((r) => {
      if (seen.has(r.runId) || r.costUsd <= 0) return false;
      seen.add(r.runId);
      return true;
    })
    .slice(0, n);
}

/**
 * Runs that switched model, per model they ended on (the last model of the run), and in all. A
 * run counts once even when it came from several lists.
 */
export function fallbacks(runs: readonly TurnSummary[]): {
  total: number;
  byModel: Map<string, number>;
} {
  const seen = new Set<string>();
  const byModel = new Map<string, number>();
  for (const r of runs) {
    if (!r.fallback || seen.has(r.runId)) continue;
    seen.add(r.runId);
    const model = r.models.at(-1);
    if (model !== undefined) byModel.set(model, (byModel.get(model) ?? 0) + 1);
  }
  return { total: seen.size, byModel };
}

/** A round dollar step for the chart's axis (1, 2 or 5 × a power of ten) above `max`. */
export function axisMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}
