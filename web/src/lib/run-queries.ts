import { useQuery } from '@tanstack/react-query';
import { getJson } from './api';
import {
  activityEntrySchema,
  logEventSchema,
  pageSchema,
  runDetailSchema,
  traceSchema,
} from './schemas';

/** Query keys of one run (shared by the drawer and the full page). */
export const runKeys = {
  detail: (id: string) => ['run', id] as const,
  trace: (id: string) => ['trace', id] as const,
  logs: (id: string) => ['run-logs', id] as const,
  activity: (id: string) => ['run-activity', id] as const,
};

/**
 * A run's detail and trace, plus (with `extras`) its log and activity lines. The trace is read
 * only when the run has one.
 */
export function useRun(id: string, extras: boolean) {
  const path = `/api/v1/runs/${encodeURIComponent(id)}`;
  const detail = useQuery({
    queryKey: runKeys.detail(id),
    queryFn: ({ signal }) => getJson(path, runDetailSchema, {}, signal),
  });
  const hasTrace = detail.data?.run.hasTrace === true;
  const trace = useQuery({
    queryKey: runKeys.trace(id),
    queryFn: ({ signal }) => getJson(`${path}/trace`, traceSchema, {}, signal),
    enabled: hasTrace,
    retry: false,
  });
  const logs = useQuery({
    queryKey: runKeys.logs(id),
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/logs',
        pageSchema(logEventSchema),
        { run_id: id, limit: 200, level: 'trace' },
        signal,
      ),
    enabled: extras && detail.isSuccess,
  });
  const activity = useQuery({
    queryKey: runKeys.activity(id),
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/activity-log',
        pageSchema(activityEntrySchema),
        { run_id: id, limit: 200 },
        signal,
      ),
    enabled: extras && detail.isSuccess,
  });
  return { detail, trace, logs, activity, hasTrace };
}
