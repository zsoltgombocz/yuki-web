import { saveBlob } from '../components/download';
import { IconExport, IconLogs, IconPause, IconPlay } from '../components/icons';
import { LoadMore } from '../components/infinite';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { FilterBar, type FilterField } from '../components/kit/filter-bar';
import { StatusBadge } from '../components/kit/status-badge';
import { LogList } from '../components/log-list';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { useLogTail, type TailStatus } from '../lib/log-tail';
import { usePagedList } from '../lib/paged';
import { browserClock } from '../lib/clock';
import { logFileName, logLinesText } from '../lib/log-download';
import { LOG_LEVELS, logEventSchema, type LogEvent } from '../lib/schemas';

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
  { key: 'module', label: 'Part', placeholder: 'runner, orchestrator…' },
  { key: 'lane', label: 'Lane', placeholder: '#general, DM with Morgan…' },
  { key: 'run_id', label: 'Run id' },
  { key: 'event_id', label: 'Event id' },
];

type LevelFilter = '' | (typeof LOG_LEVELS)[number];

const LEVEL_LABEL: Record<LevelFilter, string> = {
  '': 'Every level',
  trace: 'Trace',
  debug: 'Debug',
  info: 'Info',
  warn: 'Warnings',
  error: 'Errors',
  fatal: 'Fatal',
};

/** Saves the lines on the page as a file (built here; the lines are already redacted). */
function DownloadLines({ items }: { items: readonly LogEvent[] }) {
  return (
    <button
      type="button"
      className="y-btn"
      data-variant="ghost"
      disabled={items.length === 0}
      title="Save the lines shown here as a JSON lines file"
      onClick={() => {
        saveBlob(
          new Blob([logLinesText(items)], { type: 'application/x-ndjson' }),
          logFileName(browserClock.now()),
        );
      }}
    >
      <IconExport className="size-3.5" />
      Download
    </button>
  );
}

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
    <section className="y-sec" aria-label="Live tail">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="y-h2 mr-auto">
          New lines <span className="y-h2-n">{tail.events.length}</span>
          <StatusBadge tone={STATUS_TONE[tail.status]} label={tail.status} />
        </h2>
        <DownloadLines items={tail.events} />
        <button type="button" className="y-btn" data-variant="ghost" onClick={tail.clear}>
          Clear
        </button>
        <button
          type="button"
          className="y-btn"
          onClick={() => {
            onPause(!paused);
          }}
        >
          {paused ? <IconPlay className="size-3.5" /> : <IconPause className="size-3.5" />}
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>
      {tail.error !== null && <p className="y-d y-lw">{tail.error}</p>}
      {tail.events.length === 0 ? (
        <EmptyCard title={paused ? 'Paused' : 'Waiting for log lines…'}>
          {paused
            ? 'Resume to see new lines as they come.'
            : 'New lines show up here as they come.'}
        </EmptyCard>
      ) : (
        <div className="y-card overflow-hidden">
          <LogList items={tail.events} />
        </div>
      )}
    </section>
  );
}

function History({ filters, filtered }: { filters: Record<string, string>; filtered: boolean }) {
  const list = usePagedList('/api/v1/logs', logEventSchema, toApiParams(filters, FILTER_KEYS));
  return (
    <section className="y-sec" aria-label="Log history">
      {list.isPending ? (
        <SkeletonRows rows={8} lines={1} tight label="Loading the logs" />
      ) : list.isError ? (
        <LoadFailed what="The logs" error={list.error} onRetry={() => void list.refetch()} />
      ) : list.items.length === 0 ? (
        <EmptyCard title="No lines match" icon={<IconLogs className="size-6" />}>
          {filtered
            ? 'Remove a filter or pick a longer date range.'
            : 'The daemon has not written anything to the log store yet.'}
        </EmptyCard>
      ) : (
        <>
          <div className="y-line">
            <span className="y-d mr-auto tabular-nums">
              {list.items.length === 1
                ? '1 line shown'
                : `${String(list.items.length)} lines shown`}
              {list.hasNextPage ? ' · older lines load below' : ''}
            </span>
            <DownloadLines items={list.items} />
          </div>
          <div className="y-card overflow-hidden">
            <LogList items={list.items} />
            <LoadMore
              hasMore={list.hasNextPage}
              loading={list.isFetchingNextPage}
              onLoad={() => void list.fetchNextPage()}
            />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * The log store: what the system writes about itself, filtered by level and part, as history or
 * following new lines (with pause and resume).
 */
export function LogsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const live = filters.live === '1';
  const level: LevelFilter = (LOG_LEVELS as readonly string[]).includes(filters.level)
    ? (filters.level as LevelFilter)
    : '';
  const filtered = FILTER_KEYS.some((k) => filters[k] !== '');
  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Logs</h1>
          <p className="y-sub">
            What the system writes about itself, already redacted by yuki-core. For when something
            is broken.
          </p>
        </div>
        <div className="y-tools">
          <label className="y-chk">
            <input
              type="checkbox"
              role="switch"
              className="y-switch"
              checked={live}
              onChange={(e) => {
                setFilters({ live: e.target.checked ? '1' : '', paused: '' });
              }}
            />
            Follow new lines
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Minimum level">
          {(['', ...LOG_LEVELS.filter((l) => l !== 'fatal')] as LevelFilter[]).map((l) => (
            <button
              key={l || 'all'}
              type="button"
              className="y-chipbtn"
              aria-pressed={level === l}
              onClick={() => {
                setFilters({ level: l });
              }}
            >
              {LEVEL_LABEL[l]}
            </button>
          ))}
        </div>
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
        <History filters={filters} filtered={filtered} />
      )}
    </div>
  );
}
