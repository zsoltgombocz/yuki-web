import { ApiError } from '../lib/api';
import { runPagePath, type People } from '../lib/runs';
import { useRun } from '../lib/run-queries';
import { DetailDrawer } from './kit/drawer';
import { TableMessage } from './kit/data-table';
import { RunStory } from './run-story';

/** A run in the detail drawer, with "Open full page" (its own URL is the list's `?run=` query). */
export function RunDrawer({
  runId,
  people,
  now,
  onClose,
}: {
  runId: string;
  people: People;
  now: number;
  onClose: () => void;
}) {
  const { detail, trace, hasTrace } = useRun(runId, false);
  return (
    <DetailDrawer label={`Run ${runId}`} fullPageHref={runPagePath(runId)} onClose={onClose}>
      {detail.isPending ? (
        <div className="flex flex-col gap-3" aria-label="Loading the run">
          <div className="y-skeleton h-5 w-40" />
          <div className="y-skeleton h-7 w-3/4" />
          <div className="y-skeleton h-4 w-2/3" />
          <div className="y-skeleton mt-4 h-24 w-full" />
        </div>
      ) : detail.isError ? (
        detail.error instanceof ApiError && detail.error.status === 404 ? (
          <TableMessage
            icon="empty"
            title="No run with this id"
            text="It may have been pruned by retention."
          />
        ) : (
          <TableMessage
            icon="error"
            title="Couldn’t load the run"
            text={detail.error.message}
            onRetry={() => void detail.refetch()}
          />
        )
      ) : (
        <RunStory
          data={{
            detail: detail.data,
            trace: trace.data,
            traceState: !hasTrace
              ? 'none'
              : trace.isPending
                ? 'loading'
                : trace.isError
                  ? 'error'
                  : 'ready',
          }}
          people={people}
          now={now}
          variant="drawer"
        />
      )}
    </DetailDrawer>
  );
}
