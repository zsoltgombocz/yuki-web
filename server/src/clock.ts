/**
 * Time source. Every module takes a {@link Clock} so tests control time and never sleep.
 */
export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
  /**
   * Runs `fn` once after `ms` milliseconds.
   * @returns a function that cancels the timer.
   */
  setTimer(fn: () => void, ms: number): () => void;
}

/** The real clock, backed by `Date.now` and `setTimeout`. The only place that touches real time. */
export function createSystemClock(): Clock {
  return {
    now: () => Date.now(),
    setTimer: (fn, ms) => {
      const t = setTimeout(fn, ms);
      t.unref();
      return () => {
        clearTimeout(t);
      };
    },
  };
}

/** A clock for tests: time only moves when {@link ManualClock.advance} is called. */
export interface ManualClock extends Clock {
  /** Moves time forward and runs every timer that falls due. */
  advance(ms: number): void;
  /** Sets the absolute time without running timers. */
  set(ms: number): void;
}

/** Creates a {@link ManualClock} starting at `start` (ms since epoch). */
export function createManualClock(start = 0): ManualClock {
  let now = start;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimer: (fn, ms) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return () => {
        timers.delete(id);
      };
    },
    set: (ms) => {
      now = ms;
    },
    advance: (ms) => {
      const target = now + ms;
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | undefined;
        for (const entry of timers) {
          if (entry[1].at <= target && (next === undefined || entry[1].at < next[1].at)) {
            next = entry;
          }
        }
        if (next === undefined) break;
        timers.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].fn();
      }
      now = target;
    },
  };
}
