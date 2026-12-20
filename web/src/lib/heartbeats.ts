import { z } from 'zod';
import type { Job, TurnSummary } from './schemas';
import { localDay } from './format';

/*
 * The Heartbeats page: how she spends her hours. The core keeps the last heartbeats' kinds
 * (`kinds_log`) and outreach decisions (`outreach`) in the state of its `heartbeat` job, which
 * `GET /api/v1/jobs` serves as it is. That state is not part of the contract, so every entry is
 * read on its own and anything unreadable is skipped: an older or newer core simply shows less.
 * Heartbeat runs from the turns list fill the hours the kinds log no longer reaches.
 */

/** The job whose state holds the heartbeat log. */
export const HEARTBEAT_JOB = 'heartbeat';

/** The kinds of hour the strip colours (anything else is "other"). */
export const HEARTBEAT_GROUPS = ['promise', 'roam', 'inner', 'rest'] as const;
export type HeartbeatGroup = (typeof HEARTBEAT_GROUPS)[number] | 'other';

const GROUP_LABEL: Record<HeartbeatGroup, string> = {
  promise: 'Promise',
  roam: 'Roam / research',
  inner: 'Inner',
  rest: 'Rest',
  other: 'Other',
};

/** A readable name for a heartbeat group. */
export function groupLabel(g: HeartbeatGroup): string {
  return GROUP_LABEL[g];
}

/** One heartbeat: when, what it did (`research`, `reflect`, …) and its group. */
export interface Beat {
  at: number;
  kind: string;
  group: HeartbeatGroup;
}

/** What the heartbeat decided about writing to someone. */
export type OutreachDecision = 'outreach' | 'none' | 'rejected';

/** One outreach decision of a heartbeat. */
export interface Outreach {
  /** The local hour as the core wrote it: `2026-12-20T21`. */
  hour: string;
  runId: string | null;
  decision: OutreachDecision;
  /** Person id she chose, if any. */
  person: string | null;
  /** `follow_up`, `check_in`, `ask_opinion`, `share`. */
  kind: string | null;
  /** The rule that refused it, for `rejected`. */
  rule: string | null;
  /** Her own words: why she wanted to write, else why she kept quiet. Model text. */
  reason: string | null;
  /** Whether she kept something for the person to share later. */
  pooled: boolean;
}

const beatSchema = z.object({ at: z.string(), kind: z.string(), group: z.string() });
const outreachSchema = z.object({
  hour: z.string(),
  runId: z.string().optional(),
  decision: z.enum(['outreach', 'none', 'rejected']),
  pooled: z.boolean().optional(),
  reason: z.string().optional(),
  person: z.string().optional(),
  kind: z.string().optional(),
  rule: z.string().optional(),
  outreach_reason: z.string().optional(),
});

function toGroup(g: string): HeartbeatGroup {
  return (HEARTBEAT_GROUPS as readonly string[]).includes(g) ? (g as HeartbeatGroup) : 'other';
}

/** The heartbeat log in a job state: its beats (oldest first) and outreach decisions (newest first). */
export function parseHeartbeatState(state: Readonly<Record<string, unknown>> | undefined): {
  beats: Beat[];
  outreach: Outreach[];
} {
  const beats: Beat[] = [];
  const rawBeats = state?.kinds_log;
  if (Array.isArray(rawBeats))
    for (const raw of rawBeats) {
      const b = beatSchema.safeParse(raw);
      if (!b.success) continue;
      const at = Date.parse(b.data.at);
      if (Number.isFinite(at)) beats.push({ at, kind: b.data.kind, group: toGroup(b.data.group) });
    }
  beats.sort((a, b) => a.at - b.at);
  const outreach: Outreach[] = [];
  const rawOutreach = state?.outreach;
  if (Array.isArray(rawOutreach))
    for (const raw of rawOutreach) {
      const o = outreachSchema.safeParse(raw);
      if (!o.success) continue;
      const d = o.data;
      const own = d.outreach_reason?.trim();
      const reason = own !== undefined && own !== '' ? own : d.reason?.trim();
      outreach.push({
        hour: d.hour,
        runId: d.runId ?? null,
        decision: d.decision,
        person: d.person ?? null,
        kind: d.kind ?? null,
        rule: d.rule ?? null,
        reason:
          reason === undefined || reason === '' || reason === 'no reason given' ? null : reason,
        pooled: d.pooled === true,
      });
    }
  outreach.reverse();
  return { beats, outreach };
}

/** The heartbeat job's state from the jobs list, or undefined. */
export function heartbeatStateOf(jobs: readonly Job[] | undefined): Job['state'] | undefined {
  return jobs?.find((j) => j.name === HEARTBEAT_JOB)?.state;
}

/**
 * Beats from heartbeat runs the kinds log does not cover (older than it, or a core without it),
 * as "other": a run within 20 minutes of a logged beat is that beat.
 */
export function beatsWithRuns(beats: readonly Beat[], runs: readonly TurnSummary[]): Beat[] {
  const out = [...beats];
  for (const r of runs) {
    const at = Date.parse(r.startedAt);
    if (!Number.isFinite(at)) continue;
    if (beats.some((b) => Math.abs(b.at - at) < 20 * 60_000)) continue;
    out.push({ at, kind: 'heartbeat', group: 'other' });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** One hour of a strip. */
export interface HourCell {
  /** 0–23, local. */
  hour: number;
  /** The kind of the hour's last heartbeat, or null for an hour without one. */
  group: HeartbeatGroup | null;
  /** Every heartbeat of the hour (usually one). */
  beats: Beat[];
  /** An hour still ahead of the clock. */
  future: boolean;
  /** Whether this is the hour the clock is in. */
  current: boolean;
  /** The hour's outreach decision, if one was logged. */
  outreach: Outreach | null;
}

/** The local hour key the core writes (`2026-12-20T09`) for a local day and hour. */
export function hourKey(day: Date, hour: number): string {
  return `${localDay(day)}T${String(hour).padStart(2, '0')}`;
}

/**
 * The 24 hours of the local day `dayOffset` days before today (0 = today): each with the kind of
 * its last heartbeat, whether it is ahead of the clock and the outreach decision made in it.
 */
export function hourStrip(
  beats: readonly Beat[],
  outreach: readonly Outreach[],
  now: number,
  dayOffset = 0,
): HourCell[] {
  const today = new Date(now);
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dayOffset);
  const nowHour = dayOffset === 0 ? today.getHours() : 24;
  const cells: HourCell[] = [];
  for (let h = 0; h < 24; h++) {
    const from = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h).getTime();
    const to = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h + 1).getTime();
    const inHour = beats.filter((b) => b.at >= from && b.at < to);
    const key = hourKey(day, h);
    cells.push({
      hour: h,
      group: inHour.at(-1)?.group ?? null,
      beats: inHour,
      future: dayOffset === 0 && h > nowHour,
      current: dayOffset === 0 && h === nowHour,
      outreach: outreach.find((o) => o.hour === key) ?? null,
    });
  }
  return cells;
}

/** One day of the 7-day view. */
export interface DayRow {
  day: string;
  /** `Mon 14`. */
  label: string;
  today: boolean;
  cells: HourCell[];
  counts: Record<HeartbeatGroup, number>;
  total: number;
  /** A kind that took more than half of a day with at least {@link DAY_WARN_MIN} heartbeats. */
  dominant: { group: HeartbeatGroup; count: number; percent: number } | null;
}

/** A day needs this many heartbeats before one kind can be called dominant in the week view. */
export const DAY_WARN_MIN = 6;

/** Counts of beats by group. */
export function groupCounts(beats: readonly Beat[]): Record<HeartbeatGroup, number> {
  const c: Record<HeartbeatGroup, number> = { promise: 0, roam: 0, inner: 0, rest: 0, other: 0 };
  for (const b of beats) c[b.group] += 1;
  return c;
}

/** The last 7 local days, oldest first, each as 24 hour cells with its counts and balance. */
export function weekRows(
  beats: readonly Beat[],
  outreach: readonly Outreach[],
  now: number,
): DayRow[] {
  const rows: DayRow[] = [];
  const today = new Date(now);
  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const cells = hourStrip(beats, outreach, now, offset);
    const all = cells.flatMap((c) => c.beats);
    const counts = groupCounts(all);
    const total = all.length;
    let dominant: DayRow['dominant'] = null;
    if (total >= DAY_WARN_MIN)
      for (const g of [...HEARTBEAT_GROUPS, 'other'] as const) {
        if (counts[g] * 2 > total)
          dominant = { group: g, count: counts[g], percent: Math.round((counts[g] / total) * 100) };
      }
    rows.push({
      day: localDay(day),
      label: `${day.toLocaleDateString('en-US', { weekday: 'short' })} ${day.getDate()}`,
      today: offset === 0,
      cells,
      counts,
      total,
      dominant,
    });
  }
  return rows;
}

/** The group seen most often (ties: the strip's order), or null without beats. */
export function mostlyGroup(counts: Record<HeartbeatGroup, number>): HeartbeatGroup | null {
  let best: HeartbeatGroup | null = null;
  for (const g of [...HEARTBEAT_GROUPS, 'other'] as const)
    if (counts[g] > 0 && (best === null || counts[g] > counts[best])) best = g;
  return best;
}

const DECISION_LABEL: Record<OutreachDecision, string> = {
  outreach: 'wrote',
  none: 'chose not to',
  rejected: 'refused by a rule',
};

/** The decision as the page says it, with its status meaning. */
export function decisionLabel(d: OutreachDecision): {
  label: string;
  tone: 'ok' | 'quiet' | 'bad';
} {
  return {
    label: DECISION_LABEL[d],
    tone: d === 'outreach' ? 'ok' : d === 'rejected' ? 'bad' : 'quiet',
  };
}

/** `follow_up` → `follow-up`, `check_in` → `check-in`, `ask_opinion` → `ask opinion`. */
export function outreachKindLabel(kind: string): string {
  if (kind === 'follow_up') return 'follow-up';
  if (kind === 'check_in') return 'check-in';
  return kind.replace(/_/g, ' ');
}

/** `2026-12-20T21` → its start as a local time (ms), or NaN. */
export function hourStart(hour: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})$/.exec(hour);
  if (m === null) return NaN;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4])).getTime();
}

/** Counts of decisions: `2 written · 2 held back · 1 refused`. */
export function decisionSummary(items: readonly Outreach[]): string {
  const wrote = items.filter((o) => o.decision === 'outreach').length;
  const none = items.filter((o) => o.decision === 'none').length;
  const refused = items.filter((o) => o.decision === 'rejected').length;
  return `${wrote} written · ${none} held back · ${refused} refused`;
}
