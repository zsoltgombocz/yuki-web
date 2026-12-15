import { useInfiniteQuery } from '@tanstack/react-query';
import { BudgetView, CostsByDay } from '../components/costs-view';
import { LoadMore } from '../components/infinite';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { getJson } from '../lib/api';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { formatInt, formatUsd } from '../lib/format';
import { costSummarySchema } from '../lib/schemas';
import { TextFilter } from '../components/text-filter';

const KEYS = ['role', 'model', 'from', 'to'] as const;

/** Model spend per local day and role, against the daily budget. */
export function CostsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const params = toApiParams(filters, KEYS);
  const q = useInfiniteQuery({
    queryKey: ['costs', params],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      getJson(
        '/api/v1/costs',
        costSummarySchema,
        { ...params, limit: 200, cursor: pageParam },
        signal,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const first = q.data?.pages[0];
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <PageHeader
        title="Costs"
        description="Spend per day and role; the last 30 days unless a range is set."
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextFilter
          label="Role"
          value={filters.role}
          onChange={(role) => {
            setFilters({ role });
          }}
        />
        <TextFilter
          label="Model"
          value={filters.model}
          onChange={(model) => {
            setFilters({ model });
          }}
        />
      </div>
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
          <div className="flex flex-col gap-4">
            {first !== undefined && (
              <>
                <Card title="Today">
                  <BudgetView budget={first.budget} />
                </Card>
                <Card title="Range total">
                  <div className="text-2xl font-semibold tabular-nums">
                    {formatUsd(first.totals.costUsd)}
                  </div>
                  <div className="text-zinc-500">{formatInt(first.totals.calls)} model calls</div>
                </Card>
              </>
            )}
          </div>
          <Card title="Per day and role">
            {items.length === 0 ? (
              <EmptyState>No spend in this range.</EmptyState>
            ) : (
              <>
                <CostsByDay items={items} dailyUsd={first?.budget.dailyUsd ?? 0} />
                <LoadMore
                  hasMore={q.hasNextPage}
                  loading={q.isFetchingNextPage}
                  onLoad={() => void q.fetchNextPage()}
                />
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
