import type { ReactNode } from 'react';
import { formatDateTime } from '../lib/format';
import { promiseBadges, promisePersonLabel, type OpenPromise } from '../lib/promises';
import { Badge } from './ui';

/** Where a promise row is: idle, asking to confirm a drop, or with a request on its way. */
export type PromiseRowState = 'idle' | 'confirm_drop' | 'busy';

/**
 * One open promise: who it was made to, what it is, when it was made, its badges and the Close
 * and Drop buttons (Drop asks to confirm inline). Every value from the core is rendered as text.
 */
export function PromiseRow({
  promise,
  now,
  state,
  outcome,
  onClose,
  onDrop,
  onConfirmDrop,
  onCancelDrop,
}: {
  promise: OpenPromise;
  now: number;
  state: PromiseRowState;
  /** The request filed for this row, if any. */
  outcome?: ReactNode;
  onClose: () => void;
  onDrop: () => void;
  onConfirmDrop: () => void;
  onCancelDrop: () => void;
}) {
  const badges = promiseBadges(promise, now);
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={promise.person === null ? 'italic text-zinc-500' : 'font-medium'}>
          {promisePersonLabel(promise)}
        </span>
        <time dateTime={promise.createdAt} className="text-xs text-zinc-500">
          made {formatDateTime(promise.createdAt)}
        </time>
        {badges.map((b) => (
          <Badge key={b.label} tone={b.tone} title={b.title}>
            {b.label}
          </Badge>
        ))}
      </div>
      <p className="whitespace-pre-wrap break-words">{promise.content}</p>
      {state === 'confirm_drop' ? (
        <div
          role="group"
          aria-label="Confirm drop"
          className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <span>
            Drop this promise? It is archived (kept, not deleted) and no longer worked on.
          </span>
          <button
            type="button"
            className="btn btn-primary px-2 py-1 text-xs"
            onClick={onConfirmDrop}
          >
            Drop it
          </button>
          <button type="button" className="btn px-2 py-1 text-xs" onClick={onCancelDrop}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn px-2 py-1 text-xs"
            disabled={state === 'busy'}
            onClick={onClose}
          >
            Close (done)
          </button>
          <button
            type="button"
            className="btn px-2 py-1 text-xs"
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
