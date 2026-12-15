import { useEffect, useRef, useState } from 'react';
import { withQuery, type Params } from './api';
import { browserClock, type Clock } from './clock';
import { logEventSchema, type LogEvent } from './schemas';
import { readSse } from './sse';

/** The live tail's connection state. */
export type TailStatus = 'connecting' | 'live' | 'paused' | 'reconnecting' | 'stopped';

/** Most lines kept in memory. */
export const TAIL_MAX_LINES = 1000;

/**
 * The live log tail over `/api/v1/logs/stream`. Pausing closes the stream; resuming reconnects
 * with `Last-Event-ID`, so the lines written meanwhile are replayed. Reconnects with backoff.
 * Changing the filters starts over with an empty list.
 */
export function useLogTail(params: Params, running: boolean, clock: Clock = browserClock) {
  const key = JSON.stringify(params);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [connection, setConnection] = useState<Exclude<TailStatus, 'paused'>>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [eventsKey, setEventsKey] = useState(key);
  const lastId = useRef<{ key: string; id: string | null }>({ key, id: null });

  // New filters: forget the old lines (adjusting state while rendering, not in an effect).
  if (eventsKey !== key) {
    setEventsKey(key);
    setEvents([]);
  }

  useEffect(() => {
    if (!running) return;
    if (lastId.current.key !== key) lastId.current = { key, id: null };
    const controller = new AbortController();
    let cancelTimer: (() => void) | null = null;
    let attempt = 0;
    const url = withQuery('/api/v1/logs/stream', JSON.parse(key) as Params);

    const connect = (): void => {
      void readSse(url, {
        lastEventId: lastId.current.id,
        signal: controller.signal,
        onOpen: () => {
          attempt = 0;
          setError(null);
          setConnection('live');
        },
        onEvent: (ev) => {
          if (ev.event !== 'log') return;
          let json: unknown;
          try {
            json = JSON.parse(ev.data);
          } catch {
            return;
          }
          const parsed = logEventSchema.safeParse(json);
          if (!parsed.success) return;
          if (ev.id !== null) lastId.current = { key, id: ev.id };
          setEvents((prev) => [parsed.data, ...prev].slice(0, TAIL_MAX_LINES));
        },
      }).then((end) => {
        if (end.kind === 'aborted' || controller.signal.aborted) return;
        if (
          end.kind === 'error' &&
          (end.status === 401 || end.status === 400 || end.status === 404)
        ) {
          setError(
            end.status === 401 ? 'Session ended.' : `The stream was refused (${end.status}).`,
          );
          setConnection('stopped');
          return;
        }
        if (end.kind === 'error') setError(end.message);
        attempt++;
        setConnection('reconnecting');
        cancelTimer = clock.setTimer(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)));
      });
    };
    connect();
    return () => {
      controller.abort();
      cancelTimer?.();
      setConnection('connecting');
    };
  }, [key, running, clock]);

  const status: TailStatus = running ? connection : 'paused';
  return {
    events,
    status,
    error,
    clear: () => {
      setEvents([]);
    },
  };
}
