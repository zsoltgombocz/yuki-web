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
});
export type OpenPromise = z.infer<typeof openPromiseSchema>;

/** `GET /api/v1/promises`. */
export const openPromiseListSchema = z.object({ items: z.array(openPromiseSchema) });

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
