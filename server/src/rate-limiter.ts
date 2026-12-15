import type { Clock } from './clock.js';

/** A sliding-window limiter keyed by client address. */
export interface RateLimiter {
  /**
   * Counts one attempt for `key`.
   * @returns `allowed: false` with the seconds to wait when the window is full.
   */
  hit(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number };
}

/** Creates a {@link RateLimiter} allowing `limit` attempts per `windowMs` per key. */
export function createRateLimiter(deps: {
  clock: Clock;
  limit: number;
  windowMs: number;
  /** Most keys kept in memory; the oldest are dropped beyond it. */
  maxKeys?: number;
}): RateLimiter {
  const { clock, limit, windowMs } = deps;
  const maxKeys = deps.maxKeys ?? 10_000;
  const hits = new Map<string, number[]>();
  return {
    hit(key) {
      const now = clock.now();
      const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        const oldest = recent[0] ?? now;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
        };
      }
      recent.push(now);
      hits.delete(key);
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        const first = hits.keys().next();
        if (first.done !== true) hits.delete(first.value);
      }
      return { allowed: true };
    },
  };
}
