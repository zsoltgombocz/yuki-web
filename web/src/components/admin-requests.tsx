import { queryOptions, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getJson } from '../lib/api';
import { epochCountsLine } from '../lib/epoch';
import { formatDateTime, formatUsd } from '../lib/format';
import {
  adminRequestListSchema,
  adminRequestSchema,
  isOpenRequest,
  type AdminRequest,
  type AdminResult,
} from '../lib/persona';
import { usePersonaName } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import { DoctorChecks } from './doctor-checks';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { Badge, Card, EmptyState, ErrorState, type Tone } from './ui';

/** How often a pending request is re-read. */
const POLL_MS = 2_000;

const STATUS_TONE: Record<AdminRequest['status'], Tone> = {
  pending: 'info',
  applied: 'good',
  refused: 'bad',
  failed: 'bad',
  expired: 'warn',
  running: 'info',
};

const ACTION_LABEL: Record<string, string> = {
  persona_apply: 'Persona change',
  persona_rollback: 'Persona rollback',
  update: 'Update',
  refresh_releases: 'Release check',
  voicelab_estimate: 'Voicelab estimate',
  voicelab_run: 'Voicelab run',
  persona_epoch_new: 'Clean start',
  persona_epoch_revert: 'Clean start revert',
  backup_run: 'Backup',
  backup_check: 'Repository check',
  backup_restore_test: 'Restore test',
  promise_close: 'Promise closed',
  promise_drop: 'Promise dropped',
  memory_revert: 'Memory reverted',
  config_apply: 'Config change',
  config_rollback: 'Config rollback',
  merge_apply: 'Memories merged',
  merge_reject: 'Merge declined',
  doctor_run: 'Doctor run',
  idea_decide: 'Video idea decided',
  influence_label: 'Influence candidate labelled',
  production_review: 'Production reviewed',
  production_new: 'New video started',
  mind_revert: 'Change of her mind undone',
  talk_revoke: 'Talk session ended',
  talk_applicant_decide: 'Request to talk answered',
  content_new: 'New content item',
  content_decide: 'Content decided',
  content_approve: 'Content approved',
  content_edit: 'Content edited',
  content_publish: 'Post recorded',
  content_plan: 'Posting day planned',
  content_image: 'Picture attached',
  mind_transition: 'Node moved',
  capability_decide: 'Capability decided',
  ask_answer: 'Ask answered',
  mode_set: 'Mode changed',
};

/** A readable name for an admin action. */
export function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action;
}

/** The first block of a request id, for display. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** A request's status as a badge. */
export function RequestStatusBadge({ status }: { status: AdminRequest['status'] }) {
  return <Badge tone={STATUS_TONE[status]}>{status}</Badge>;
}

/**
 * What happened to a request: waiting for root, applied (files, restart), refused or failed
 * (code, message and the validation problems). Every value is rendered as text.
 */
export function RequestOutcome({ request }: { request: AdminRequest }) {
  const name = usePersonaName();
  const r = request.result;
  return (
    <div className="flex flex-col gap-2">
      <RequestStatusBanner
        request={request}
        aside={
          <span title={`${actionLabel(request.action)} · request ${request.id}`}>
            {actionLabel(request.action)} · {formatDateTime(request.createdAt)}
          </span>
        }
      />
      {r === null && request.resultError === null && (
        <p className="text-[12px] text-muted">
          {request.action === 'refresh_releases'
            ? 'Waiting for the server to fetch the release list (usually within seconds).'
            : request.action === 'voicelab_estimate'
              ? 'Waiting for the server to count the calls (usually within a minute).'
              : request.action === 'voicelab_run'
                ? 'Waiting for the server to start the run.'
                : request.action === 'persona_epoch_new' ||
                    request.action === 'persona_epoch_revert'
                  ? 'Waiting for the server to run it (root checks it again, usually within seconds).'
                  : request.action.startsWith('backup_')
                    ? 'Waiting for the server to start it (usually within seconds).'
                    : request.action === 'promise_close' || request.action === 'promise_drop'
                      ? 'Waiting for the server to update the promise (usually within seconds).'
                      : request.action === 'memory_revert'
                        ? 'Waiting for the server to revert the memory (usually within seconds).'
                        : request.action === 'mind_revert'
                          ? 'Waiting for the server to undo the change (usually within seconds).'
                          : request.action === 'merge_apply' || request.action === 'merge_reject'
                            ? 'Waiting for the server to update the memories (usually within seconds).'
                            : request.action === 'idea_decide' ||
                                request.action === 'influence_label' ||
                                request.action === 'talk_revoke' ||
                                request.action === 'talk_applicant_decide' ||
                                request.action === 'production_review' ||
                                request.action === 'production_new' ||
                                request.action.startsWith('content_')
                              ? 'Waiting for the server to record the decision (usually within seconds).'
                              : request.action === 'doctor_run'
                                ? 'Waiting for the server to run the checks (a few seconds, up to a minute).'
                                : request.action.startsWith('config_')
                                  ? `Waiting for the server: root checks the config, installs it and restarts ${name}, then waits until ${name} is back (up to a minute or two).`
                                  : 'Waiting for the server to process the request (root checks it again and applies it, usually within seconds).'}
        </p>
      )}
      {request.hint !== null && request.status !== 'pending' && (
        <p className="text-[12px] text-warn-fg">{request.hint}</p>
      )}
      {r !== null && (
        <div className="flex flex-col gap-1.5">
          {r.action === 'update' && <UpdateDetails result={r} />}
          {r.voicelab !== undefined && <VoicelabDetails result={r} />}
          {r.epoch !== undefined && <EpochDetails result={r} />}
          {r.action.startsWith('config_') && <ConfigDetails result={r} />}
          {r.action === 'doctor_run' && r.checks !== undefined && (
            <DoctorChecks checks={r.checks} />
          )}
          {r.status === 'applied' &&
            r.action !== 'update' &&
            r.action !== 'refresh_releases' &&
            !r.action.startsWith('voicelab_') &&
            !r.action.startsWith('persona_epoch_') &&
            !r.action.startsWith('backup_') &&
            !r.action.startsWith('promise_') &&
            r.action !== 'memory_revert' &&
            !r.action.startsWith('merge_') &&
            r.action !== 'idea_decide' &&
            r.action !== 'influence_label' &&
            r.action !== 'production_review' &&
            r.action !== 'production_new' &&
            r.action !== 'mind_revert' &&
            r.action !== 'talk_revoke' &&
            r.action !== 'talk_applicant_decide' &&
            !r.action.startsWith('content_') &&
            r.action !== 'doctor_run' &&
            !r.action.startsWith('config_') && (
              <>
                {r.changed !== undefined && r.changed.length > 0 && (
                  <p>
                    Written: <span className="font-mono text-xs">{r.changed.join(', ')}</span>
                  </p>
                )}
                {r.removed !== undefined && r.removed.length > 0 && (
                  <p>
                    Removed: <span className="font-mono text-xs">{r.removed.join(', ')}</span>
                  </p>
                )}
                {r.historyId !== undefined && (
                  <p className="text-muted">
                    The previous version was saved as{' '}
                    <span className="font-mono text-xs">{r.historyId}</span> (History tab).
                  </p>
                )}
                <p className="text-muted">
                  {r.restarted === true
                    ? `${name} is restarting with the new persona.`
                    : r.restarted === false
                      ? `${name} was not restarted; restart the daemon to load the new persona.`
                      : `${name} restarts to load the new persona.`}
                </p>
              </>
            )}
          {r.problems !== undefined &&
            r.problems.length > 0 &&
            PROBLEMS_HEADING[r.code] !== undefined && (
              <p className="text-bad-fg">{PROBLEMS_HEADING[r.code]}</p>
            )}
          {r.problems !== undefined && r.problems.length > 0 && (
            <ul className="list-disc pl-5 font-mono text-xs text-bad-fg">
              {r.problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** What the problems of a refused config change are. */
const PROBLEMS_HEADING: Record<string, string | undefined> = {
  invalid_config: 'The new config does not load:',
  read_only_key: 'These keys can only be changed on the server:',
  secret_value: 'These keys look like they hold a secret; secrets belong in /etc/yuki/env:',
};

/**
 * The config part of a result: the keys that changed (never values), old keys still used, the
 * saved version and the restart, and prominently an automatic rollback. Every value is text.
 */
export function ConfigDetails({ result }: { result: AdminResult }) {
  const name = usePersonaName();
  return (
    <div className="flex flex-col gap-1.5">
      {result.rolledBack === true && (
        <div role="alert" className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-fg">
          <p className="font-medium">The previous config is back.</p>
          <p>
            {name} did not come back on the new config, so the server restored the config it had
            before and restarted {name} on it. Check the message above, fix the change and try
            again.
          </p>
        </div>
      )}
      {result.paths !== undefined && result.paths.length > 0 && (
        <p>
          {result.status === 'applied' ? 'Changed' : 'Keys'}:{' '}
          <span className="font-mono text-xs">{result.paths.join(', ')}</span>
        </p>
      )}
      {result.deprecations !== undefined && result.deprecations.length > 0 && (
        <p className="text-warn-fg">
          Old keys still in use:{' '}
          <span className="font-mono text-xs">{result.deprecations.join(', ')}</span>
        </p>
      )}
      {result.status === 'applied' && result.historyId !== undefined && (
        <p className="text-muted">
          The previous config was saved as{' '}
          <span className="font-mono text-xs">{result.historyId}</span> (History tab).
        </p>
      )}
      {result.status === 'applied' && (
        <p className="text-muted">
          {result.restarted === false
            ? `${name} was not restarted; restart the daemon to load the new config.`
            : `${name} was restarted and is running on the new config.`}
        </p>
      )}
    </div>
  );
}

/**
 * The clean-start part of a result: the epoch, what was archived or restored and, after a
 * revert, the notes left in the archive. Every value is rendered as text.
 */
export function EpochDetails({ result }: { result: AdminResult }) {
  const e = result.epoch;
  if (e === undefined) return null;
  const counts = epochCountsLine(result);
  return (
    <div className="flex flex-col gap-1 text-fg">
      <p>
        {e.name}, clean start of {formatDateTime(e.startedAt)}{' '}
        <span className="font-mono text-xs text-muted">{e.id}</span>
      </p>
      {counts !== null && <p>{counts}</p>}
      {e.kept !== undefined && e.kept.length > 0 && (
        <div>
          <p className="text-warn-fg">
            Left in the archive because a note with the same path exists now:
          </p>
          <ul className="list-disc pl-5 font-mono text-xs">
            {e.kept.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The voicelab part of a result: turns, the estimate and the cost. Every value is text. */
export function VoicelabDetails({ result }: { result: AdminResult }) {
  const v = result.voicelab;
  if (v === undefined) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-fg">
      {v.turns !== undefined && <li>Turns: {v.turns}</li>}
      {v.estimate !== undefined && (
        <li>
          Estimate: {v.estimate.calls} calls, about {formatUsd(v.estimate.usd)}
          {v.estimate.unpriced.length > 0 && (
            <span className="text-warn-fg">
              {' '}
              (no price for:{' '}
              <span className="font-mono text-xs">{v.estimate.unpriced.join(', ')}</span>)
            </span>
          )}
        </li>
      )}
      {v.costUsd !== undefined && <li>Spent: {formatUsd(v.costUsd)}</li>}
      {v.run !== undefined && (
        <li>
          Run: <span className="font-mono text-xs">{v.run}</span>
        </li>
      )}
    </ul>
  );
}

/** `0.2.3 → v0.3.0`, with whatever the result names. */
function fromTo(r: Pick<AdminResult, 'from' | 'to'>): string | null {
  if (r.from === undefined && r.to === undefined) return null;
  return `${r.from ?? '?'} → ${r.to ?? '?'}`;
}

/**
 * The update part of a result: from → to, the installer steps (✓/✗), the doctor summary and,
 * prominently, a rollback. Every value is rendered as text.
 */
export function UpdateDetails({ result }: { result: AdminResult }) {
  const versions = fromTo(result);
  return (
    <div className="flex flex-col gap-2">
      {versions !== null && (
        <p>
          <span className="text-muted">Release: </span>
          <span className="font-mono text-xs">{versions}</span>
        </p>
      )}
      {result.status === 'running' && (
        <p className="text-muted">
          The update is running. Yuki-core and the web restart during it; this takes a few minutes.
        </p>
      )}
      {result.rolledBack === true && (
        <div role="alert" className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-fg">
          <p className="font-medium">
            Rolled back to the previous release
            {result.from !== undefined ? ` (${result.from})` : ''}.
          </p>
          <p>
            The checks after installing failed, so the server restored the release it had before.
            {result.doctor !== undefined && result.doctor.failed.length > 0 && (
              <>
                {' '}
                Failed checks:{' '}
                <span className="font-mono text-xs">{result.doctor.failed.join(', ')}</span>.
              </>
            )}
          </p>
        </div>
      )}
      {result.status === 'applied' && result.code === 'ok' && (
        <p className="text-ok-fg">
          Updated{result.to !== undefined ? ` to ${result.to}` : ''}. Yuki-core and the web were
          restarted.
        </p>
      )}
      {result.steps !== undefined && result.steps.length > 0 && (
        <div>
          <h3 className="label mb-1">Steps</h3>
          <ul className="flex flex-col gap-0.5">
            {result.steps.map((st, i) => (
              <li key={i} className="flex items-center gap-2">
                <span aria-hidden="true" className={st.ok ? 'text-ok-fg' : 'text-bad-fg'}>
                  {st.ok ? '✓' : '✗'}
                </span>
                <span className="font-mono text-xs">{st.name}</span>
                <span className="sr-only">{st.ok ? '(ok)' : '(failed)'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.doctor !== undefined && (
        <div>
          <h3 className="label mb-1">Doctor</h3>
          <p>
            {result.doctor.passed} {result.doctor.passed === 1 ? 'check' : 'checks'} passed
            {result.doctor.failed.length === 0 ? ', none failed.' : ', failed: '}
            {result.doctor.failed.length > 0 && (
              <span className="font-mono text-xs text-bad-fg">
                {result.doctor.failed.join(', ')}
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/** The query of one request, polling until it has a final result (or an unreadable one). */
export function adminRequestQuery(id: string | null) {
  return queryOptions({
    queryKey: ['admin', 'request', id],
    enabled: id !== null,
    queryFn: ({ signal }) =>
      getJson(`/admin/requests/${encodeURIComponent(id ?? '')}`, adminRequestSchema, {}, signal),
    refetchInterval: (q) =>
      q.state.data === undefined || isOpenRequest(q.state.data) ? POLL_MS : false,
  });
}

/** Polls one request until it has a final result (or its result file is unreadable). */
export function useAdminRequest(id: string | null) {
  return useQuery(adminRequestQuery(id));
}

/** A live view of one request, polling until it is done. */
export function RequestTracker({ id }: { id: string }) {
  const q = useAdminRequest(id);
  if (q.isPending) return <SendingBanner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <RequestOutcome request={q.data} />;
}

/** Recent admin requests, newest first. */
export function RequestsTable({
  items,
  onSelect,
  selected,
}: {
  items: AdminRequest[];
  onSelect: (id: string) => void;
  selected: string | null;
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">Action</th>
          <th scope="col">Request</th>
          <th scope="col">What</th>
          <th scope="col">Status</th>
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>
        {items.map((r) => (
          <tr key={r.id} className={selected === r.id ? 'bg-selected' : ''}>
            <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
            <td>{actionLabel(r.action)}</td>
            <td>
              <button
                type="button"
                className="font-mono text-xs text-brand-fg underline"
                title={r.id}
                aria-label={`Show request ${shortId(r.id)}`}
                aria-expanded={selected === r.id}
                onClick={() => {
                  onSelect(r.id);
                }}
              >
                {shortId(r.id)}
              </button>
            </td>
            <td className="max-w-xs">
              {r.summary.files !== undefined && (
                <div className="truncate font-mono text-xs" title={r.summary.files.join(', ')}>
                  {r.summary.files.join(', ')}
                </div>
              )}
              {r.summary.historyId !== undefined && (
                <div className="font-mono text-xs">to {r.summary.historyId}</div>
              )}
              {r.summary.keys !== undefined && (
                <div className="truncate font-mono text-xs" title={r.summary.keys.join(', ')}>
                  {r.summary.keys.join(', ')}
                </div>
              )}
              {r.summary.wholeFile === true && <div className="text-xs">the whole file (YAML)</div>}
              {r.summary.tag !== undefined && (
                <div className="font-mono text-xs">to {r.summary.tag}</div>
              )}
              {r.summary.span !== undefined && <div className="text-xs">{r.summary.span}</div>}
              {r.summary.name !== undefined && <div className="text-xs">for {r.summary.name}</div>}
              {r.summary.epochId !== undefined && (
                <div className="font-mono text-xs">of {r.summary.epochId}</div>
              )}
              {r.summary.variants !== undefined && (
                <div className="truncate font-mono text-xs" title={r.summary.variants.join(', ')}>
                  {r.summary.variants.join(', ')}
                </div>
              )}
              {r.summary.note !== undefined && (
                <div className="truncate text-xs text-muted" title={r.summary.note}>
                  {r.summary.note}
                </div>
              )}
            </td>
            <td>
              <RequestStatusBadge status={r.status} />
            </td>
            <td className="text-xs text-muted">
              {r.result !== null
                ? `${r.result.code}: ${r.result.message}`
                : (r.resultError?.code ?? (r.hint !== null ? 'not processed yet' : ''))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Recent admin requests with their status (optionally only some actions); one can be opened
 * for details. Polls while one is open.
 */
export function RequestsPanel({ actions }: { actions?: readonly string[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({
    queryKey: personaKeys.requests,
    queryFn: ({ signal }) => getJson('/admin/requests', adminRequestListSchema, {}, signal),
    refetchInterval: (query) =>
      query.state.data?.items.some(isOpenRequest) === true ? 5_000 : false,
  });
  if (q.isPending) return <div className="y-skeleton h-24 w-full" aria-label="Loading requests" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const items =
    actions === undefined ? q.data.items : q.data.items.filter((r) => actions.includes(r.action));
  if (items.length === 0) return <EmptyState>No admin requests yet.</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <RequestsTable
          items={items}
          selected={selected}
          onSelect={(id) => {
            setSelected(selected === id ? null : id);
          }}
        />
      </div>
      {selected !== null && (
        <Card title="Request details">
          <RequestTracker id={selected} />
        </Card>
      )}
    </div>
  );
}
