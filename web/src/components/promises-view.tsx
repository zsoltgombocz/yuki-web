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
import { IconCheck, IconClose } from './icons';
import { PersonChip, RunChip } from './kit/chips';
import { StatusBadge } from './kit/status-badge';

/** Where a promise card is: idle, asking to confirm a drop, or with a request on its way. */
export type PromiseRowState = 'idle' | 'confirm_drop' | 'busy';

/**
 * One open promise as a card: to whom (a chip), its one badge (stale, waiting, ready), what she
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
}) {
  const head = promiseHeadBadge(promise, now);
  const due = promiseDue(promise, now);
  const made = Date.parse(promise.createdAt);
  const who = promisePersonLabel(promise);
  const runId = promise.runId ?? null;
  return (
    <li
      className={`y-card flex flex-col gap-3 p-4 ${promise.stale ? 'border-warn/40' : ''}`}
      aria-label={`Promise to ${who}`}
    >
      <div className="flex items-center justify-between gap-2">
        {promise.person !== null ? (
          <PersonChip id={promise.person.id} name={who} />
        ) : (
          <span className="text-[12.5px] text-muted italic">{who}</span>
        )}
        <StatusBadge tone={head.tone} label={head.label} title={head.title} />
      </div>
      <p className="text-[14px] leading-snug font-semibold break-words whitespace-pre-wrap">
        {promise.content}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
        <dt className="text-muted">Made</dt>
        <dd className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-right tabular-nums">
          <time dateTime={promise.createdAt} title={formatDateTime(promise.createdAt)}>
            {Number.isFinite(made) ? shortDate(made) : promise.createdAt}
          </time>
          {runId !== null && runHref !== undefined && (
            <>
              <span className="text-muted">· made in run</span>
              <RunChip runId={runId} to={runHref(runId)} />
            </>
          )}
        </dd>
        <dt className="text-muted">Due</dt>
        <dd className={`text-right tabular-nums ${due.late ? 'text-warn-fg' : ''}`}>
          {promise.dueAt !== null ? (
            <time dateTime={promise.dueAt} title={formatDateTime(promise.dueAt)}>
              {due.text}
            </time>
          ) : (
            due.text
          )}
        </dd>
        <dt className="text-muted">Last progress</dt>
        <dd className="text-right tabular-nums">
          <time dateTime={promise.progressAt} title={formatDateTime(promise.progressAt)}>
            {lastMovedText(promise.progressAt, now)}
          </time>
          {promise.heartbeatAt !== null && (
            <span className="text-muted">
              {' '}
              · worked on {relativeTime(promise.heartbeatAt, now)}
            </span>
          )}
        </dd>
      </dl>
      {state === 'confirm_drop' ? (
        <div
          role="group"
          aria-label="Confirm drop"
          className="flex flex-col gap-2.5 rounded-lg border border-bad/30 bg-bad/10 p-3 text-[13px]"
        >
          <p>
            Drop it? {name} will stop working on it and won’t bring it up again. It is archived
            (kept, not deleted){promise.person !== null ? `; ${who} won’t be told` : ''}.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger"
              onClick={onConfirmDrop}
            >
              <IconClose className="size-3.5" />
              Drop promise
            </button>
            <button type="button" className="y-btn" data-size="sm" onClick={onCancelDrop}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={state === 'busy'}
            onClick={onClose}
          >
            <IconCheck className="size-3.5" />
            Close · done
          </button>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            disabled={state === 'busy'}
            onClick={onDrop}
          >
            <IconClose className="size-3.5" />
            Drop
          </button>
        </div>
      )}
      {outcome}
    </li>
  );
}
