import { Link } from 'react-router';
import { heartbeatWarningOf } from '../lib/promises';
import type { Status } from '../lib/schemas';

/**
 * A warning when one kind of heartbeat took most of the last 24 hours (for example promises
 * crowding out roaming and rest), with a way to the Promises page when promises are the cause.
 * Renders nothing when the heartbeats are balanced and on a core that does not report the balance.
 */
export function HeartbeatBalanceNotice({
  status,
}: {
  status: Pick<Status, 'heartbeat'> | undefined;
}) {
  const w = heartbeatWarningOf(status);
  if (w === null) return null;
  return (
    <div role="status" className="y-request" data-tone="warn">
      <span className="y-request-dot" aria-hidden="true" />
      <p className="text-fg">
        <span className="font-medium">Unbalanced heartbeats:</span> {w.text}
        {w.kind === 'promise' && (
          <>
            {' '}
            <Link to="/promises" className="y-link font-medium">
              Review the open promises
            </Link>{' '}
            and close or drop the ones that are done or no longer worth the effort.
          </>
        )}
      </p>
    </div>
  );
}

/** A small top-bar link to the Heartbeats page while the heartbeats are unbalanced. */
export function HeartbeatBalanceDot({ status }: { status: Pick<Status, 'heartbeat'> | undefined }) {
  const w = heartbeatWarningOf(status);
  if (w === null) return null;
  return (
    <Link
      to="/heartbeats"
      title={w.text}
      className="flex items-center gap-1.5 text-xs text-warn-fg hover:underline"
    >
      <span className="size-2 rounded-full bg-warn" aria-hidden="true" />
      heartbeats unbalanced
    </Link>
  );
}
