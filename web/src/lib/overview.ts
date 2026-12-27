import type { CostItem, RunnerJob, Status, TurnSummary } from './schemas';
import { localDay } from './format';
import { daysBetween } from './time';

/*
 * The Live page's numbers, from what the API serves today: conversations and messages from the
 * turns list, spend per day from the costs, the heartbeat balance from the status, and a small
 * picture of her mind from the graph.
 */

/** Today's and yesterday's turn counts. */
export interface TurnStats {
  today: { conversations: number; messages: number };
  yesterday: { conversations: number; messages: number };
  /** Messages she sent today in 3-hour slots, for a sparkline. */
  slots: number[];
  /** Whether the loaded turns reach back to the start of yesterday (else the counts are lower bounds). */
  complete: boolean;
}

/**
 * Counts from turns loaded since the start of yesterday (newest first). A conversation is a lane
 * she had at least one turn in that day; a message is a delivered reply.
 */
export function turnStats(turns: readonly TurnSummary[], hasMore: boolean, now: number): TurnStats {
  const lanes = [new Set<string>(), new Set<string>()];
  const messages = [0, 0];
  const slots = new Array<number>(8).fill(0);
  for (const t of turns) {
    const ms = Date.parse(t.startedAt);
    if (!Number.isFinite(ms)) continue;
    const day = daysBetween(ms, now);
    if (day !== 0 && day !== 1) continue;
    lanes[day]?.add(t.lane ?? t.laneName);
    if (t.reply !== null) {
      messages[day] = (messages[day] ?? 0) + 1;
      if (day === 0) {
        const slot = Math.min(7, Math.floor(new Date(ms).getHours() / 3));
        slots[slot] = (slots[slot] ?? 0) + 1;
      }
    }
  }
  const currentSlot = Math.min(7, Math.floor(new Date(now).getHours() / 3));
  return {
    today: { conversations: lanes[0]?.size ?? 0, messages: messages[0] ?? 0 },
    yesterday: { conversations: lanes[1]?.size ?? 0, messages: messages[1] ?? 0 },
    slots: slots.slice(0, currentSlot + 1),
    complete: !hasMore,
  };
}

/** One day of the week's spend. */
export interface DaySpend {
  day: string;
  /** `M`, `T`, … */
  label: string;
  usd: number;
  today: boolean;
}

/** The last 7 local days (oldest first) with their spend, from cost rows (`day` is local). */
export function weekSpend(items: readonly CostItem[], now: number): DaySpend[] {
  const byDay = new Map<string, number>();
  for (const it of items) byDay.set(it.day, (byDay.get(it.day) ?? 0) + it.costUsd);
  const d = new Date(now);
  const out: DaySpend[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    const key = localDay(date);
    out.push({
      day: key,
      label: date.toLocaleDateString('en-US', { weekday: 'narrow' }),
      usd: byDay.get(key) ?? 0,
      today: i === 0,
    });
  }
  return out;
}

/** The heartbeat kinds in the order the balance bar shows them, with their fill class. */
export const HEARTBEAT_KINDS = [
  { kind: 'promise', fill: 'y-fill-promise', swatch: 'y-swatch-promise', label: 'promise' },
  { kind: 'roam', fill: 'y-fill-roam', swatch: 'y-swatch-roam', label: 'roam' },
  { kind: 'inner', fill: 'y-fill-inner', swatch: 'y-swatch-inner', label: 'inner' },
  { kind: 'rest', fill: 'y-fill-rest', swatch: 'y-swatch-rest', label: 'rest' },
] as const;

/** The heartbeat counts by kind (known kinds first, anything else as "other"). */
export function heartbeatParts(
  hb: NonNullable<Status['heartbeat']>,
): { key: string; value: number; fill: string; label: string }[] {
  const known = new Set<string>(HEARTBEAT_KINDS.map((k) => k.kind));
  const parts: { key: string; value: number; fill: string; label: string }[] = HEARTBEAT_KINDS.map(
    (k) => ({
      key: k.kind,
      value: hb.counts[k.kind] ?? 0,
      fill: k.fill,
      label: k.label,
    }),
  );
  const other = Object.entries(hb.counts)
    .filter(([k]) => !known.has(k))
    .reduce((s, [, v]) => s + v, 0);
  if (other > 0) parts.push({ key: 'other', value: other, fill: 'y-fill-other', label: 'other' });
  return parts;
}

/** The Live page's first line: "Yuki is well." and how many things need the owner. */
export function overviewHeadline(name: string, offline: boolean, attention: number): string {
  if (offline) return `${name} is not answering.`;
  const n = ['No', 'One', 'Two', 'Three', 'Four', 'Five'][attention] ?? String(attention);
  if (attention === 0) return `${name} is well. Nothing needs you.`;
  return `${name} is well. ${n} ${attention === 1 ? 'thing needs' : 'things need'} you.`;
}

/** A node placed on the small Mind picture. */
export interface StarPoint {
  id: string;
  x: number;
  y: number;
  r: number;
  type: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Mix the bits so ids that differ only at the end land far apart.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * A stable little constellation of the mind's nodes for the Live page: each node at a position
 * derived from its id (the same every time), sized by its score. Not the real layout; the Mind
 * page draws that.
 */
export function constellation(
  nodes: readonly { id: string; type: string; score: number | null }[],
  w: number,
  h: number,
  max = 40,
): StarPoint[] {
  return [...nodes]
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, max)
    .map((n) => {
      const v = hash(n.id);
      const pad = 10;
      return {
        id: n.id,
        type: n.type,
        x: pad + ((v & 0xffff) / 0xffff) * (w - pad * 2),
        y: pad + (((v >>> 16) & 0xffff) / 0xffff) * (h - pad * 2),
        r: 2 + Math.max(0, Math.min(1, n.score ?? 0.3)) * 3.5,
      };
    });
}

/** One row of the lanes table (Doing now and next). */
export interface LaneRow {
  lane: string;
  laneName: string;
  state: string;
  queued: number;
  /** The lane's last message (contract 2.13.0), or null when unknown or not in the last day. */
  lastMessageAt: string | null;
}

/**
 * The lanes table: every lane the status reports with its state and queue, joined with the last
 * message of the lanes that moved in the last day (`status.now`, contract 2.13.0). A lane that
 * only `now` knows is added as idle. Lanes with a message come first, the latest first.
 */
export function laneRows(status: Pick<Status, 'lanes' | 'now'>): LaneRow[] {
  const last = new Map((status.now?.lanes ?? []).map((l) => [l.lane, l]));
  const rows: LaneRow[] = status.lanes.map((l) => ({
    lane: l.lane,
    laneName: l.laneName,
    state: l.state,
    queued: l.queued,
    lastMessageAt: last.get(l.lane)?.lastMessageAt ?? null,
  }));
  for (const l of status.now?.lanes ?? [])
    if (!rows.some((r) => r.lane === l.lane))
      rows.push({
        lane: l.lane,
        laneName: l.laneName,
        state: 'idle',
        queued: 0,
        lastMessageAt: l.lastMessageAt,
      });
  const at = (r: LaneRow): number => {
    const t = r.lastMessageAt === null ? Number.NaN : Date.parse(r.lastMessageAt);
    return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
  };
  return rows
    .map((r, i) => ({ r, i, t: at(r) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t < b.t ? 1 : -1))
    .map((x) => x.r);
}

/** A background job's name in words (`mind_tick` → `mind tick`). */
export function jobLabel(name: string): string {
  return name.replace(/_/g, ' ');
}

const RUNNER_KIND_LABEL: Record<string, string> = {
  outreach_check: 'outreach decision',
  promise_step: 'promise step',
  habit: 'habit',
  research: 'research',
  discovery: 'discovery',
  project: 'project step',
  production: 'production',
};

/** A runner job's kind in words (`outreach_check` → `outreach decision`); unknown kinds lose their underscores. */
export function runnerKindLabel(kind: string): string {
  return RUNNER_KIND_LABEL[kind] ?? jobLabel(kind);
}

const RUNNER_CLASS_LABEL: Record<RunnerJob['class'], string> = {
  deadline: 'deadline',
  project: 'project',
  inner: 'inner life',
};

/** A runner job's priority class in words. */
export function runnerClassLabel(c: RunnerJob['class']): string {
  return RUNNER_CLASS_LABEL[c];
}

/** What starts her own work, in words, with a longer explanation for a tooltip. */
export function schedulerInfo(s: 'unified' | 'heartbeat'): { label: string; title: string } {
  return s === 'unified'
    ? {
        label: 'unified',
        title:
          'The thought tick starts her own work and one runner runs it, one job at a time by priority',
      }
    : { label: 'hourly heartbeat', title: 'The old hourly loop starts her own work' };
}
