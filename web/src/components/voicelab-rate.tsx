import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage, getJson, putJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  blindReportSchema,
  initialOrder,
  ratingProgress,
  ratingSchema,
  ratingsSchema,
  rankingReducer,
  RATING_MAX_NOTE,
  voicelabKeys,
  type Rating,
  type RankingAction,
  type ReportCell,
  type ReportSituation,
} from '../lib/voicelab';
import { Badge, EmptyState, ErrorState, Meter, Spinner } from './ui';
import { usePersonaName } from '../lib/persona-name';

/**
 * One situation of the blind report: when it happened, the last lines before it (the person and
 * the persona), the owner's turn and what to look for. What the persona actually answered is folded away by
 * default so it does not steer the ranking. Every value is rendered as text.
 */
export function SituationView({
  situation,
  showReference,
  onToggleReference,
}: {
  situation: ReportSituation;
  showReference: boolean;
  onToggleReference: () => void;
}) {
  const referenceId = useId();
  const name = usePersonaName();
  const when = [situation.date, situation.time].filter((x) => x !== null).join(' ');
  return (
    <section className="flex flex-col gap-3" aria-label="Situation">
      {when !== '' && <p className="text-xs text-zinc-500">{when}</p>}
      {situation.history.length > 0 && (
        <ol className="flex flex-col gap-1.5" aria-label="Earlier messages">
          {situation.history.map((line, i) => (
            <li
              key={i}
              className={`max-w-[85%] rounded-lg px-3 py-1.5 ${
                line.from === 'yuki'
                  ? 'self-start bg-accent-50 dark:bg-accent-900/30'
                  : 'self-end bg-zinc-100 dark:bg-zinc-800'
              }`}
            >
              <span className="block text-xs text-zinc-500">
                {line.from === 'yuki' ? name : 'You'}
                {line.at !== null ? ` · ${line.at}` : ''}
              </span>
              <span className="pre font-sans text-sm">{line.text}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="rounded-lg border border-accent-200 bg-white px-3 py-2 dark:border-accent-900 dark:bg-zinc-900">
        <span className="label block">Your turn</span>
        <span className="pre font-sans text-sm">{situation.turn}</span>
      </div>
      {situation.lookFor.trim() !== '' && (
        <p className="text-zinc-600 dark:text-zinc-400">
          <span className="font-medium">Look for: </span>
          {situation.lookFor}
        </p>
      )}
      {situation.reference !== null && (
        <div>
          <button
            type="button"
            className="text-xs font-medium text-accent-700 underline dark:text-accent-300"
            aria-expanded={showReference}
            aria-controls={referenceId}
            onClick={onToggleReference}
          >
            {showReference ? 'Hide what she actually said' : 'Show what she actually said'}
          </button>
          {showReference && (
            <p
              id={referenceId}
              className="pre mt-1 rounded-md bg-zinc-100 px-3 py-2 font-sans text-sm dark:bg-zinc-800"
            >
              {situation.reference}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The candidate replies in the current ranking, best first. Reorder by dragging, with the
 * Up/Down buttons, or with Alt+↑/↓ on a focused reply; each move is announced. Every value is
 * rendered as text.
 */
export function RankingList({
  cells,
  order,
  onAction,
}: {
  cells: readonly ReportCell[];
  order: readonly string[];
  onAction: (a: RankingAction) => void;
}) {
  const byLabel = new Map(cells.map((c) => [c.label, c]));
  const items = useRef(new Map<string, HTMLLIElement>());
  const [announce, setAnnounce] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const pendingFocus = useRef<string | null>(null);

  // Keep the keyboard focus on a reply after moving it (once the new order is rendered).
  useEffect(() => {
    const label = pendingFocus.current;
    if (label === null) return;
    pendingFocus.current = null;
    items.current.get(label)?.focus();
  }, [order]);

  const move = (label: string, delta: number, keepFocus: boolean): void => {
    const from = order.indexOf(label);
    const to = Math.max(0, Math.min(order.length - 1, from + delta));
    if (from < 0 || to === from) return;
    onAction({ type: 'move', label, delta });
    setAnnounce(`${label} moved to place ${String(to + 1)} of ${String(order.length)}.`);
    if (keepFocus) pendingFocus.current = label;
  };

  const onKey = (label: string) => (e: KeyboardEvent<HTMLLIElement>) => {
    if (e.target !== e.currentTarget || !e.altKey) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(label, -1, true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(label, 1, true);
    }
  };

  const onDrop = (index: number) => (e: DragEvent<HTMLLIElement>) => {
    e.preventDefault();
    const label = e.dataTransfer.getData('text/plain');
    setDragging(null);
    if (!order.includes(label)) return;
    onAction({ type: 'moveTo', label, index });
    setAnnounce(`${label} moved to place ${String(index + 1)} of ${String(order.length)}.`);
  };

  return (
    <div>
      <p className="mb-2 text-xs text-zinc-500">
        Best first. Drag a reply, use the arrows, or focus a reply and press Alt+↑ / Alt+↓.
      </p>
      <ol className="flex flex-col gap-2" aria-label="Replies, best first">
        {order.map((label, i) => {
          const c = byLabel.get(label);
          if (c === undefined) return null;
          return (
            <li
              key={label}
              ref={(el) => {
                if (el === null) items.current.delete(label);
                else items.current.set(label, el);
              }}
              tabIndex={0}
              draggable
              aria-label={`Place ${String(i + 1)}: reply ${label}`}
              onKeyDown={onKey(label)}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', label);
                e.dataTransfer.effectAllowed = 'move';
                setDragging(label);
              }}
              onDragEnd={() => {
                setDragging(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={onDrop(i)}
              className={`flex gap-3 rounded-lg border bg-white p-3 dark:bg-zinc-900 ${
                dragging === label
                  ? 'border-accent-500 opacity-60'
                  : 'border-zinc-200 dark:border-zinc-800'
              } cursor-grab`}
            >
              <div className="flex shrink-0 flex-col items-center gap-1">
                <span className="text-lg font-semibold tabular-nums text-zinc-400">{i + 1}</span>
                <Badge tone="accent">{label}</Badge>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {c.failed ? (
                  <p className="text-red-700 dark:text-red-300">This reply failed.</p>
                ) : (
                  <p className="pre font-sans text-sm">{c.reply}</p>
                )}
                {(c.mood !== null || c.expression !== null) && (
                  <p className="text-xs text-zinc-500">
                    {[c.mood, c.expression].filter((x) => x !== null).join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <button
                  type="button"
                  className="btn px-2 py-0.5 text-xs"
                  aria-label={`Move ${label} up`}
                  disabled={i === 0}
                  onClick={() => {
                    move(label, -1, false);
                  }}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn px-2 py-0.5 text-xs"
                  aria-label={`Move ${label} down`}
                  disabled={i === order.length - 1}
                  onClick={() => {
                    move(label, 1, false);
                  }}
                >
                  ↓
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

/** Ranks one situation: the situation, the ranking, a note and save. */
function SituationRater({
  runId,
  situation,
  rating,
  index,
  total,
  onSaved,
  onPrevious,
  onNext,
}: {
  runId: string;
  situation: ReportSituation;
  rating: Rating | undefined;
  index: number;
  total: number;
  onSaved: () => void;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const auth = useAuth();
  const [state, dispatch] = useReducer(rankingReducer, undefined, () => ({
    order: initialOrder(situation, rating),
    dirty: false,
  }));
  const [note, setNote] = useState(rating?.note ?? '');
  const [showReference, setShowReference] = useState(false);
  const noteId = useId();
  const changed = state.dirty || note.trim() !== (rating?.note ?? '');

  const save = useMutation({
    mutationFn: () =>
      putJson(
        `/admin/voicelab/runs/${encodeURIComponent(runId)}/ratings/${encodeURIComponent(situation.id)}`,
        { order: state.order, note: note.trim() === '' ? null : note.trim() },
        ratingSchema,
        auth.csrfToken,
      ),
    onSuccess: (saved) => {
      dispatch({ type: 'reset', order: saved.order });
      onSaved();
    },
  });

  const saveAndGo = (go: (() => void) | null): void => {
    if (rating !== undefined && !changed) {
      go?.();
      return;
    }
    save.mutate(undefined, {
      onSuccess: () => {
        go?.();
      },
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">
          Situation {index + 1} of {total}
        </h2>
        {rating !== undefined && !changed ? (
          <Badge tone="good">rated</Badge>
        ) : changed && rating !== undefined ? (
          <Badge tone="warn">changed, not saved</Badge>
        ) : (
          <Badge>not rated</Badge>
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <SituationView
          situation={situation}
          showReference={showReference}
          onToggleReference={() => {
            setShowReference(!showReference);
          }}
        />
        <div className="flex flex-col gap-3">
          <RankingList cells={situation.cells} order={state.order} onAction={dispatch} />
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="label">
              Note (optional)
            </label>
            <textarea
              id={noteId}
              rows={2}
              maxLength={RATING_MAX_NOTE}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
              placeholder="Why this order"
            />
          </div>
          {save.isError && (
            <p role="alert" className="text-red-700 dark:text-red-300">
              {errorMessage(save.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              disabled={onPrevious === null || save.isPending}
              onClick={() => {
                onPrevious?.();
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn"
              disabled={save.isPending || (rating !== undefined && !changed)}
              onClick={() => {
                saveAndGo(null);
              }}
            >
              {save.isPending ? 'Saving…' : 'Save ranking'}
            </button>
            <button
              type="button"
              className="btn btn-primary ml-auto"
              disabled={save.isPending || onNext === null}
              onClick={() => {
                saveAndGo(onNext);
              }}
            >
              {rating !== undefined && !changed ? 'Next' : 'Save and next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Blind rating of a run: one situation at a time (from `?s=`), progress, previous and next.
 * The labels and their order come from the report; the variants stay hidden until every
 * situation is rated.
 */
export function RatePanel({ runId }: { runId: string }) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const report = useQuery({
    queryKey: voicelabKeys.report(runId),
    queryFn: ({ signal }) =>
      getJson(
        `/admin/voicelab/runs/${encodeURIComponent(runId)}/report`,
        blindReportSchema,
        {},
        signal,
      ),
    staleTime: Infinity,
  });
  const ratings = useQuery({
    queryKey: voicelabKeys.ratings(runId),
    queryFn: ({ signal }) =>
      getJson(
        `/admin/voicelab/runs/${encodeURIComponent(runId)}/ratings`,
        ratingsSchema,
        {},
        signal,
      ),
  });

  if (report.isPending || ratings.isPending) return <Spinner />;
  if (report.isError)
    return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  if (ratings.isError)
    return <ErrorState error={ratings.error} onRetry={() => void ratings.refetch()} />;
  const situations = report.data.situations;
  if (situations.length === 0) return <EmptyState>This run has no situations to rate.</EmptyState>;

  const progress = ratingProgress(report.data, ratings.data.items);
  const raw = Number(params.get('s'));
  const index =
    Number.isInteger(raw) && raw >= 1 && raw <= situations.length
      ? raw - 1
      : (progress.firstUnrated ?? 0);
  const situation = situations[index];
  if (situation === undefined) return null;
  const go = (i: number) => () => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('s', String(i + 1));
        return next;
      },
      { replace: true },
    );
  };
  const rating = ratings.data.items.find((r) => r.situation === situation.id);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-48">
          <Meter
            value={progress.rated}
            max={progress.total}
            label={`${String(progress.rated)} of ${String(progress.total)} situations rated`}
          />
        </div>
        <span className="text-zinc-600 dark:text-zinc-400">
          {progress.rated} of {progress.total} rated
        </span>
        {progress.rated === progress.total && (
          <Link
            to={`/voicelab/runs/${encodeURIComponent(runId)}?view=results`}
            className="btn btn-primary ml-auto"
          >
            See the results
          </Link>
        )}
      </div>
      <SituationRater
        key={`${situation.id}:${String(rating?.updatedAt ?? 0)}`}
        runId={runId}
        situation={situation}
        rating={rating}
        index={index}
        total={situations.length}
        onSaved={() => {
          void qc.invalidateQueries({ queryKey: voicelabKeys.ratings(runId) });
          void qc.invalidateQueries({ queryKey: voicelabKeys.runs });
        }}
        onPrevious={index > 0 ? go(index - 1) : null}
        onNext={index < situations.length - 1 ? go(index + 1) : null}
      />
    </div>
  );
}
