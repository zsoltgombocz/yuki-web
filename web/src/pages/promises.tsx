import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { PersonChip, RunChip } from '../components/kit/chips';
import { SearchBox } from '../components/kit/controls';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { StatusBadge } from '../components/kit/status-badge';
import { PromiseItem, type Filed } from '../components/promise-item';
import { RunDrawer } from '../components/run-drawer';
import { getJson } from '../lib/api';
import { useDrawer, withDrawer } from '../lib/drawer';
import { formatDateTime } from '../lib/format';
import { adminRequestListSchema, isOpenRequest } from '../lib/persona';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import {
  closedBadge,
  groupPromises,
  isPromisesUnsupported,
  keptThisWeek,
  openPromiseListSchema,
  promiseKeys,
  promisePersonLabel,
  recentlyClosedOf,
  type ClosedPromise,
  type PromiseGroup,
} from '../lib/promises';
import { useNow, usePeople } from '../lib/shell-data';
import { relativeTime } from '../lib/time';

/** How often the list is re-read on its own. */
const REFRESH_MS = 60_000;

const GROUPS: { key: PromiseGroup; title: string; sub: string }[] = [
  {
    key: 'stale',
    title: 'Needs your decision',
    sub: 'No progress for days. Keep, close or drop.',
  },
  {
    key: 'now',
    title: 'Can act now',
    sub: 'She will raise these at the next good moment.',
  },
  {
    key: 'waiting',
    title: 'Waiting on someone',
    sub: 'Blocked by a person, a time or a rule.',
  },
];

const RESULT_WORD: Record<string, { label: string; tone: 'ok' | 'quiet' | 'bad' | 'run' }> = {
  promise_close: { label: 'kept', tone: 'ok' },
  promise_drop: { label: 'dropped', tone: 'quiet' },
};

/**
 * Promises closed (kept) or dropped in the last 7 days, as the core reports them, with whom, when
 * and the run that made them. Every value from the core is text.
 */
export function RecentlyClosed({
  items,
  now,
  runHref,
}: {
  items: readonly ClosedPromise[];
  now: number;
  runHref: (runId: string) => string;
}) {
  return (
    <section className="y-sec" aria-label="Recently done">
      <h2 className="y-h2">
        Recently done <span className="y-h2-n">{items.length}</span>
      </h2>
      <p className="y-m -mt-1">Promises kept or dropped in the last 7 days, newest first.</p>
      {items.length === 0 ? (
        <EmptyCard title="Nothing recently done">
          Nothing kept or dropped in the last 7 days.
        </EmptyCard>
      ) : (
        <div className="y-card overflow-x-auto">
          <table className="y-tbl" data-stack="true">
            <caption className="sr-only">Promises kept or dropped in the last 7 days</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Promise</th>
                <th scope="col">To</th>
                <th scope="col">Result</th>
                <th scope="col">Run</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => {
                const badge = closedBadge(c.status);
                return (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap text-muted" data-l="When">
                      <time dateTime={c.closedAt} title={formatDateTime(c.closedAt)}>
                        {relativeTime(c.closedAt, now)}
                      </time>
                    </td>
                    <th scope="row" className="max-w-[28rem]">
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">{c.content}</span>
                    </th>
                    <td data-l="To">
                      {c.person !== null ? (
                        <PersonChip id={c.person.id} name={promisePersonLabel(c)} />
                      ) : (
                        <span className="text-[12.5px] text-muted italic">
                          {promisePersonLabel(c)}
                        </span>
                      )}
                    </td>
                    <td>
                      <StatusBadge tone={badge.tone} label={badge.label} />
                    </td>
                    <td data-l="Run">
                      {c.runId !== null ? (
                        <RunChip runId={c.runId} to={runHref(c.runId)} />
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * On a core that does not report closed promises: the ones closed or dropped from this page, from
 * the admin request list, newest first.
 */
function RequestedDone({ known, now }: { known: ReadonlyMap<string, string>; now: number }) {
  const q = useQuery({
    queryKey: personaKeys.requests,
    queryFn: ({ signal }) => getJson('/admin/requests', adminRequestListSchema, {}, signal),
    refetchInterval: (query) =>
      query.state.data?.items.some(isOpenRequest) === true ? 5_000 : false,
  });
  const items = (q.data?.items ?? [])
    .filter((r) => r.action === 'promise_close' || r.action === 'promise_drop')
    .slice(0, 20);
  return (
    <section className="y-sec" aria-label="Recently done">
      <h2 className="y-h2">Recently done</h2>
      <p className="y-m -mt-1">
        Promises closed or dropped from this page, and what the server answered.
      </p>
      {q.isPending ? (
        <SkeletonRows rows={2} lines={1} tight label="Loading what was closed" />
      ) : q.isError ? (
        <LoadFailed what="What was closed" error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyCard title="Nothing closed or dropped from here yet" />
      ) : (
        <div className="y-card overflow-x-auto">
          <table className="y-tbl" data-stack="true">
            <caption className="sr-only">Recently closed and dropped promises</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Promise</th>
                <th scope="col">Result</th>
                <th scope="col">Server</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => {
                const word = RESULT_WORD[r.action] ?? { label: r.action, tone: 'quiet' as const };
                const applied = r.status === 'applied';
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-muted" data-l="When">
                      {relativeTime(r.createdAt, now)}
                    </td>
                    <th scope="row" className="max-w-[28rem]">
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">
                        {known.get(r.id) ?? <span className="text-subtle">—</span>}
                      </span>
                    </th>
                    <td>
                      {applied ? (
                        <StatusBadge tone={word.tone} label={word.label} />
                      ) : (
                        <StatusBadge word={r.status} />
                      )}
                    </td>
                    <td className="max-w-[22rem] text-[12px] text-muted" data-l="Server">
                      <span className="line-clamp-2 break-words">
                        {r.result?.message ?? (isOpenRequest(r) ? 'waiting for the server' : '')}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Promises: what she promised and has not done yet, grouped by what it needs (a decision, her,
 * or someone else), each with Close (kept) and Drop (archived). Both file an admin request for
 * root; the card follows it and the list is re-read once root answered.
 */
export function PromisesPage() {
  const name = usePersonaName();
  const status = useStatus();
  const now = useNow();
  const people = usePeople();
  const drawer = useDrawer('run');
  const [filed, setFiled] = useState<Filed[]>([]);
  // The search starts from `?q=` (the global search opens a promise this way).
  const [params] = useSearchParams();
  const runHref = (runId: string): string =>
    `/promises${withDrawer(params.toString(), 'run', runId)}`;
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const list = useQuery({
    queryKey: promiseKeys.list,
    queryFn: ({ signal }) => getJson('/api/v1/promises', openPromiseListSchema, {}, signal),
    retry: (count, e) => !isPromisesUnsupported(e) && count < 2,
    refetchInterval: (q) => (isPromisesUnsupported(q.state.error) ? false : REFRESH_MS),
  });
  const unsupported = list.isError && isPromisesUnsupported(list.error);
  const all = list.data?.items ?? [];
  const needle = query.trim().toLowerCase();
  const shown =
    needle === ''
      ? all
      : all.filter(
          (p) =>
            p.content.toLowerCase().includes(needle) ||
            (p.person?.name.toLowerCase().includes(needle) ?? false),
        );
  const groups = groupPromises(shown, now);
  const staleCount = all.filter((p) => p.stale).length;
  const closed = recentlyClosedOf(list.data);
  const known = new Map(filed.map((f) => [f.requestId, f.content]));
  const onFiled = (f: Filed): void => {
    setFiled((prev) => [f, ...prev.filter((x) => x.promiseId !== f.promiseId)].slice(0, 20));
  };

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Promises</h1>
          <p className="y-sub">
            {list.data === undefined
              ? `What ${name} said she would do and has not done yet.`
              : `${all.length} open · ${staleCount} stale ${staleCount === 1 ? 'needs' : 'need'} your decision${
                  closed !== null ? ` · ${keptThisWeek(closed, now)} kept this week` : ''
                }`}
          </p>
        </div>
        {!unsupported && (
          <div className="y-tools">
            <SearchBox
              label="Search promises"
              placeholder="Search promises…"
              value={query}
              onChange={setQuery}
              className="w-64 max-md:w-full"
            />
          </div>
        )}
      </div>
      <div className="empty:hidden">
        <HeartbeatBalanceNotice status={status.data} />
      </div>

      {list.isPending ? (
        GROUPS.slice(0, 2).map((g) => (
          <section key={g.key} className="y-sec">
            <h2 className="y-h2">{g.title}</h2>
            <SkeletonRows rows={2} label={`Loading: ${g.title}`} />
          </section>
        ))
      ) : unsupported ? (
        <EmptyCard title="This core does not list its promises">
          Update yuki-core to a release with contract 2.11.0 or later to see, close and drop
          promises here.
        </EmptyCard>
      ) : list.isError ? (
        <LoadFailed what="The promises" error={list.error} onRetry={() => void list.refetch()} />
      ) : all.length === 0 ? (
        <EmptyCard title="No open promises">
          When {name} promises someone something, it shows up here until she keeps it.
        </EmptyCard>
      ) : (
        GROUPS.map((g) => (
          <section key={g.key} aria-label={g.title} className="y-sec">
            <h2 className="y-h2">
              {g.title} <span className="y-h2-n">{groups[g.key].length}</span>
            </h2>
            <p className="y-m -mt-1">{g.sub}</p>
            {groups[g.key].length === 0 ? (
              <p className="y-card y-pad y-m">{needle === '' ? 'Nothing here.' : 'No match.'}</p>
            ) : (
              <ul className="y-card">
                {groups[g.key].map((p) => (
                  <PromiseItem
                    key={p.id}
                    promise={p}
                    now={now}
                    name={name}
                    row
                    filed={filed.find((f) => f.promiseId === p.id)}
                    onFiled={onFiled}
                    runHref={runHref}
                  />
                ))}
              </ul>
            )}
          </section>
        ))
      )}

      {!unsupported &&
        list.data !== undefined &&
        (closed !== null ? (
          <RecentlyClosed items={closed} now={now} runHref={runHref} />
        ) : (
          <RequestedDone known={known} now={now} />
        ))}
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
