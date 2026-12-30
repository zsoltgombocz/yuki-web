import { useQuery } from '@tanstack/react-query';
import { LoadMore } from '../components/infinite';
import {
  JobPanel,
  jobLabel,
  jobNeedsLook,
  JobsTable,
  RemindersTable,
} from '../components/jobs-view';
import { Segmented } from '../components/kit/controls';
import { DetailDrawer } from '../components/kit/drawer';
import { StatusBadge } from '../components/kit/status-badge';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { PageHeader } from '../components/ui';
import { getJson } from '../lib/api';
import { useDrawer } from '../lib/drawer';
import { useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { jobSchema, pageSchema, REMINDER_STATUSES, reminderSchema } from '../lib/schemas';
import { useNow, usePeople } from '../lib/shell-data';
import { wordLabel } from '../lib/runs';
import { relativeTime } from '../lib/time';

const KEYS = ['status'] as const;
type StatusFilter = (typeof REMINDER_STATUSES)[number] | 'all';

/**
 * Jobs: the background jobs that are worth a look (their last run failed or warned), every job
 * with its last outcome and run (a job opens in the drawer, `?job=`, with its kept state), and
 * the reminders she was asked to send.
 */
export function JobsPage() {
  const now = useNow();
  const people = usePeople();
  const drawer = useDrawer('job');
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
  const items = jobs.data?.items ?? [];
  const worth = items.filter(jobNeedsLook);
  const open =
    drawer.openId === null ? null : (items.find((j) => j.name === drawer.openId) ?? null);

  return (
    <div className="y-page">
      <PageHeader
        title="Jobs"
        description="Work that runs by itself in the background, and the reminders she was asked to send."
      />
      {jobs.isPending ? (
        <section className="y-sec" aria-label="All jobs">
          <h2 className="y-h2">All jobs</h2>
          <SkeletonRows rows={5} lines={1} tight label="Loading the jobs" />
        </section>
      ) : jobs.isError ? (
        <LoadFailed what="The jobs" error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : items.length === 0 ? (
        <EmptyCard title="No jobs yet">
          They are added when the core starts for the first time.
        </EmptyCard>
      ) : (
        <>
          {worth.length > 0 && (
            <section className="y-sec" aria-label="Worth a look">
              <h2 className="y-h2">
                Worth a look <span className="y-h2-n">{worth.length}</span>
              </h2>
              <div className="y-card">
                {worth.map((j) => (
                  <article key={j.name} className="y-row">
                    <div className="y-rt">
                      <span className="y-t">{jobLabel(j.name)}</span>
                      <StatusBadge word={j.lastOutcome} />
                    </div>
                    <p className="y-m">
                      The last run
                      {j.lastRunAt !== null ? ` (${relativeTime(j.lastRunAt, now)})` : ''} ended “
                      {wordLabel(j.lastOutcome ?? '')}”. Its kept state is in the drawer.
                    </p>
                    <div className="y-acts">
                      <button
                        type="button"
                        className="y-btn"
                        data-variant="primary"
                        onClick={() => {
                          drawer.open(j.name);
                        }}
                      >
                        See what happened
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
          <section className="y-sec" aria-label="All jobs">
            <h2 className="y-h2">
              All jobs <span className="y-h2-n">{items.length}</span>
            </h2>
            <div className="y-card overflow-hidden">
              <JobsTable items={items} now={now} selected={drawer.openId} onOpen={drawer.open} />
            </div>
          </section>
        </>
      )}

      <section className="y-sec" aria-label="Reminders">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="y-h2">
            Reminders
            {reminders.items.length > 0 && (
              <span className="y-h2-n">
                {reminders.items.length}
                {reminders.hasNextPage ? '+' : ''}
              </span>
            )}
          </h2>
          <Segmented<StatusFilter>
            label="Reminder status"
            value={status}
            options={[...REMINDER_STATUSES, 'all' as const].map((s) => ({ value: s, label: s }))}
            onChange={(v) => {
              setFilters({ status: v === 'pending' ? '' : v });
            }}
          />
        </div>
        {reminders.isPending ? (
          <SkeletonRows rows={2} lines={1} tight label="Loading the reminders" />
        ) : reminders.isError ? (
          <LoadFailed
            what="The reminders"
            error={reminders.error}
            onRetry={() => void reminders.refetch()}
          />
        ) : reminders.items.length === 0 ? (
          <EmptyCard title={`No ${status === 'all' ? '' : `${status} `}reminders`}>
            When someone asks her to remind them of something, it waits here until it is sent.
          </EmptyCard>
        ) : (
          <div className="y-card overflow-hidden">
            <RemindersTable items={reminders.items} now={now} people={people} />
            <LoadMore
              hasMore={reminders.hasNextPage}
              loading={reminders.isFetchingNextPage}
              onLoad={() => void reminders.fetchNextPage()}
            />
          </div>
        )}
      </section>

      {drawer.openId !== null && (
        <DetailDrawer
          overlay
          label={open !== null ? jobLabel(open.name) : `Job ${drawer.openId}`}
          crumb={open !== null ? jobLabel(open.name) : undefined}
          onClose={drawer.close}
        >
          {open !== null ? (
            <JobPanel job={open} now={now} />
          ) : jobs.isPending ? (
            <div className="y-db">
              <SkeletonRows rows={2} label="Loading the job" />
            </div>
          ) : (
            <div className="y-db">
              <EmptyCard title="No such job">
                The core lists no job called “{drawer.openId}”.
              </EmptyCard>
            </div>
          )}
        </DetailDrawer>
      )}
    </div>
  );
}
