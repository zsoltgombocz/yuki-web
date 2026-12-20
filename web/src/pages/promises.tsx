import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { RequestOutcome, useAdminRequest } from '../components/admin-requests';
import { SearchBox } from '../components/kit/controls';
import { TableMessage } from '../components/kit/data-table';
import { StatusBadge } from '../components/kit/status-badge';
import { PromiseRow, type PromiseRowState } from '../components/promises-view';
import { SendingBanner } from '../components/request-status';
import { ErrorState } from '../components/ui';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { adminRequestListSchema, createdSchema, isOpenRequest } from '../lib/persona';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import {
  groupPromises,
  isPromisesUnsupported,
  openPromiseListSchema,
  promiseActionPath,
  promiseKeys,
  type OpenPromise,
  type PromiseAction,
  type PromiseGroup,
} from '../lib/promises';
import { useNow } from '../lib/shell-data';
import { relativeTime } from '../lib/time';

/** How often the list is re-read on its own. */
const REFRESH_MS = 60_000;

/** A request filed on this page for one promise. */
interface Filed {
  promiseId: string;
  requestId: string;
  /** The promise's text, to name it after it left the list. */
  content: string;
}

/**
 * Follows one filed request until root answered, shows its outcome, and then re-reads the
 * promise list (a closed or dropped promise leaves it).
 */
function FiledOutcome({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const request = useAdminRequest(requestId);
  const done = request.data !== undefined && !isOpenRequest(request.data);
  const handled = useRef(false);
  useEffect(() => {
    if (!done || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: promiseKeys.list });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [done, qc]);
  if (request.isError)
    return <ErrorState error={request.error} onRetry={() => void request.refetch()} />;
  if (request.data === undefined) return <SendingBanner />;
  return <RequestOutcome request={request.data} />;
}

/** A promise row with its Close / Drop requests. */
function PromiseItem({
  promise,
  now,
  name,
  filed,
  onFiled,
}: {
  promise: OpenPromise;
  now: number;
  name: string;
  filed: Filed | undefined;
  onFiled: (f: Filed) => void;
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const request = useAdminRequest(filed?.requestId ?? null);
  const send = useMutation({
    mutationFn: (action: PromiseAction) =>
      postJson(promiseActionPath(action), { id: promise.id }, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      setConfirming(false);
      onFiled({ promiseId: promise.id, requestId: id, content: promise.content });
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const waiting =
    filed !== undefined && (request.data === undefined || isOpenRequest(request.data));
  const state: PromiseRowState =
    send.isPending || waiting ? 'busy' : confirming ? 'confirm_drop' : 'idle';
  return (
    <PromiseRow
      promise={promise}
      now={now}
      name={name}
      state={state}
      outcome={
        send.isError ? (
          <ErrorState error={send.error} />
        ) : filed !== undefined ? (
          <FiledOutcome requestId={filed.requestId} />
        ) : undefined
      }
      onClose={() => {
        send.mutate('close');
      }}
      onDrop={() => {
        send.reset();
        setConfirming(true);
      }}
      onConfirmDrop={() => {
        send.mutate('drop');
      }}
      onCancelDrop={() => {
        setConfirming(false);
      }}
    />
  );
}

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

/** Closed and dropped promises from the request list, newest first (what this page asked root). */
function RecentlyDone({ known, now }: { known: ReadonlyMap<string, string>; now: number }) {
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
  const [filed, setFiled] = useState<Filed[]>([]);
  const [query, setQuery] = useState('');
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
  const known = new Map(filed.map((f) => [f.requestId, f.content]));
  const onFiled = (f: Filed): void => {
    setFiled((prev) => [f, ...prev.filter((x) => x.promiseId !== f.promiseId)].slice(0, 20));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Promises</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            {list.data === undefined
              ? `What ${name} said she would do and has not done yet`
              : `${all.length} open · ${staleCount} stale ${staleCount === 1 ? 'needs' : 'need'} your decision`}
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
            This core does not list its promises. Update yuki-core to a release with contract 2.11.0
            or later to see, close and drop promises here.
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
        <div className="grid items-start gap-4 lg:grid-cols-3">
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
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {!unsupported && <RecentlyDone known={known} now={now} />}
    </div>
  );
}
