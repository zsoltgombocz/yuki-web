import { ApiError, errorMessage, withQuery } from './api';

/*
 * One run as a download: yuki-core's `GET /api/v1/runs/{id}/export` (one gzip JSON document,
 * contract 2.28.0) with the run, its activity log lines, and on request its trace and the
 * conversation of its lane around it. Downloaded through the proxy like the Export page's file.
 * The run page has already loaded the run, so a 404 means the core is older than the route.
 */

/** The release that brought the run export. */
export const RUN_EXPORT_MIN_CORE = 'yuki-core 0.22.0 (contract 2.28.0)';

/** What the panel says on a core without the route. */
export const RUN_EXPORT_NEEDS_CORE = `needs ${RUN_EXPORT_MIN_CORE}`;

/** What goes into a run export besides the run itself. */
export type RunExportOptions = { trace: boolean; conversation: boolean };

/** The proxy URL of a run export. */
export function runExportHref(runId: string, opts: RunExportOptions): string {
  return withQuery(`/api/v1/runs/${encodeURIComponent(runId)}/export`, {
    trace: opts.trace ? 'true' : undefined,
    conversation: opts.conversation ? 'true' : undefined,
  });
}

/** The file name the download is saved as: `yuki-run-<id>-conversation-trace.json.gz`. */
export function runExportFileName(runId: string, opts: RunExportOptions): string {
  return `yuki-run-${runId}${opts.conversation ? '-conversation' : ''}${opts.trace ? '-trace' : ''}.json.gz`;
}

/** The message of a failed download: an older core (404) gets the release it needs. */
export function runExportErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return RUN_EXPORT_NEEDS_CORE;
  return errorMessage(e);
}
