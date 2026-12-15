import { IconPause, IconPlay } from '../components/icons';
import { LoadMore } from '../components/infinite';
import { LogList } from '../components/log-list';
import { TextFilter } from '../components/text-filter';
import { Badge, Card, EmptyState, ErrorState, Field, PageHeader, Spinner } from '../components/ui';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { useLogTail, type TailStatus } from '../lib/log-tail';
import { usePagedList } from '../lib/paged';
import { LOG_LEVELS, logEventSchema } from '../lib/schemas';

const KEYS = [
  'level',
  'module',
  'lane',
  'run_id',
  'event_id',
  'q',
  'from',
  'to',
  'live',
  'paused',
] as const;
const FILTER_KEYS = ['level', 'module', 'lane', 'run_id', 'event_id', 'q', 'from', 'to'] as const;
const STREAM_KEYS = ['level', 'module', 'lane', 'run_id', 'event_id', 'q'] as const;

const STATUS_TONE: Record<TailStatus, 'good' | 'warn' | 'neutral' | 'bad' | 'info'> = {
  live: 'good',
  connecting: 'info',
  reconnecting: 'warn',
  paused: 'neutral',
  stopped: 'bad',
};

function LiveTail({
  filters,
  paused,
  onPause,
}: {
  filters: Record<string, string>;
  paused: boolean;
  onPause: (p: boolean) => void;
}) {
  const tail = useLogTail(toApiParams(filters, STREAM_KEYS), !paused);
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Live tail <Badge tone={STATUS_TONE[tail.status]}>{tail.status}</Badge>
          <span className="text-xs font-normal text-zinc-500">{tail.events.length} lines</span>
        </span>
      }
      actions={
        <div className="flex gap-2">
          <button type="button" className="btn" onClick={tail.clear}>
            Clear
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onPause(!paused);
            }}
          >
            {paused ? <IconPlay /> : <IconPause />}
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      }
    >
      {tail.error !== null && (
        <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">{tail.error}</p>
      )}
      {tail.events.length === 0 ? (
        <EmptyState>{paused ? 'Paused.' : 'Waiting for log lines…'}</EmptyState>
      ) : (
        <LogList items={tail.events} />
      )}
    </Card>
  );
}

function History({ filters }: { filters: Record<string, string> }) {
  const list = usePagedList('/api/v1/logs', logEventSchema, toApiParams(filters, FILTER_KEYS));
  return (
    <Card>
      {list.isPending ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.items.length === 0 ? (
        <EmptyState>No log lines match these filters.</EmptyState>
      ) : (
        <>
          <LogList items={list.items} />
          <LoadMore
            hasMore={list.hasNextPage}
            loading={list.isFetchingNextPage}
            onLoad={() => void list.fetchNextPage()}
          />
        </>
      )}
    </Card>
  );
}

/** The log store: filtered history, or a live tail with pause and resume. */
export function LogsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const live = filters.live === '1';
  return (
    <>
      <PageHeader
        title="Logs"
        description="Structured log events from the daemon (already redacted by yuki-core)."
        actions={
          <div
            role="tablist"
            aria-label="Mode"
            className="flex rounded-md border border-zinc-200 p-0.5 dark:border-zinc-700"
          >
            {(
              [
                ['', 'History'],
                ['1', 'Live tail'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={filters.live === v}
                className={`rounded px-3 py-1 text-sm font-medium ${filters.live === v ? 'bg-accent-600 text-white' : 'text-zinc-600 dark:text-zinc-300'}`}
                onClick={() => {
                  setFilters({ live: v, paused: '' });
                }}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Minimum level">
          <select
            value={filters.level}
            onChange={(e) => {
              setFilters({ level: e.target.value });
            }}
          >
            <option value="">Default</option>
            {LOG_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <TextFilter
          label="Module"
          placeholder="runner, orchestrator…"
          value={filters.module}
          onChange={(module) => {
            setFilters({ module });
          }}
        />
        <TextFilter
          label="Lane"
          placeholder="#general, DM with Morgan…"
          value={filters.lane}
          onChange={(lane) => {
            setFilters({ lane });
          }}
        />
        <TextFilter
          label="Run id"
          value={filters.run_id}
          onChange={(run_id) => {
            setFilters({ run_id });
          }}
        />
        <TextFilter
          label="Event id"
          value={filters.event_id}
          onChange={(event_id) => {
            setFilters({ event_id });
          }}
        />
      </div>
      {live ? (
        <LiveTail
          filters={filters}
          paused={filters.paused === '1'}
          onPause={(p) => {
            setFilters({ paused: p ? '1' : '' });
          }}
        />
      ) : (
        <History filters={filters} />
      )}
    </>
  );
}
