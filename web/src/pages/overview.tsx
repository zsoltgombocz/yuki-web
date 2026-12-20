import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ActivityList } from '../components/activity';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { StatusView } from '../components/status-view';
import { Card, ErrorState, PageHeader, Spinner } from '../components/ui';
import { getJson } from '../lib/api';
import { activityEntrySchema, pageSchema } from '../lib/schemas';
import { useStatus } from '../lib/persona-name';

/** Live status and the latest activity. */
export function OverviewPage() {
  const status = useStatus();
  const recent = useQuery({
    queryKey: ['recent-activity'],
    queryFn: ({ signal }) =>
      getJson('/api/v1/activity-log', pageSchema(activityEntrySchema), { limit: 10 }, signal),
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHeader title="Overview" />
      <div className="flex flex-col gap-4">
        {status.isPending ? (
          <Spinner />
        ) : status.isError ? (
          <ErrorState error={status.error} onRetry={() => void status.refetch()} />
        ) : (
          <>
            <HeartbeatBalanceNotice status={status.data} />
            <StatusView status={status.data} />
          </>
        )}
        <Card
          title="Latest activity"
          actions={
            <Link
              to="/activity"
              className="text-xs text-accent-700 hover:underline dark:text-accent-300"
            >
              All activity
            </Link>
          }
        >
          {recent.isPending ? (
            <Spinner />
          ) : recent.isError ? (
            <ErrorState error={recent.error} />
          ) : (
            <ActivityList items={recent.data.items} />
          )}
        </Card>
      </div>
    </>
  );
}
