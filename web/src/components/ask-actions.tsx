import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getJson } from '../lib/api';
import { mindKeys, mindNodeDetailSchema } from '../lib/mind';
import {
  ANSWER_MAX,
  answerProblem,
  askAnswerBody,
  askIsOpen,
  dropAskBodies,
  endStatusFor,
  heldUpBy,
  MONITOR_PATHS,
  transitionBody,
} from '../lib/monitor-actions';
import { MonitorRequestStatus, useMonitorRequest } from './monitor-kit';

/*
 * The owner's quick answers to what waits for him: answer a question of hers, or say it is not
 * needed (the question is dropped, and the promise it holds up with it, or kept), and end a stale
 * promise. Each is a `mind_transition` or `ask_answer` request with the status the owner saw, so a
 * node that moved meanwhile is refused as stale. Ending asks once in a short line; nothing to
 * write.
 */

/** One node's detail, read when a quick action needs its status or links. */
function useNodeDetail(id: string | null) {
  return useQuery({
    queryKey: mindKeys.node(id ?? ''),
    queryFn: ({ signal }) =>
      getJson(
        `/api/v1/mind/nodes/${encodeURIComponent(id ?? '')}`,
        mindNodeDetailSchema,
        {},
        signal,
      ),
    enabled: id !== null,
    retry: 1,
  });
}

/** Answer one of her questions in place (`ask_answer`). */
export function AskAnswerForm({ askId, autoFocus }: { askId: string; autoFocus?: boolean }) {
  const req = useMonitorRequest();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="mt-2 flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const p = answerProblem(text);
        setProblem(p);
        if (p === null) req.send(MONITOR_PATHS.answer, askAnswerBody(askId, text));
      }}
    >
      <textarea
        className="y-control min-h-16 w-full"
        aria-label="Your answer"
        placeholder="Your answer…"
        maxLength={ANSWER_MAX}
        // Opened by a click on "Answer": the owner wants to type right away.
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      {problem !== null && <p className="text-[12px] text-bad-fg">{problem}</p>}
      <div>
        <button
          type="submit"
          className="y-btn"
          data-size="sm"
          data-variant="primary"
          disabled={req.busy}
        >
          Send answer
        </button>
      </div>
      <MonitorRequestStatus req={req} />
    </form>
  );
}

/**
 * "Not needed" on a question of hers, confirmed in one line. It reads the question (its status
 * now and the promise it holds up) and offers: drop the question, or, when it holds up a promise,
 * drop both or drop the question and reopen the promise.
 */
export function DropAskConfirm({ askId, onCancel }: { askId: string; onCancel: () => void }) {
  const ask = useNodeDetail(askId);
  const promiseId =
    ask.data === undefined
      ? null
      : (heldUpBy(askId, ask.data.edges, ask.data.node.data).find((id) => id !== askId) ?? null);
  const promise = useNodeDetail(promiseId);
  const askReq = useMonitorRequest();
  const promiseReq = useMonitorRequest();
  const sent = askReq.filed !== null || askReq.phase === 'sending';
  if (ask.isPending || (promiseId !== null && promise.isPending))
    return <p className="mt-2 text-[12px] text-muted">Reading the question…</p>;
  if (ask.isError)
    return (
      <p className="mt-2 text-[12px] text-bad-fg">
        Could not read the question.{' '}
        <button type="button" className="y-link" onClick={onCancel}>
          Back
        </button>
      </p>
    );
  const status = ask.data.node.status;
  const held =
    promise.data?.node.type === 'commitment'
      ? {
          id: promise.data.node.id,
          status: promise.data.node.status,
          title: promise.data.node.title,
        }
      : null;
  const holds = held !== null && endStatusFor('commitment', held.status) === 'dropped';
  const send = (keepPromise: boolean): void => {
    const [askBody, promiseBody] = dropAskBodies(
      { id: askId, status },
      holds ? held : null,
      keepPromise,
    );
    if (askBody !== undefined) askReq.send(MONITOR_PATHS.transition, askBody);
    if (promiseBody !== undefined) promiseReq.send(MONITOR_PATHS.transition, promiseBody);
  };
  if (!askIsOpen(status))
    return <p className="mt-2 text-[12px] text-muted">This question is {status} already.</p>;
  return (
    <div className="mt-2 flex flex-col gap-1.5" role="group" aria-label="Not needed">
      {!sent && (
        <>
          <p className="text-[12px]">
            {holds ? (
              <>
                Drop it? It holds up the promise <q className="font-medium">{held.title}</q>.
              </>
            ) : (
              'Drop this question?'
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger"
              onClick={() => {
                send(false);
              }}
            >
              {holds ? 'Drop both' : 'Yes, drop it'}
            </button>
            {holds && (
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                onClick={() => {
                  send(true);
                }}
              >
                {held.status === 'waiting'
                  ? 'Drop it, reopen the promise'
                  : 'Drop only the question'}
              </button>
            )}
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="ghost"
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </>
      )}
      <MonitorRequestStatus req={askReq} />
      <MonitorRequestStatus req={promiseReq} />
    </div>
  );
}

/** A question of hers: Answer (opens the box) and Not needed (drops it, asks once). */
export function AskActions({ askId, answerOpen = false }: { askId: string; answerOpen?: boolean }) {
  const [mode, setMode] = useState<'none' | 'answer' | 'drop'>(answerOpen ? 'answer' : 'none');
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant={mode === 'answer' ? undefined : 'primary'}
          aria-expanded={mode === 'answer'}
          onClick={() => {
            setMode(mode === 'answer' ? 'none' : 'answer');
          }}
        >
          Answer
        </button>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          aria-expanded={mode === 'drop'}
          onClick={() => {
            setMode(mode === 'drop' ? 'none' : 'drop');
          }}
        >
          Not needed
        </button>
      </div>
      {mode === 'answer' && <AskAnswerForm askId={askId} autoFocus={!answerOpen} />}
      {mode === 'drop' && (
        <DropAskConfirm
          askId={askId}
          onCancel={() => {
            setMode('none');
          }}
        />
      )}
    </div>
  );
}

/**
 * "Not needed" on a stale promise (or another node that can be ended): reads its status, then
 * offers the move that ends it (drop, close, expire) in one confirming line.
 */
export function EndNodeButton({
  nodeId,
  label = 'Not needed',
}: {
  nodeId: string;
  label?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const detail = useNodeDetail(confirming ? nodeId : null);
  const req = useMonitorRequest();
  const n = detail.data?.node;
  const to = n === undefined ? null : endStatusFor(n.type, n.status);
  if (!confirming)
    return (
      <div className="mt-2">
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          onClick={() => {
            setConfirming(true);
          }}
        >
          {label}
        </button>
      </div>
    );
  return (
    <div className="mt-2 flex flex-col gap-1.5" role="group" aria-label={label}>
      {req.filed === null && req.phase !== 'sending' && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          {detail.isPending ? (
            <span className="text-muted">Reading it…</span>
          ) : n === undefined || to === null ? (
            <span className="text-muted">
              {n === undefined ? 'Could not read it.' : `Nothing ends it from ${n.status}.`}
            </span>
          ) : (
            <>
              <span>
                {to === 'dropped' ? 'Drop it?' : to === 'expired' ? 'Let it expire?' : 'Close it?'}
              </span>
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="danger"
                onClick={() => {
                  req.send(
                    MONITOR_PATHS.transition,
                    transitionBody(nodeId, to, n.status, 'Not needed'),
                  );
                }}
              >
                Yes
              </button>
            </>
          )}
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={() => {
              setConfirming(false);
            }}
          >
            Cancel
          </button>
        </div>
      )}
      <MonitorRequestStatus req={req} />
    </div>
  );
}
