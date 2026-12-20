import { z } from 'zod';
import { ApiError } from './api';
import { formatRelative } from './backup';
import { formatDateTime } from './format';
import type { Status } from './schemas';

/*
 * The Promises page and the heartbeat balance warning: yuki-core's `GET /api/v1/promises` and the
 * `heartbeat` part of `GET /api/v1/status` (contract 2.11.0). Both are absent on an older core,
 * so everything here degrades to "not available" instead of failing.
 */

/** `GET /api/v1/promises`, one item. Unknown fields are ignored (the contract only adds them). */
export const openPromiseSchema = z.object({
  id: z.string(),
  content: z.string(),
  /** Who it was made to; null for a promise to nobody in particular. */
  person: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  /** `waiting_on_other`: it waits on someone else, so no heartbeat works on it. */
  status: z.string(),
  /** Not before this time. */
  dueAt: z.string().nullable(),
  /** When it last moved. */
  progressAt: z.string(),
  /** When a heartbeat last worked on it. */
  heartbeatAt: z.string().nullable(),
  /** No progress for the core's configured number of days. */
  stale: z.boolean(),
  /** The run that made it, when recorded (contract 2.13.0; absent on an older core). */
  runId: z.string().nullable().optional(),
});
export type OpenPromise = z.infer<typeof openPromiseSchema>;

/** A promise closed (done) or dropped in the last 7 days (contract 2.13.0). */
export const closedPromiseSchema = z.object({
  id: z.string(),
  content: z.string(),
  person: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** `done` or `dropped` (a newer core may add more; shown as text). */
  status: z.string(),
  closedAt: z.string(),
  /** The run that made the promise, when recorded. */
  runId: z.string().nullable(),
});
export type ClosedPromise = z.infer<typeof closedPromiseSchema>;

/** `GET /api/v1/promises`. `recentlyClosed` is absent on a core older than contract 2.13.0. */
export const openPromiseListSchema = z.object({
  items: z.array(openPromiseSchema),
  recentlyClosed: z.array(closedPromiseSchema).optional(),
});

/** Query keys of the Promises page. */
export const promiseKeys = { list: ['promises', 'list'] as const };

/** What the owner can do with an open promise. */
export type PromiseAction = 'close' | 'drop';

/** The yuki-web endpoint that files a request for {@link PromiseAction}. */
export function promiseActionPath(action: PromiseAction): string {
  return action === 'close' ? '/admin/promises/close' : '/admin/promises/drop';
}

/**
 * Whether an error means the core does not list promises: a core older than contract 2.11.0 does
 * not know the route (404), and a core may answer 503 when the feature is unavailable.
 */
export function isPromisesUnsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 503);
}

/** Open promises, oldest first (the core already sorts them; this keeps the page right anyway). */
export function oldestFirst(items: readonly OpenPromise[]): OpenPromise[] {
  return [...items].sort((a, b) => {
    const d = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return Number.isFinite(d) && d !== 0 ? d : a.id.localeCompare(b.id);
  });
}

/** Who the promise was made to. */
export function promisePersonLabel(p: Pick<OpenPromise, 'person'>): string {
  const name = p.person?.name.trim();
  return name === undefined || name === '' ? 'nobody in particular' : name;
}

/** One badge of a promise row. */
export interface PromiseBadge {
  label: string;
  tone: 'neutral' | 'info' | 'warn';
  title: string;
}

/** The badges of a promise: waiting on someone, due, stale. */
export function promiseBadges(
  p: Pick<OpenPromise, 'status' | 'dueAt' | 'stale' | 'progressAt'>,
  now: number,
): PromiseBadge[] {
  const out: PromiseBadge[] = [];
  if (p.status === 'waiting_on_other')
    out.push({
      label: 'waiting on someone',
      tone: 'info',
      title: 'It waits on the person or someone else, so heartbeats do not work on it.',
    });
  if (p.dueAt !== null)
    out.push({
      label: `due ${formatRelative(p.dueAt, now)}`,
      tone: Date.parse(p.dueAt) <= now ? 'warn' : 'neutral',
      title: `Not before ${formatDateTime(p.dueAt)}`,
    });
  if (p.stale) {
    const days = Math.floor((now - Date.parse(p.progressAt)) / 86_400_000);
    out.push({
      label: Number.isFinite(days) && days >= 1 ? `stale (no progress for ${days} d)` : 'stale',
      tone: 'warn',
      title: 'No progress for days: worth closing or dropping.',
    });
  }
  return out;
}

/** Heartbeat kinds as the page names them. */
const HEARTBEAT_KIND_LABEL: Record<string, string> = {
  promise: 'Working on promises',
  roam: 'Roaming the web',
  inner: 'Inner life',
  rest: 'Resting',
};

/** A readable name for a heartbeat kind. */
export function heartbeatKindLabel(kind: string): string {
  return HEARTBEAT_KIND_LABEL[kind] ?? kind;
}

/** The warning about one kind taking most of the heartbeats, or null. */
export interface HeartbeatWarning {
  kind: string;
  percent: number;
  total: number;
  text: string;
}

/**
 * The heartbeat balance warning from a status: set when the core reports a dominant kind over
 * the last 24 hours; null when balanced, when there were too few heartbeats, and on a core that
 * does not report the balance at all.
 */
export function heartbeatWarningOf(
  status: Pick<Status, 'heartbeat'> | undefined,
): HeartbeatWarning | null {
  const hb = status?.heartbeat;
  if (hb === undefined || hb.dominant === null) return null;
  const { kind, percent } = hb.dominant;
  const beats = hb.total === 1 ? 'heartbeat' : `${hb.total} heartbeats`;
  return {
    kind,
    percent,
    total: hb.total,
    text: `${heartbeatKindLabel(kind)} took ${percent}% of the last ${beats} in 24 h.`,
  };
}

/** The groups of the Promises page, in the order it shows them. */
export type PromiseGroup = 'stale' | 'now' | 'waiting';

/**
 * Where a promise goes on the page: stale ones need a decision first; one that waits on someone or
 * is not due yet waits; everything else she can act on now.
 */
export function promiseGroup(
  p: Pick<OpenPromise, 'status' | 'dueAt' | 'stale'>,
  now: number,
): PromiseGroup {
  if (p.stale) return 'stale';
  if (p.status === 'waiting_on_other') return 'waiting';
  if (p.dueAt !== null && Date.parse(p.dueAt) > now) return 'waiting';
  return 'now';
}

/** Open promises by group, each oldest first. */
export function groupPromises(
  items: readonly OpenPromise[],
  now: number,
): Record<PromiseGroup, OpenPromise[]> {
  const out: Record<PromiseGroup, OpenPromise[]> = { stale: [], now: [], waiting: [] };
  for (const p of oldestFirst(items)) out[promiseGroup(p, now)].push(p);
  return out;
}

/** Whole days since an instant (0 for less than a day or an unreadable time). */
function daysSince(iso: string, now: number): number {
  const d = Math.floor((now - Date.parse(iso)) / 86_400_000);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

/** The one badge on a promise card: `stale · 8 d`, `waiting`, `not yet` or `ready`. */
export function promiseHeadBadge(
  p: Pick<OpenPromise, 'status' | 'dueAt' | 'stale' | 'progressAt'>,
  now: number,
): { label: string; tone: 'warn' | 'quiet' | 'ok'; title: string } {
  if (p.stale) {
    const days = daysSince(p.progressAt, now);
    return {
      label: days >= 1 ? `stale · ${days} d` : 'stale',
      tone: 'warn',
      title: 'No progress for days: keep it, close it or drop it.',
    };
  }
  if (p.status === 'waiting_on_other')
    return {
      label: 'waiting',
      tone: 'quiet',
      title: 'It waits on the person or someone else, so heartbeats do not work on it.',
    };
  if (p.dueAt !== null && Date.parse(p.dueAt) > now)
    return { label: 'not yet', tone: 'quiet', title: `Not before ${formatDateTime(p.dueAt)}` };
  return { label: 'ready', tone: 'ok', title: 'She can work on it at the next good moment.' };
}

/** The due line: `no date`, `in 22 h`, `today`, or `8 days late` (warn). */
export function promiseDue(
  p: Pick<OpenPromise, 'dueAt'>,
  now: number,
): { text: string; late: boolean } {
  if (p.dueAt === null) return { text: 'no date', late: false };
  const t = Date.parse(p.dueAt);
  if (!Number.isFinite(t)) return { text: p.dueAt, late: false };
  if (t > now) return { text: `due ${formatRelative(p.dueAt, now)}`, late: false };
  const days = daysSince(p.dueAt, now);
  return {
    text: days >= 1 ? `${days} ${days === 1 ? 'day' : 'days'} late` : 'due now',
    late: days >= 1,
  };
}

/** When a promise last moved: `last moved just now`, `… 3 h ago`, `… 2 d ago`. */
export function lastMovedText(progressAt: string, now: number): string {
  const t = Date.parse(progressAt);
  if (!Number.isFinite(t)) return `last moved ${progressAt}`;
  const diff = Math.max(0, now - t);
  if (diff < 60_000) return 'last moved just now';
  if (diff < 3_600_000) return `last moved ${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `last moved ${Math.round(diff / 3_600_000)} h ago`;
  return `last moved ${Math.floor(diff / 86_400_000)} d ago`;
}

/** How a closed promise ended, as its badge says it. Unknown statuses are shown as they are. */
export function closedBadge(status: string): { label: string; tone: 'ok' | 'quiet' } {
  if (status === 'done') return { label: 'kept', tone: 'ok' };
  if (status === 'dropped') return { label: 'dropped', tone: 'quiet' };
  return { label: status, tone: 'quiet' };
}

/** Recently closed promises, newest first; null when the core does not send them (older core). */
export function recentlyClosedOf(
  list: { recentlyClosed?: readonly ClosedPromise[] | undefined } | undefined,
): ClosedPromise[] | null {
  if (list?.recentlyClosed === undefined) return null;
  return [...list.recentlyClosed].sort((a, b) => {
    const d = Date.parse(b.closedAt) - Date.parse(a.closedAt);
    return Number.isFinite(d) && d !== 0 ? d : a.id.localeCompare(b.id);
  });
}

/** How many of the closed promises were kept (done) in the last 7 days. */
export function keptThisWeek(closed: readonly ClosedPromise[], now: number): number {
  return closed.filter((c) => c.status === 'done' && now - Date.parse(c.closedAt) <= 7 * 86_400_000)
    .length;
}
