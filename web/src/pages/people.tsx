import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { IconUsers, IconSearch } from '../components/icons';
import { Avatar } from '../components/kit/chips';
import { SearchBox } from '../components/kit/controls';
import { DetailDrawer } from '../components/kit/drawer';
import { RelTime } from '../components/kit/rel-time';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { StatusBadge } from '../components/kit/status-badge';
import { PersonNowCard } from '../components/person-now';
import { PersonDetailView } from '../components/person-view';
import { getJson } from '../lib/api';
import { isRouteUnsupported, PEOPLE_MEMORY_MIN_CORE } from '../lib/core-support';
import { useDrawer, withDrawer } from '../lib/drawer';
import { formatInt } from '../lib/format';
import {
  filterPeople,
  groupPeople,
  lastContact,
  liveNodesText,
  outreachInfo,
  peopleKeys,
  personApiPath,
  personDetailSchema,
  type PersonSummary,
} from '../lib/people';
import { hasPersonActions } from '../lib/person-actions';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { useNow, usePeople, usePeopleList } from '../lib/shell-data';

/** "needs yuki-core 0.11.0 (contract 2.13.0)" for a page whose routes the core lacks. */
export function NeedsNewerCore({ what }: { what: string }) {
  return (
    <EmptyCard title={`${what} needs a newer yuki-core`}>
      {what} needs {PEOPLE_MEMORY_MIN_CORE}. Update yuki-core to use it here.
    </EmptyCard>
  );
}

function counts(p: PersonSummary): string {
  const c = p.counts;
  const parts = [
    c.openPromises > 0 ? `${c.openPromises} ${c.openPromises === 1 ? 'promise' : 'promises'}` : '',
    c.openThreads > 0 ? `${c.openThreads} open ${c.openThreads === 1 ? 'thread' : 'threads'}` : '',
    c.curiosities > 0
      ? `${c.curiosities} ${c.curiosities === 1 ? 'curiosity' : 'curiosities'}`
      : '',
    c.facts > 0 ? `${c.facts} ${c.facts === 1 ? 'fact' : 'facts'}` : '',
  ].filter((s) => s !== '');
  return parts.length === 0 ? 'nothing open' : parts.join(' · ');
}

/** One person as a card: who, how she reaches them, what is open and live, when they last talked. */
function PersonCard({
  p,
  now,
  href,
  selected,
}: {
  p: PersonSummary;
  now: number;
  href: string;
  selected: boolean;
}) {
  const o = outreachInfo(p.outreach);
  const live = liveNodesText(p.liveNodes);
  const last = lastContact(p);
  return (
    <article
      className="y-card y-pcard"
      aria-label={`${p.name}${p.isOwner ? ', owner' : ''}`}
      aria-current={selected ? 'true' : undefined}
    >
      <div className="y-now">
        <Avatar name={p.name} size="md" />
        <div>
          <div className="y-rt">
            <Link to={href} className="y-t">
              {p.name}
            </Link>
            {p.isOwner && <StatusBadge tone="run" label="owner" />}
            <StatusBadge tone={o.tone} label={o.label} title={o.title} />
          </div>
          <p className="y-m">
            {p.lastDmAt === null ? (
              'Never in a private message'
            ) : (
              <>
                Last private message <RelTime iso={p.lastDmAt} now={now} />
              </>
            )}
          </p>
          {live !== '—' && <p className="text-[13px]">Live now: {live}</p>}
          <div className="y-line">
            <span className="y-d">{counts(p)}</span>
            {p.mindNodes > 0 && (
              <span className="y-d tabular-nums">
                {formatInt(p.mindNodes)} {p.mindNodes === 1 ? 'mind node' : 'mind nodes'}
              </span>
            )}
            {last !== null && (
              <span className="y-d">
                talked <RelTime iso={new Date(last).toISOString()} now={now} />
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** One person's page in the drawer (`?person=`) or as a full page (`/people/:id`). */
export function PersonPanel({ id, now }: { id: string; now: number }) {
  const name = usePersonaName();
  const people = usePeople();
  const status = useStatus();
  const q = useQuery({
    queryKey: peopleKeys.detail(id),
    queryFn: ({ signal }) => getJson(personApiPath(id), personDetailSchema, {}, signal),
    retry: false,
  });
  if (q.isPending)
    return (
      <div className="y-db">
        <SkeletonRows rows={1} lines={2} card={false} label="Loading the person" />
        <SkeletonRows rows={3} lines={1} tight label="Loading what is open" />
        <SkeletonRows rows={3} lines={1} tight label="Loading what she remembers" />
      </div>
    );
  if (q.isError) {
    if (isRouteUnsupported(q.error))
      return (
        <div className="y-db">
          <EmptyCard
            title="No page for this person"
            action={
              <Link to={`/runs?person=${encodeURIComponent(id)}`} className="y-btn">
                See their runs
              </Link>
            }
          >
            No such person, or this core has no people pages (they need {PEOPLE_MEMORY_MIN_CORE}).
          </EmptyCard>
        </div>
      );
    return (
      <div className="y-db">
        <LoadFailed what="This person" error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  }
  return (
    <PersonDetailView
      detail={q.data}
      now={now}
      name={name}
      people={people}
      runHref={(runId) => `/runs?run=${encodeURIComponent(runId)}`}
      nowCard={<PersonNowCard id={id} now={now} />}
      actions={hasPersonActions(status.data?.contractVersion)}
    />
  );
}

/**
 * People: everyone Yuki knows as cards, grouped (you, talked this week, earlier, never in a DM),
 * each with outreach, the last private message, what is open, what is live and how many mind
 * nodes are about them. A card opens the person in a drawer over the page (its own URL:
 * `?person=`).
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
  const people = usePeople();
  const openName = drawer.openId === null ? undefined : people.get(drawer.openId);

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">People</h1>
          <p className="y-sub">
            {list.data === undefined
              ? `Who ${name} knows, and what she remembers about them.`
              : `${formatInt(all.length)} ${all.length === 1 ? 'person' : 'people'} ${name} knows, and what she remembers about them.`}
          </p>
        </div>
        {!unsupported && (
          <div className="y-tools max-md:w-full">
            <SearchBox
              label="Find a person"
              placeholder="Find a person"
              value={query}
              onChange={setQuery}
              className="w-64 max-md:w-full"
            />
          </div>
        )}
      </div>
      {unsupported ? (
        <NeedsNewerCore what="The People page" />
      ) : list.isError ? (
        <LoadFailed what="The people" error={list.error} onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <section className="y-sec" aria-label="Everyone">
          <h2 className="y-h2">Everyone</h2>
          <div className="y-cols">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonRows key={i} rows={1} lines={2} label="Loading the people" />
            ))}
          </div>
        </section>
      ) : groups.length === 0 ? (
        all.length === 0 ? (
          <EmptyCard title="She has not met anyone yet" icon={<IconUsers className="size-6" />}>
            After the first conversation with {name}, each person gets a card here.
          </EmptyCard>
        ) : (
          <EmptyCard
            title="Nothing matches"
            icon={<IconSearch className="size-6" />}
            action={
              <button
                type="button"
                className="y-btn"
                onClick={() => {
                  setQuery('');
                }}
              >
                Clear the search
              </button>
            }
          >
            Try another name.
          </EmptyCard>
        )
      ) : (
        groups.map((g) => (
          <section key={g.key} aria-label={g.title} className="y-sec">
            <h2 className="y-h2">
              {g.title} <span className="y-h2-n">{g.items.length}</span>
            </h2>
            <div className="y-cols">
              {g.items.map((p) => (
                <PersonCard
                  key={p.id}
                  p={p}
                  now={now}
                  href={withDrawer(params.toString(), 'person', p.id)}
                  selected={drawer.openId === p.id}
                />
              ))}
            </div>
          </section>
        ))
      )}
      {drawer.openId !== null && (
        <DetailDrawer
          overlay
          label={`Person ${drawer.openId}`}
          crumb={openName}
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
      <Link to="/people" className="y-link text-[13px]">
        ← People
      </Link>
      <div className="y-card flex flex-col overflow-hidden">
        <PersonPanel id={id} now={now} />
      </div>
    </div>
  );
}
