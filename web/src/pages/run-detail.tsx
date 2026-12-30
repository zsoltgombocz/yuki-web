import { useParams } from 'react-router';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { RunSide, RunStory } from '../components/run-story';
import { ApiError } from '../lib/api';
import { useRun } from '../lib/run-queries';
import { useNow, usePeople } from '../lib/shell-data';

/**
 * One run on its own page, in the same order as the drawer (summary, moment, why, steps, checks),
 * with the details, related entities, the cost breakdown and the ids beside it.
 */
export function RunDetailPage() {
  const id = useParams().id ?? '';
  const { detail, trace, logs, activity, hasTrace } = useRun(id, true);
  const people = usePeople();
  const now = useNow();
  if (detail.isPending)
    return (
      <div className="y-page">
        <SkeletonRows rows={4} label="Loading the run" />
      </div>
    );
  if (detail.isError)
    return (
      <div className="y-page">
        {detail.error instanceof ApiError && detail.error.status === 404 ? (
          <EmptyCard title="No run with this id">It may have been pruned by retention.</EmptyCard>
        ) : (
          <LoadFailed what="The run" error={detail.error} onRetry={() => void detail.refetch()} />
        )}
      </div>
    );
  const data = {
    detail: detail.data,
    trace: trace.data,
    traceState: !hasTrace
      ? ('none' as const)
      : trace.isPending
        ? ('loading' as const)
        : trace.isError
          ? ('error' as const)
          : ('ready' as const),
    logs: logs.data?.items,
    activity: activity.data?.items,
  };
  return (
    <RunStory
      data={data}
      people={people}
      now={now}
      variant="page"
      side={<RunSide data={data} people={people} />}
    />
  );
}
