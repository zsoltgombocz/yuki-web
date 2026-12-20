import { useParams } from 'react-router';
import { TableMessage } from '../components/kit/data-table';
import { RunSide, RunStory } from '../components/run-story';
import { ApiError } from '../lib/api';
import { useRun } from '../lib/run-queries';
import { useNow, usePeople } from '../lib/shell-data';

/**
 * One run on its own page, in the same order as the drawer (summary, moment, why, steps, checks,
 * details), with related entities, the cost breakdown and the ids beside it.
 */
export function RunDetailPage() {
  const id = useParams().id ?? '';
  const { detail, trace, logs, activity, hasTrace } = useRun(id, true);
  const people = usePeople();
  const now = useNow();
  if (detail.isPending)
    return (
      <div className="y-card flex flex-col gap-3 p-6" aria-label="Loading the run">
        <div className="y-skeleton h-5 w-40" />
        <div className="y-skeleton h-8 w-2/3" />
        <div className="y-skeleton h-4 w-1/2" />
        <div className="y-skeleton mt-4 h-32 w-full" />
      </div>
    );
  if (detail.isError)
    return (
      <div className="y-card">
        {detail.error instanceof ApiError && detail.error.status === 404 ? (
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
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem] 2xl:grid-cols-[minmax(0,1fr)_20rem]">
      <article className="y-card min-w-0 px-6 py-5" aria-label="Run">
        <RunStory data={data} people={people} now={now} variant="page" />
      </article>
      <aside className="lg:sticky lg:top-[4.5rem]">
        <RunSide data={data} people={people} />
      </aside>
    </div>
  );
}
