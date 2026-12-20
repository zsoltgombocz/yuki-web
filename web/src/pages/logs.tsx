import { IconPause, IconPlay } from '../components/icons';
import { LoadMore } from '../components/infinite';
import { Segmented } from '../components/kit/controls';
import { TableMessage } from '../components/kit/data-table';
import { FilterBar, type FilterField } from '../components/kit/filter-bar';
import { StatusBadge } from '../components/kit/status-badge';
import { LogList } from '../components/log-list';
import { ErrorState } from '../components/ui';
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

const STATUS_TONE: Record<TailStatus, 'ok' | 'warn' | 'quiet' | 'bad' | 'run'> = {
  live: 'run',
  connecting: 'run',
  reconnecting: 'warn',
  paused: 'quiet',
  stopped: 'bad',
};

const FIELDS: FilterField[] = [
  { key: 'module', label: 'Module', placeholder: 'runner, orchestrator…' },
  { key: 'lane', label: 'Lane', placeholder: '#general, DM with Morgan…' },
  { key: 'run_id', label: 'Run id' },
  { key: 'event_id', label: 'Event id' },
];

type LevelFilter = '' | (typeof LOG_LEVELS)[number];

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
    <section className="y-card overflow-hidden" aria-label="Live tail">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="y-card-title">Live tail</h2>
          <StatusBadge tone={STATUS_TONE[tail.status]} label={tail.status} />
          <span className="text-[12px] text-muted tabular-nums">{tail.events.length} lines</span>
        </div>
        <div className="flex gap-2">
          <button type="button" className="y-btn" data-size="sm" onClick={tail.clear}>
            Clear
          </button>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="primary"
            onClick={() => {
              onPause(!paused);
            }}
          >
            {paused ? <IconPlay className="size-3.5" /> : <IconPause className="size-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      </header>
      {tail.error !== null && <p className="px-4 pt-2 text-xs text-warn-fg">{tail.error}</p>}
      {tail.events.length === 0 ? (
        <TableMessage icon="empty" title={paused ? 'Paused' : 'Waiting for log lines…'} />
      ) : (
        <LogList items={tail.events} />
      )}
    </section>
  );
}

function History({ filters }: { filters: Record<string, string> }) {
  const list = usePagedList('/api/v1/logs', logEventSchema, toApiParams(filters, FILTER_KEYS));
  return (
    <section className="y-card overflow-hidden" aria-label="Log history">
      {list.isPending ? (
        <div className="y-skeleton m-4 h-40" aria-label="Loading the logs" />
      ) : list.isError ? (
        <div className="p-4">
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        </div>
      ) : list.items.length === 0 ? (
        <TableMessage icon="empty" title="No log lines match these filters" />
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
    </section>
  );
}

/** The log store: filtered history, or a live tail with pause and resume. */
export function LogsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const live = filters.live === '1';
  const level: LevelFilter = (LOG_LEVELS as readonly string[]).includes(filters.level)
    ? (filters.level as LevelFilter)
    : '';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Logs</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            Structured log events from the daemon, already redacted by yuki-core
          </p>
        </div>
        <Segmented<'' | '1'>
          label="Mode"
          value={live ? '1' : ''}
          options={[
            { value: '', label: 'History' },
            { value: '1', label: 'Live tail' },
          ]}
          onChange={(v) => {
            setFilters({ live: v, paused: '' });
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<LevelFilter>
          label="Minimum level"
          value={level}
          options={[
            { value: '', label: 'Default' },
            ...LOG_LEVELS.filter((l) => l !== 'fatal').map((l) => ({ value: l, label: l })),
          ]}
          onChange={(v) => {
            setFilters({ level: v });
          }}
        />
        <FilterBar
          fields={FIELDS}
          values={filters}
          onChange={(key, value) => {
            setFilters({ [key]: value });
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
    </div>
  );
}
