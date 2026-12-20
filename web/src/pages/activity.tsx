import { useLocation } from 'react-router';
import { ActivityFeed, laneNameMap } from '../components/activity-feed';
import { RunDrawer } from '../components/run-drawer';
import { SearchBox, Select } from '../components/kit/controls';
import { LoadOlder, TableMessage } from '../components/kit/data-table';
import { FilterBar } from '../components/kit/filter-bar';
import { categoryInfo } from '../lib/activity-feed';
import { withDrawer, useDrawer } from '../lib/drawer';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { useActivityStats } from '../lib/counts';
import { formatInt } from '../lib/format';
import { usePagedList } from '../lib/paged';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { laneLabel } from '../lib/runs';
import { ACTIVITY_CATEGORIES, activityEntrySchema } from '../lib/schemas';
import { useNow, usePeople, usePeopleList } from '../lib/shell-data';

const KEYS = ['category', 'lane', 'person', 'run_id', 'q', 'from', 'to'] as const;
/** The filters the category counts follow: every one but the category itself. */
const COUNT_KEYS = ['lane', 'person', 'run_id', 'q', 'from', 'to'] as const;

/**
 * The activity log as a feed grouped by day: category chips, search, lane; an entry with a run
 * opens that run in the drawer (its own URL: `?run=`).
 */
export function ActivityPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const location = useLocation();
  const drawer = useDrawer('run');
  const name = usePersonaName();
  const people = usePeople();
  const now = useNow();
  const status = useStatus();
  const laneNames = laneNameMap(status.data?.lanes);
  const list = usePagedList(
    '/api/v1/activity-log',
    activityEntrySchema,
    toApiParams(filters, KEYS),
  );
  const open = drawer.openId !== null;
  const lanes = [
    { value: '', label: 'Any lane' },
    ...(status.data?.lanes ?? []).map((l) => ({ value: l.lane, label: laneLabel(l.laneName) })),
  ];
  const laneKnown = lanes.some((l) => l.value === filters.lane);
  // Category counts and the person filter need contract 2.13.0; an older core shows neither.
  const stats = useActivityStats(toApiParams(filters, COUNT_KEYS));
  const peopleList = usePeopleList();
  const personOptions = [
    { value: '', label: 'Anyone' },
    ...(peopleList.data?.items ?? []).map((p) => ({ value: p.id, label: p.name })),
  ];
  if (filters.person !== '' && !personOptions.some((o) => o.value === filters.person))
    personOptions.push({ value: filters.person, label: filters.person });
  const countOf = (c: string): number | undefined =>
    stats.data === undefined
      ? undefined
      : c === ''
        ? stats.data.total
        : (stats.data.byCategory[c] ?? 0);

  return (
    <div className={`grid gap-5 ${open ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,540px)]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Activity</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            Everything {name} did and decided, in plain words
            {list.items.length > 0 &&
              ` · ${formatInt(list.items.length)}${list.hasNextPage ? '+' : ''} shown`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
          {(['', ...ACTIVITY_CATEGORIES] as const).map((c) => (
            <button
              key={c || 'all'}
              type="button"
              role="radio"
              aria-checked={filters.category === c}
              onClick={() => {
                setFilters({ category: c });
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                filters.category === c
                  ? 'border-brand/50 bg-brand-soft text-fg'
                  : 'border-line bg-control text-muted hover:text-fg'
              }`}
            >
              {c === '' ? 'All' : categoryInfo(c).label}
              {countOf(c) !== undefined && (
                <span className="tabular-nums opacity-70">{formatInt(countOf(c) ?? 0)}</span>
              )}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            label="Search activity"
            placeholder="Search activity…"
            value={filters.q}
            className="w-72"
            onChange={(q) => {
              setFilters({ q });
            }}
          />
          {laneKnown ? (
            <Select
              label="Lane"
              value={filters.lane}
              options={lanes}
              onChange={(lane) => {
                setFilters({ lane });
              }}
            />
          ) : null}
          {peopleList.data !== undefined && (
            <Select
              label="Person"
              value={filters.person}
              options={personOptions}
              onChange={(person) => {
                setFilters({ person });
              }}
            />
          )}
          <FilterBar
            fields={[
              ...(laneKnown ? [] : [{ key: 'lane', label: 'Lane', placeholder: '#general…' }]),
              { key: 'run_id', label: 'Run', placeholder: 'A run id' },
            ]}
            values={filters}
            onChange={(key, value) => {
              setFilters({ [key]: value });
            }}
          />
        </div>
        <div className="y-card overflow-hidden p-2">
          {list.isPending ? (
            <div className="flex flex-col gap-3 p-3" aria-label="Loading activity">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex gap-3">
                  <div className="y-skeleton size-8" />
                  <div className="flex flex-1 flex-col gap-2">
                    <div className="y-skeleton h-3.5 w-2/3" />
                    <div className="y-skeleton h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : list.isError && list.items.length === 0 ? (
            <TableMessage
              icon="error"
              title="Couldn’t load the activity"
              text={list.error.message}
              onRetry={() => void list.refetch()}
            />
          ) : list.items.length === 0 ? (
            <TableMessage
              icon="empty"
              title="Nothing here yet"
              text="Her replies, decisions, heartbeats and nightly work show up here. Try fewer filters."
            />
          ) : (
            <>
              <ActivityFeed
                items={list.items}
                now={now}
                laneNames={laneNames}
                runHref={(runId) => `/activity${withDrawer(location.search, 'run', runId)}`}
                onOpen={(runId) => {
                  drawer.open(runId);
                }}
                selectedRunId={drawer.openId}
              />
              <LoadOlder
                hasMore={list.hasNextPage}
                loading={list.isFetchingNextPage}
                onLoad={() => void list.fetchNextPage()}
                shown={list.items.length}
                noun="entries"
              />
            </>
          )}
        </div>
      </div>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
