import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Avatar } from '../components/kit/chips';
import { SearchBox } from '../components/kit/controls';
import { DataTable, TableMessage, type Column } from '../components/kit/data-table';
import { DetailDrawer } from '../components/kit/drawer';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { PersonDetailView } from '../components/person-view';
import { ErrorState } from '../components/ui';
import { getJson } from '../lib/api';
import { isRouteUnsupported, PEOPLE_MEMORY_MIN_CORE } from '../lib/core-support';
import { useDrawer } from '../lib/drawer';
import { formatInt } from '../lib/format';
import {
  filterPeople,
  groupPeople,
  outreachInfo,
  peopleKeys,
  personApiPath,
  personDetailSchema,
  liveNodesText,
  type PersonSummary,
} from '../lib/people';
import { PersonNowCard } from '../components/person-now';
import { usePersonaName } from '../lib/persona-name';
import { useNow, usePeople, usePeopleList } from '../lib/shell-data';

/** "needs yuki-core 0.11.0 (contract 2.13.0)" for a page whose routes the core lacks. */
export function NeedsNewerCore({ what }: { what: string }) {
  return (
    <section className="y-card p-4">
      <p className="text-[13px] text-muted">
        {what} needs {PEOPLE_MEMORY_MIN_CORE}. Update yuki-core to use it here.
      </p>
    </section>
  );
}

function counts(p: PersonSummary): string {
  const c = p.counts;
  const parts = [
    c.openThreads > 0 ? `${c.openThreads} open ${c.openThreads === 1 ? 'thread' : 'threads'}` : '',
    c.openPromises > 0 ? `${c.openPromises} ${c.openPromises === 1 ? 'promise' : 'promises'}` : '',
    c.curiosities > 0
      ? `${c.curiosities} ${c.curiosities === 1 ? 'curiosity' : 'curiosities'}`
      : '',
    c.facts > 0 ? `${c.facts} ${c.facts === 1 ? 'fact' : 'facts'}` : '',
  ].filter((s) => s !== '');
  return parts.length === 0 ? '—' : parts.join(' · ');
}

function columns(now: number, compact: boolean): Column<PersonSummary>[] {
  const all: (Column<PersonSummary> & { wide?: boolean })[] = [
    {
      key: 'name',
      header: 'Person',
      // The same widths in every group's table, so the columns line up down the page.
      className: compact ? 'w-[40%]' : 'w-[28%]',
      sortValue: (p) => p.name.toLowerCase(),
      cell: (p) => (
        <span className="flex min-w-0 items-center gap-2">
          <Avatar name={p.name} />
          <span className="truncate font-medium">{p.name}</span>
          {p.isOwner && <StatusBadge tone="run" label="owner" />}
        </span>
      ),
    },
    {
      key: 'outreach',
      header: 'Outreach',
      className: compact ? 'w-[32%]' : 'w-[16%]',
      cell: (p) => {
        const o = outreachInfo(p.outreach);
        return <StatusBadge tone={o.tone} label={o.label} title={o.title} />;
      },
    },
    {
      key: 'dm',
      header: 'Last DM',
      className: compact ? '' : 'w-[14%]',
      sortValue: (p) => (p.lastDmAt === null ? 0 : Date.parse(p.lastDmAt)),
      cell: (p) =>
        p.lastDmAt === null ? (
          <span className="text-subtle">never</span>
        ) : (
          <RelTime iso={p.lastDmAt} now={now} className="text-muted" />
        ),
    },
    {
      key: 'counts',
      header: 'What is open',
      wide: true,
      cell: (p) => <span className="text-[12.5px] text-muted">{counts(p)}</span>,
    },
    {
      key: 'live',
      header: 'Live now',
      wide: true,
      sortValue: (p) => Object.values(p.liveNodes ?? {}).reduce((a, b) => a + b, 0),
      cell: (p) => <span className="text-[12.5px]">{liveNodesText(p.liveNodes)}</span>,
    },
    {
      key: 'mind',
      header: 'Mind nodes',
      align: 'right',
      wide: true,
      className: 'w-[10%]',
      sortValue: (p) => p.mindNodes,
      cell: (p) => <span className="tabular-nums">{formatInt(p.mindNodes)}</span>,
    },
  ];
  return all.filter((c) => !compact || c.wide !== true);
}

/** One person's page in the drawer (`?person=`) or as a full page (`/people/:id`). */
function PersonPanel({ id, now }: { id: string; now: number }) {
  const name = usePersonaName();
  const people = usePeople();
  const q = useQuery({
    queryKey: peopleKeys.detail(id),
    queryFn: ({ signal }) => getJson(personApiPath(id), personDetailSchema, {}, signal),
    retry: false,
  });
  if (q.isPending)
    return (
      <div className="flex flex-col gap-3" aria-label="Loading the person">
        <div className="y-skeleton h-12 w-2/3" />
        <div className="y-skeleton h-24 w-full" />
        <div className="y-skeleton h-24 w-full" />
      </div>
    );
  if (q.isError) {
    if (isRouteUnsupported(q.error))
      return (
        <p className="text-[13px] text-muted">
          No such person, or this core has no people pages (they need {PEOPLE_MEMORY_MIN_CORE}).{' '}
          <Link to={`/runs?person=${encodeURIComponent(id)}`} className="text-brand-fg underline">
            See their runs
          </Link>
          .
        </p>
      );
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }
  return (
    <>
      <PersonNowCard id={id} now={now} />
      <PersonDetailView
        detail={q.data}
        now={now}
        name={name}
        people={people}
        runHref={(runId) => `/runs?run=${encodeURIComponent(runId)}`}
      />
    </>
  );
}

/**
 * People: everyone Yuki knows, grouped (you, talked this week, earlier, never in a DM), with
 * outreach, the last DM, what is open and how many mind nodes are about them. A row opens the
 * person in the drawer (its own URL: `?person=`).
 */
export function PeoplePage() {
  const name = usePersonaName();
  const now = useNow();
  const drawer = useDrawer('person');
  const [params] = useSearchParams();
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const list = usePeopleList();
  const unsupported = list.isError && isRouteUnsupported(list.error);
  const all = list.data?.items ?? [];
  const groups = groupPeople(filterPeople(all, query), now);
  const compact = drawer.openId !== null;
  const cols = columns(now, compact);

  return (
    <div
      className={`grid gap-5 ${compact ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,560px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">People</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {list.data === undefined
                ? `Everyone ${name} knows`
                : `${formatInt(all.length)} ${all.length === 1 ? 'person' : 'people'} ${name} knows`}
            </p>
          </div>
          {!unsupported && (
            <SearchBox
              label="Search people"
              placeholder="Search people…"
              value={query}
              onChange={setQuery}
              className="w-64"
            />
          )}
        </div>
        {unsupported ? (
          <NeedsNewerCore what="The People page" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.isPending ? (
          <div className="y-skeleton h-48 w-full" />
        ) : groups.length === 0 ? (
          <section className="y-card">
            <TableMessage
              icon="empty"
              title={all.length === 0 ? 'Nobody yet' : 'Nobody matches'}
              text={
                all.length === 0
                  ? `People show up here once they talk with ${name}.`
                  : 'Try another name.'
              }
            />
          </section>
        ) : (
          groups.map((g) => (
            <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
              <h2 className="text-[13px] font-semibold">
                {g.title}{' '}
                <span className="font-normal text-muted tabular-nums">{g.items.length}</span>
              </h2>
              <div className="y-card overflow-hidden">
                <DataTable
                  rows={g.items}
                  columns={cols}
                  rowKey={(p) => p.id}
                  rowLabel={(p) => `${p.name}${p.isOwner ? ', owner' : ''}`}
                  onOpen={(p) => {
                    drawer.open(p.id);
                  }}
                  rowHref={(p) => `/people/${encodeURIComponent(p.id)}`}
                  selectedKey={drawer.openId}
                  now={now}
                  state={{ loading: false, error: null }}
                  empty={null}
                  caption={g.title}
                />
              </div>
            </section>
          ))
        )}
      </div>
      {drawer.openId !== null && (
        <DetailDrawer
          label={`Person ${drawer.openId}`}
          fullPageHref={`/people/${encodeURIComponent(drawer.openId)}`}
          onClose={drawer.close}
        >
          <PersonPanel id={drawer.openId} now={now} />
        </DetailDrawer>
      )}
    </div>
  );
}

/** A person's full page (`/people/:id`). */
export function PersonPage() {
  const { id = '' } = useParams();
  const now = useNow();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link to="/people" className="text-[12.5px] text-muted hover:text-fg">
        ← People
      </Link>
      <div className="y-card p-5">
        <PersonPanel id={id} now={now} />
      </div>
    </div>
  );
}
