import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { createdSchema, isOpenRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { peopleKeys } from '../lib/people';
import {
  promiseActionPath,
  promiseKeys,
  type OpenPromise,
  type PromiseAction,
} from '../lib/promises';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { PromiseRow, type PromiseRowState } from './promises-view';
import { SendingBanner } from './request-status';

/*
 * One open promise with its Close (kept) and Drop (archived) requests, shared by the Promises page
 * and a person's page: the card follows the filed request and, once root answered, the promise
 * list and the person's page are read again.
 */

/** A request filed for one promise. */
export interface Filed {
  promiseId: string;
  requestId: string;
  /** The promise's text, to name it after it left the list. */
  content: string;
}

/**
 * Follows one filed request until root answered, shows its outcome, and then re-reads the
 * promise list (a closed or dropped promise leaves it).
 */
export function FiledOutcome({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const request = useAdminRequest(requestId);
  const done = request.data !== undefined && !isOpenRequest(request.data);
  const handled = useRef(false);
  useEffect(() => {
    if (!done || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: promiseKeys.list });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
    void qc.invalidateQueries({ queryKey: peopleKeys.all });
  }, [done, qc]);
  if (request.isError)
    return (
      <p role="alert" className="y-request" data-tone="bad">
        <span className="y-request-dot" aria-hidden="true" />
        <span className="text-fg">{errorMessage(request.error)}</span>
        <button
          type="button"
          className="y-btn"
          data-variant="ghost"
          onClick={() => void request.refetch()}
        >
          Try again
        </button>
      </p>
    );
  if (request.data === undefined) return <SendingBanner />;
  return <RequestOutcome request={request.data} />;
}

/** A promise row with its Close / Drop requests. */
export function PromiseItem({
  promise,
  now,
  name,
  filed,
  onFiled,
  runHref,
  row = false,
}: {
  promise: OpenPromise;
  now: number;
  name: string;
  /** A row in the caller's card instead of a card of its own. */
  row?: boolean;
  /** Where the run that made the promise opens. */
  runHref?: (runId: string) => string;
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
      row={row}
      {...(runHref !== undefined ? { runHref } : {})}
      outcome={
        send.isError ? (
          <p role="alert" className="y-request" data-tone="bad">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{errorMessage(send.error)}</span>
          </p>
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
