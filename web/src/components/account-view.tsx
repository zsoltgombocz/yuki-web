import { browserClock } from '../lib/clock';
import type { StatusTone } from '../lib/runs';
import type { AuditEntry, SessionInfo } from '../lib/schemas';
import { exactTime, relativeTime } from '../lib/time';
import { IconClose } from './icons';
import { StatusBadge } from './kit/status-badge';

const EVENT_TONE: Record<string, StatusTone> = {
  login: 'ok',
  setup: 'ok',
  reset: 'warn',
  failure: 'bad',
  lockout: 'bad',
  locked: 'bad',
  rate_limited: 'warn',
  setup_failure: 'bad',
  step_up: 'ok',
  step_up_failure: 'bad',
  totp_change: 'warn',
  totp_change_failure: 'bad',
  password_changed: 'warn',
  password_change_failure: 'bad',
};

/** The tone of a login audit event (unknown events are quiet). */
export function auditTone(event: string): StatusTone {
  return EVENT_TONE[event] ?? 'quiet';
}

/** A time in milliseconds, relative with the exact time on hover. */
function Ms({ ms, now }: { ms: number; now: number }) {
  const iso = new Date(ms).toISOString();
  return (
    <time dateTime={iso} title={exactTime(iso)} className="whitespace-nowrap">
      {relativeTime(iso, now)}
    </time>
  );
}

/** The login audit, newest first. Client strings (user agents) are rendered as text. */
export function AuditTable({
  items,
  now = browserClock.now(),
}: {
  items: AuditEntry[];
  now?: number;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="y-table" data-density="dense">
        <caption className="sr-only">Login audit</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Event</th>
            <th scope="col">Client</th>
            <th scope="col">Detail</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id}>
              <td className="text-muted">
                <Ms ms={e.time} now={now} />
              </td>
              <td>
                <StatusBadge tone={auditTone(e.event)} label={e.event.replaceAll('_', ' ')} />
              </td>
              <td className="max-w-[18rem]">
                <div className="truncate">{e.client}</div>
                <div className="truncate text-[11.5px] text-subtle" title={e.userAgent}>
                  {e.userAgent}
                </div>
              </td>
              <td className="max-w-[22rem] text-[12.5px] text-muted">
                <span className="line-clamp-2 break-words">{e.detail ?? ''}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Live sessions, this browser first, with End for every other session. */
export function SessionsTable({
  items,
  currentId,
  onRevoke,
  busy,
  now = browserClock.now(),
}: {
  items: SessionInfo[];
  currentId: string;
  onRevoke: (id: string) => void;
  busy: boolean;
  now?: number;
}) {
  const sorted = [...items].sort(
    (a, b) =>
      Number(b.id === currentId) - Number(a.id === currentId) || b.lastSeenAt - a.lastSeenAt,
  );
  return (
    <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
      {sorted.map((s) => {
        const expires = new Date(s.expiresAt);
        return (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5">
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <span className="truncate">{s.client}</span>
                {s.id === currentId && <StatusBadge tone="run" label="this browser" />}
              </div>
              <div className="truncate text-[11.5px] text-subtle" title={s.userAgent}>
                {s.userAgent}
              </div>
            </div>
            <dl className="grid grid-cols-[7.5rem_6rem_4.5rem] gap-x-4 text-[12px] tabular-nums">
              <div>
                <dt className="text-subtle">Signed in</dt>
                <dd>
                  <Ms ms={s.createdAt} now={now} />
                </dd>
              </div>
              <div>
                <dt className="text-subtle">Last active</dt>
                <dd>
                  <Ms ms={s.lastSeenAt} now={now} />
                </dd>
              </div>
              <div>
                <dt className="text-subtle">Expires</dt>
                <dd className="whitespace-nowrap" title={exactTime(expires.toISOString())}>
                  {expires.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </dd>
              </div>
            </dl>
            <div className="w-16 text-right">
              {s.id !== currentId && (
                <button
                  type="button"
                  className="y-btn"
                  data-size="sm"
                  data-variant="ghost"
                  disabled={busy}
                  aria-label={`End the session of ${s.client}`}
                  onClick={() => {
                    onRevoke(s.id);
                  }}
                >
                  <IconClose className="size-3.5" />
                  End
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
