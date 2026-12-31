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
  recovery_codes_new: 'warn',
};

/** The tone of a login audit event (unknown events are quiet). */
export function auditTone(event: string): StatusTone {
  return EVENT_TONE[event] ?? 'quiet';
}

/** A time in milliseconds, relative with the exact time on hover. */
function Ms({ ms, now, className }: { ms: number; now: number; className?: string }) {
  const iso = new Date(ms).toISOString();
  return (
    <time dateTime={iso} title={exactTime(iso)} className={`whitespace-nowrap ${className ?? ''}`}>
      {relativeTime(iso, now)}
    </time>
  );
}

/** The login audit as a feed, newest first. Client strings (user agents) are rendered as text. */
export function AuditTable({
  items,
  now = browserClock.now(),
}: {
  items: AuditEntry[];
  now?: number;
}) {
  return (
    <ol className="y-feed y-afeed" aria-label="Login audit">
      {items.map((e) => (
        <li key={e.id} className="y-fi">
          <Ms ms={e.time} now={now} className="y-fi-t" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={auditTone(e.event)} label={e.event.replaceAll('_', ' ')} />
              <span className="min-w-0 truncate">{e.client}</span>
            </div>
            {e.detail !== null && e.detail !== '' && (
              <span className="y-m line-clamp-2 break-words">{e.detail}</span>
            )}
            <span className="y-d truncate" title={e.userAgent}>
              {e.userAgent}
            </span>
          </div>
        </li>
      ))}
    </ol>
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
    <div className="y-card">
      {sorted.map((s) => {
        const expires = new Date(s.expiresAt);
        const here = s.id === currentId;
        return (
          <article key={s.id} className="y-row" data-tight="true" aria-label={s.client}>
            <div className="y-rt">
              <span className="y-t truncate">{s.client}</span>
              {here ? (
                <StatusBadge tone="ok" label="this browser" />
              ) : (
                <span className="y-d whitespace-nowrap">
                  last active <Ms ms={s.lastSeenAt} now={now} />
                </span>
              )}
            </div>
            <p className="y-m truncate" title={s.userAgent}>
              {s.userAgent}
            </p>
            <p className="y-d">
              signed in <Ms ms={s.createdAt} now={now} />
              {' · '}
              expires{' '}
              <span title={exactTime(expires.toISOString())}>
                {expires.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </span>
            </p>
            {!here && (
              <div className="y-acts">
                <button
                  type="button"
                  className="y-btn"
                  disabled={busy}
                  aria-label={`End the session of ${s.client}`}
                  onClick={() => {
                    onRevoke(s.id);
                  }}
                >
                  <IconClose className="size-3.5" />
                  End
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
