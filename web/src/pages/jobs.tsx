import { useQuery } from '@tanstack/react-query';
import { LoadMore } from '../components/infinite';
import { JobsTable, RemindersTable } from '../components/jobs-view';
import { Segmented } from '../components/kit/controls';
import { TableMessage } from '../components/kit/data-table';
import { ErrorState } from '../components/ui';
import { getJson } from '../lib/api';
import { useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { jobSchema, pageSchema, REMINDER_STATUSES, reminderSchema } from '../lib/schemas';
import { useNow, usePeople } from '../lib/shell-data';

const KEYS = ['status'] as const;
type StatusFilter = (typeof REMINDER_STATUSES)[number] | 'all';

/** Background jobs and reminders. */
export function JobsPage() {
  const now = useNow();
  const people = usePeople();
  const { filters, setFilters } = useUrlFilters(KEYS);
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: ({ signal }) => getJson('/api/v1/jobs', pageSchema(jobSchema), { limit: 200 }, signal),
  });
  const status: StatusFilter = ([...REMINDER_STATUSES, 'all'] as const).includes(
    filters.status as StatusFilter,
  )
    ? (filters.status as StatusFilter)
    : 'pending';
  const reminders = usePagedList('/api/v1/reminders', reminderSchema, {
    status: status === 'all' ? undefined : status,
  });
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Jobs &amp; reminders</h1>
        <p className="mt-0.5 text-[13px] text-muted">
          The scheduled background jobs with their last run, and the reminders she was asked to send
        </p>
      </div>
      <section className="y-card overflow-hidden" aria-label="Background jobs">
        <header className="border-b border-line px-4 py-3">
          <h2 className="y-card-title">Background jobs</h2>
        </header>
        {jobs.isPending ? (
          <div className="y-skeleton m-4 h-24" />
        ) : jobs.isError ? (
          <div className="p-4">
            <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
          </div>
        ) : jobs.data.items.length === 0 ? (
          <TableMessage icon="empty" title="No jobs yet" />
        ) : (
          <JobsTable items={jobs.data.items} now={now} />
        )}
      </section>
      <section className="y-card overflow-hidden" aria-label="Reminders">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="y-card-title">Reminders</h2>
          <Segmented<StatusFilter>
            label="Reminder status"
            value={status}
            options={[...REMINDER_STATUSES, 'all' as const].map((s) => ({ value: s, label: s }))}
            onChange={(v) => {
              setFilters({ status: v === 'pending' ? '' : v });
            }}
          />
        </header>
        {reminders.isPending ? (
          <div className="y-skeleton m-4 h-24" />
        ) : reminders.isError ? (
          <div className="p-4">
            <ErrorState error={reminders.error} onRetry={() => void reminders.refetch()} />
          </div>
        ) : reminders.items.length === 0 ? (
          <TableMessage
            icon="empty"
            title={`No ${status === 'all' ? '' : `${status} `}reminders`}
          />
        ) : (
          <>
            <RemindersTable items={reminders.items} now={now} people={people} />
            <LoadMore
              hasMore={reminders.hasNextPage}
              loading={reminders.isFetchingNextPage}
              onLoad={() => void reminders.fetchNextPage()}
            />
          </>
        )}
      </section>
    </div>
  );
}
