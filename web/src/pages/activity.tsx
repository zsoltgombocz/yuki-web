import { ActivityList } from '../components/activity';
import { LoadMore } from '../components/infinite';
import { TextFilter } from '../components/text-filter';
import { Card, EmptyState, ErrorState, Field, PageHeader, Spinner } from '../components/ui';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { ACTIVITY_CATEGORIES, activityEntrySchema } from '../lib/schemas';
import { usePersonaName } from '../lib/persona-name';

const KEYS = ['category', 'lane', 'run_id', 'q', 'from', 'to'] as const;

/** The activity log with category, lane, run, text and date filters. */
export function ActivityPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const name = usePersonaName();
  const list = usePagedList(
    '/api/v1/activity-log',
    activityEntrySchema,
    toApiParams(filters, KEYS),
  );
  return (
    <>
      <PageHeader title="Activity" description={`What ${name} did and decided, newest first.`} />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="Category">
            <select
              value={filters.category}
              onChange={(e) => {
                setFilters({ category: e.target.value });
              }}
            >
              <option value="">All categories</option>
              {ACTIVITY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <TextFilter
            label="Lane"
            placeholder="#general, DM with Morgan…"
            value={filters.lane}
            onChange={(lane) => {
              setFilters({ lane });
            }}
          />
          {filters.run_id !== '' && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setFilters({ run_id: '' });
              }}
            >
              Run {filters.run_id} ✕
            </button>
          )}
        </div>
        {list.isPending ? (
          <Spinner />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.items.length === 0 ? (
          <EmptyState>No activity matches these filters.</EmptyState>
        ) : (
          <>
            <ActivityList items={list.items} />
            <LoadMore
              hasMore={list.hasNextPage}
              loading={list.isFetchingNextPage}
              onLoad={() => void list.fetchNextPage()}
            />
          </>
        )}
      </Card>
    </>
  );
}
