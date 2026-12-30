import { Link } from 'react-router';
import { ApiError } from '../lib/api';
import { runHeadline, runPagePath, type People } from '../lib/runs';
import { useRun } from '../lib/run-queries';
import { IconLogs } from './icons';
import { DetailDrawer } from './kit/drawer';
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';
import { RunStory } from './run-story';

/**
 * A run in a full-height drawer over the list (its own URL is the list's `?run=` query): the
 * story, and in the sticky foot "Open the whole run" (its full page) and its log lines.
 */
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
    <DetailDrawer
      overlay
      label={`Run ${runId}`}
      crumb={detail.data !== undefined ? runHeadline(detail.data.run, people) : undefined}
      onClose={onClose}
    >
      {detail.isPending ? (
        <div className="y-db">
          <SkeletonRows rows={4} label="Loading the run" />
        </div>
      ) : detail.isError ? (
        <div className="y-db">
          {detail.error instanceof ApiError && detail.error.status === 404 ? (
            <EmptyCard title="No run with this id">It may have been pruned by retention.</EmptyCard>
          ) : (
            <LoadFailed what="The run" error={detail.error} onRetry={() => void detail.refetch()} />
          )}
        </div>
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
      <footer className="y-df mt-auto" data-sticky="true">
        <Link to={runPagePath(runId)} className="y-btn" data-variant="primary">
          Open the whole run
        </Link>
        <Link to={`/logs?run_id=${encodeURIComponent(runId)}`} className="y-btn">
          <IconLogs className="size-3.5" />
          Logs
        </Link>
      </footer>
    </DetailDrawer>
  );
}
