import { ApiError } from './api';

/*
 * The people, memory, search and count routes came with contract 2.13.0. yuki-web still supports
 * older cores (it supported `yukiContract` ^2.10.0 when they came): on those the routes answer 404, and the pages say which
 * release they need instead of failing.
 */

/** The release that brought people, memories, search and counts. */
export const PEOPLE_MEMORY_MIN_CORE = 'yuki-core 0.11.0 (contract 2.13.0)';

/** The message shown where a feature needs that release. */
export const NEEDS_NEWER_CORE = `needs ${PEOPLE_MEMORY_MIN_CORE}`;

/**
 * Whether an error means the core does not have the route: an older core answers 404, and a core
 * may answer 503 when the feature is unavailable. Only for list routes: a 404 for one item means
 * the item is gone.
 */
export function isRouteUnsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 503);
}

/** TanStack Query's `retry` for those routes: never retry a missing route. */
export function retryUnlessUnsupported(count: number, e: unknown): boolean {
  return !isRouteUnsupported(e) && count < 2;
}
