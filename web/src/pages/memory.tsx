import { useQuery } from '@tanstack/react-query';
import { useRef, type KeyboardEvent } from 'react';
import { PersonChip } from '../components/kit/chips';
import { SearchBox, Select } from '../components/kit/controls';
import { DataTable, LoadOlder, TableMessage, type Column } from '../components/kit/data-table';
import { DetailDrawer } from '../components/kit/drawer';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { MemoryDetailView, memoryStatusTone } from '../components/memory-view';
import { MergesPanel } from '../components/merge-proposals';
import { ErrorState } from '../components/ui';
import { getJson } from '../lib/api';
import { isRouteUnsupported, PEOPLE_MEMORY_MIN_CORE } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { toApiParams, useUrlFilters } from '../lib/filters';
import { formatInt } from '../lib/format';
import {
  MEMORY_KINDS,
  MEMORY_STATUSES,
  memoryApiPath,
  memoryDetailSchema,
  memoryItemSchema,
  memoryKeys,
  memoryKindLabel,
  visibilityLabel,
  type MemoryItem,
} from '../lib/memories';
import { usePagedList } from '../lib/paged';
import { usePersonaName } from '../lib/persona-name';
import { useNow, useOpenMerges, usePeopleList } from '../lib/shell-data';
import { NeedsNewerCore } from './people';

const KEYS = ['q', 'kind', 'person', 'status'] as const;
const TAB_KEYS = ['tab'] as const;

/** The Memory page's tabs: the memories themselves, and the merge proposals to review. */
type MemoryTab = 'memories' | 'merges';
const TABS: readonly { id: MemoryTab; label: string }[] = [
  { id: 'memories', label: 'Memories' },
  { id: 'merges', label: 'Merges' },
];

/**
 * The columns of the full table, and the compact set beside an open drawer: kind, status and the
 * memory in one cell, then the person and when it changed, so nothing needs a sideways scroll.
 */
export function columns(now: number, compact: boolean): Column<MemoryItem>[] {
  if (compact)
    return [
      {
        key: 'content',
        header: 'Memory',
        className: 'max-w-0 w-full',
        cell: (m) => (
          <div className="flex min-w-0 flex-col gap-1 text-[12.5px] leading-snug">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="y-badge" data-tone="quiet">
                {memoryKindLabel(m.kind)}
              </span>
              <StatusBadge tone={memoryStatusTone(m.status)} label={m.status} />
              {m.title !== null && m.title.trim() !== '' && (
                <span className="truncate font-medium">{m.title}</span>
              )}
            </span>
            <span className="line-clamp-2 break-words text-muted">{m.content}</span>
          </div>
        ),
      },
      {
        key: 'person',
        header: 'Person',
        cell: (m) =>
          m.personId === null ? (
            <span className="text-subtle">—</span>
          ) : (
            <PersonChip
              id={m.personId}
              name={m.personName ?? m.personId}
              to={`/people?person=${encodeURIComponent(m.personId)}`}
            />
          ),
      },
      {
        key: 'updated',
        header: 'Updated',
        sortValue: (m) => Date.parse(m.updatedAt),
        cell: (m) => (
          <RelTime iso={m.updatedAt} now={now} className="whitespace-nowrap text-muted" />
        ),
      },
    ];
  const all: Column<MemoryItem>[] = [
    {
      key: 'kind',
      header: 'Kind',
      cell: (m) => (
        <span className="y-badge" data-tone="quiet">
          {memoryKindLabel(m.kind)}
        </span>
      ),
    },
    {
      key: 'person',
      header: 'Person',
      cell: (m) =>
        m.personId === null ? (
          <span className="text-subtle">—</span>
        ) : (
          <PersonChip
            id={m.personId}
            name={m.personName ?? m.personId}
            to={`/people?person=${encodeURIComponent(m.personId)}`}
          />
        ),
    },
    {
      key: 'content',
      header: 'Memory',
      cell: (m) => (
        <div className="max-w-[30rem] min-w-56 text-[12.5px] leading-snug">
          {m.title !== null && m.title.trim() !== '' && (
            <div className="truncate font-medium">{m.title}</div>
          )}
          <div className="line-clamp-2 break-words text-muted">{m.content}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (m) => <StatusBadge tone={memoryStatusTone(m.status)} label={m.status} />,
    },
    {
      key: 'updated',
      header: 'Updated',
      sortValue: (m) => Date.parse(m.updatedAt),
      cell: (m) => <RelTime iso={m.updatedAt} now={now} className="text-muted" />,
    },
    {
      key: 'revisions',
      header: 'Revisions',
      align: 'right',
      sortValue: (m) => m.revisions,
      cell: (m) => (
        <span className={`tabular-nums ${m.revisions === 0 ? 'text-subtle' : ''}`}>
          {formatInt(m.revisions)}
        </span>
      ),
    },
    {
      key: 'visibility',
      header: 'Visibility',
      cell: (m) => <span className="text-[12px] text-muted">{visibilityLabel(m.visibility)}</span>,
    },
  ];
  return all;
}

/** One memory in the drawer (`?memory=`). */
function MemoryPanel({ id, now }: { id: string; now: number }) {
  const q = useQuery({
    queryKey: memoryKeys.detail(id),
    queryFn: ({ signal }) => getJson(memoryApiPath(id), memoryDetailSchema, {}, signal),
    retry: false,
  });
  if (q.isPending)
    return (
      <div className="flex flex-col gap-3" aria-label="Loading the memory">
        <div className="y-skeleton h-6 w-1/2" />
        <div className="y-skeleton h-24 w-full" />
        <div className="y-skeleton h-40 w-full" />
      </div>
    );
  if (q.isError)
    return isRouteUnsupported(q.error) ? (
      <p className="text-[13px] text-muted">
        No such memory, or this core cannot show memories (they need {PEOPLE_MEMORY_MIN_CORE}).
      </p>
    ) : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  return <MemoryDetailView detail={q.data} now={now} />;
}

/**
 * Memory: what Yuki remembers, searchable (best match first) and filtered by kind, person and
 * status. A row opens the memory in the drawer (its own URL: `?memory=`) with its full text and
 * its history, where an older version can be restored. The Merges tab (`?tab=merges`) lists the
 * weekly near-duplicate proposals to merge or keep apart.
 */
export function MemoryPage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('memory');
  const { filters: tabFilter, setFilters: setTabFilter } = useUrlFilters(TAB_KEYS);
  const tab: MemoryTab = tabFilter.tab === 'merges' ? 'merges' : 'memories';
  const openMerges = useOpenMerges();
  const openCount = openMerges.data?.items.filter((m) => m.status === 'open').length ?? 0;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const compact = drawer.openId !== null;

  const select = (id: MemoryTab): void => {
    setTabFilter({ tab: id === 'memories' ? '' : id });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === 'ArrowRight' || e.key === 'End'
        ? Math.min(i + 1, TABS.length - 1)
        : e.key === 'ArrowLeft' || e.key === 'Home'
          ? Math.max(i - 1, 0)
          : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[next];
    if (t === undefined) return;
    select(t.id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div
      className={`grid gap-5 ${compact ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,560px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Memory</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            {tab === 'merges'
              ? `Memories ${name} holds twice, nearly word for word: merge them or keep both`
              : `What ${name} remembers, searchable, with every change`}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Memory"
          onKeyDown={onKey}
          className="flex gap-1 border-b border-line"
        >
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`memory-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`memory-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => {
                select(t.id);
              }}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors ${
                tab === t.id
                  ? 'border-brand text-fg'
                  : 'border-transparent text-muted hover:text-fg'
              }`}
            >
              {t.label}
              {t.id === 'merges' && openCount > 0 && (
                <span
                  className="y-pill"
                  data-tone="new"
                  title={`${String(openCount)} open merge ${openCount === 1 ? 'proposal' : 'proposals'}`}
                >
                  {openCount}
                </span>
              )}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`memory-panel-${tab}`}
          aria-labelledby={`memory-tab-${tab}`}
          className="min-w-0"
        >
          {tab === 'merges' ? (
            <MergesPanel now={now} onOpenMemory={drawer.open} />
          ) : (
            <MemoriesPanel
              now={now}
              compact={compact}
              onOpen={drawer.open}
              openId={drawer.openId}
            />
          )}
        </div>
      </div>
      {drawer.openId !== null && (
        <DetailDrawer label={`Memory ${drawer.openId}`} onClose={drawer.close}>
          <MemoryPanel id={drawer.openId} now={now} />
        </DetailDrawer>
      )}
    </div>
  );
}

/** The Memories tab: search, filters and the table. */
function MemoriesPanel({
  now,
  compact,
  onOpen,
  openId,
}: {
  now: number;
  compact: boolean;
  onOpen: (id: string) => void;
  openId: string | null;
}) {
  const { filters, setFilters } = useUrlFilters(KEYS);
  const people = usePeopleList();
  const list = usePagedList('/api/v1/memories', memoryItemSchema, {
    ...toApiParams(filters, KEYS),
    limit: 50,
  });
  const unsupported = list.isError && isRouteUnsupported(list.error);
  const personOptions = [
    { value: '', label: 'Anyone' },
    ...(people.data?.items ?? []).map((p) => ({ value: p.id, label: p.name })),
  ];
  if (filters.person !== '' && !personOptions.some((o) => o.value === filters.person))
    personOptions.push({ value: filters.person, label: filters.person });

  if (unsupported) return <NeedsNewerCore what="The Memory page" />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[12.5px] text-muted">
        {filters.q !== '' ? 'Best matches first' : 'The latest change first'}
        {list.items.length > 0 &&
          ` · ${formatInt(list.items.length)}${list.hasNextPage ? '+' : ''} shown`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          label="Search memories"
          placeholder="Search memories…"
          value={filters.q}
          className="w-72"
          onChange={(q) => {
            setFilters({ q });
          }}
        />
        <Select
          label="Kind"
          value={filters.kind}
          options={[
            { value: '', label: 'Any kind' },
            ...MEMORY_KINDS.map((k) => ({ value: k, label: memoryKindLabel(k) })),
          ]}
          onChange={(kind) => {
            setFilters({ kind });
          }}
        />
        <Select
          label="Person"
          value={filters.person}
          options={personOptions}
          onChange={(person) => {
            setFilters({ person });
          }}
        />
        <Select
          label="Status"
          value={filters.status}
          options={[
            { value: '', label: 'Any status' },
            ...MEMORY_STATUSES.map((s) => ({ value: s, label: s })),
          ]}
          onChange={(status) => {
            setFilters({ status });
          }}
        />
      </div>
      <div className="y-card overflow-hidden">
        <DataTable
          rows={list.items}
          columns={columns(now, compact)}
          rowKey={(m) => m.id}
          rowLabel={(m) => `${memoryKindLabel(m.kind)}: ${m.title ?? m.content.slice(0, 80)}`}
          onOpen={(m) => {
            onOpen(m.id);
          }}
          selectedKey={openId}
          now={now}
          state={{
            loading: list.isPending,
            error: list.error,
            onRetry: () => void list.refetch(),
          }}
          empty={
            <TableMessage
              icon="empty"
              title="No memories match"
              text="Try another search or fewer filters."
            />
          }
          caption="Memories"
        />
        <LoadOlder
          hasMore={list.hasNextPage}
          loading={list.isFetchingNextPage}
          onLoad={() => void list.fetchNextPage()}
          shown={list.items.length}
          noun="memories"
        />
      </div>
    </div>
  );
}
