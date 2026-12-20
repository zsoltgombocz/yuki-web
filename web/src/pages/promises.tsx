import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { PromiseRow, type PromiseRowState } from '../components/promises-view';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { browserClock } from '../lib/clock';
import { createdSchema, isOpenRequest } from '../lib/persona';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import {
  isPromisesUnsupported,
  oldestFirst,
  openPromiseListSchema,
  promiseActionPath,
  promiseKeys,
  type OpenPromise,
  type PromiseAction,
} from '../lib/promises';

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
  if (request.data === undefined) return <p className="text-zinc-500">Sending…</p>;
  return <RequestOutcome request={request.data} />;
}

/** A promise row with its Close / Drop requests. */
function PromiseItem({
  promise,
  now,
  filed,
  onFiled,
}: {
  promise: OpenPromise;
  now: number;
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

/**
 * Promises: the promises the persona made and has not kept yet, oldest first, with Close (kept)
 * and Drop (archived) for each. Both file an admin request for root; the list is re-read once
 * root answered.
 */
export function PromisesPage() {
  const name = usePersonaName();
  const status = useStatus();
  const [filed, setFiled] = useState<Filed[]>([]);
  const list = useQuery({
    queryKey: promiseKeys.list,
    queryFn: ({ signal }) => getJson('/api/v1/promises', openPromiseListSchema, {}, signal),
    retry: (count, e) => !isPromisesUnsupported(e) && count < 2,
    refetchInterval: (q) => (isPromisesUnsupported(q.state.error) ? false : REFRESH_MS),
  });
  const now = browserClock.now();
  const unsupported = list.isError && isPromisesUnsupported(list.error);
  const items = list.data === undefined ? [] : oldestFirst(list.data.items);
  const open = new Set(items.map((p) => p.id));
  // Requests whose promise has left the list (closed or dropped) keep their outcome visible.
  const handled = list.data === undefined ? [] : filed.filter((f) => !open.has(f.promiseId));
  const onFiled = (f: Filed): void => {
    setFiled((prev) => [f, ...prev.filter((x) => x.promiseId !== f.promiseId)].slice(0, 20));
  };

  return (
    <>
      <PageHeader
        title="Promises"
        description={`What ${name} said she would do and has not done yet, oldest first.`}
      />
      <div className="flex max-w-5xl flex-col gap-4">
        <p className="text-zinc-600 dark:text-zinc-400">
          Close marks a promise as kept; Drop archives it (kept in the database, not deleted).
          Promises waiting on someone else do not take {name}’s heartbeats.
        </p>
        <HeartbeatBalanceNotice status={status.data} />

        {handled.length > 0 && (
          <Card
            title="Just handled"
            actions={
              <button
                type="button"
                className="btn px-2 py-1 text-xs"
                onClick={() => {
                  setFiled((prev) => prev.filter((f) => open.has(f.promiseId)));
                }}
              >
                Dismiss
              </button>
            }
          >
            <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
              {handled.map((f) => (
                <li key={f.requestId} className="flex flex-col gap-1.5 py-2">
                  <p className="whitespace-pre-wrap break-words text-zinc-600 dark:text-zinc-400">
                    {f.content}
                  </p>
                  <FiledOutcome requestId={f.requestId} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card title={list.data === undefined ? 'Open promises' : `Open promises (${items.length})`}>
          {list.isPending ? (
            <Spinner />
          ) : unsupported ? (
            <p className="text-zinc-600 dark:text-zinc-400">
              This core does not list its promises. Update yuki-core to a release with contract
              2.11.0 or later to see, close and drop promises here.
            </p>
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState>No open promises.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800">
              {items.map((p) => (
                <PromiseItem
                  key={p.id}
                  promise={p}
                  now={now}
                  filed={filed.find((f) => f.promiseId === p.id)}
                  onFiled={onFiled}
                />
              ))}
            </ul>
          )}
        </Card>

        {!unsupported && (
          <Card title="Promise requests">
            <RequestsPanel actions={['promise_close', 'promise_drop']} />
          </Card>
        )}
      </div>
    </>
  );
}
