import { Link } from 'react-router';
import { formatTime } from '../lib/format';
import type { ActivityEntry } from '../lib/schemas';
import { runPath } from './turns';
import { Badge, type Tone } from './ui';

const CATEGORY_TONE: Record<string, Tone> = {
  alert: 'bad',
  cost: 'warn',
  decision: 'accent',
  result: 'good',
  heartbeat: 'info',
  nightly: 'info',
};

/**
 * Activity log lines. The entry's own `link` is not rendered (it points at whatever viewer URL the
 * daemon is configured with); the run link is built from the run id instead.
 */
export function ActivityList({ items }: { items: ActivityEntry[] }) {
  return (
    <ol className="divide-y divide-zinc-100 dark:divide-zinc-800">
      {items.map((e) => (
        <li key={e.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:gap-4">
          <time
            dateTime={e.time}
            className="w-32 shrink-0 text-xs whitespace-nowrap text-zinc-500 tabular-nums sm:pt-0.5"
          >
            {formatTime(e.time)}
          </time>
          <div className="flex w-56 shrink-0 flex-wrap gap-1">
            <Badge tone={CATEGORY_TONE[e.category] ?? 'neutral'}>{e.category}</Badge>
            <Badge>{e.type}</Badge>
          </div>
          <div className="min-w-0 flex-1">
            <p className="break-words whitespace-pre-wrap">{e.text}</p>
            <div className="mt-0.5 flex flex-wrap gap-3 text-xs text-zinc-500">
              {e.lane !== null && <span>{e.lane}</span>}
              {e.runId !== null && (
                <Link
                  to={runPath(e.runId)}
                  className="text-accent-700 hover:underline dark:text-accent-300"
                >
                  run {e.runId}
                </Link>
              )}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
