import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RunDrawer } from '../components/run-drawer';
import { IconGlobe, IconSearch, IconFile, IconWrench, IconSidebar } from '../components/icons';
import { LaneChip, PersonChip } from '../components/kit/chips';
import { SearchBox, Segmented } from '../components/kit/controls';
import { Cost } from '../components/kit/cost';
import {
  DataTable,
  LoadOlder,
  TableMessage,
  type Column,
  type Sort,
} from '../components/kit/data-table';
import { FilterBar, type FilterField } from '../components/kit/filter-bar';
import { KindIcon } from '../components/kit/kind-icon';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { runsTotalLine, useTurnStats } from '../lib/counts';
import { useDrawer } from '../lib/drawer';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { formatDuration, formatInt, formatUsd } from '../lib/format';
import { usePagedList } from '../lib/paged';
import { useStatus } from '../lib/persona-name';
import {
  kindInfo,
  laneLabel,
  runPersonLabel,
  runPagePath,
  runSummaryLines,
  shortId,
  statusTone,
  type People,
} from '../lib/runs';
import { turnSummarySchema, type TurnSummary } from '../lib/schemas';
import { useNow, usePeople } from '../lib/shell-data';

const KEYS = ['kind', 'outcome', 'lane', 'person', 'q', 'from', 'to'] as const;

const KIND_OPTIONS = [
  { value: 'chat', label: 'Chat reply' },
  { value: 'proactive', label: 'Proactive' },
  { value: 'heartbeat', label: 'Heartbeat' },
  { value: 'nightly', label: 'Nightly' },
];
const OUTCOME_OPTIONS = [
  { value: 'replied', label: 'replied' },
  { value: 'no_reply', label: 'no reply' },
  { value: 'running', label: 'running' },
  { value: 'llm_error', label: 'model error' },
  { value: 'held', label: 'held' },
  { value: 'skipped', label: 'skipped' },
];

const DENSITY_KEY = 'yuki-web-density';
const COLUMNS_KEY = 'yuki-web-run-columns';
const OPTIONAL = ['model', 'tools', 'latency', 'cost', 'id', 'tokens'] as const;
type Optional = (typeof OPTIONAL)[number];
const OPTIONAL_LABEL: Record<Optional, string> = {
  model: 'Model',
  tools: 'Tools',
  latency: 'Latency',
  cost: 'Cost',
  id: 'Run id',
  tokens: 'Tokens',
};
const DEFAULT_HIDDEN: Optional[] = ['id', 'tokens'];

function readPref<T>(key: string, parse: (v: string) => T | null, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : (parse(v) ?? fallback);
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable: keep it for this page only
  }
}

function toolIcon(name: string): ReactNode {
  const n = name.toLowerCase();
  if (n.includes('search')) return <IconSearch className="size-3.5" />;
  if (n.includes('fetch') || n.includes('web')) return <IconGlobe className="size-3.5" />;
  if (n.includes('note') || n.includes('file')) return <IconFile className="size-3.5" />;
  return <IconWrench className="size-3.5" />;
}

function Tools({ tools }: { tools: TurnSummary['tools'] }) {
  if (tools.length === 0) return <span className="text-subtle">—</span>;
  return (
    <span className="flex items-center gap-1">
      {tools.slice(0, 5).map((t, i) => (
        <span
          key={`${t.name}-${i}`}
          title={`${t.name}${t.ok ? '' : ' (failed)'}`}
          className={t.ok ? 'text-muted' : 'text-bad-fg'}
        >
          {toolIcon(t.name)}
          <span className="sr-only">
            {t.name}
            {t.ok ? '' : ' failed'}
          </span>
        </span>
      ))}
      {tools.length > 5 && <span className="text-[11px] text-muted">+{tools.length - 5}</span>}
    </span>
  );
}

function Summary({ t }: { t: TurnSummary }) {
  const s = runSummaryLines(t);
  return (
    <div className="max-w-[22rem] min-w-48 text-[12.5px] leading-snug">
      <div className="truncate text-muted" title={t.question ?? undefined}>
        {s.asked !== null ? `“${s.asked}”` : kindInfo(t.kind).label}
      </div>
      {s.answered !== null && (
        <div className={`truncate ${s.failed ? 'text-bad-fg' : ''}`} title={s.answered}>
          → {s.failed ? s.answered : `“${s.answered}”`}
        </div>
      )}
    </div>
  );
}

function Who({ t, people }: { t: TurnSummary; people: People }) {
  if (t.person === null && t.lane === null)
    return <span className="text-[12.5px] text-subtle">{laneLabel(t.laneName)}</span>;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {t.person !== null ? (
        <PersonChip id={t.person} name={runPersonLabel(t.person, t, people)} />
      ) : (
        <LaneChip lane={t.lane} laneName={t.laneName} />
      )}
      {t.person !== null && (
        <span className="truncate text-[11.5px] text-muted">{laneLabel(t.laneName)}</span>
      )}
    </div>
  );
}

function KindCell({ kind }: { kind: string }) {
  const k = kindInfo(kind);
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span
        className="y-cat-icon size-6 rounded-md"
        data-cat={
          kind === 'chat'
            ? 'reply'
            : kind === 'heartbeat'
              ? 'heartbeat'
              : kind === 'nightly'
                ? 'nightly'
                : kind === 'proactive'
                  ? 'tools'
                  : 'memory'
        }
      >
        <KindIcon icon={k.icon} className="size-3.5" />
      </span>
      {k.label}
    </span>
  );
}

function Outcome({ t }: { t: TurnSummary }) {
  return <StatusBadge word={t.outcome} />;
}

/** The columns of the full table and of the compact one beside an open drawer. */
function useColumns(people: People, now: number, hidden: readonly Optional[], compact: boolean) {
  const when: Column<TurnSummary> = {
    key: 'when',
    header: 'When',
    cell: (t) => <RelTime iso={t.startedAt} now={now} className="whitespace-nowrap text-muted" />,
    sortValue: (t) => t.startedAt,
  };
  if (compact)
    return [
      when,
      {
        key: 'run',
        header: 'Run',
        cell: (t: TurnSummary) => {
          const s = runSummaryLines(t);
          return (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex min-w-0 items-center gap-2">
                <KindCell kind={t.kind} />
                {t.person !== null && (
                  <PersonChip id={t.person} name={runPersonLabel(t.person, t, people)} />
                )}
              </span>
              <span className={`truncate text-[12.5px] ${s.failed ? 'text-bad-fg' : 'text-muted'}`}>
                {s.answered ?? s.asked ?? laneLabel(t.laneName)}
              </span>
            </div>
          );
        },
        className: 'max-w-0 w-full',
      },
      { key: 'outcome', header: 'Outcome', cell: (t: TurnSummary) => <Outcome t={t} /> },
      {
        key: 'cost',
        header: 'Cost',
        align: 'right' as const,
        cell: (t: TurnSummary) => (
          <Cost
            usd={t.costUsd}
            model={t.models.join(', ')}
            inputTokens={t.inputTokens}
            outputTokens={t.outputTokens}
          />
        ),
        sortValue: (t: TurnSummary) => t.costUsd,
      },
    ] satisfies Column<TurnSummary>[];
  const all: (Column<TurnSummary> & { optional?: Optional })[] = [
    when,
    {
      key: 'kind',
      header: 'Kind',
      cell: (t) => <KindCell kind={t.kind} />,
      sortValue: (t) => t.kind,
    },
    { key: 'who', header: 'Who / where', cell: (t) => <Who t={t} people={people} /> },
    { key: 'summary', header: 'Summary', cell: (t) => <Summary t={t} /> },
    {
      key: 'outcome',
      header: 'Outcome',
      cell: (t) => <Outcome t={t} />,
      sortValue: (t) => `${statusTone(t.outcome)}${t.outcome}`,
    },
    {
      key: 'model',
      optional: 'model',
      header: 'Model',
      cell: (t) => (
        <span className="flex items-center gap-1.5 whitespace-nowrap text-muted">
          {t.models[0] ?? '—'}
          {t.models.length > 1 && <span className="text-[11px]">+{t.models.length - 1}</span>}
          {t.fallback && <StatusBadge tone="warn" label="fallback" />}
        </span>
      ),
    },
    { key: 'tools', optional: 'tools', header: 'Tools', cell: (t) => <Tools tools={t.tools} /> },
    {
      key: 'latency',
      optional: 'latency',
      header: 'Latency',
      align: 'right',
      cell: (t) => <span className="whitespace-nowrap">{formatDuration(t.latencyMs)}</span>,
      sortValue: (t) => t.latencyMs ?? -1,
    },
    {
      key: 'cost',
      optional: 'cost',
      header: 'Cost',
      align: 'right',
      cell: (t) => (
        <Cost
          usd={t.costUsd}
          model={t.models.join(', ')}
          inputTokens={t.inputTokens}
          outputTokens={t.outputTokens}
        />
      ),
      sortValue: (t) => t.costUsd,
    },
    {
      key: 'id',
      optional: 'id',
      header: 'Run id',
      cell: (t) => (
        <span className="font-mono text-[11.5px] text-muted" title={t.runId}>
          {shortId(t.runId)}
        </span>
      ),
    },
    {
      key: 'tokens',
      optional: 'tokens',
      header: 'Tokens',
      align: 'right',
      cell: (t) => (
        <span className="whitespace-nowrap text-muted">
          {formatInt(t.inputTokens)} / {formatInt(t.outputTokens)}
        </span>
      ),
      sortValue: (t) => t.inputTokens + t.outputTokens,
    },
  ];
  return all.filter((c) => c.optional === undefined || !hidden.includes(c.optional));
}

function ColumnsMenu({
  hidden,
  onChange,
}: {
  hidden: readonly Optional[];
  onChange: (h: Optional[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (box.current !== null && e.target instanceof Node && !box.current.contains(e.target))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        className="y-icon-btn"
        aria-label="Columns"
        title="Columns"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <IconSidebar className="size-4 rotate-90" />
      </button>
      {open && (
        <div className="y-menu right-0" role="group" aria-label="Visible columns">
          {OPTIONAL.map((c) => (
            <label key={c} className="y-menu-item cursor-pointer">
              <input
                type="checkbox"
                checked={!hidden.includes(c)}
                onChange={(e) => {
                  onChange(e.target.checked ? hidden.filter((h) => h !== c) : [...hidden, c]);
                }}
              />
              {OPTIONAL_LABEL[c]}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Every run: whole rows open the run in the drawer; filters live in the URL. */
export function RunsPage() {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const drawer = useDrawer('run');
  const people = usePeople();
  const now = useNow();
  const status = useStatus();
  const apiParams = toApiParams(filters, KEYS);
  const list = usePagedList('/api/v1/turns', turnSummarySchema, apiParams);
  // The total for the filters (contract 2.13.0); an older core: count what is loaded.
  const stats = useTurnStats(apiParams);
  const [sort, setSort] = useState<Sort>({ key: 'when', dir: 'desc' });
  const [density, setDensity] = useState<'comfortable' | 'dense'>(() =>
    readPref(DENSITY_KEY, (v) => (v === 'dense' ? 'dense' : null), 'comfortable'),
  );
  const [hidden, setHidden] = useState<Optional[]>(() =>
    readPref(
      COLUMNS_KEY,
      (v) => v.split(',').filter((x): x is Optional => (OPTIONAL as readonly string[]).includes(x)),
      DEFAULT_HIDDEN,
    ),
  );
  const compact = drawer.openId !== null;
  const columns = useColumns(people, now, hidden, compact);
  const laneOptions = (status.data?.lanes ?? []).map((l) => ({
    value: l.lane,
    label: laneLabel(l.laneName),
  }));
  const fields: FilterField[] = [
    { key: 'kind', label: 'Kind', options: KIND_OPTIONS },
    { key: 'outcome', label: 'Outcome', options: OUTCOME_OPTIONS },
    laneOptions.length > 0
      ? { key: 'lane', label: 'Lane', options: laneOptions }
      : { key: 'lane', label: 'Lane', placeholder: '#general, DM with Morgan…' },
    { key: 'person', label: 'Person', placeholder: 'A name or discord:…' },
  ];
  const failed = list.items.filter((t) => statusTone(t.outcome) === 'bad').length;
  const spent = list.items.reduce((s, t) => s + t.costUsd, 0);

  return (
    <div
      className={`grid gap-5 ${compact ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,540px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Runs</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {filters.kind === ''
                ? 'Chat and proactive turns'
                : `${kindInfo(filters.kind).label} runs`}
              {stats.data !== undefined
                ? ` · ${runsTotalLine(stats.data)}`
                : list.items.length > 0 &&
                  ` · ${formatInt(list.items.length)}${list.hasNextPage ? '+' : ''} shown · ${failed} failed · ${formatUsd(spent)}`}
            </p>
          </div>
          {!compact && (
            <div className="flex items-center gap-2">
              <Segmented
                label="Density"
                value={density}
                options={[
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'dense', label: 'Dense' },
                ]}
                onChange={(v) => {
                  setDensity(v);
                  writePref(DENSITY_KEY, v);
                }}
              />
              <ColumnsMenu
                hidden={hidden}
                onChange={(h) => {
                  setHidden(h);
                  writePref(COLUMNS_KEY, h.join(','));
                }}
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            label="Search runs"
            placeholder="Search question or reply…"
            value={filters.q}
            className="w-72"
            onChange={(q) => {
              setFilters({ q });
            }}
          />
          <FilterBar
            fields={fields}
            values={filters}
            onChange={(key, value) => {
              setFilters({ [key]: value });
            }}
          />
          <span className="ml-auto hidden text-[12px] text-subtle lg:inline">
            Filters live in the URL
          </span>
        </div>
        <div className="y-card overflow-hidden">
          <DataTable
            rows={list.items}
            columns={columns}
            rowKey={(t) => t.runId}
            rowLabel={(t) => `${kindInfo(t.kind).label}, ${laneLabel(t.laneName)}, ${t.outcome}`}
            onOpen={(t) => {
              drawer.open(t.runId);
            }}
            rowHref={(t) => runPagePath(t.runId)}
            selectedKey={drawer.openId}
            sort={sort}
            onSort={setSort}
            timeOf={(t) => t.startedAt}
            timeSortKey="when"
            now={now}
            density={density}
            state={{
              loading: list.isPending,
              error: list.error,
              onRetry: () => void list.refetch(),
            }}
            empty={
              <TableMessage
                icon="empty"
                title="No runs match"
                text="Runs show up here as soon as she talks or thinks. Try fewer filters or a wider date range."
              />
            }
            caption="Runs"
          />
          <LoadOlder
            hasMore={list.hasNextPage}
            loading={list.isFetchingNextPage}
            onLoad={() => void list.fetchNextPage()}
            shown={list.items.length}
            noun="runs"
          />
        </div>
      </div>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
