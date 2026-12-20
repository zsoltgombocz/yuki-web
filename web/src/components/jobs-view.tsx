import { formatDateTime } from '../lib/format';
import { personLabel, runPagePath, type People } from '../lib/runs';
import type { Job, Reminder } from '../lib/schemas';
import { relativeTime } from '../lib/time';
import { PersonChip, RunChip } from './kit/chips';
import { Collapsible } from './kit/details-block';
import { StatusBadge } from './kit/status-badge';
import { JsonBlock } from './text';

const JOB_LABEL: Record<string, string> = {
  heartbeat: 'Heartbeat',
  nightly: 'Nightly consolidation',
  weekly: 'Weekly review',
  backup: 'Backup',
  backup_check: 'Backup check',
  restore_test: 'Restore test',
  mind_tick: 'Mind tick',
};

/** A readable name for a background job (unknown names keep their own word). */
export function jobLabel(name: string): string {
  return JOB_LABEL[name] ?? name.replace(/_/g, ' ');
}

function When({ iso, now }: { iso: string | null; now: number }) {
  if (iso === null) return <span className="text-muted">never</span>;
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className="whitespace-nowrap">
      {relativeTime(iso, now)}
    </time>
  );
}

/** Background jobs: last run, its outcome, and the job's own state folded away. */
export function JobsTable({ items, now }: { items: Job[]; now: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="y-table">
        <caption className="sr-only">Background jobs</caption>
        <thead>
          <tr>
            <th scope="col">Job</th>
            <th scope="col">Last run</th>
            <th scope="col">Last outcome</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {items.map((j) => (
            <tr key={j.name}>
              <td>
                <div className="font-medium">{jobLabel(j.name)}</div>
                <div className="font-mono text-[11.5px] text-subtle">{j.name}</div>
              </td>
              <td className="text-muted">
                <When iso={j.lastRunAt} now={now} />
              </td>
              <td>
                {j.lastOutcome !== null ? (
                  <StatusBadge word={j.lastOutcome} />
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </td>
              <td className="w-1/2">
                {Object.keys(j.state).length > 0 ? (
                  <Collapsible
                    title="State"
                    note={`${Object.keys(j.state).length} ${Object.keys(j.state).length === 1 ? 'key' : 'keys'}`}
                  >
                    <JsonBlock value={j.state} maxChars={3000} />
                  </Collapsible>
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Reminders by due time: when, the note, for whom, where it came from and its status. */
export function RemindersTable({
  items,
  now,
  people = new Map(),
}: {
  items: Reminder[];
  now: number;
  people?: People;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="y-table">
        <caption className="sr-only">Reminders</caption>
        <thead>
          <tr>
            <th scope="col">Due</th>
            <th scope="col">Note</th>
            <th scope="col">For</th>
            <th scope="col">Status</th>
            <th scope="col">Run</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-muted">
                <When iso={r.dueAt} now={now} />
              </td>
              <td className="max-w-md">
                <p className="line-clamp-3 break-words whitespace-pre-wrap">{r.note}</p>
                <p className="text-[11.5px] text-subtle">{r.origin.replace(/_/g, ' ')}</p>
              </td>
              <td>
                {r.personId !== null ? (
                  <PersonChip id={r.personId} name={personLabel(r.personId, people)} />
                ) : (
                  <span className="text-subtle">—</span>
                )}
                {r.channel !== null && (
                  <div className="mt-1 text-[11.5px] text-muted">{r.channel}</div>
                )}
              </td>
              <td>
                <StatusBadge word={r.status === 'delivered' ? 'delivered' : r.status} />
                {r.error !== undefined && r.error !== null && (
                  <div className="mt-1 text-[12px] text-bad-fg">{r.error}</div>
                )}
              </td>
              <td>
                {r.createdRunId !== null ? (
                  <RunChip runId={r.createdRunId} to={runPagePath(r.createdRunId)} />
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
