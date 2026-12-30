import type { ReactNode } from 'react';
import { formatDateTime } from '../lib/format';
import {
  lastMovedText,
  promiseDue,
  promiseHeadBadge,
  promisePersonLabel,
  type OpenPromise,
} from '../lib/promises';
import { relativeTime, shortDate } from '../lib/time';
import { IconCheck } from './icons';
import { PersonChip, RunChip } from './kit/chips';
import { StatusBadge } from './kit/status-badge';

/** Where a promise card is: idle, asking to confirm a drop, or with a request on its way. */
export type PromiseRowState = 'idle' | 'confirm_drop' | 'busy';

/**
 * One open promise as a card (or a row of the caller's card): to whom (a chip), its one badge (stale, waiting, ready), what she
 * promised, when it was made (and in which run, when the core says), when it is due and when it
 * last moved; Close and Drop (Drop asks to confirm inline) and the status of a request filed for
 * it. Every value from the core is text.
 */
export function PromiseRow({
  promise,
  now,
  state,
  outcome,
  name = 'Yuki',
  runHref,
  onClose,
  onDrop,
  onConfirmDrop,
  onCancelDrop,
  row = false,
}: {
  promise: OpenPromise;
  now: number;
  state: PromiseRowState;
  /** The request filed for this card, if any. */
  outcome?: ReactNode;
  /** The persona's name, for the drop confirmation. */
  name?: string;
  /** Where the run that made the promise opens (the run drawer); no run chip without it. */
  runHref?: (runId: string) => string;
  onClose: () => void;
  onDrop: () => void;
  onConfirmDrop: () => void;
  onCancelDrop: () => void;
  /** A row in a card the caller draws (the Promises page) instead of a card of its own. */
  row?: boolean;
}) {
  const head = promiseHeadBadge(promise, now);
  const due = promiseDue(promise, now);
  const made = Date.parse(promise.createdAt);
  const who = promisePersonLabel(promise);
  const runId = promise.runId ?? null;
  return (
    <li
      className={
        row
          ? 'y-row'
          : `y-card flex flex-col gap-2.5 p-4 ${promise.stale ? 'border-warn-line' : ''}`
      }
      aria-label={`Promise to ${who}`}
    >
      <div className="y-rt">
        <p className="y-t whitespace-pre-wrap">{promise.content}</p>
        <StatusBadge tone={head.tone} label={head.label} title={head.title} />
      </div>
      <div className="y-m y-line">
        {promise.person !== null ? (
          <PersonChip id={promise.person.id} name={who} />
        ) : (
          <span className="italic">{who}</span>
        )}
        <span className="y-dots flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span>
            made{' '}
            <time dateTime={promise.createdAt} title={formatDateTime(promise.createdAt)}>
              {Number.isFinite(made) ? shortDate(made) : promise.createdAt}
            </time>
          </span>
          <span className={due.late ? 'y-lw' : undefined}>
            {promise.dueAt !== null ? (
              <time dateTime={promise.dueAt} title={formatDateTime(promise.dueAt)}>
                {due.text}
              </time>
            ) : (
              due.text
            )}
          </span>
          <span>
            <time dateTime={promise.progressAt} title={formatDateTime(promise.progressAt)}>
              {lastMovedText(promise.progressAt, now)}
            </time>
            {promise.heartbeatAt !== null && (
              <> · worked on {relativeTime(promise.heartbeatAt, now)}</>
            )}
          </span>
        </span>
        {runId !== null && runHref !== undefined && (
          <span className="inline-flex items-center gap-1.5">
            made in run <RunChip runId={runId} to={runHref(runId)} />
          </span>
        )}
      </div>
      {state === 'confirm_drop' ? (
        <div role="group" aria-label="Confirm drop" className="y-acts">
          <p className="y-m basis-full">
            Drop it? {name} will stop working on it and won’t bring it up again. It is archived
            (kept, not deleted){promise.person !== null ? `; ${who} won’t be told` : ''}.
          </p>
          <button
            type="button"
            className="y-btn"
            data-variant="danger-fill"
            onClick={onConfirmDrop}
          >
            Drop promise
          </button>
          <button type="button" className="y-btn" data-variant="ghost" onClick={onCancelDrop}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="y-acts">
          <button type="button" className="y-btn" disabled={state === 'busy'} onClick={onClose}>
            <IconCheck className="size-3.5" />
            Close · done
          </button>
          <button
            type="button"
            className="y-btn"
            data-variant="ghost"
            disabled={state === 'busy'}
            onClick={onDrop}
          >
            Drop
          </button>
        </div>
      )}
      {outcome}
    </li>
  );
}
