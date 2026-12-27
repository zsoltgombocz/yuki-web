import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isRouteUnsupported } from '../lib/core-support';
import { shortDateTime } from '../lib/mind';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import {
  changeNoteProblem,
  flaggedCount,
  groupProductions,
  latestRevision,
  markTone,
  mixRows,
  NEW_PITCH_MAX,
  NEW_TITLE_MAX,
  newProductionBody,
  newProductionProblem,
  percent,
  previousRevision,
  PRODUCTION_NEW_PATH,
  PRODUCTION_REVIEW_PATH,
  productionDetailQuery,
  productionIdFromNewMessage,
  productionKeys,
  PRODUCTIONS_MIN_CORE,
  REVIEW_NOTE_MAX,
  reviewActions,
  reviewBody,
  reviewLines,
  reviewPhase,
  safeHref,
  scriptLinesText,
  sourceAnchor,
  startNoteProblem,
  stateLabel,
  stateTone,
  verdictFlagged,
  verdictTone,
  waitsForOwner,
  waitsForStart,
  type Production,
  type ProductionEvent,
  type ProductionList,
  type ProductionRevision,
  type ProductionSource,
  type ProductionSummary,
  type ReviewDecision,
} from '../lib/productions';
import { useAdminRequest } from './admin-requests';
import { FileDiffView } from './diff-view';
import { costText } from './kit/cost';
import { TableMessage } from './kit/data-table';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * The Productions page's parts: the queue (waiting for you first), the format mix against the
 * owner's target, and one production's detail with its script review, revisions, state changes
 * and the review buttons (a `production_review` request). Every text is the model's or comes
 * from the web: rendered as React text only, never as markup; a source URL is a link only when
 * it is http(s).
 */

/** A local date and time with the exact time on hover. */
function LocalTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={iso} className="tabular-nums">
      {shortDateTime(iso)}
    </time>
  );
}

/** The note shown when the core is older than productions. */
export function ProductionsNeedNewerCore() {
  return (
    <section className="y-card p-4">
      <p className="text-[13px] text-muted">
        Productions needs {PRODUCTIONS_MIN_CORE}. Update yuki-core to see her video productions
        here.
      </p>
    </section>
  );
}

/** A state as a badge. */
export function StateBadge({ state }: { state: string }) {
  return <StatusBadge tone={stateTone(state)} label={stateLabel(state)} />;
}

/** One production in the queue: title, format, state, revision, cost and when it last moved. */
export function ProductionRow({
  item,
  now,
  selected,
  onOpen,
}: {
  item: ProductionSummary;
  now: number;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        className={`flex w-full flex-col gap-1 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-raised ${selected ? 'bg-raised' : ''}`}
        onClick={() => {
          onOpen(item.id);
        }}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
            {item.title === '' ? '(untitled)' : item.title}
          </span>
          <StateBadge state={item.state} />
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted">
          <span>{item.format ?? 'no format yet'}</span>
          <span className="tabular-nums">
            rev {String(item.revision)}
            {item.approvedRevision !== null && ` · approved rev ${String(item.approvedRevision)}`}
          </span>
          <span className="tabular-nums">{costText(item.costUsd)}</span>
          <span className="ml-auto">
            updated <RelTime iso={item.updatedAt} now={now} />
          </span>
        </span>
        {item.failure !== null && item.failure !== '' && (
          <span className="text-[12px] break-words text-bad-fg">{item.failure}</span>
        )}
      </button>
    </li>
  );
}

/** The format mix of the last productions against the owner's target (only with a target). */
export function FormatMix({
  formatMix,
  targetMix,
}: Pick<ProductionList, 'formatMix' | 'targetMix'>) {
  const rows = mixRows(formatMix, targetMix);
  if (rows.length === 0) return null;
  return (
    <section className="y-card p-4" aria-label="Format mix">
      <h2 className="mb-1 text-[13px] font-semibold">Format mix</h2>
      <p className="mb-3 text-[12px] text-muted">
        The formats of her last productions against your target in formats.yaml (a hint for her,
        never enforced).
      </p>
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            <th scope="col" className="py-1 font-normal">
              Format
            </th>
            <th scope="col" className="w-1/2 py-1 font-normal">
              Now <span className="sr-only">against the target</span>
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Now
            </th>
            <th scope="col" className="py-1 text-right font-normal">
              Target
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.format} className="border-t border-line">
              <th scope="row" className="py-1.5 pr-2 text-left font-medium break-words">
                {r.format}
              </th>
              <td className="py-1.5">
                <svg
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className="h-2 w-full"
                  aria-hidden="true"
                >
                  <rect className="y-bar-track" x="0" y="1" width="100" height="4" rx="2" />
                  <rect
                    className="fill-brand"
                    x="0"
                    y="1"
                    width={Math.min(100, Math.max(0, r.actual * 100))}
                    height="4"
                    rx="2"
                  />
                  {r.target !== null && (
                    <rect
                      className="fill-fg"
                      x={Math.min(99.4, Math.max(0, r.target * 100 - 0.3))}
                      y="0"
                      width="0.6"
                      height="6"
                    />
                  )}
                </svg>
              </td>
              <td className="py-1.5 text-right tabular-nums">{percent(r.actual)}</td>
              <td className="py-1.5 text-right text-muted tabular-nums">
                {r.target === null ? '–' : percent(r.target)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** The queue: grouped by state, "Waiting for you" first and counted; an empty state. */
export function ProductionQueue({
  list,
  now,
  selectedId,
  onOpen,
}: {
  list: ProductionList;
  now: number;
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  if (list.items.length === 0)
    return (
      <section className="y-card">
        <TableMessage
          icon="empty"
          title="No productions yet"
          text="A video idea you accept (on the Content page) or a new video of your own shows up here. Once you start it, she researches it and writes a script for your review."
        />
      </section>
    );
  const waiting = list.items.filter((p) => waitsForOwner(p.state)).length;
  const toStart = list.items.filter((p) => waitsForStart(p.state)).length;
  return (
    <div className="flex flex-col gap-4">
      <p className="flex flex-wrap gap-x-3 text-[13px]" aria-live="polite">
        {waiting === 0 ? (
          <span className="text-muted">Nothing waits for your review.</span>
        ) : (
          <span className="font-semibold">
            {String(waiting)} {waiting === 1 ? 'production waits' : 'productions wait'} for your
            review
          </span>
        )}
        {toStart > 0 && (
          <span className="font-semibold">
            {String(toStart)} accepted {toStart === 1 ? 'idea waits' : 'ideas wait'} for you to
            start
          </span>
        )}
      </p>
      {groupProductions(list.items).map((g) => (
        <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
          <h2 className="text-[13px] font-semibold">
            {g.title} <span className="font-normal text-muted tabular-nums">{g.items.length}</span>
          </h2>
          <ul className="y-card overflow-hidden">
            {g.items.map((p) => (
              <ProductionRow
                key={p.id}
                item={p}
                now={now}
                selected={selectedId === p.id}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A source's URL: a plain external link when it is http(s), text otherwise. */
export function SourceUrl({ url }: { url: string }) {
  const href = safeHref(url);
  if (href === null) return <span className="font-mono text-[11.5px] break-all">{url}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-[11.5px] break-all text-brand-fg underline"
    >
      {url}
    </a>
  );
}

/** The sources list, each with an anchor the lines link to. */
function SourceList({
  productionId,
  sources,
}: {
  productionId: string;
  sources: readonly ProductionSource[];
}) {
  if (sources.length === 0) return <p className="text-[12.5px] text-muted">No sources.</p>;
  return (
    <ol className="flex flex-col gap-2">
      {sources.map((s) => (
        <li
          key={s.id}
          id={sourceAnchor(productionId, s.id)}
          className="flex flex-col gap-0.5 rounded-lg border border-line px-3 py-2"
        >
          <span className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="y-badge" data-tone="quiet">
              {s.id}
            </span>
            <span className="min-w-0 font-medium break-words">
              {s.title === '' ? '(no title)' : s.title}
            </span>
          </span>
          <SourceUrl url={s.url} />
          {s.note !== '' && (
            <span className="text-[12px] break-words whitespace-pre-wrap text-muted">{s.note}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A small heading inside the script review. */
function Sub({ children }: { children: string }) {
  return <h4 className="mt-4 mb-1.5 text-[12.5px] font-semibold">{children}</h4>;
}

/**
 * The script review of one revision: each line with its mark, its sources (linking to the sources
 * list) and its fact check (weak and unsupported stand out); the scenes; on-screen text, captions
 * and her review notes; the sources; and the filters (categories only, and a warning when some
 * check could not run).
 */
export function ScriptReview({
  productionId,
  revision,
}: {
  productionId: string;
  revision: ProductionRevision;
}) {
  const pkg = revision.package;
  const lines = reviewLines(revision);
  const flagged = flaggedCount(revision);
  return (
    <div
      className="flex flex-col text-[13px]"
      aria-label={`Script, revision ${String(revision.revision)}`}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-muted">Working title</dt>
        <dd className="break-words">{pkg.workingTitle}</dd>
        <dt className="text-muted">Format</dt>
        <dd className="break-words">
          {pkg.format}
          {pkg.targetSeconds !== null && ` · about ${String(pkg.targetSeconds)} s`}
        </dd>
        <dt className="text-muted">Core idea</dt>
        <dd className="break-words whitespace-pre-wrap">{pkg.coreIdea}</dd>
        <dt className="text-muted">Takeaway</dt>
        <dd className="break-words whitespace-pre-wrap">{pkg.takeaway}</dd>
      </dl>

      <Sub>Lines</Sub>
      {revision.check === null ? (
        <p className="mb-1 text-[12px] text-muted">The fact check has not run yet.</p>
      ) : (
        (flagged.weak > 0 || flagged.unsupported > 0) && (
          <p className="mb-1 text-[12px] text-warn-fg" role="note">
            {flagged.unsupported > 0 && `${String(flagged.unsupported)} unsupported`}
            {flagged.unsupported > 0 && flagged.weak > 0 && ' · '}
            {flagged.weak > 0 && `${String(flagged.weak)} weak`} fact line
            {flagged.weak + flagged.unsupported === 1 ? '' : 's'}
          </p>
        )
      )}
      <ol className="flex flex-col gap-1.5">
        {lines.map((l) => {
          const flag = l.check !== null && verdictFlagged(l.check.verdict);
          return (
            <li
              key={l.index}
              data-verdict={l.check?.verdict}
              className={`flex flex-col gap-1 rounded-lg border px-3 py-2 ${
                l.check?.verdict === 'unsupported'
                  ? 'border-bad/50 bg-bad/10'
                  : flag
                    ? 'border-warn/50 bg-warn/10'
                    : 'border-line'
              }`}
            >
              <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                <span className="tabular-nums">{String(l.index + 1)}</span>
                <StatusBadge tone={markTone(l.line.mark)} label={l.line.mark} />
                {l.check !== null && (
                  <StatusBadge
                    tone={verdictTone(l.check.verdict)}
                    label={l.check.verdict}
                    title="Fact check"
                  />
                )}
                {l.sources.map((s) =>
                  s.known ? (
                    <a
                      key={s.id}
                      href={`#${sourceAnchor(productionId, s.id)}`}
                      className="font-mono text-brand-fg hover:underline"
                    >
                      [{s.id}]
                    </a>
                  ) : (
                    <span key={s.id} className="font-mono text-bad-fg" title="No such source">
                      [{s.id}?]
                    </span>
                  ),
                )}
              </span>
              <span className="break-words whitespace-pre-wrap">{l.line.text}</span>
              {l.check !== null && l.check.reason !== '' && (
                <span
                  className={`text-[12px] break-words whitespace-pre-wrap ${flag ? 'text-fg' : 'text-muted'}`}
                >
                  {l.check.reason}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <Sub>Scenes</Sub>
      {pkg.scenes.length === 0 ? (
        <p className="text-[12.5px] text-muted">No scenes.</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {pkg.scenes.map((s, i) => (
            <li key={i} className="flex flex-col gap-0.5 rounded-lg border border-line px-3 py-2">
              <span className="text-[11.5px] text-muted tabular-nums">
                Scene {String(i + 1)}
                {s.lines.length > 0 &&
                  ` · line${s.lines.length === 1 ? '' : 's'} ${s.lines.map((n) => String(n + 1)).join(', ')}`}
                {s.seconds !== null && ` · ${String(s.seconds)} s`}
              </span>
              <span className="break-words whitespace-pre-wrap">
                <span className="label mr-1.5">Performance</span>
                {s.performance}
              </span>
              <span className="break-words whitespace-pre-wrap">
                <span className="label mr-1.5">Visual</span>
                {s.visual}
              </span>
              {s.assets.length > 0 && (
                <span className="break-words">
                  <span className="label mr-1.5">Assets</span>
                  {s.assets.join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      <Sub>On-screen text</Sub>
      {pkg.onScreenText.length === 0 ? (
        <p className="text-[12.5px] text-muted">None.</p>
      ) : (
        <ul className="list-disc pl-5">
          {pkg.onScreenText.map((t, i) => (
            <li key={i} className="break-words whitespace-pre-wrap">
              {t}
            </li>
          ))}
        </ul>
      )}

      <Sub>Captions</Sub>
      <p className="break-words whitespace-pre-wrap">{pkg.captions === '' ? '–' : pkg.captions}</p>

      {pkg.reviewNotes !== '' && (
        <>
          <Sub>Her notes for your review</Sub>
          <p className="break-words whitespace-pre-wrap">{pkg.reviewNotes}</p>
        </>
      )}

      <Sub>Sources</Sub>
      <SourceList productionId={productionId} sources={pkg.sources} />

      <Sub>Filters</Sub>
      {revision.filter === null ? (
        <p className="text-[12.5px] text-muted">The filters have not run yet.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {revision.filter.unchecked && (
            <p
              className="rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-[12.5px]"
              role="note"
            >
              Unchecked: some filter could not run on this revision. Read it with extra care.
            </p>
          )}
          {revision.filter.hits.length === 0 ? (
            <p className="text-[12.5px] text-muted">
              {revision.filter.ok ? 'No filter hits.' : 'Not passed, without a named category.'}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5" aria-label="Filter hits">
              {revision.filter.hits.map((h, i) => (
                <li key={i}>
                  <StatusBadge tone="bad" label={`${h.layer}: ${h.category}`} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The state changes, newest first: who, from → to, why and when. */
export function ProductionEvents({ events }: { events: readonly ProductionEvent[] }) {
  if (events.length === 0) return <p className="text-[12.5px] text-muted">No changes yet.</p>;
  const sorted = [...events].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || b.id - a.id);
  return (
    <ol className="flex flex-col" aria-label="State changes">
      {sorted.map((e) => (
        <li key={e.id} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
          <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <LocalTime iso={e.ts} />
            <span className="y-badge" data-tone="quiet">
              {e.actor === 'yuki' ? 'her' : e.actor === 'owner' ? 'you' : e.actor}
            </span>
            <span className="text-fg">
              {e.from === null ? '' : `${stateLabel(e.from)} → `}
              {stateLabel(e.to)}
            </span>
            {e.runId !== null && (
              <Link
                to={`/runs/${encodeURIComponent(e.runId)}`}
                className="ml-auto font-mono text-brand-fg hover:underline"
              >
                run
              </Link>
            )}
          </span>
          {e.reason !== null && e.reason !== '' && (
            <span className="text-[12.5px] break-words whitespace-pre-wrap">{e.reason}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A review filed from the detail. */
interface FiledReview {
  requestId: string;
  decision: ReviewDecision;
}

/**
 * The buttons: Start (an accepted idea, waiting or deferred; an optional note of at most 2000
 * characters), Approve (in script review), Ask for changes (a required note of at most
 * 2000 characters; in script review, video review or failed) and Reject (asks to confirm; not
 * once rejected, approved or published). The filed request's status line follows; once root
 * answered, the detail and the list are read again.
 */
export function ReviewActions({ production }: { production: Pick<Production, 'id' | 'state'> }) {
  const auth = useAuth();
  const qc = useQueryClient();
  const noteId = useId();
  const allowed = reviewActions(production.state);
  const [mode, setMode] = useState<'none' | 'start' | 'changes' | 'reject'>('none');
  const [note, setNote] = useState('');
  const [filed, setFiled] = useState<FiledReview | null>(null);
  const request = useAdminRequest(filed?.requestId ?? null);
  const send = useMutation({
    mutationFn: (v: { decision: ReviewDecision; note: string }) =>
      postJson(
        PRODUCTION_REVIEW_PATH,
        reviewBody(production.id, v.decision, v.note),
        createdSchema,
        auth.csrfToken,
      ).then(({ id }) => ({ requestId: id, decision: v.decision })),
    onSuccess: (f) => {
      setFiled(f);
      setMode('none');
      setNote('');
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = reviewPhase({
    sending: send.isPending,
    filed: filed !== null,
    request: request.data,
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || (phase !== 'done' && phase !== 'refused')) return;
    if (handled.current === filed.requestId) return;
    handled.current = filed.requestId;
    void qc.invalidateQueries({ queryKey: productionKeys.all });
  }, [phase, filed, qc]);

  const busy = phase === 'sending' || phase === 'waiting';
  const problem = changeNoteProblem(note);
  const startProblem = startNoteProblem(note);
  const any = allowed.start || allowed.approve || allowed.changes || allowed.reject;

  return (
    <section className="flex flex-col gap-2" aria-label="Review">
      {send.isError && <ErrorState error={send.error} />}
      {filed !== null &&
        (request.isError ? (
          <ErrorState error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner request={request.data} />
        ))}
      {phase === 'sending' && filed === null && <SendingBanner />}
      {!any ? (
        <p className="text-[12.5px] text-muted">Nothing to review in this state.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {allowed.start && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="primary"
              aria-expanded={mode === 'start'}
              disabled={busy}
              onClick={() => {
                setMode(mode === 'start' ? 'none' : 'start');
              }}
            >
              Start
            </button>
          )}
          {allowed.approve && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="primary"
              disabled={busy}
              onClick={() => {
                send.mutate({ decision: 'approve', note: '' });
              }}
            >
              Approve
            </button>
          )}
          {allowed.changes && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              aria-expanded={mode === 'changes'}
              disabled={busy}
              onClick={() => {
                setMode(mode === 'changes' ? 'none' : 'changes');
              }}
            >
              Ask for changes
            </button>
          )}
          {allowed.reject && (
            <button
              type="button"
              className="y-btn"
              data-size="sm"
              data-variant="danger"
              disabled={busy}
              onClick={() => {
                setMode('reject');
              }}
            >
              Reject
            </button>
          )}
        </div>
      )}
      {mode === 'start' && allowed.start && (
        <form
          className="flex flex-col gap-1.5"
          aria-label="Start this production"
          onSubmit={(e) => {
            e.preventDefault();
            if (startProblem === null) send.mutate({ decision: 'start', note });
          }}
        >
          <label htmlFor={noteId} className="text-[12.5px] font-medium">
            A note for her (optional)
          </label>
          <textarea
            id={noteId}
            rows={3}
            maxLength={REVIEW_NOTE_MAX}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            className="y-control w-full resize-y py-1.5 text-[13px]"
            placeholder="Anything she should keep in mind while she researches it."
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="tabular-nums">
              {String(note.length)} / {String(REVIEW_NOTE_MAX)}
            </span>
            {startProblem !== null && <span className="text-bad-fg">{startProblem}</span>}
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setMode('none');
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="y-btn"
                data-size="sm"
                data-variant="primary"
                disabled={busy || startProblem !== null}
              >
                Start research
              </button>
            </span>
          </div>
        </form>
      )}
      {mode === 'changes' && allowed.changes && (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem === null) send.mutate({ decision: 'changes', note });
          }}
        >
          <label htmlFor={noteId} className="text-[12.5px] font-medium">
            What should she change?
          </label>
          <textarea
            id={noteId}
            rows={4}
            maxLength={REVIEW_NOTE_MAX}
            required
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            className="y-control w-full resize-y py-1.5 text-[13px]"
            placeholder="Her next revision gets this as your instruction."
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="tabular-nums">
              {String(note.length)} / {String(REVIEW_NOTE_MAX)}
            </span>
            {note !== '' && problem !== null && <span className="text-bad-fg">{problem}</span>}
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setMode('none');
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="y-btn"
                data-size="sm"
                data-variant="primary"
                disabled={busy || problem !== null}
              >
                Send the changes
              </button>
            </span>
          </div>
        </form>
      )}
      {mode === 'reject' && allowed.reject && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12.5px]"
          role="group"
          aria-label="Confirm rejecting"
        >
          <span className="min-w-0 flex-1">
            Reject this production? It ends here and she will not work on it again.
          </span>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={() => {
              setMode('none');
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="danger"
            disabled={busy}
            onClick={() => {
              send.mutate({ decision: 'reject', note: '' });
            }}
          >
            Reject production
          </button>
        </div>
      )}
    </section>
  );
}

/** The revision picker and, against the previous revision, the line-level diff. */
function Revisions({
  production,
  revisions,
}: {
  production: Production;
  revisions: readonly ProductionRevision[];
}) {
  const latest = latestRevision(revisions);
  const [picked, setPicked] = useState<number | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  if (latest === null)
    return <p className="text-[12.5px] text-muted">She has not written a script yet.</p>;
  const current = revisions.find((r) => r.revision === picked) ?? latest;
  const prev = previousRevision(revisions, current.revision);
  const ordered = [...revisions].sort((a, b) => b.revision - a.revision);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <label className="flex items-center gap-1.5">
          <span className="text-muted">Revision</span>
          <select
            className="y-control"
            value={String(current.revision)}
            onChange={(e) => {
              setPicked(Number(e.target.value));
            }}
          >
            {ordered.map((r) => (
              <option key={r.revision} value={String(r.revision)}>
                {`rev ${String(r.revision)}${r.revision === latest.revision ? ' (latest)' : ''}${r.revision === production.approvedRevision ? ' (approved)' : ''}`}
              </option>
            ))}
          </select>
        </label>
        <span className="text-muted">
          written <LocalTime iso={current.createdAt} />
        </span>
        {current.runId !== null && (
          <Link
            to={`/runs/${encodeURIComponent(current.runId)}`}
            className="text-brand-fg hover:underline"
          >
            run
          </Link>
        )}
        {prev !== null && (
          <button
            type="button"
            className="y-btn ml-auto"
            data-size="sm"
            aria-expanded={showDiff}
            onClick={() => {
              setShowDiff(!showDiff);
            }}
          >
            {showDiff ? 'Hide changes' : `Changes since rev ${String(prev.revision)}`}
          </button>
        )}
      </div>
      {showDiff && prev !== null && (
        <FileDiffView
          name="Script lines"
          before={scriptLinesText(prev)}
          after={scriptLinesText(current)}
          defaultLayout="inline"
          labels={{
            before: `rev ${String(prev.revision)}`,
            after: `rev ${String(current.revision)}`,
          }}
        />
      )}
      <ScriptReview productionId={production.id} revision={current} />
    </div>
  );
}

/** One production: header, review buttons, the script review of a revision and its changes. */
export function ProductionPanel({ id }: { id: string }) {
  const q = useQuery(productionDetailQuery(id));
  // A 503 means the core has no productions; a 404 is either an older core or a production that
  // is gone, so it says both.
  if (q.isError && isRouteUnsupported(q.error))
    return (
      <section className="flex flex-col gap-2">
        <p className="text-[13px] text-muted">
          No such production here. Productions needs {PRODUCTIONS_MIN_CORE}.
        </p>
      </section>
    );
  if (q.isPending)
    return <div className="y-skeleton h-60 w-full" aria-label="Loading the production" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { production: p, revisions, events } = q.data;
  return <ProductionDetailView production={p} revisions={revisions} events={events} />;
}

/** The detail as rendered from data (the panel's body; tests render it directly). */
export function ProductionDetailView({
  production: p,
  revisions,
  events,
}: {
  production: Production;
  revisions: readonly ProductionRevision[];
  events: readonly ProductionEvent[];
}) {
  return (
    <article className="flex flex-col gap-4" aria-label={`Production ${p.title}`}>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 text-[17px] font-semibold break-words">
            {p.title === '' ? '(untitled)' : p.title}
          </h2>
          <StateBadge state={p.state} />
        </div>
        {p.pitch !== '' && (
          <p className="text-[13.5px] break-words whitespace-pre-wrap">{p.pitch}</p>
        )}
        <p className="flex flex-wrap gap-x-3 text-[12px] text-muted">
          <span>{p.format ?? 'no format yet'}</span>
          <span className="tabular-nums">rev {String(p.revision)}</span>
          {p.approvedRevision !== null && (
            <span className="tabular-nums">approved rev {String(p.approvedRevision)}</span>
          )}
          <span className="tabular-nums">{costText(p.costUsd)}</span>
          <span>
            started <LocalTime iso={p.createdAt} />
          </span>
        </p>
        {p.failure !== null && p.failure !== '' && (
          <p
            className="rounded-lg border border-bad/50 bg-bad/10 px-3 py-2 text-[12.5px] break-words whitespace-pre-wrap"
            role="note"
          >
            <span className="font-semibold">Failed: </span>
            {p.failure}
          </p>
        )}
        {p.note !== null && p.note !== '' && (
          <p className="rounded-lg border border-line px-3 py-2 text-[12.5px] break-words whitespace-pre-wrap">
            <span className="label mr-1.5">Your last note</span>
            {p.note}
          </p>
        )}
        {waitsForStart(p.state) && (
          <p className="text-[12px] text-muted">
            This idea waits for you to start it: nothing is researched for a video before you do.
          </p>
        )}
        {p.state === 'producing' && (
          <p className="text-[12px] text-muted">
            The script is approved. Video production is not built yet, so it waits here.
          </p>
        )}
      </header>

      <ReviewActions key={p.id} production={p} />

      <section className="flex flex-col gap-2" aria-label="Script">
        <h3 className="text-[13px] font-semibold">Script</h3>
        <Revisions key={p.id} production={p} revisions={revisions} />
      </section>

      {p.research !== null && p.research !== '' && (
        <details className="rounded-lg border border-line px-3 py-2">
          <summary className="cursor-pointer text-[12.5px] font-medium">Her research</summary>
          <p className="mt-2 text-[12.5px] break-words whitespace-pre-wrap">{p.research}</p>
          {p.sources.length > 0 && (
            <div className="mt-2">
              <SourceList productionId={`${p.id}-research`} sources={p.sources} />
            </div>
          )}
        </details>
      )}

      <section className="flex flex-col gap-1" aria-label="History">
        <h3 className="text-[13px] font-semibold">History</h3>
        <ProductionEvents events={events} />
      </section>
    </article>
  );
}

/** A new video filed from the page. */
interface FiledNew {
  requestId: string;
  title: string;
}

/**
 * The "New video" form: a title and what it should be about, filed as a `production_new`
 * request (no authenticator code: it only starts research and publishes nothing). Its status line
 * follows; once root answered, the list is read again and a started production can be opened.
 */
export function NewProductionForm({ onOpen }: { onOpen: (id: string) => void }) {
  const auth = useAuth();
  const qc = useQueryClient();
  const titleId = useId();
  const pitchId = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [pitch, setPitch] = useState('');
  const [filed, setFiled] = useState<FiledNew | null>(null);
  const request = useAdminRequest(filed?.requestId ?? null);
  const send = useMutation({
    mutationFn: (v: { title: string; pitch: string }) =>
      postJson(
        PRODUCTION_NEW_PATH,
        newProductionBody(v.title, v.pitch),
        createdSchema,
        auth.csrfToken,
      ).then(({ id }) => ({ requestId: id, title: v.title.trim() })),
    onSuccess: (f) => {
      setFiled(f);
      setOpen(false);
      setTitle('');
      setPitch('');
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = reviewPhase({
    sending: send.isPending,
    filed: filed !== null,
    request: request.data,
  });
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (filed === null || (phase !== 'done' && phase !== 'refused')) return;
    if (handled.current === filed.requestId) return;
    handled.current = filed.requestId;
    void qc.invalidateQueries({ queryKey: productionKeys.all });
  }, [phase, filed, qc]);
  const busy = phase === 'sending' || phase === 'waiting';
  const problem = newProductionProblem(title, pitch);
  const started =
    request.data?.status === 'applied' && request.data.result !== null
      ? productionIdFromNewMessage(request.data.result.message)
      : null;

  return (
    <section className="flex flex-col gap-2" aria-label="New video">
      {send.isError && <ErrorState error={send.error} />}
      {filed !== null &&
        (request.isError ? (
          <ErrorState error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner
            request={request.data}
            aside={<span className="truncate">{filed.title}</span>}
          />
        ))}
      {started !== null && (
        <p className="text-[12.5px]">
          She starts researching it.{' '}
          <button
            type="button"
            className="text-brand-fg hover:underline"
            onClick={() => {
              onOpen(started);
            }}
          >
            Open the production
          </button>
        </p>
      )}
      {!open ? (
        <div>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={busy}
            onClick={() => {
              setOpen(true);
            }}
          >
            New video
          </button>
        </div>
      ) : (
        <form
          className="y-card flex flex-col gap-2 p-4"
          aria-label="A new video on your topic"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem === null) send.mutate({ title, pitch });
          }}
        >
          <p className="text-[12.5px] text-muted">
            A video on your own topic. She starts researching it at once and writes a script for
            your review; nothing is published by her.
          </p>
          <label htmlFor={titleId} className="text-[12.5px] font-medium">
            Title
          </label>
          <input
            id={titleId}
            type="text"
            maxLength={NEW_TITLE_MAX}
            required
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            className="y-control w-full text-[13px]"
          />
          <label htmlFor={pitchId} className="text-[12.5px] font-medium">
            What it should be about
          </label>
          <textarea
            id={pitchId}
            rows={4}
            maxLength={NEW_PITCH_MAX}
            required
            value={pitch}
            onChange={(e) => {
              setPitch(e.target.value);
            }}
            className="y-control w-full resize-y py-1.5 text-[13px]"
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span className="tabular-nums">
              {String(pitch.length)} / {String(NEW_PITCH_MAX)}
            </span>
            {(title !== '' || pitch !== '') && problem !== null && (
              <span className="text-bad-fg">{problem}</span>
            )}
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                className="y-btn"
                data-size="sm"
                data-variant="ghost"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="y-btn"
                data-size="sm"
                data-variant="primary"
                disabled={busy || problem !== null}
              >
                Start the video
              </button>
            </span>
          </div>
        </form>
      )}
    </section>
  );
}
