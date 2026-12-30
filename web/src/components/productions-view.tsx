import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { errorMessage, postJson } from '../lib/api';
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
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';
import { useNameCrumb } from '../lib/crumb';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';

/*
 * The Productions page's parts: the queue (waiting for you first), the format mix against the
 * owner's target, and one production's detail with its script review, revisions, state changes
 * and the review buttons (a `production_review` request). Every text is the model's or comes
 * from the web: rendered as React text only, never as markup; a source URL is a link only when
 * it is http(s).
 */

/** A request that could not be sent (or read back): why, and Try again where it helps. */
function SendFailed({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <p role="alert" className="y-request" data-tone="bad">
      <span className="y-request-dot" aria-hidden="true" />
      <span className="text-fg">{errorMessage(error)}</span>
      {onRetry !== undefined && (
        <button type="button" className="y-btn" data-variant="ghost" onClick={onRetry}>
          Try again
        </button>
      )}
    </p>
  );
}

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
    <EmptyCard title="This needs a newer yuki-core">
      Productions needs {PRODUCTIONS_MIN_CORE}. Update yuki-core to see her video productions here.
    </EmptyCard>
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
    <li className="y-row" data-go="true" aria-current={selected ? 'true' : undefined}>
      <div className="y-rt">
        <button
          type="button"
          className="y-t after:absolute after:inset-0 after:content-['']"
          onClick={() => {
            onOpen(item.id);
          }}
        >
          {item.title === '' ? '(untitled)' : item.title}
        </button>
        <StateBadge state={item.state} />
      </div>
      <p className="y-m y-dots flex flex-wrap gap-x-2">
        <span>{item.format ?? 'no format yet'}</span>
        <span className="tabular-nums">
          rev {String(item.revision)}
          {item.approvedRevision !== null && ` · approved rev ${String(item.approvedRevision)}`}
        </span>
        <span className="tabular-nums">{costText(item.costUsd)}</span>
        <span>
          updated <RelTime iso={item.updatedAt} now={now} />
        </span>
      </p>
      {item.failure !== null && item.failure !== '' && (
        <p className="y-err text-[13px] [overflow-wrap:anywhere]">{item.failure}</p>
      )}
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
    <section className="y-sec" aria-label="Format mix">
      <h2 className="y-h2">Format mix</h2>
      <p className="y-m">
        The formats of her last productions against your target in formats.yaml (a hint for her,
        never enforced).
      </p>
      <div className="y-card">
        <table className="y-tbl">
          <thead>
            <tr>
              <th scope="col">Format</th>
              <th scope="col" className="w-1/2">
                Now <span className="sr-only">against the target</span>
              </th>
              <th scope="col" className="y-num-c">
                Now
              </th>
              <th scope="col" className="y-num-c">
                Target
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.format}>
                <th scope="row" className="[overflow-wrap:anywhere]">
                  {r.format}
                </th>
                <td className="align-middle">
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
                <td className="y-num-c">{percent(r.actual)}</td>
                <td className="y-num-c text-muted">
                  {r.target === null ? '–' : percent(r.target)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
      <EmptyCard title="No productions yet">
        A video idea you accept (on the Content page) or a new video of your own shows up here. Once
        you start it, she researches it and writes a script for your review.
      </EmptyCard>
    );
  const waiting = list.items.filter((p) => waitsForOwner(p.state)).length;
  const toStart = list.items.filter((p) => waitsForStart(p.state)).length;
  return (
    <div className="flex flex-col gap-7">
      <p className="y-m flex flex-wrap gap-x-3" aria-live="polite">
        {waiting === 0 ? (
          <span>Nothing waits for your review.</span>
        ) : (
          <span className="font-semibold text-fg">
            {String(waiting)} {waiting === 1 ? 'production waits' : 'productions wait'} for your
            review
          </span>
        )}
        {toStart > 0 && (
          <span className="font-semibold text-fg">
            {String(toStart)} accepted {toStart === 1 ? 'idea waits' : 'ideas wait'} for you to
            start
          </span>
        )}
      </p>
      {groupProductions(list.items).map((g) => (
        <section key={g.key} aria-label={g.title} className="y-sec">
          <h2 className="y-h2">
            {g.title} <span className="y-h2-n">{g.items.length}</span>
          </h2>
          <ul className="y-card">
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
      className="y-link font-mono text-[12px] break-all"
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
  if (sources.length === 0) return <p className="y-m">No sources.</p>;
  return (
    <ol className="y-card">
      {sources.map((s) => (
        <li key={s.id} id={sourceAnchor(productionId, s.id)} className="y-row" data-tight="true">
          <span className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="y-badge" data-tone="quiet">
              {s.id}
            </span>
            <span className="min-w-0 font-medium break-words">
              {s.title === '' ? '(no title)' : s.title}
            </span>
          </span>
          <SourceUrl url={s.url} />
          {s.note !== '' && (
            <span className="y-m [overflow-wrap:anywhere] whitespace-pre-wrap">{s.note}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A small heading inside the script review. */
function Sub({ children }: { children: string }) {
  return <h4 className="y-h3 mt-5 mb-2">{children}</h4>;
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
      <dl className="y-kv">
        <dt>Working title</dt>
        <dd className="break-words">{pkg.workingTitle}</dd>
        <dt>Format</dt>
        <dd className="break-words">
          {pkg.format}
          {pkg.targetSeconds !== null && ` · about ${String(pkg.targetSeconds)} s`}
        </dd>
        <dt>Core idea</dt>
        <dd className="break-words whitespace-pre-wrap">{pkg.coreIdea}</dd>
        <dt>Takeaway</dt>
        <dd className="break-words whitespace-pre-wrap">{pkg.takeaway}</dd>
      </dl>

      <Sub>Lines</Sub>
      {revision.check === null ? (
        <p className="y-m mb-2">The fact check has not run yet.</p>
      ) : (
        (flagged.weak > 0 || flagged.unsupported > 0) && (
          <p className="y-lw mb-2 text-[13px]" role="note">
            {flagged.unsupported > 0 && `${String(flagged.unsupported)} unsupported`}
            {flagged.unsupported > 0 && flagged.weak > 0 && ' · '}
            {flagged.weak > 0 && `${String(flagged.weak)} weak`} fact line
            {flagged.weak + flagged.unsupported === 1 ? '' : 's'}
          </p>
        )
      )}
      <ol className="y-card">
        {lines.map((l) => {
          const flag = l.check !== null && verdictFlagged(l.check.verdict);
          return (
            <li
              key={l.index}
              data-verdict={l.check?.verdict}
              className={`y-row gap-1 ${
                l.check?.verdict === 'unsupported' ? 'bg-bad-bg' : flag ? 'bg-warn-bg' : ''
              }`}
              data-tight="true"
            >
              <span className="y-d flex flex-wrap items-center gap-1.5">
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
              <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">{l.line.text}</span>
              {l.check !== null && l.check.reason !== '' && (
                <span
                  className={`text-[13px] [overflow-wrap:anywhere] whitespace-pre-wrap ${flag ? 'text-fg' : 'text-muted'}`}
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
        <p className="y-m">No scenes.</p>
      ) : (
        <ol className="y-card">
          {pkg.scenes.map((s, i) => (
            <li key={i} className="y-scene">
              <div>
                <p className="y-t">Scene {String(i + 1)}</p>
                <p className="y-d tabular-nums">
                  {s.seconds !== null && `${String(s.seconds)} s`}
                  {s.seconds !== null && s.lines.length > 0 && ' · '}
                  {s.lines.length > 0 &&
                    `line${s.lines.length === 1 ? '' : 's'} ${s.lines.map((n) => String(n + 1)).join(', ')}`}
                </p>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                  <span className="sr-only">Visual: </span>
                  {s.visual}
                </p>
                {s.assets.length > 0 && (
                  <p className="y-d [overflow-wrap:anywhere]">Assets: {s.assets.join(' · ')}</p>
                )}
              </div>
              <p className="y-said">
                <span className="sr-only">Performance: </span>
                {s.performance}
              </p>
            </li>
          ))}
        </ol>
      )}

      <Sub>On-screen text</Sub>
      {pkg.onScreenText.length === 0 ? (
        <p className="y-m">None.</p>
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
        <p className="y-m">The filters have not run yet.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {revision.filter.unchecked && (
            <p className="y-request" data-tone="warn" role="note">
              <span className="y-request-dot" aria-hidden="true" />
              Unchecked: some filter could not run on this revision. Read it with extra care.
            </p>
          )}
          {revision.filter.hits.length === 0 ? (
            <p className="y-m">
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
  if (events.length === 0) return <p className="y-m">No changes yet.</p>;
  const sorted = [...events].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || b.id - a.id);
  return (
    <ol className="y-hist" aria-label="State changes">
      {sorted.map((e) => (
        <li key={e.id}>
          <LocalTime iso={e.ts} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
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
                  className="y-link font-mono text-[12px]"
                >
                  run
                </Link>
              )}
            </span>
            {e.reason !== null && e.reason !== '' && (
              <span className="y-m [overflow-wrap:anywhere] whitespace-pre-wrap">{e.reason}</span>
            )}
          </span>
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
    <section className="y-df flex-col items-stretch" data-sticky="true" aria-label="Review">
      {send.isError && <SendFailed error={send.error} />}
      {filed !== null &&
        (request.isError ? (
          <SendFailed error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner request={request.data} />
        ))}
      {phase === 'sending' && filed === null && <SendingBanner />}
      {!any ? (
        <p className="y-m">Nothing to review in this state.</p>
      ) : mode === 'reject' && allowed.reject ? (
        <div className="y-acts" role="group" aria-label="Confirm rejecting">
          <span className="y-m min-w-0 flex-1">
            She drops this for good and cannot bring it back.
          </span>
          <button
            type="button"
            className="y-btn"
            data-variant="danger-fill"
            aria-busy={busy ? 'true' : undefined}
            disabled={busy}
            onClick={() => {
              send.mutate({ decision: 'reject', note: '' });
            }}
          >
            Reject for good
          </button>
          <button
            type="button"
            className="y-btn"
            data-variant="ghost"
            onClick={() => {
              setMode('none');
            }}
          >
            Keep it
          </button>
        </div>
      ) : (
        <div className="y-acts">
          {allowed.start && (
            <button
              type="button"
              className="y-btn"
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
          <label htmlFor={noteId} className="text-[13px] font-medium">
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
          <label htmlFor={noteId} className="text-[13px] font-medium">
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
  if (latest === null) return <p className="y-m">She has not written a script yet.</p>;
  const current = revisions.find((r) => r.revision === picked) ?? latest;
  const prev = previousRevision(revisions, current.revision);
  const ordered = [...revisions].sort((a, b) => b.revision - a.revision);
  return (
    <div className="flex flex-col gap-3">
      <div className="y-line text-[13px]">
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
        <span className="y-d">
          written <LocalTime iso={current.createdAt} />
        </span>
        {current.runId !== null && (
          <Link to={`/runs/${encodeURIComponent(current.runId)}`} className="y-link">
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
      <div className="y-db">
        <EmptyCard title="No such production here">
          Productions needs {PRODUCTIONS_MIN_CORE}.
        </EmptyCard>
      </div>
    );
  if (q.isPending)
    return (
      <div className="y-db">
        <SkeletonRows rows={4} label="Loading the production" />
      </div>
    );
  if (q.isError)
    return (
      <div className="y-db">
        <LoadFailed what="The production" error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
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
  useNameCrumb(p.title === '' ? undefined : p.title);
  return (
    <article className="flex min-h-full flex-col" aria-label={`Production ${p.title}`}>
      <header className="y-dh pr-[104px] max-md:pr-[100px]">
        <div>
          <h2 className="y-h1 text-[18px] [overflow-wrap:anywhere]">
            {p.title === '' ? '(untitled)' : p.title}
          </h2>
          <div className="y-line">
            <StateBadge state={p.state} />
            <span className="y-d y-dots flex flex-wrap gap-x-2">
              <span>{p.format ?? 'no format yet'}</span>
              <span className="tabular-nums">rev {String(p.revision)}</span>
              {p.approvedRevision !== null && (
                <span className="tabular-nums">approved rev {String(p.approvedRevision)}</span>
              )}
              <span className="tabular-nums">{costText(p.costUsd)}</span>
              <span>
                started <LocalTime iso={p.createdAt} />
              </span>
            </span>
          </div>
        </div>
      </header>

      <div className="y-db">
        {p.pitch !== '' && (
          <section className="y-sec" aria-label="What it is about">
            <h3 className="y-h2">What it is about</h3>
            <p className="y-said">{p.pitch}</p>
          </section>
        )}
        {p.failure !== null && p.failure !== '' && (
          <p className="y-request" data-tone="bad" role="note">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg [overflow-wrap:anywhere] whitespace-pre-wrap">
              <span className="font-semibold">Failed: </span>
              {p.failure}
            </span>
          </p>
        )}
        {p.note !== null && p.note !== '' && (
          <section className="y-sec" aria-label="Your last note">
            <h3 className="y-h2">Your last note</h3>
            <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{p.note}</p>
          </section>
        )}
        {waitsForStart(p.state) && (
          <p className="y-m">
            This idea waits for you to start it: nothing is researched for a video before you do.
          </p>
        )}
        {p.state === 'producing' && (
          <p className="y-m">
            The script is approved. Video production is not built yet, so it waits here.
          </p>
        )}

        <section className="y-sec" aria-label="Script">
          <h3 className="y-h2">Script</h3>
          <Revisions key={p.id} production={p} revisions={revisions} />
        </section>

        {p.research !== null && p.research !== '' && (
          <details className="y-card y-fold">
            <summary>Her research</summary>
            <div className="flex flex-col gap-3 px-4 pb-4">
              <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{p.research}</p>
              {p.sources.length > 0 && (
                <SourceList productionId={`${p.id}-research`} sources={p.sources} />
              )}
            </div>
          </details>
        )}

        <section className="y-sec" aria-label="History">
          <h3 className="y-h2">History</h3>
          <ProductionEvents events={events} />
        </section>
      </div>

      <ReviewActions key={p.id} production={p} />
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
      {send.isError && <SendFailed error={send.error} />}
      {filed !== null &&
        (request.isError ? (
          <SendFailed error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner
            request={request.data}
            aside={<span className="truncate">{filed.title}</span>}
          />
        ))}
      {started !== null && (
        <p className="text-[13px]">
          She starts researching it.{' '}
          <button
            type="button"
            className="y-link"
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
          <p className="y-m">
            A video on your own topic. She starts researching it at once and writes a script for
            your review; nothing is published by her.
          </p>
          <label htmlFor={titleId} className="text-[13px] font-medium">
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
          <label htmlFor={pitchId} className="text-[13px] font-medium">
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
