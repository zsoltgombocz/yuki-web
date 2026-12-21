import { useQuery } from '@tanstack/react-query';
import { getJson } from './api';
import { isRouteUnsupported } from './core-support';
import {
  configHistorySchema,
  configVersionTextSchema,
  configViewSchema,
  settingsKeys,
} from './settings';

/**
 * The live config file. A core without the route answers 404 (older release) or 503 (no config
 * file given): never retried. While the daemon restarts the proxy answers 502: retried a few
 * times, a little slower each time.
 */
export function useConfigView() {
  return useQuery({
    queryKey: settingsKeys.view,
    queryFn: ({ signal }) => getJson('/api/v1/config', configViewSchema, {}, signal),
    staleTime: 0,
    retry: (count, e) => !isRouteUnsupported(e) && count < 5,
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 10_000),
  });
}

/** The saved config versions, newest first. */
export function useConfigHistory() {
  return useQuery({
    queryKey: settingsKeys.history,
    queryFn: ({ signal }) => getJson('/admin/config/history', configHistorySchema, {}, signal),
  });
}

/** The text of one saved config version. */
export function useConfigVersion(id: string | null) {
  return useQuery({
    queryKey: settingsKeys.version(id ?? ''),
    enabled: id !== null,
    queryFn: ({ signal }) =>
      getJson(
        `/admin/config/history/${encodeURIComponent(id ?? '')}`,
        configVersionTextSchema,
        {},
        signal,
      ),
    staleTime: Infinity,
  });
}
