import { useEffect, useState } from 'react';
import { browserClock, type Clock } from './clock';
import { liveEventSchema, mergeLiveEvents, type LiveEvent } from './mind2';
import { readSse, type SseEvent } from './sse';

/*
 * The merged live timeline (`GET /api/v1/live/stream`, contract 2.35.0): mind changes, steps,
 * activity lines and messages as one SSE stream. Each event's id (`<mind>-<step>-<activity>-
 * <message>`) resumes the stream after a dropped connection, so nothing is missed or shown twice.
 */

/** The live timeline's connection state; `unsupported`: the core has no such stream (404). */
export type LiveStreamStatus = 'connecting' | 'live' | 'reconnecting' | 'stopped' | 'unsupported';

/** The SSE id pattern of the live stream. */
export const LIVE_ID = /^\d{1,15}-\d{1,15}-\d{1,15}-\d{1,15}$/;

/** Parses one SSE event of the live stream; null for anything else. */
export function parseLiveSse(ev: SseEvent): LiveEvent | null {
  if (ev.event !== 'live') return null;
  let json: unknown;
  try {
    json = JSON.parse(ev.data);
  } catch {
    return null;
  }
  const parsed = liveEventSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/**
 * Follows the live timeline through yuki-web's proxy, keeping the newest `limit` events. A 404
 * (an older core) stops it as `unsupported`, so the page can fall back to what it read before.
 */
export function useLiveStream(
  limit = 60,
  clock: Clock = browserClock,
): { events: LiveEvent[]; status: LiveStreamStatus } {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [status, setStatus] = useState<LiveStreamStatus>('connecting');
  useEffect(() => {
    const controller = new AbortController();
    let lastId: string | null = null;
    let attempt = 0;
    let cancelTimer: (() => void) | null = null;
    const connect = (): void => {
      void readSse('/api/v1/live/stream', {
        lastEventId: lastId,
        signal: controller.signal,
        onOpen: () => {
          attempt = 0;
          setStatus('live');
        },
        onEvent: (ev) => {
          const e = parseLiveSse(ev);
          if (e === null) return;
          if (ev.id !== null && LIVE_ID.test(ev.id)) lastId = ev.id;
          setEvents((prev) => mergeLiveEvents(prev, [e], limit));
        },
      }).then((end) => {
        if (end.kind === 'aborted' || controller.signal.aborted) return;
        if (end.kind === 'error' && end.status === 404) {
          setStatus('unsupported');
          return;
        }
        if (end.kind === 'error' && end.status === 401) {
          setStatus('stopped');
          return;
        }
        attempt++;
        setStatus('reconnecting');
        cancelTimer = clock.setTimer(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
      });
    };
    connect();
    return () => {
      controller.abort();
      cancelTimer?.();
    };
  }, [limit, clock]);
  return { events, status };
}
