import { backupHeadline, formatRelative, type BackupStatus } from './backup';
import { groupChecks } from './doctor';
import { formatUsd, localDay } from './format';
import type { AdminRequest } from './persona';
import { recommendedRelease, type Releases } from './releases';
import { statusTone } from './runs';
import type { CostItem, Job, Status, TurnSummary } from './schemas';

/*
 * The Health page: is the system well, from what the API serves today. Spend per day from the
 * costs, today's spend against the daily cap from the status, how often the models failed (failed
 * calls in the costs, failed and fallback replies in the turns) and one tile per system part
 * (backup, update, background jobs, doctor), each linking to its page.
 */

/** One local day's spend. */
export interface DayTotal {
  day: string;
  /** Short label under its bar: the weekday for a week, the day of the month for a month. */
  label: string;
  usd: number;
  today: boolean;
}

/** The last `days` local days (oldest first) with their spend, from cost rows (`day` is local). */
export function spendByDay(items: readonly CostItem[], now: number, days: number): DayTotal[] {
  const byDay = new Map<string, number>();
  for (const it of items) byDay.set(it.day, (byDay.get(it.day) ?? 0) + it.costUsd);
  const d = new Date(now);
  const out: DayTotal[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    const key = localDay(date);
    out.push({
      day: key,
      label:
        days <= 7
          ? date.toLocaleDateString('en-US', { weekday: 'narrow' })
          : String(date.getDate()),
      usd: byDay.get(key) ?? 0,
      today: i === 0,
    });
  }
  return out;
}

/** Today's spend against the daily cap. */
export interface CapUse {
  spentUsd: number;
  capUsd: number;
  /** Share of the cap, rounded; null without a cap. */
  percent: number | null;
  /** Amber from 80 % (or the core's soft level), red at the cap (or the core says exceeded). */
  tone: 'ok' | 'warn' | 'bad';
}

/** Today's spend against the cap, from the status's budget. */
export function capUse(budget: Status['budget']): CapUse {
  const { spentUsd, dailyUsd: capUsd } = budget;
  const ratio = capUsd > 0 ? spentUsd / capUsd : null;
  const tone =
    budget.level === 'exceeded' || (ratio !== null && ratio >= 1)
      ? 'bad'
      : budget.level === 'soft' || (ratio !== null && ratio >= 0.8)
        ? 'warn'
        : 'ok';
  return { spentUsd, capUsd, percent: ratio === null ? null : Math.round(ratio * 100), tone };
}

/** Calls and failures of one model. */
export interface ModelErrors {
  model: string;
  calls: number;
  failed: number;
  /** Failed share of the calls, 0–1 (0 without calls). */
  rate: number;
}

/** The models' failure rate over cost rows from `fromDay` on (inclusive local day). */
export function modelErrorRates(
  items: readonly CostItem[],
  fromDay: string,
): { total: ModelErrors; models: ModelErrors[] } {
  const by = new Map<string, { calls: number; failed: number }>();
  for (const it of items) {
    if (it.day < fromDay) continue;
    const m = by.get(it.model) ?? { calls: 0, failed: 0 };
    m.calls += it.calls;
    m.failed += it.failedCalls;
    by.set(it.model, m);
  }
  const rate = (calls: number, failed: number): number => (calls > 0 ? failed / calls : 0);
  const models = [...by.entries()]
    .map(([model, v]) => ({ model, ...v, rate: rate(v.calls, v.failed) }))
    .sort((a, b) => b.failed - a.failed || b.calls - a.calls || a.model.localeCompare(b.model));
  const calls = models.reduce((s, m) => s + m.calls, 0);
  const failed = models.reduce((s, m) => s + m.failed, 0);
  return { total: { model: 'all', calls, failed, rate: rate(calls, failed) }, models };
}

/** How the turns since a time went: how many, how many failed, how many needed a fallback model. */
export interface TurnHealth {
  turns: number;
  failed: number;
  fallbacks: number;
}

/** Counts turns started at or after `sinceMs`; a turn failed when its outcome or error says so. */
export function turnHealth(turns: readonly TurnSummary[], sinceMs: number): TurnHealth {
  let n = 0;
  let failed = 0;
  let fallbacks = 0;
  for (const t of turns) {
    const at = Date.parse(t.startedAt);
    if (!Number.isFinite(at) || at < sinceMs) continue;
    n++;
    if (statusTone(t.outcome) === 'bad' || t.error !== null) failed++;
    if (t.fallback) fallbacks++;
  }
  return { turns: n, failed, fallbacks };
}

/** A share as `3.2 %` (one decimal below 10 %, whole above). */
export function formatRate(rate: number): string {
  const p = rate * 100;
  if (p === 0) return '0 %';
  return `${p < 10 ? p.toFixed(1) : String(Math.round(p))} %`;
}

/** One system tile: a part of the system, how it is, and the page it links to. */
export interface SystemTile {
  key: 'backup' | 'update' | 'jobs' | 'doctor';
  label: string;
  value: string;
  detail: string;
  tone: 'ok' | 'warn' | 'bad' | 'quiet';
  to: string;
}

/** What the system tiles are computed from; anything not loaded (or unsupported) is undefined. */
export interface SystemInput {
  backup: BackupStatus | undefined;
  releases: Releases | undefined;
  /** The running core's version, from the status (a fallback when root has no release list). */
  coreVersion: string | undefined;
  jobs: readonly Job[] | undefined;
  /** The newest doctor run with checks; null when none ran, undefined when not loaded. */
  doctor: AdminRequest | null | undefined;
  now: number;
}

/** The background jobs whose last run failed. */
export function failedJobs(jobs: readonly Job[] | undefined): Job[] {
  return (jobs ?? []).filter((j) => statusTone(j.lastOutcome) === 'bad');
}

/** The four system tiles: last backup, update, failed jobs, doctor. */
export function systemTiles(input: SystemInput): SystemTile[] {
  const { now } = input;
  const out: SystemTile[] = [];

  if (input.backup === undefined)
    out.push({
      key: 'backup',
      label: 'Last backup',
      value: '—',
      detail: 'The backup state could not be read.',
      tone: 'quiet',
      to: '/backup',
    });
  else {
    const h = backupHeadline(input.backup, now);
    out.push({
      key: 'backup',
      label: 'Last backup',
      value:
        input.backup.lastRunAt !== null ? formatRelative(input.backup.lastRunAt, now) : 'never',
      detail: h.title,
      tone: h.tone,
      to: '/backup',
    });
  }

  const installed = input.releases?.installed?.core ?? input.coreVersion;
  const release = input.releases === undefined ? null : recommendedRelease(input.releases);
  if (release !== null)
    out.push({
      key: 'update',
      label: 'Update',
      value: `${release.version} available`,
      detail: installed !== undefined ? `Running ${installed}.` : 'A newer yuki-core release.',
      tone: 'warn',
      to: '/update',
    });
  else
    out.push({
      key: 'update',
      label: 'Update',
      value: installed ?? '—',
      detail:
        input.releases?.error !== undefined
          ? 'The release list could not be fetched.'
          : input.releases?.fetchedAt == null
            ? 'No release list yet.'
            : 'Up to date.',
      tone: input.releases?.error !== undefined ? 'warn' : installed !== undefined ? 'ok' : 'quiet',
      to: '/update',
    });

  if (input.jobs === undefined)
    out.push({
      key: 'jobs',
      label: 'Failed jobs',
      value: '—',
      detail: 'The jobs could not be read.',
      tone: 'quiet',
      to: '/jobs',
    });
  else {
    const failed = failedJobs(input.jobs);
    out.push({
      key: 'jobs',
      label: 'Failed jobs',
      value: String(failed.length),
      detail:
        failed.length === 0
          ? `Every one of ${String(input.jobs.length)} jobs ran cleanly last time.`
          : failed.map((j) => j.name).join(', '),
      tone: failed.length > 0 ? 'bad' : 'ok',
      to: '/jobs',
    });
  }

  const run = input.doctor;
  if (run === undefined || run === null || run.result === null)
    out.push({
      key: 'doctor',
      label: 'Doctor',
      value: run === undefined ? '—' : 'not run',
      detail: run === undefined ? 'The checks could not be read.' : 'Run the checks on its page.',
      tone: 'quiet',
      to: '/doctor',
    });
  else {
    const g = groupChecks(run.result.checks);
    out.push({
      key: 'doctor',
      label: 'Doctor',
      value:
        g.failed.length > 0
          ? `${String(g.failed.length)} failing`
          : g.warnings.length > 0
            ? `${String(g.warnings.length)} warnings`
            : 'all passed',
      detail: `Checked ${formatRelative(run.result.processedAt, now)}.`,
      tone: g.failed.length > 0 ? 'bad' : g.warnings.length > 0 ? 'warn' : 'ok',
      to: '/doctor',
    });
  }
  return out;
}

/** The spend card's line: `$1.20 of $2.50 today · 48 %`. */
export function capLine(c: CapUse): string {
  return `${formatUsd(c.spentUsd)} of ${formatUsd(c.capUsd)} today${c.percent !== null ? ` · ${String(c.percent)} %` : ''}`;
}
