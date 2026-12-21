import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  MEMORY_REVERT_PATH,
  memoryKeys,
  memoryKindLabel,
  revertPhase,
  revisionSteps,
  visibilityLabel,
  type MemoryDetail,
  type RevertPhase,
  type RevisionStep,
} from '../lib/memories';
import { peopleKeys } from '../lib/people';
import { threadTiming } from '../lib/person-page';
import { createdSchema, isOpenRequest, type AdminRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { exactTime, relativeTime } from '../lib/time';
import { useAdminRequest } from './admin-requests';
import { FileDiffView } from './diff-view';
import { IconHistory } from './icons';
import { PersonChip, RunChip } from './kit/chips';
import { StatusBadge } from './kit/status-badge';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { ErrorState } from './ui';

/*
 * One memory: its full text, who it is about and who may see it, then its history as a timeline
 * of revisions. Each revision shows why it changed, the run that changed it and a diff against the
 * version that followed; "Revert to this version" asks to confirm inline and files a
 * `memory_revert` request, followed by the shared status line. Memory text is people's and the
 * model's words: rendered as text only.
 */

/** The badge tone of a memory status. */
export function memoryStatusTone(status: string): 'ok' | 'quiet' | 'run' {
  return status === 'open' ? 'run' : status === 'done' ? 'ok' : 'quiet';
}

/** The revert controls of one revision, by phase (a pure view, tested on its own). */
export function RevertControls({
  phase,
  rev,
  disabled,
  sameAsNow,
  request,
  error,
  onRevert,
  onConfirm,
  onCancel,
}: {
  phase: RevertPhase;
  rev: number;
  /** Another revert of this memory is on its way. */
  disabled: boolean;
  sameAsNow: boolean;
  request: AdminRequest | undefined;
  error: unknown;
  onRevert: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {phase === 'idle' && !sameAsNow && (
        <div>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={disabled}
            onClick={onRevert}
          >
            Revert to this version
          </button>
        </div>
      )}
      {phase === 'idle' && sameAsNow && (
        <p className="text-[12px] text-subtle">This is what the memory says now.</p>
      )}
      {phase === 'confirming' && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[12.5px]"
          role="group"
          aria-label={`Confirm reverting to rev ${String(rev)}`}
        >
          <span className="min-w-0 flex-1">
            Revert to rev {rev}? The current text stays in the history and can be restored.
          </span>
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            data-size="sm"
            onClick={onConfirm}
          >
            Revert
          </button>
          <button type="button" className="y-btn" data-size="sm" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
      {phase === 'sending' && <SendingBanner />}
      {(phase === 'waiting' || phase === 'done' || phase === 'refused') &&
        (request !== undefined ? <RequestStatusBanner request={request} /> : <SendingBanner />)}
      {error !== null && error !== undefined && <ErrorState error={error} />}
    </div>
  );
}

/** The text with a final newline, so the diff does not flag "no newline at end of file". */
function withEndOfLine(text: string): string {
  return text.endsWith('\n') ? text : `${text}\n`;
}

/** A revert filed from this drawer. */
interface FiledRevert {
  rev: number;
  requestId: string;
}

function Revision({
  memoryId,
  step,
  filed,
  busy,
  onFiled,
  now,
}: {
  memoryId: string;
  step: RevisionStep;
  filed: FiledRevert | null;
  /** A revert of this memory waits for the server. */
  busy: boolean;
  onFiled: (f: FiledRevert) => void;
  now: number;
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const mine = filed?.rev === step.rev;
  const request = useAdminRequest(mine ? filed.requestId : null);
  const send = useMutation({
    mutationFn: () =>
      postJson(MEMORY_REVERT_PATH, { id: memoryId, rev: step.rev }, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      setConfirming(false);
      onFiled({ rev: step.rev, requestId: id });
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });
  const phase = revertPhase({
    confirming,
    sending: send.isPending,
    filed: mine,
    request: request.data,
  });
  // Once root answered, read the memory again: an applied revert adds a revision.
  const handled = useRef(false);
  useEffect(() => {
    if ((phase !== 'done' && phase !== 'refused') || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: memoryKeys.all });
    void qc.invalidateQueries({ queryKey: peopleKeys.all });
  }, [phase, qc]);
  return (
    <li className="relative flex flex-col gap-2 border-l border-line pb-5 pl-5 last:pb-0">
      <span
        className="absolute top-1 -left-[5px] size-2.5 rounded-full border-2 border-surface bg-brand"
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="font-mono font-semibold">rev {step.rev}</span>
        <span className="text-muted" title={exactTime(step.ts)}>
          {relativeTime(step.ts, now)}
        </span>
        {step.statusBefore !== '' && (
          <StatusBadge tone={memoryStatusTone(step.statusBefore)} label={step.statusBefore} />
        )}
        {step.runId !== null && (
          <RunChip runId={step.runId} to={`/runs?run=${encodeURIComponent(step.runId)}`} />
        )}
      </div>
      <p className="text-[12.5px] text-muted">
        {step.reason !== null && step.reason.trim() !== '' ? step.reason : 'No reason given.'}
      </p>
      {step.before === step.after ? (
        <p className="text-[12px] text-subtle">
          Same text as {step.afterLabel === 'now' ? 'now' : step.afterLabel} (the title, status or
          label changed).
        </p>
      ) : (
        <FileDiffView
          name={`rev ${String(step.rev)} → ${step.afterLabel}`}
          before={withEndOfLine(step.before)}
          after={withEndOfLine(step.after)}
          defaultLayout="inline"
          labels={{ before: `rev ${String(step.rev)}`, after: step.afterLabel }}
        />
      )}
      <RevertControls
        phase={phase}
        rev={step.rev}
        disabled={busy && !mine}
        sameAsNow={step.sameAsNow}
        request={request.data}
        error={send.isError ? send.error : null}
        onRevert={() => {
          send.reset();
          setConfirming(true);
        }}
        onConfirm={() => {
          send.mutate();
        }}
        onCancel={() => {
          setConfirming(false);
        }}
      />
    </li>
  );
}

/** The memory drawer's body: the memory, then its revision history with diffs and revert. */
export function MemoryDetailView({ detail, now }: { detail: MemoryDetail; now: number }) {
  const m = detail.memory;
  const steps = revisionSteps(detail);
  const timing = threadTiming(m, now);
  const [filed, setFiled] = useState<FiledRevert | null>(null);
  const filedRequest = useAdminRequest(filed?.requestId ?? null);
  const busy =
    filed !== null && (filedRequest.data === undefined || isOpenRequest(filedRequest.data));
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="y-badge" data-tone="quiet">
            {memoryKindLabel(m.kind)}
          </span>
          <StatusBadge tone={memoryStatusTone(m.status)} label={m.status} />
          <span className="text-[12px] text-muted">{visibilityLabel(m.visibility)}</span>
          {m.personId !== null && (
            <PersonChip
              id={m.personId}
              name={m.personName ?? m.personId}
              to={`/people?person=${encodeURIComponent(m.personId)}`}
            />
          )}
        </div>
        {m.title !== null && m.title.trim() !== '' && (
          <h2 className="text-[17px] font-semibold tracking-tight break-words">{m.title}</h2>
        )}
        {m.section !== null && m.section.trim() !== '' && (
          <p className="text-[12px] text-subtle">Section: {m.section}</p>
        )}
        {timing !== null && (
          <p
            className={`text-[12px] ${timing.state === 'running' ? 'font-medium text-brand-fg' : 'text-muted'}`}
            title={exactTime(timing.endsAt)}
          >
            {timing.label}
          </p>
        )}
        <p className="text-[12px] text-muted">
          Updated <span title={exactTime(m.updatedAt)}>{relativeTime(m.updatedAt, now)}</span> ·
          created <span title={exactTime(m.createdAt)}>{relativeTime(m.createdAt, now)}</span> ·{' '}
          <span className="font-mono">{m.id}</span>
        </p>
      </header>
      <section aria-label="Content" className="rounded-xl border border-line bg-sunken px-4 py-3">
        <p className="text-[13.5px] leading-relaxed break-words whitespace-pre-wrap">{m.content}</p>
      </section>
      <section aria-label="History" className="flex flex-col gap-3">
        <h3 className="y-card-title flex items-center gap-2">
          <IconHistory className="size-4 text-muted" />
          History
          <span className="font-normal text-muted tabular-nums">{steps.length}</span>
        </h3>
        {steps.length === 0 ? (
          <p className="text-[12.5px] text-subtle">Never changed since it was written.</p>
        ) : (
          <ol className="flex flex-col">
            {steps.map((s) => (
              <Revision
                key={s.rev}
                memoryId={m.id}
                step={s}
                filed={filed}
                busy={busy}
                onFiled={setFiled}
                now={now}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
