import { useEffect, useRef, useState } from 'react';
import { browserClock, type Clock } from './clock';
import { mindEventSchema, type MindEvent } from './mind';
import { readSse, type SseEvent } from './sse';

/** The live mind stream's connection state. */
export type MindStreamStatus = 'off' | 'connecting' | 'live' | 'reconnecting' | 'stopped';

/** Parses one SSE event of `/api/v1/mind/stream`; null for anything else. */
export function parseMindSse(ev: SseEvent): MindEvent | null {
  if (ev.event !== 'mind') return null;
  let json: unknown;
  try {
    json = JSON.parse(ev.data);
  } catch {
    return null;
  }
  const parsed = mindEventSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/**
 * Follows `/api/v1/mind/stream` through yuki-web's proxy, starting after `afterId` (the graph's
 * `lastEventId`) and resuming with `Last-Event-ID` after a dropped connection, so no event is
 * missed or applied twice. `afterId` null keeps the stream closed (no graph yet, or a replay).
 * Reconnects with backoff; a 404 (a core without the mind API) or 401 stops it.
 */
export function useMindStream(
  afterId: number | null,
  onEvent: (e: MindEvent) => void,
  clock: Clock = browserClock,
): { status: MindStreamStatus; error: string | null } {
  const [status, setStatus] = useState<MindStreamStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (afterId === null) return;
    const controller = new AbortController();
    let lastId = String(afterId);
    let attempt = 0;
    let cancelTimer: (() => void) | null = null;

    const connect = (): void => {
      void readSse('/api/v1/mind/stream', {
        lastEventId: lastId,
        signal: controller.signal,
        onOpen: () => {
          attempt = 0;
          setError(null);
          setStatus('live');
        },
        onEvent: (ev) => {
          const e = parseMindSse(ev);
          if (e === null) return;
          lastId = String(e.id);
          handler.current(e);
        },
      }).then((end) => {
        if (end.kind === 'aborted' || controller.signal.aborted) return;
        if (end.kind === 'error' && (end.status === 401 || end.status === 404)) {
          setError(end.status === 401 ? 'Session ended.' : 'This core has no live mind stream.');
          setStatus('stopped');
          return;
        }
        if (end.kind === 'error') setError(end.message);
        attempt++;
        setStatus('reconnecting');
        cancelTimer = clock.setTimer(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
      });
    };
    connect();
    return () => {
      controller.abort();
      cancelTimer?.();
      setStatus('connecting');
    };
  }, [afterId, clock]);

  return { status: afterId === null ? 'off' : status, error };
}
