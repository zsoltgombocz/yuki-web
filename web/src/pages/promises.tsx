import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { PersonChip, RunChip } from '../components/kit/chips';
import { SearchBox } from '../components/kit/controls';
import { TableMessage } from '../components/kit/data-table';
import { StatusBadge } from '../components/kit/status-badge';
import { PromiseItem, type Filed } from '../components/promise-item';
import { RunDrawer } from '../components/run-drawer';
import { ErrorState } from '../components/ui';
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

const GROUPS: { key: PromiseGroup; title: string; sub: string; dot: string }[] = [
  {
    key: 'stale',
    title: 'Stale — needs a decision',
    sub: 'No progress for days. Keep, close or drop.',
    dot: 'bg-warn',
  },
  {
    key: 'now',
    title: 'Can act now',
    sub: 'She will raise these at the next good moment.',
    dot: 'bg-ok',
  },
  {
    key: 'waiting',
    title: 'Waiting on someone',
    sub: 'Blocked by a person, a time or a rule.',
    dot: 'bg-quiet',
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
    <section className="y-card p-4" aria-label="Recently done">
      <header className="mb-3">
        <h2 className="y-card-title">Recently done</h2>
        <p className="mt-0.5 text-[12px] text-muted">
          Promises kept or dropped in the last 7 days, newest first
        </p>
      </header>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">Nothing kept or dropped in the last 7 days.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="y-table" data-density="dense">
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
                    <td className="whitespace-nowrap text-muted">
                      <time dateTime={c.closedAt} title={formatDateTime(c.closedAt)}>
                        {relativeTime(c.closedAt, now)}
                      </time>
                    </td>
                    <td className="max-w-[28rem]">
                      <span className="line-clamp-2 break-words">{c.content}</span>
                    </td>
                    <td>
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
                    <td>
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
    <section className="y-card p-4" aria-label="Recently done">
      <header className="mb-3">
        <h2 className="y-card-title">Recently done</h2>
        <p className="mt-0.5 text-[12px] text-muted">
          Promises closed or dropped from this page, and what the server answered
        </p>
      </header>
      {q.isPending ? (
        <div className="y-skeleton h-20 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-[13px] text-muted">Nothing closed or dropped from here yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="y-table" data-density="dense">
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
                    <td className="whitespace-nowrap text-muted">
                      {relativeTime(r.createdAt, now)}
                    </td>
                    <td className="max-w-[28rem]">
                      <span className="line-clamp-2 break-words">
                        {known.get(r.id) ?? <span className="text-subtle">—</span>}
                      </span>
                    </td>
                    <td>
                      {applied ? (
                        <StatusBadge tone={word.tone} label={word.label} />
                      ) : (
                        <StatusBadge word={r.status} />
                      )}
                    </td>
                    <td className="max-w-[22rem] text-[12px] text-muted">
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
    <div
      className={`grid gap-5 ${drawer.openId !== null ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,540px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Promises</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {list.data === undefined
                ? `What ${name} said she would do and has not done yet`
                : `${all.length} open · ${staleCount} stale ${staleCount === 1 ? 'needs' : 'need'} your decision${
                    closed !== null ? ` · ${keptThisWeek(closed, now)} kept this week` : ''
                  }`}
            </p>
          </div>
          {!unsupported && (
            <SearchBox
              label="Search promises"
              placeholder="Search promises…"
              value={query}
              onChange={setQuery}
              className="w-64"
            />
          )}
        </div>
        <div className="empty:hidden">
          <HeartbeatBalanceNotice status={status.data} />
        </div>

        {list.isPending ? (
          <div className="grid gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="y-skeleton h-48" />
            ))}
          </div>
        ) : unsupported ? (
          <section className="y-card p-4">
            <p className="text-[13px] text-muted">
              This core does not list its promises. Update yuki-core to a release with contract
              2.11.0 or later to see, close and drop promises here.
            </p>
          </section>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : all.length === 0 ? (
          <section className="y-card">
            <TableMessage
              icon="empty"
              title="No open promises"
              text={`When ${name} promises someone something, it shows up here until she keeps it.`}
            />
          </section>
        ) : (
          <div
            className={`grid items-start gap-4 ${drawer.openId !== null ? '2xl:grid-cols-3' : 'lg:grid-cols-3'}`}
          >
            {GROUPS.map((g) => (
              <section key={g.key} aria-label={g.title} className="flex min-w-0 flex-col gap-3">
                <header>
                  <h2 className="flex items-center gap-2 text-[13px] font-semibold">
                    <span className={`size-2 rounded-full ${g.dot}`} aria-hidden="true" />
                    {g.title}
                    <span className="font-normal text-muted tabular-nums">
                      {groups[g.key].length}
                    </span>
                  </h2>
                  <p className="mt-0.5 text-[12px] text-muted">{g.sub}</p>
                </header>
                {groups[g.key].length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[12.5px] text-subtle">
                    {needle === '' ? 'Nothing here.' : 'No match.'}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {groups[g.key].map((p) => (
                      <PromiseItem
                        key={p.id}
                        promise={p}
                        now={now}
                        name={name}
                        filed={filed.find((f) => f.promiseId === p.id)}
                        onFiled={onFiled}
                        runHref={runHref}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}

        {!unsupported &&
          list.data !== undefined &&
          (closed !== null ? (
            <RecentlyClosed items={closed} now={now} runHref={runHref} />
          ) : (
            <RequestedDone known={known} now={now} />
          ))}
      </div>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
