import { z } from 'zod';
import type { MindEdge, MindEvent, MindNode } from './mind';

/*
 * Habits, sparks and undo on the Mind page (contract 2.24.0).
 *
 * A habit is a routine of hers kept as a `habit` node: the built-ins are her old inner activities,
 * her own come from her habit tool. Its `data` holds the task, how often it runs (every N hours,
 * in an optional hour window), the tools it may use, why she keeps it, and its last runs with how
 * each one felt to her (enjoyed, learned, dull); `score` is its strength.
 *
 * A spark is something that did not fit the usual (a first message, a surprising conversation, a
 * turned opinion, an unexpected reaction): `data.kind`, and once she answered it `data.outcome`;
 * `score` is its strength, 0.7 or more counts as strong. What it led to links to it with a
 * `triggered_by` edge.
 *
 * Undo files a `mind_revert` request: root gives the node the event's previous values back (a
 * creation archives the node), and the undo is itself a `reverted` event.
 *
 * Every text here is written by the model: it is data, rendered only as React text. Everything is
 * read leniently: a malformed field is left out, never an error.
 */

/** The yuki-web endpoint that files a `mind_revert` request. */
export const MIND_REVERT_PATH = '/admin/mind/revert';

/** The release that brought habits, sparks and undo. */
export const MIND_HABITS_MIN_CORE = 'yuki-core with contract 2.24.0';

/** The built-in habits (her old inner activities). */
export const HABIT_BUILTINS = [
  'reflect',
  'people_threads',
  'voice_check',
  'connect_two_notes',
  'my_day',
  'own_question',
  'creative',
] as const;

/** How a habit run felt to her. */
export const HABIT_RATINGS = ['enjoyed', 'learned', 'dull'] as const;
export type HabitRating = (typeof HABIT_RATINGS)[number];

/** The statuses of a habit. */
export const HABIT_STATUSES = ['active', 'paused', 'ended', 'dropped'] as const;

/** What started a spark. */
export const SPARK_KINDS = ['new_person', 'surprise', 'contradiction', 'reaction'] as const;

/** What she did about a spark. */
export const SPARK_OUTCOMES = ['nothing', 'curiosity', 'habit', 'project', 'opinion'] as const;

/** The statuses of a spark. */
export const SPARK_STATUSES = ['open', 'answered', 'faded'] as const;

/** A spark at least this strong counts as strong (logged, and makes her look again). */
export const STRONG_SPARK = 0.7;

/** How many runs the details show. */
export const HABIT_RUNS_SHOWN = 10;

const BUILTIN_LABEL: Record<string, string> = {
  reflect: 'Reflect',
  people_threads: 'People threads',
  voice_check: 'Voice check',
  connect_two_notes: 'Connect two notes',
  my_day: 'My day',
  own_question: 'Own question',
  creative: 'Creative',
};

/** A readable name for a built-in habit ("people_threads" → "People threads"). */
export function builtinLabel(builtin: string): string {
  const known = BUILTIN_LABEL[builtin];
  if (known !== undefined) return known;
  const words = builtin.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One run of a habit: when, and how it felt to her (null until she rated it). */
export interface HabitRun {
  at: string;
  rating: HabitRating | null;
}

/** A habit's details, read from its `data`. */
export interface HabitInfo {
  /** The built-in it is, or null for one of her own. */
  builtin: string | null;
  task: string;
  /** How many hours apart it runs (null when not recorded). */
  everyHours: number | null;
  /** Local hours [from, to) it may run in; null: any time outside quiet hours. */
  window: readonly [number, number] | null;
  tools: string[];
  why: string;
  /** Runs, newest first. */
  runs: HabitRun[];
}

const runSchema = z.object({ at: z.string(), rating: z.unknown().optional() });
const ratingSchema = z.enum(HABIT_RATINGS);
const hourSchema = z.number().int().min(0).max(24);
const windowSchema = z.tuple([hourSchema, hourSchema]);

/** A habit's details from its `data`; null for other types. */
export function habitInfo(node: Pick<MindNode, 'type' | 'data'>): HabitInfo | null {
  if (node.type !== 'habit') return null;
  const d = node.data;
  const builtin = typeof d.builtin === 'string' && d.builtin !== '' ? d.builtin : null;
  const every =
    typeof d.every_hours === 'number' && Number.isFinite(d.every_hours) && d.every_hours > 0
      ? d.every_hours
      : null;
  const win = windowSchema.safeParse(d.window);
  const tools = Array.isArray(d.tools)
    ? d.tools.filter((t): t is string => typeof t === 'string' && t !== '')
    : [];
  const runs: HabitRun[] = [];
  if (Array.isArray(d.runs))
    for (const r of d.runs) {
      const p = runSchema.safeParse(r);
      if (!p.success) continue;
      const rating = ratingSchema.safeParse(p.data.rating);
      runs.push({ at: p.data.at, rating: rating.success ? rating.data : null });
    }
  runs.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  return {
    builtin,
    task: typeof d.task === 'string' ? d.task : '',
    everyHours: every,
    window: win.success ? win.data : null,
    tools,
    why: typeof d.why === 'string' ? d.why : '',
    runs,
  };
}

/** An hour of the day as "09:00". */
function hour(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

/** How often a habit runs: "every 6 hours · 09:00–17:00", "every hour", "any time". */
export function habitRhythm(info: Pick<HabitInfo, 'everyHours' | 'window'>): string {
  const parts: string[] = [];
  if (info.everyHours !== null) {
    const h = info.everyHours;
    parts.push(
      h === 1
        ? 'every hour'
        : h % 24 === 0
          ? h === 24
            ? 'once a day'
            : `every ${String(h / 24)} days`
          : `every ${Number.isInteger(h) ? String(h) : h.toFixed(1)} hours`,
    );
  }
  if (info.window !== null) parts.push(`${hour(info.window[0])}–${hour(info.window[1])}`);
  return parts.length === 0 ? 'any time' : parts.join(' · ');
}

/** A readable name for a run's rating. */
export function ratingLabel(rating: HabitRating | null): string {
  return rating ?? 'not rated';
}

/** The order of habit statuses in the list: active first, then paused, ended, dropped. */
function statusRank(status: string): number {
  const i = (HABIT_STATUSES as readonly string[]).indexOf(status);
  return i === -1 ? HABIT_STATUSES.length : i;
}

/** Her habits for the Habits list: active ones by strength, and the rest (paused, ended, dropped). */
export function habitGroups(nodes: Iterable<MindNode>): { active: MindNode[]; other: MindNode[] } {
  const active: MindNode[] = [];
  const other: MindNode[] = [];
  for (const n of nodes) {
    if (n.type !== 'habit') continue;
    (n.status === 'active' ? active : other).push(n);
  }
  const byStrength = (a: MindNode, b: MindNode): number =>
    (b.score ?? -1) - (a.score ?? -1) || a.title.localeCompare(b.title);
  active.sort(byStrength);
  other.sort((a, b) => statusRank(a.status) - statusRank(b.status) || byStrength(a, b));
  return { active, other };
}

const SPARK_KIND_LABEL: Record<string, string> = {
  new_person: 'Someone new wrote',
  surprise: 'A surprising conversation',
  contradiction: 'Turned one of her opinions',
  reaction: 'An unexpected reaction',
};

/** A readable name for what started a spark. */
export function sparkKindLabel(kind: string): string {
  return SPARK_KIND_LABEL[kind] ?? kind.replaceAll('_', ' ');
}

const SPARK_OUTCOME_LABEL: Record<string, string> = {
  nothing: 'Nothing for now',
  curiosity: 'A new curiosity',
  habit: 'A habit',
  project: 'A project',
  opinion: 'An opinion change',
};

/** A readable name for what she did about a spark. */
export function sparkOutcomeLabel(outcome: string): string {
  return SPARK_OUTCOME_LABEL[outcome] ?? outcome.replaceAll('_', ' ');
}

/** A spark's details, read from its `data`, score and links. */
export interface SparkInfo {
  kind: string | null;
  outcome: string | null;
  strong: boolean;
  /** The nodes it led to (the other end of its `triggered_by` links). */
  ledTo: string[];
}

/** A spark's details; null for other types. */
export function sparkInfo(
  node: Pick<MindNode, 'id' | 'type' | 'data' | 'score'>,
  edges: readonly Pick<MindEdge, 'from' | 'to' | 'kind'>[],
): SparkInfo | null {
  if (node.type !== 'spark') return null;
  const kind = typeof node.data.kind === 'string' && node.data.kind !== '' ? node.data.kind : null;
  const outcome =
    typeof node.data.outcome === 'string' && node.data.outcome !== '' ? node.data.outcome : null;
  const ledTo: string[] = [];
  for (const e of edges) {
    if (e.kind !== 'triggered_by') continue;
    // What it led to links to the spark (from: the new node, to: the spark).
    const other = e.to === node.id ? e.from : e.from === node.id ? e.to : null;
    if (other !== null && other !== node.id && !ledTo.includes(other)) ledTo.push(other);
  }
  return { kind, outcome, strong: node.score !== null && node.score >= STRONG_SPARK, ledTo };
}

/** Event types root never undoes: an undo, a link and a thought. */
const NOT_UNDOABLE = new Set(['reverted', 'linked', 'thought']);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Whether the owner can undo this event. Root refuses an undo, a link or a thought, an event
 * without a node, and a change that kept no previous values; a creation is undone by archiving
 * the node.
 */
export function canUndoEvent(e: Pick<MindEvent, 'type' | 'nodeId' | 'data'>): boolean {
  if (e.nodeId === null || NOT_UNDOABLE.has(e.type)) return false;
  if (e.type === 'created') return true;
  return isRecord(e.data.prev) && Object.keys(e.data.prev).length > 0;
}

const UNDID = /\bundid event (\d+)\b/;

/**
 * The ids of the events an undo in this list already undid (from the reason of each `reverted`
 * event, "the owner undid event 42 (updated)"), mapped to the undo's own id.
 */
export function undoneEvents(
  events: readonly Pick<MindEvent, 'id' | 'type' | 'data'>[],
): Map<number, number> {
  const out = new Map<number, number>();
  for (const e of events) {
    if (e.type !== 'reverted' || typeof e.data.reason !== 'string') continue;
    const m = UNDID.exec(e.data.reason);
    const id = m?.[1] === undefined ? NaN : Number(m[1]);
    if (Number.isSafeInteger(id)) out.set(id, e.id);
  }
  return out;
}

/** The body of a `mind_revert` request as `POST /admin/mind/revert` takes it. */
export function revertBody(eventId: number): { eventId: number } {
  return { eventId };
}
