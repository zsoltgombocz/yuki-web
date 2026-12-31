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
    <div className="y-nrow">
      <dt>{label}</dt>
      <dd>{children}</dd>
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
    <li className="y-row" data-tight="true">
      <div className="y-line y-d">
        <Link
          to={runPath(c.runId)}
          className="y-link font-mono tabular-nums"
          title="Open the reply's run and trace"
        >
          {similarity(c.similarity)}
        </Link>
        <span>{c.lane}</span>
        <time dateTime={c.ts} className="tabular-nums">
          {formatDateTime(c.ts)}
        </time>
        <Label kind={c.visibility.kind} />
        {c.label !== null && <StatusBadge tone="ok" label={`labelled: ${c.label}`} />}
      </div>
      <p className="text-[13.5px]">
        {c.excerpt !== null ? (
          <span className="y-said">{c.excerpt}</span>
        ) : (
          <span className="y-d">no longer kept</span>
        )}{' '}
        {c.nodeId !== null && (
          <Link to={mindNodePath(c.nodeId)} className="y-link text-[12px]">
            Open in Mind
          </Link>
        )}
      </p>
      <div className="y-acts" role="group" aria-label="Your label">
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
        <p className="y-err text-[12px]" role="alert">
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
    <section aria-label={`${KIND_TITLE[kind]} candidates`} className="y-sec gap-2">
      <h4 className="y-h3">
        {KIND_TITLE[kind]}{' '}
        <span className="font-normal text-subtle">
          · confirmed (uses) {counts.uses} · no {counts.no} · unsure {counts.unsure}
        </span>
      </h4>
      {items.length === 0 ? (
        <p className="y-d">{empty}</p>
      ) : (
        <ul className="y-inset">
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
      <p className="y-m">
        Not available: no candidate is labelled yet. Label a few above to see how far the similarity
        can be trusted.
      </p>
    );
  return (
    <div className="y-sec gap-1.5">
      <div className="y-inset">
        <table className="y-tbl" data-stack="true" aria-label="Similarity reliability">
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">Similarity</th>
              <th scope="col" className="y-num-c">
                Uses
              </th>
              <th scope="col" className="y-num-c">
                No
              </th>
              <th scope="col" className="y-num-c">
                Unsure
              </th>
              <th scope="col" className="y-num-c">
                Precision
              </th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => r.uses + r.no + r.unsure > 0)
              .map((r) => (
                <tr key={`${r.kind}-${r.band}`}>
                  <th scope="row">{KIND_TITLE[r.kind]}</th>
                  <td data-l="Similarity" className="font-mono">
                    {BAND_LABEL[r.band] ?? r.band}
                  </td>
                  <td data-l="Uses" className="y-num-c">
                    {r.uses}
                  </td>
                  <td data-l="No" className="y-num-c">
                    {r.no}
                  </td>
                  <td data-l="Unsure" className="y-num-c">
                    {r.unsure}
                  </td>
                  <td data-l="Precision" className="y-num-c">
                    {r.precision === null ? 'not available' : percent(r.precision)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="y-d">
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
    <div className="y-ifl">
      <div className="y-cols">
        <div className="y-sec gap-1.5">
          <h4 className="y-h2">Context inclusion (fact, not influence)</h4>
          <p className="y-m">
            What was in the context the model saw. Being there does not mean she used it.
          </p>
          <dl className="y-inset">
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
            <p className="y-d">
              Thoughts measured since {formatDateTime(i.thoughtMeasuredSince)}
              {i.nodesMeasuredSince !== null &&
                `; mind nodes since ${formatDateTime(i.nodesMeasuredSince)}`}
              .
            </p>
          )}
        </div>
        <div className="y-sec gap-1.5">
          <h4 className="y-h2">Mind nodes that reached the most replies</h4>
          {ctx === null || ctx.top.length === 0 ? (
            <p className="y-m">Not available in this range.</p>
          ) : (
            <ul className="y-inset">
              {ctx.top.map((n) => (
                <li key={n.nodeId} className="y-nli">
                  <span className="y-nli-n">{n.replies}×</span>
                  {n.type !== null && <StatusBadge tone="quiet" label={n.type} />}
                  <Link
                    to={mindNodePath(n.nodeId)}
                    className="y-link min-w-0 [overflow-wrap:anywhere]"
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
              <h4 className="y-h2 mt-2">Notes opened in chat</h4>
              <ul className="y-inset">
                {i.notesOpened.items.map((n) => (
                  <li key={`${n.runId}-${n.ts}`} className="y-nli">
                    <Link to={runPath(n.runId)} className="y-link shrink-0 text-[12px]">
                      {formatDateTime(n.ts)}
                    </Link>
                    <span className="y-d">{n.lane}</span>
                    <span className="min-w-0 font-mono text-[12px] [overflow-wrap:anywhere]">
                      {n.note ?? '?'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="y-sec gap-1.5">
        <h4 className="y-h2">
          Candidates for review <StatusBadge tone="quiet" label="heuristic" />
        </h4>
        <p className="y-m">
          Replies whose wording came close to a finding, a thought or an earlier opinion
          (similarity). A candidate is not influence: label it. Only “Uses it” counts as confirmed;
          findings, thoughts and opinions are kept apart.
        </p>
        <div className="y-cols mt-1.5" data-n="3">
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

      <div className="y-sec gap-1.5">
        <h4 className="y-h2">How reliable is the similarity?</h4>
        <ReliabilityTable rows={i.reliability} />
      </div>

      <p className="y-d">
        Measuring cost in this range: {formatUsd(measuringCost(i))} (vectors and similarity calls,
        recorded like every model call).
      </p>
    </div>
  );
}
