import { useQuery } from '@tanstack/react-query';
import { getJson } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { adminRequestSchema, type AdminRequest } from '../lib/persona';
import { Badge, ErrorState, Spinner, type Tone } from './ui';

/** How often a pending request is re-read. */
const POLL_MS = 2_000;

const STATUS_TONE: Record<AdminRequest['status'], Tone> = {
  pending: 'info',
  applied: 'good',
  refused: 'bad',
  failed: 'bad',
  expired: 'warn',
};

const ACTION_LABEL: Record<string, string> = {
  persona_apply: 'Persona change',
  persona_rollback: 'Persona rollback',
  update: 'Update',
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
  const r = request.result;
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <RequestStatusBadge status={request.status} />
        <span className="font-medium">{actionLabel(request.action)}</span>
        <span className="font-mono text-xs text-zinc-500" title={request.id}>
          {shortId(request.id)}
        </span>
        <span className="text-xs text-zinc-500">{formatDateTime(request.createdAt)}</span>
      </div>
      {request.resultError !== null && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          The result could not be read ({request.resultError.code}): {request.resultError.message}
        </p>
      )}
      {r === null && request.resultError === null && (
        <p className="text-zinc-600 dark:text-zinc-400">
          Waiting for the server to process the request (root checks it again and applies it,
          usually within seconds).
        </p>
      )}
      {request.hint !== null && (
        <p className="text-amber-700 dark:text-amber-300">{request.hint}</p>
      )}
      {r !== null && (
        <div className="flex flex-col gap-1.5">
          <p>
            <span className="font-mono text-xs text-zinc-500">{r.code}</span> {r.message}
          </p>
          {r.status === 'applied' && (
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
                <p className="text-zinc-600 dark:text-zinc-400">
                  The previous version was saved as{' '}
                  <span className="font-mono text-xs">{r.historyId}</span> (History tab).
                </p>
              )}
              <p className="text-zinc-600 dark:text-zinc-400">
                {r.restarted === true
                  ? 'Yuki is restarting with the new persona.'
                  : r.restarted === false
                    ? 'Yuki was not restarted; restart the daemon to load the new persona.'
                    : 'Yuki restarts to load the new persona.'}
              </p>
            </>
          )}
          {r.problems !== undefined && r.problems.length > 0 && (
            <ul className="list-disc pl-5 font-mono text-xs text-red-700 dark:text-red-300">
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

/** Polls one request until it has a result (or its result file is unreadable). */
export function useAdminRequest(id: string | null) {
  return useQuery({
    queryKey: ['admin', 'request', id],
    enabled: id !== null,
    queryFn: ({ signal }) =>
      getJson(`/admin/requests/${encodeURIComponent(id ?? '')}`, adminRequestSchema, {}, signal),
    refetchInterval: (q) =>
      q.state.data === undefined ||
      (q.state.data.status === 'pending' && q.state.data.resultError === null)
        ? POLL_MS
        : false,
  });
}

/** A live view of one request, polling until it is done. */
export function RequestTracker({ id }: { id: string }) {
  const q = useAdminRequest(id);
  if (q.isPending) return <Spinner label="Sending" />;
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
          <tr
            key={r.id}
            className={selected === r.id ? 'bg-accent-50/60 dark:bg-accent-900/20' : ''}
          >
            <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
            <td>{actionLabel(r.action)}</td>
            <td>
              <button
                type="button"
                className="font-mono text-xs text-accent-700 underline dark:text-accent-300"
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
              {r.summary.note !== undefined && (
                <div className="truncate text-xs text-zinc-500" title={r.summary.note}>
                  {r.summary.note}
                </div>
              )}
            </td>
            <td>
              <RequestStatusBadge status={r.status} />
            </td>
            <td className="text-xs text-zinc-600 dark:text-zinc-400">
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
