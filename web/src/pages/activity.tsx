import { useLocation } from 'react-router';
import { ActivityFeed, laneNameMap } from '../components/activity-feed';
import { RunDrawer } from '../components/run-drawer';
import { SearchBox, Select } from '../components/kit/controls';
import { LoadOlder } from '../components/kit/data-table';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { IconActivity, IconSearch } from '../components/icons';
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
 * The activity log as a feed, a section per day: category chips with counts, search, lane and
 * person; an entry with a run opens that run in a drawer over the page (its own URL: `?run=`).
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

  const filtered = KEYS.some((k) => filters[k] !== '');

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Activity</h1>
          <p className="y-sub">
            Everything {name} did and decided, in plain words
            {list.items.length > 0 &&
              ` · ${formatInt(list.items.length)}${list.hasNextPage ? '+' : ''} shown`}
          </p>
        </div>
        <div className="y-tools">
          <SearchBox
            label="Search activity"
            placeholder="Search activity…"
            value={filters.q}
            className="w-64 max-md:w-full"
            onChange={(q) => {
              setFilters({ q });
            }}
          />
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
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
              className="y-chipbtn"
            >
              {c === '' ? 'All' : categoryInfo(c).label}
              {countOf(c) !== undefined && <i>{formatInt(countOf(c) ?? 0)}</i>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
      </div>
      {list.isPending ? (
        <section className="y-sec">
          <h2 className="y-h2">Today</h2>
          <SkeletonRows rows={6} lines={1} tight label="Loading the activity" />
        </section>
      ) : list.isError && list.items.length === 0 ? (
        <LoadFailed what="The activity" error={list.error} onRetry={() => void list.refetch()} />
      ) : list.items.length === 0 ? (
        filtered ? (
          <EmptyCard title="Nothing matches" icon={<IconSearch className="size-6" />}>
            Try fewer filters or another word.
          </EmptyCard>
        ) : (
          <EmptyCard title="Nothing here yet" icon={<IconActivity className="size-6" />}>
            Her replies, decisions, heartbeats and nightly work show up here.
          </EmptyCard>
        )
      ) : (
        <div className="flex flex-col gap-3">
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
        </div>
      )}
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
