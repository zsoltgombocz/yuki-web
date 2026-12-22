import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BAND_LABEL,
  INFLUENCE_KINDS,
  INFLUENCE_LABEL_PATH,
  KIND_TITLE,
  measuringCost,
  ofText,
  percent,
  similarity,
  type Influence,
  type InfluenceCandidate,
  type InfluenceKind,
  type InfluenceLabelValue,
  type MindImpact,
} from '../lib/analysis';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, formatUsd } from '../lib/format';
import { createdSchema, isOpenRequest } from '../lib/persona';
import { mindNodePath } from '../lib/search';
import { useAdminRequest } from './admin-requests';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { runPath } from './turns';

/*
 * The Mind influence section: what of her mind was in a reply's context (a fact, never called
 * influence), the heuristic candidates for review by kind (findings, thoughts and opinions kept
 * apart) with the owner's labels, how reliable each similarity band has been, and what the
 * measuring costs. A label files an `influence_label` admin request; only `uses` is confirmed.
 */

const LABELS: readonly { value: InfluenceLabelValue; text: string }[] = [
  { value: 'uses', text: 'Uses it' },
  { value: 'no', text: 'No' },
  { value: 'unsure', text: 'Unsure' },
];

/** A visibility label as a small badge when it is not public. */
function Label({ kind }: { kind: string }) {
  if (kind === 'public') return null;
  return <StatusBadge tone="quiet" label={kind} />;
}

/** One `label value` row. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}

/** The outcome of one filed label; reads the analysis again once root answered. */
function FiledLabel({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const request = useAdminRequest(requestId);
  const done = request.data !== undefined && !isOpenRequest(request.data);
  const handled = useRef(false);
  useEffect(() => {
    if (!done || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: ['analysis'] });
  }, [done, qc]);
  if (request.data === undefined) return <SendingBanner text="Sending the label…" />;
  return <RequestStatusBanner request={request.data} />;
}

/** One candidate with its label buttons. */
function Candidate({ kind, c }: { kind: InfluenceKind; c: InfluenceCandidate }) {
  const auth = useAuth();
  const [requestId, setRequestId] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (label: InfluenceLabelValue) =>
      postJson(
        INFLUENCE_LABEL_PATH,
        { kind, runId: c.runId, itemId: c.itemId, label },
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      setRequestId(id);
    },
  });
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line p-2.5 text-[13px]">
      <div className="flex flex-wrap items-baseline gap-2">
        <Link
          to={runPath(c.runId)}
          className="shrink-0 font-mono text-[12px] text-brand-fg tabular-nums hover:underline"
          title="Open the reply's run and trace"
        >
          {similarity(c.similarity)}
        </Link>
        <span className="shrink-0 text-[12px] text-muted">{c.lane}</span>
        <time dateTime={c.ts} className="shrink-0 text-[11.5px] text-subtle tabular-nums">
          {formatDateTime(c.ts)}
        </time>
        <Label kind={c.visibility.kind} />
        {c.label !== null && <StatusBadge tone="ok" label={`labelled: ${c.label}`} />}
      </div>
      <p className="break-words">
        {c.excerpt ?? <span className="text-subtle">no longer kept</span>}{' '}
        {c.nodeId !== null && (
          <Link to={mindNodePath(c.nodeId)} className="text-[12px] text-brand-fg hover:underline">
            Open in Mind
          </Link>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Your label">
        {LABELS.map((l) => (
          <button
            key={l.value}
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant={c.label === l.value ? undefined : 'ghost'}
            aria-pressed={c.label === l.value}
            disabled={send.isPending}
            onClick={() => {
              send.mutate(l.value);
            }}
          >
            {l.text}
          </button>
        ))}
      </div>
      {send.isError && (
        <p className="text-[12px] text-bad-fg" role="alert">
          {send.error instanceof Error ? send.error.message : 'The label could not be sent.'}
        </p>
      )}
      {requestId !== null && <FiledLabel requestId={requestId} />}
    </li>
  );
}

/** The candidates of one kind, with that kind's label counts. */
function CandidateGroup({
  kind,
  items,
  counts,
  empty,
}: {
  kind: InfluenceKind;
  items: readonly InfluenceCandidate[];
  counts: Influence['labels'][InfluenceKind];
  empty: string;
}) {
  return (
    <section aria-label={`${KIND_TITLE[kind]} candidates`} className="flex flex-col gap-2">
      <h3 className="text-[13.5px] font-semibold">
        {KIND_TITLE[kind]}{' '}
        <span className="font-normal text-muted">
          · confirmed (uses) {counts.uses} · no {counts.no} · unsure {counts.unsure}
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="text-[12.5px] text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((c) => (
            <Candidate key={`${c.runId}|${c.itemId}`} kind={kind} c={c} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** How reliable each similarity band has been against the owner's labels. */
export function ReliabilityTable({ rows }: { rows: Influence['reliability'] }) {
  const labelled = rows.some((r) => r.uses + r.no + r.unsure > 0);
  if (!labelled)
    return (
      <p className="text-[12.5px] text-muted">
        Not available: no candidate is labelled yet. Label a few above to see how far the similarity
        can be trusted.
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-[12.5px]" aria-label="Similarity reliability">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1.5 pr-3 font-medium">Kind</th>
            <th className="py-1.5 pr-3 font-medium">Similarity</th>
            <th className="py-1.5 pr-3 text-right font-medium">Uses</th>
            <th className="py-1.5 pr-3 text-right font-medium">No</th>
            <th className="py-1.5 pr-3 text-right font-medium">Unsure</th>
            <th className="py-1.5 text-right font-medium">Precision</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows
            .filter((r) => r.uses + r.no + r.unsure > 0)
            .map((r) => (
              <tr key={`${r.kind}-${r.band}`}>
                <td className="py-1.5 pr-3">{KIND_TITLE[r.kind]}</td>
                <td className="py-1.5 pr-3 font-mono">{BAND_LABEL[r.band] ?? r.band}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{r.uses}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{r.no}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{r.unsure}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {r.precision === null ? 'not available' : percent(r.precision)}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11.5px] text-subtle">
        Precision: uses ÷ (uses + no) among labelled candidates in the band; unsure is left out.
      </p>
    </div>
  );
}

/** Context inclusion, notes opened, candidates, labels, reliability and the measuring cost. */
export function MindInfluence({
  influence: i,
  impact,
}: {
  influence: Influence;
  impact: MindImpact | undefined;
}) {
  const ctx = i.contextNodes;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="text-[13.5px] font-semibold">Context inclusion (fact, not influence)</h3>
          <p className="mt-0.5 text-[12px] text-muted">
            What was in the context the model saw. Being there does not mean she used it.
          </p>
          <dl className="mt-2 divide-y divide-line">
            <Row label="Replies built with the inner state">
              {impact !== undefined ? impact.replies : 'not available'}
            </Row>
            <Row label="Carried a thought">
              {i.thoughtMeasuredSince === null || impact === undefined
                ? 'not available'
                : ofText(impact.withThought, impact.replies)}
            </Row>
            <Row label="Carried a research finding">
              {impact === undefined ? 'not available' : ofText(impact.withFinding, impact.replies)}
            </Row>
            <Row label="Carried mind nodes">
              {ctx === null ? 'not available' : ofText(ctx.withNodes, ctx.replies)}
            </Row>
            <Row label="Chat runs that opened a note">
              {ofText(i.notesOpened.runs, i.notesOpened.chatRuns)}
            </Row>
          </dl>
          {i.thoughtMeasuredSince !== null && (
            <p className="mt-1 text-[11.5px] text-subtle">
              Thoughts measured since {formatDateTime(i.thoughtMeasuredSince)}
              {i.nodesMeasuredSince !== null &&
                `; mind nodes since ${formatDateTime(i.nodesMeasuredSince)}`}
              .
            </p>
          )}
        </div>
        <div>
          <h3 className="text-[13.5px] font-semibold">Mind nodes that reached the most replies</h3>
          {ctx === null || ctx.top.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-muted">Not available in this range.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1 text-[13px]">
              {ctx.top.map((n) => (
                <li key={n.nodeId} className="flex items-baseline gap-2">
                  <span className="w-8 shrink-0 text-right tabular-nums text-muted">
                    {n.replies}×
                  </span>
                  {n.type !== null && <StatusBadge tone="quiet" label={n.type} />}
                  <Link
                    to={mindNodePath(n.nodeId)}
                    className="min-w-0 break-words text-brand-fg hover:underline"
                  >
                    {n.title ?? n.nodeId}
                  </Link>
                  {n.visibility !== null && <Label kind={n.visibility.kind} />}
                </li>
              ))}
            </ul>
          )}
          {i.notesOpened.items.length > 0 && (
            <>
              <h3 className="mt-3 text-[13.5px] font-semibold">Notes opened in chat</h3>
              <ul className="mt-1 flex flex-col gap-1 text-[13px]">
                {i.notesOpened.items.map((n) => (
                  <li key={`${n.runId}-${n.ts}`} className="flex items-baseline gap-2">
                    <Link
                      to={runPath(n.runId)}
                      className="shrink-0 text-[12px] text-brand-fg hover:underline"
                    >
                      {formatDateTime(n.ts)}
                    </Link>
                    <span className="text-[12px] text-muted">{n.lane}</span>
                    <span className="min-w-0 break-words font-mono text-[12px]">
                      {n.note ?? '?'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div>
        <h3 className="text-[13.5px] font-semibold">
          Candidates for review <StatusBadge tone="quiet" label="heuristic" />
        </h3>
        <p className="mt-0.5 text-[12px] text-muted">
          Replies whose wording came close to a finding, a thought or an earlier opinion
          (similarity). A candidate is not influence: label it. Only “Uses it” counts as confirmed;
          findings, thoughts and opinions are kept apart.
        </p>
        <div className="mt-3 grid gap-4 xl:grid-cols-3">
          {INFLUENCE_KINDS.map((kind) => (
            <CandidateGroup
              key={kind}
              kind={kind}
              items={i.candidates[kind]}
              counts={i.labels[kind]}
              empty={
                kind === 'opinion' && i.vectorsSince === null
                  ? 'Not available: opinion vectors are not stored yet.'
                  : 'No candidates in this range.'
              }
            />
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-[13.5px] font-semibold">How reliable is the similarity?</h3>
        <div className="mt-2">
          <ReliabilityTable rows={i.reliability} />
        </div>
      </div>

      <p className="text-[12px] text-muted">
        Measuring cost in this range: {formatUsd(measuringCost(i))} (vectors and similarity calls,
        recorded like every model call).
      </p>
    </div>
  );
}
