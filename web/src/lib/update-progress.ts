import type { AdminRequest } from './persona';

/*
 * The progress of an update request, as a pure state machine. During an update root restarts
 * yuki-core and yuki-web, so the browser loses the connection for a while: a lost connection
 * is not an error but "the web is restarting", and the page polls `/healthz` with backoff until
 * the web answers again, then the request again.
 */

/** Where the progress view is. */
export type UpdatePhase =
  /** Polling the request (waiting for root, or the update is running). */
  | 'tracking'
  /** The connection is gone; polling `/healthz` with backoff. */
  | 'restarting'
  /** The request has its final result. */
  | 'done'
  /** The session ended (the user logs in again; the result is in Requests). */
  | 'signed_out'
  /** The request cannot be read (e.g. unknown id). */
  | 'error';

/** The progress state. */
export interface UpdateProgress {
  phase: UpdatePhase;
  /** The last view of the request, or null before the first read. */
  request: AdminRequest | null;
  /** Failed health checks in a row while restarting. */
  attempt: number;
  /** When the connection was lost (ms), or null. */
  lostAt: number | null;
  /** The yuki-web version seen first, and the one seen last (they differ after a web update). */
  webBefore: string | null;
  webNow: string | null;
  /** The error message in phase `error`. */
  error: string | null;
  /** Counts events, so every event yields a new state (and schedules the next poll). */
  events: number;
}

/** What happened. */
export type UpdateEvent =
  | { type: 'request'; request: AdminRequest }
  /** A network error or a 5xx while reading the request. */
  | { type: 'lost'; at: number }
  | { type: 'health'; ok: true; version: string }
  | { type: 'health'; ok: false }
  | { type: 'unauthorized' }
  | { type: 'failed'; message: string };

/** The start state of a tracked request. */
export function initialProgress(): UpdateProgress {
  return {
    phase: 'tracking',
    request: null,
    attempt: 0,
    lostAt: null,
    webBefore: null,
    webNow: null,
    error: null,
    events: 0,
  };
}

/** Whether a request has its final result. */
export function isFinal(r: AdminRequest): boolean {
  return r.status !== 'pending' && r.status !== 'running';
}

/** The state after `e`. */
export function updateReducer(s: UpdateProgress, e: UpdateEvent): UpdateProgress {
  const next = { ...s, events: s.events + 1 };
  if (s.phase === 'done' || s.phase === 'signed_out' || s.phase === 'error') {
    // A final state only takes a later health answer (to notice the new web version).
    if (e.type === 'health' && e.ok) return { ...next, webNow: e.version };
    return s;
  }
  switch (e.type) {
    case 'request':
      return {
        ...next,
        request: e.request,
        phase: isFinal(e.request) ? 'done' : 'tracking',
        attempt: 0,
        lostAt: null,
      };
    case 'lost':
      return {
        ...next,
        phase: 'restarting',
        attempt: s.phase === 'restarting' ? s.attempt + 1 : 0,
        lostAt: s.lostAt ?? e.at,
      };
    case 'health':
      if (!e.ok) return s.phase === 'restarting' ? { ...next, attempt: s.attempt + 1 } : next;
      return {
        ...next,
        phase: 'tracking',
        attempt: 0,
        lostAt: null,
        webBefore: s.webBefore ?? e.version,
        webNow: e.version,
      };
    case 'unauthorized':
      return { ...next, phase: 'signed_out' };
    case 'failed':
      return { ...next, phase: 'error', error: e.message };
  }
}

/** How often the request is read while tracking. */
export const TRACK_POLL_MS = 2_000;
/** First and longest wait between health checks while restarting. */
export const HEALTH_FIRST_MS = 1_000;
export const HEALTH_MAX_MS = 15_000;
/** After this long without a connection the view says it takes longer than expected. */
export const RESTART_SLOW_MS = 10 * 60_000;

/** What to do next and after how long, or null when nothing is left to do. */
export function nextStep(
  s: UpdateProgress,
): { action: 'request' | 'health'; delayMs: number } | null {
  if (s.phase === 'tracking')
    return { action: 'request', delayMs: s.request === null ? 0 : TRACK_POLL_MS };
  if (s.phase === 'restarting')
    return {
      action: 'health',
      delayMs: Math.min(HEALTH_MAX_MS, HEALTH_FIRST_MS * 2 ** Math.min(s.attempt, 10)),
    };
  return null;
}

/** Whether the web answered with another version than before (reload to load it). */
export function webWasUpdated(s: UpdateProgress): boolean {
  return s.webBefore !== null && s.webNow !== null && s.webBefore !== s.webNow;
}
