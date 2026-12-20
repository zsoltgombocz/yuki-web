import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { getJson, type Params } from './api';
import { retryUnlessUnsupported } from './core-support';
import { formatInt, formatUsd } from './format';
import { statusTone } from './runs';

/*
 * Totals for the list headers and filter chips: yuki-core's `GET /turns/stats` and
 * `GET /activity-log/stats` (contract 2.13.0) take the same filters as their lists. An older core
 * answers 404; the pages then keep counting what they loaded.
 */

/** `GET /api/v1/turns/stats`. */
export const turnStatsSchema = z.object({
  total: z.number(),
  byKind: z.record(z.string(), z.number()),
  byOutcome: z.record(z.string(), z.number()),
  costUsd: z.number(),
});
export type TurnStatsResult = z.infer<typeof turnStatsSchema>;

/** `GET /api/v1/activity-log/stats`. */
export const activityStatsSchema = z.object({
  total: z.number(),
  byCategory: z.record(z.string(), z.number()),
});
export type ActivityStats = z.infer<typeof activityStatsSchema>;

/** The Runs header: `412 runs · $3.10` (with failures when there are any). */
export function runsTotalLine(s: TurnStatsResult): string {
  const failed = Object.entries(s.byOutcome)
    .filter(([o]) => statusTone(o) === 'bad')
    .reduce((n, [, c]) => n + c, 0);
  const runs = `${formatInt(s.total)} ${s.total === 1 ? 'run' : 'runs'}`;
  return `${runs}${failed > 0 ? ` · ${formatInt(failed)} failed` : ''} · ${formatUsd(s.costUsd)}`;
}

/** The totals of the runs matching the filters. */
export function useTurnStats(params: Params) {
  return useQuery({
    queryKey: ['turns', 'stats', params],
    queryFn: ({ signal }) => getJson('/api/v1/turns/stats', turnStatsSchema, params, signal),
    retry: retryUnlessUnsupported,
    staleTime: 30_000,
  });
}

/** The totals of the activity lines matching the filters (the category itself left out). */
export function useActivityStats(params: Params) {
  return useQuery({
    queryKey: ['activity-log', 'stats', params],
    queryFn: ({ signal }) =>
      getJson('/api/v1/activity-log/stats', activityStatsSchema, params, signal),
    retry: retryUnlessUnsupported,
    staleTime: 30_000,
  });
}
