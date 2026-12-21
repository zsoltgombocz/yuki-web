import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isRouteUnsupported } from '../lib/core-support';
import { memoryKeys, memoryKindLabel, visibilityLabel } from '../lib/memories';
import {
  filterMerges,
  MERGE_APPLY_PATH,
  MERGE_REJECT_PATH,
  mergeActionPhase,
  mergeKeys,
  mergeListQuery,
  mergeQueryStatus,
  MERGES_MIN_CORE,
  mergeStatusLabel,
  mergeStatusTone,
  similarityLabel,
  wordDiff,
  type MergeFilter,
  type MergeProposal,
  type MergeSide,
  type WordPart,
} from '../lib/merges';
import { peopleKeys } from '../lib/people';
import { createdSchema, isOpenRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { adminRequestQuery, useAdminRequest } from './admin-requests';
import { Segmented } from './kit/controls';
import { TableMessage } from './kit/data-table';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * The Memory page's Merges tab: the weekly near-duplicate proposals, each with both memories side
 * by side (the one that is kept and the one merged into it) and the words that differ marked.
 * "Merge" and "Keep both" file a `merge_apply` / `merge_reject` request for root; its outcome
 * stays above the list after the proposal leaves it. Memory text is rendered as text only.
 */

/** A request filed from this tab. */
interface FiledMerge {
  proposalId: string;
  requestId: string;
  action: 'merge_apply' | 'merge_reject';
}

/** A text with the words the other side lacks marked (React text, never markup). */
export function MarkedText({ parts }: { parts: readonly WordPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === 'only' ? (
          <mark key={i} className="y-mark">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function Side({
  label,
  side,
  parts,
  onOpenMemory,
}: {
  label: string;
  side: MergeSide | null;
  parts: readonly WordPart[] | null;
  onOpenMemory: (id: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-sunken px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="label">{label}</span>
        {side !== null && (
          <>
            {side.status !== 'open' && <StatusBadge tone="quiet" label={side.status} />}
            <button
              type="button"
              className="ml-auto font-mono text-[11.5px] text-brand-fg underline"
              title={`Open memory ${side.id}`}
              onClick={() => {
                onOpenMemory(side.id);
              }}
            >
              {side.id.length > 12 ? `${side.id.slice(0, 10)}…` : side.id}
            </button>
          </>
        )}
      </div>
      {side === null ? (
        <p className="text-[12.5px] text-subtle">This memory is gone.</p>
      ) : (
        <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">
          {parts !== null ? <MarkedText parts={parts} /> : side.content}
        </p>
      )}
    </div>
  );
}

/** One proposal: what it is, both memories, and (while open) the two decisions. */
export function MergeCard({
  proposal,
  now,
  busy,
  sending,
  onDecide,
  onOpenMemory,
}: {
  proposal: MergeProposal;
  now: number;
  /** A request for this proposal waits for the server. */
  busy: boolean;
  /** Which decision is on its way to yuki-web. */
  sending: 'merge_apply' | 'merge_reject' | null;
  onDecide: (action: 'merge_apply' | 'merge_reject') => void;
  onOpenMemory: (id: string) => void;
}) {
  const m = proposal;
  const diff =
    m.target !== null && m.source !== null ? wordDiff(m.target.content, m.source.content) : null;
  const open = m.status === 'open';
  const canMerge = open && m.target !== null && m.source !== null;
  return (
    <li className="y-card flex flex-col gap-3 p-4" aria-label={`Merge proposal ${m.id}`}>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="y-badge" data-tone="quiet">
          {memoryKindLabel(m.kind)}
        </span>
        <span className="font-medium tabular-nums">{similarityLabel(m.similarity)}</span>
        <span className="text-muted">{visibilityLabel(m.visibility)}</span>
        {!open && (
          <StatusBadge tone={mergeStatusTone(m.status)} label={mergeStatusLabel(m.status)} />
        )}
        <span className="ml-auto text-muted">
          {open || m.decidedAt === null ? (
            <>
              proposed <RelTime iso={m.createdAt} now={now} />
            </>
          ) : (
            <>
              decided <RelTime iso={m.decidedAt} now={now} />
            </>
          )}
        </span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Side label="Keep" side={m.target} parts={diff?.kept ?? null} onOpenMemory={onOpenMemory} />
        <Side
          label="Merge into it"
          side={m.source}
          parts={diff?.merged ?? null}
          onOpenMemory={onOpenMemory}
        />
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            data-size="sm"
            disabled={busy || sending !== null || !canMerge}
            onClick={() => {
              onDecide('merge_apply');
            }}
          >
            {sending === 'merge_apply' ? 'Sending…' : 'Merge'}
          </button>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={busy || sending !== null}
            onClick={() => {
              onDecide('merge_reject');
            }}
          >
            {sending === 'merge_reject' ? 'Sending…' : 'Keep both'}
          </button>
          <span className="text-[12px] text-subtle">
            {busy
              ? 'Waiting for the server…'
              : 'Merging can be undone from the kept memory’s history; keeping both means the pair is not proposed again.'}
          </span>
        </div>
      )}
    </li>
  );
}

/** The outcome of one filed decision; reads the lists again once root answered. */
function FiledOutcome({ filed, onDismiss }: { filed: FiledMerge; onDismiss: () => void }) {
  const qc = useQueryClient();
  const request = useAdminRequest(filed.requestId);
  const phase = mergeActionPhase({ sending: false, filed: true, request: request.data });
  const handled = useRef(false);
  useEffect(() => {
    if ((phase !== 'done' && phase !== 'refused') || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: mergeKeys.all });
    void qc.invalidateQueries({ queryKey: memoryKeys.all });
    void qc.invalidateQueries({ queryKey: peopleKeys.all });
  }, [phase, qc]);
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {request.isError ? (
          <ErrorState error={request.error} onRetry={() => void request.refetch()} />
        ) : request.data === undefined ? (
          <SendingBanner />
        ) : (
          <RequestStatusBanner
            request={request.data}
            aside={<span className="font-mono">{filed.proposalId.slice(0, 10)}</span>}
          />
        )}
      </div>
      {(phase === 'done' || phase === 'refused') && (
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="ghost"
          onClick={onDismiss}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

/**
 * The Merges tab: open proposals by default, or the decided ones (merged, kept both, stale), the
 * newest first. An older core without the route gets a short note instead.
 */
export function MergesPanel({
  now,
  onOpenMemory,
}: {
  now: number;
  onOpenMemory: (id: string) => void;
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<MergeFilter>('open');
  const [filed, setFiled] = useState<FiledMerge[]>([]);
  const status = mergeQueryStatus(filter);
  const list = useQuery(mergeListQuery(status));
  const send = useMutation({
    mutationFn: (v: { proposalId: string; action: FiledMerge['action'] }) =>
      postJson(
        v.action === 'merge_apply' ? MERGE_APPLY_PATH : MERGE_REJECT_PATH,
        { id: v.proposalId },
        createdSchema,
        auth.csrfToken,
      ).then(({ id }) => ({ ...v, requestId: id })),
    onSuccess: (f) => {
      setFiled((prev) => [f, ...prev.filter((p) => p.proposalId !== f.proposalId)]);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const filedRequests = useQueries({ queries: filed.map((f) => adminRequestQuery(f.requestId)) });
  /** Proposals whose decision still waits for the server (their buttons stay disabled). */
  const waiting = new Set(
    filed
      .filter((f, i) => {
        const data = filedRequests[i]?.data;
        return data === undefined || isOpenRequest(data);
      })
      .map((f) => f.proposalId),
  );

  if (list.isError && isRouteUnsupported(list.error))
    return (
      <section className="y-card p-4">
        <p className="text-[13px] text-muted">
          Merge proposals need {MERGES_MIN_CORE}. Update yuki-core to review them here; until then
          they stay open on the server.
        </p>
      </section>
    );

  const items = list.data === undefined ? [] : filterMerges(list.data.items, filter);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<MergeFilter>
          label="Which proposals"
          value={filter}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'decided', label: 'Decided' },
          ]}
          onChange={setFilter}
        />
        <p className="text-[12.5px] text-muted">
          {filter === 'open'
            ? 'Memories the weekly pass found nearly the same. The marked words differ.'
            : 'Merged, kept both, or stale (a memory changed or went away before a decision).'}
        </p>
      </div>
      {send.isError && <ErrorState error={send.error} />}
      {filed.length > 0 && (
        <div className="flex flex-col gap-2" aria-label="Decisions sent">
          {filed.map((f) => (
            <FiledOutcome
              key={f.requestId}
              filed={f}
              onDismiss={() => {
                setFiled((prev) => prev.filter((p) => p.requestId !== f.requestId));
              }}
            />
          ))}
        </div>
      )}
      {list.isPending ? (
        <div className="y-skeleton h-40 w-full" aria-label="Loading the merge proposals" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <div className="y-card">
          <TableMessage
            icon="empty"
            title={filter === 'open' ? 'Nothing to review' : 'No decided proposals yet'}
            text={
              filter === 'open'
                ? 'The weekly pass proposes merges when two memories say nearly the same.'
                : 'Merged and declined proposals show up here.'
            }
          />
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((m) => (
            <MergeCard
              key={m.id}
              proposal={m}
              now={now}
              busy={waiting.has(m.id)}
              sending={
                send.isPending && send.variables.proposalId === m.id ? send.variables.action : null
              }
              onDecide={(action) => {
                send.mutate({ proposalId: m.id, action });
              }}
              onOpenMemory={onOpenMemory}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
