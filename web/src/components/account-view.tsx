import { formatDateTime } from '../lib/format';
import type { AuditEntry, SessionInfo } from '../lib/schemas';
import { Badge, type Tone } from './ui';

const EVENT_TONE: Record<string, Tone> = {
  login: 'good',
  setup: 'good',
  reset: 'warn',
  failure: 'bad',
  lockout: 'bad',
  locked: 'bad',
  rate_limited: 'warn',
  setup_failure: 'bad',
  step_up_failure: 'bad',
  totp_change: 'warn',
  totp_change_failure: 'bad',
};

/** The login audit. Client strings (user agents) are rendered as text. */
export function AuditTable({ items }: { items: AuditEntry[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">Event</th>
          <th scope="col">Client</th>
          <th scope="col">Detail</th>
        </tr>
      </thead>
      <tbody>
        {items.map((e) => (
          <tr key={e.id}>
            <td className="whitespace-nowrap">{formatDateTime(e.time)}</td>
            <td>
              <Badge tone={EVENT_TONE[e.event] ?? 'neutral'}>{e.event.replaceAll('_', ' ')}</Badge>
            </td>
            <td className="max-w-xs">
              <div>{e.client}</div>
              <div className="truncate text-xs text-zinc-500" title={e.userAgent}>
                {e.userAgent}
              </div>
            </td>
            <td className="text-zinc-600 dark:text-zinc-400">{e.detail ?? ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Live sessions with a revoke button for each other session. */
export function SessionsTable({
  items,
  currentId,
  onRevoke,
  busy,
}: {
  items: SessionInfo[];
  currentId: string;
  onRevoke: (id: string) => void;
  busy: boolean;
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Client</th>
          <th scope="col">Signed in</th>
          <th scope="col">Last active</th>
          <th scope="col">Expires</th>
          <th scope="col">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((s) => (
          <tr key={s.id}>
            <td className="max-w-xs">
              <div className="flex items-center gap-2">
                {s.client}
                {s.id === currentId && <Badge tone="accent">this browser</Badge>}
              </div>
              <div className="truncate text-xs text-zinc-500" title={s.userAgent}>
                {s.userAgent}
              </div>
            </td>
            <td className="whitespace-nowrap">{formatDateTime(s.createdAt)}</td>
            <td className="whitespace-nowrap">{formatDateTime(s.lastSeenAt)}</td>
            <td className="whitespace-nowrap">{formatDateTime(s.expiresAt)}</td>
            <td className="text-right">
              {s.id !== currentId && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    onRevoke(s.id);
                  }}
                >
                  End
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
