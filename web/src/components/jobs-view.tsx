import { Link } from 'react-router';
import { formatDateTime, formatTime } from '../lib/format';
import type { Job, Reminder } from '../lib/schemas';
import { JsonBlock } from './text';
import { runPath } from './turns';
import { Badge, outcomeTone } from './ui';

/** Background jobs and their last run. */
export function JobsTable({ items }: { items: Job[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Job</th>
          <th scope="col">Last run</th>
          <th scope="col">Outcome</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {items.map((j) => (
          <tr key={j.name}>
            <td className="font-medium">{j.name}</td>
            <td className="whitespace-nowrap">
              {j.lastRunAt !== null ? formatDateTime(j.lastRunAt) : 'never'}
            </td>
            <td>
              {j.lastOutcome !== null ? (
                <Badge tone={outcomeTone(j.lastOutcome)}>{j.lastOutcome}</Badge>
              ) : (
                '–'
              )}
            </td>
            <td className="w-1/2">
              {Object.keys(j.state).length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-xs text-zinc-500">
                    {Object.keys(j.state).length} keys
                  </summary>
                  <JsonBlock value={j.state} maxChars={3000} />
                </details>
              ) : (
                <span className="text-zinc-400">–</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Reminders by due time. */
export function RemindersTable({ items }: { items: Reminder[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Due</th>
          <th scope="col">Note</th>
          <th scope="col">For</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {items.map((r) => (
          <tr key={r.id}>
            <td className="whitespace-nowrap">{formatTime(r.dueAt)}</td>
            <td className="max-w-md">
              <p className="break-words whitespace-pre-wrap">{r.note}</p>
              {r.createdRunId !== null && (
                <Link
                  to={runPath(r.createdRunId)}
                  className="text-xs text-accent-700 hover:underline dark:text-accent-300"
                >
                  created by run
                </Link>
              )}
            </td>
            <td className="text-xs">
              <div>{r.personId ?? '–'}</div>
              <div className="text-zinc-500">{r.channel ?? ''}</div>
              <div className="text-zinc-500">{r.origin}</div>
            </td>
            <td>
              <Badge tone={outcomeTone(r.status)}>{r.status}</Badge>
              {r.error !== undefined && r.error !== null && (
                <div className="mt-1 text-xs text-red-600">{r.error}</div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
