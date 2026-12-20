import { useState } from 'react';
import { ActivityList } from '../components/activity';
import { LoadMore } from '../components/infinite';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { TurnsTable } from '../components/turns';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { useStatus } from '../lib/persona-name';
import { activityEntrySchema, turnSummarySchema } from '../lib/schemas';

const KEYS = ['q', 'from', 'to'] as const;

/** Heartbeat runs and the heartbeat's outreach decisions (activity type `outreach_decision`). */
export function HeartbeatsPage() {
  const { filters } = useUrlFilters(KEYS);
  const status = useStatus();
  const base = toApiParams(filters, KEYS);
  const runs = usePagedList('/api/v1/turns', turnSummarySchema, { ...base, kind: 'heartbeat' });
  const decisions = usePagedList('/api/v1/activity-log', activityEntrySchema, {
    ...base,
    category: 'decision',
  });
  const [onlyOutreach, setOnlyOutreach] = useState(true);
  const shown = onlyOutreach
    ? decisions.items.filter((e) => e.type === 'outreach_decision')
    : decisions.items;

  return (
    <>
      <PageHeader
        title="Heartbeats and outreach"
        description="Every heartbeat decides whether to reach out to someone; the decisions and their reasons are below."
      />
      <div className="mb-4 empty:hidden">
        <HeartbeatBalanceNotice status={status.data} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title="Outreach decisions"
          actions={
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={onlyOutreach}
                onChange={(e) => {
                  setOnlyOutreach(e.target.checked);
                }}
              />
              Only outreach decisions
            </label>
          }
        >
          {decisions.isPending ? (
            <Spinner />
          ) : decisions.isError ? (
            <ErrorState error={decisions.error} onRetry={() => void decisions.refetch()} />
          ) : shown.length === 0 && !decisions.hasNextPage ? (
            <EmptyState>No decisions in this range.</EmptyState>
          ) : (
            <>
              <ActivityList items={shown} />
              <LoadMore
                hasMore={decisions.hasNextPage}
                loading={decisions.isFetchingNextPage}
                onLoad={() => void decisions.fetchNextPage()}
              />
            </>
          )}
        </Card>
        <Card title="Heartbeat runs">
          {runs.isPending ? (
            <Spinner />
          ) : runs.isError ? (
            <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
          ) : runs.items.length === 0 ? (
            <EmptyState>No heartbeat runs in this range.</EmptyState>
          ) : (
            <>
              <TurnsTable items={runs.items} />
              <LoadMore
                hasMore={runs.hasNextPage}
                loading={runs.isFetchingNextPage}
                onLoad={() => void runs.fetchNextPage()}
              />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
