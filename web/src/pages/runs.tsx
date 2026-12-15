import { LoadMore } from '../components/infinite';
import { TextFilter } from '../components/text-filter';
import { TurnsTable } from '../components/turns';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { usePagedList } from '../lib/paged';
import { turnSummarySchema } from '../lib/schemas';

const KEYS = ['kind', 'outcome', 'lane', 'person', 'q', 'from', 'to'] as const;

/** Suggested run kinds; any other kind can be typed. Empty = chat and proactive turns. */
const KIND_SUGGESTIONS = ['chat', 'proactive', 'heartbeat', 'nightly'];
const OUTCOME_SUGGESTIONS = ['ok', 'error', 'running', 'held', 'skipped'];

/** All runs (turns by default; any kind with the kind filter). */
export function RunsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const list = usePagedList('/api/v1/turns', turnSummarySchema, toApiParams(filters, KEYS));
  return (
    <>
      <PageHeader
        title="Runs"
        description="Chat and proactive turns by default; pick a kind for heartbeat, nightly and other runs."
      />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <TextFilter
            label="Kind"
            placeholder="chat + proactive"
            list="run-kinds"
            value={filters.kind}
            onChange={(kind) => {
              setFilters({ kind });
            }}
          />
          <datalist id="run-kinds">
            {KIND_SUGGESTIONS.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
          <TextFilter
            label="Outcome"
            placeholder="any"
            list="run-outcomes"
            value={filters.outcome}
            onChange={(outcome) => {
              setFilters({ outcome });
            }}
          />
          <datalist id="run-outcomes">
            {OUTCOME_SUGGESTIONS.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
          <TextFilter
            label="Lane"
            placeholder="#general, DM with Morgan…"
            value={filters.lane}
            onChange={(lane) => {
              setFilters({ lane });
            }}
          />
          <TextFilter
            label="Person"
            placeholder="Morgan or discord:…"
            value={filters.person}
            onChange={(person) => {
              setFilters({ person });
            }}
          />
          <div className="flex flex-wrap gap-1.5 pb-0.5">
            {['', ...KIND_SUGGESTIONS].map((k) => (
              <button
                key={k || 'turns'}
                type="button"
                aria-pressed={filters.kind === k}
                className={`btn px-2 py-1 text-xs ${filters.kind === k ? 'btn-primary' : ''}`}
                onClick={() => {
                  setFilters({ kind: k });
                }}
              >
                {k === '' ? 'turns' : k}
              </button>
            ))}
          </div>
        </div>
        {list.isPending ? (
          <Spinner />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.items.length === 0 ? (
          <EmptyState>No runs match these filters.</EmptyState>
        ) : (
          <>
            <TurnsTable items={list.items} />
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
