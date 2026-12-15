import { useQuery } from '@tanstack/react-query';
import { JobsTable, RemindersTable } from '../components/jobs-view';
import { LoadMore } from '../components/infinite';
import { Card, EmptyState, ErrorState, Field, PageHeader, Spinner } from '../components/ui';
import { getJson } from '../lib/api';
import { useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { jobSchema, pageSchema, REMINDER_STATUSES, reminderSchema } from '../lib/schemas';

const KEYS = ['status'] as const;

/** Background jobs and reminders. */
export function JobsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: ({ signal }) => getJson('/api/v1/jobs', pageSchema(jobSchema), { limit: 200 }, signal),
  });
  const status = filters.status === '' ? 'pending' : filters.status;
  const reminders = usePagedList('/api/v1/reminders', reminderSchema, {
    status: status === 'all' ? undefined : status,
  });
  return (
    <>
      <PageHeader title="Jobs and reminders" />
      <div className="flex flex-col gap-4">
        <Card title="Background jobs">
          {jobs.isPending ? (
            <Spinner />
          ) : jobs.isError ? (
            <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
          ) : jobs.data.items.length === 0 ? (
            <EmptyState>No jobs.</EmptyState>
          ) : (
            <JobsTable items={jobs.data.items} />
          )}
        </Card>
        <Card
          title="Reminders"
          actions={
            <Field label="Status" className="flex-row items-center gap-2">
              <select
                value={status}
                onChange={(e) => {
                  setFilters({ status: e.target.value === 'pending' ? '' : e.target.value });
                }}
              >
                {REMINDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="all">all</option>
              </select>
            </Field>
          }
        >
          {reminders.isPending ? (
            <Spinner />
          ) : reminders.isError ? (
            <ErrorState error={reminders.error} onRetry={() => void reminders.refetch()} />
          ) : reminders.items.length === 0 ? (
            <EmptyState>No reminders.</EmptyState>
          ) : (
            <>
              <RemindersTable items={reminders.items} />
              <LoadMore
                hasMore={reminders.hasNextPage}
                loading={reminders.isFetchingNextPage}
                onLoad={() => void reminders.fetchNextPage()}
              />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
