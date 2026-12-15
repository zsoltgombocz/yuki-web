import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { Params } from './api';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Start of a local day (`YYYY-MM-DD`) as an ISO instant, or undefined when invalid. */
export function dayStartIso(day: string | null | undefined): string | undefined {
  if (day === null || day === undefined || !DAY.test(day)) return undefined;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Start of the day after a local day: the exclusive `until` for an inclusive end day. */
export function dayEndIso(day: string | null | undefined): string | undefined {
  if (day === null || day === undefined || !DAY.test(day)) return undefined;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d + 1);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * Turns URL filters into API query parameters: `from`/`to` local days become `since`/`until`
 * instants (until exclusive), other keys pass through unchanged.
 */
export function toApiParams(filters: Record<string, string>, keys: readonly string[]): Params {
  const out: Params = {};
  for (const k of keys) {
    const v = filters[k];
    if (v === undefined || v === '') continue;
    if (k === 'from') out.since = dayStartIso(v);
    else if (k === 'to') out.until = dayEndIso(v);
    else out[k] = v;
  }
  return out;
}

/**
 * Filters that live in the URL query. Setting them replaces the history entry's query and keeps
 * other keys.
 */
export function useUrlFilters<K extends string>(
  keys: readonly K[],
): {
  filters: Record<K, string>;
  setFilters: (patch: Partial<Record<K, string>>) => void;
} {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => {
    const out = {} as Record<K, string>;
    for (const k of keys) out[k] = params.get(k) ?? '';
    return out;
  }, [params, keys]);
  const setFilters = useCallback(
    (patch: Partial<Record<K, string>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch) as [K, string | undefined][]) {
            if (v === undefined || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { filters, setFilters };
}
