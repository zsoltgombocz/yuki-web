import { formatDateTime } from '../lib/format';
import { personLabel, runPagePath, statusTone, wordLabel, type People } from '../lib/runs';
import type { Job, Reminder } from '../lib/schemas';
import { relativeTime } from '../lib/time';
import { PersonChip, RunChip } from './kit/chips';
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

/** Whether a job's last run is worth a look (it failed or warned). */
export function jobNeedsLook(j: Job): boolean {
  const t = statusTone(j.lastOutcome);
  return t === 'bad' || t === 'warn';
}

/**
 * Background jobs as a table (a block per job on a phone): the job, its last outcome and its last
 * run. With `onOpen` the job's name opens it in the drawer (its kept state is there).
 */
export function JobsTable({
  items,
  now,
  selected = null,
  onOpen,
}: {
  items: Job[];
  now: number;
  selected?: string | null;
  onOpen?: (name: string) => void;
}) {
  return (
    <table className="y-tbl" data-stack="true">
      <caption className="sr-only">Background jobs</caption>
      <thead>
        <tr>
          <th scope="col">Job</th>
          <th scope="col">State</th>
          <th scope="col">Last run</th>
        </tr>
      </thead>
      <tbody>
        {items.map((j) => (
          <tr key={j.name} aria-selected={selected === j.name ? 'true' : undefined}>
            <th scope="row">
              {onOpen !== undefined ? (
                <button
                  type="button"
                  className="y-link text-left font-medium"
                  onClick={() => {
                    onOpen(j.name);
                  }}
                >
                  {jobLabel(j.name)}
                </button>
              ) : (
                <span className="font-medium">{jobLabel(j.name)}</span>
              )}
              <span className="y-setkey ml-2 max-md:hidden">{j.name}</span>
            </th>
            <td>
              {j.lastOutcome !== null ? (
                <StatusBadge word={j.lastOutcome} />
              ) : (
                <StatusBadge tone="quiet" label="not run yet" />
              )}
            </td>
            <td data-l="Last run" className="text-muted">
              <When iso={j.lastRunAt} now={now} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One job in the drawer: its name and state, its last run, and its kept state under Details. */
export function JobPanel({ job, now }: { job: Job; now: number }) {
  const keys = Object.keys(job.state).length;
  return (
    <>
      <header className="y-dh pr-24">
        <div>
          <h2 className="y-h1">{jobLabel(job.name)}</h2>
          <div className="y-line">
            {job.lastOutcome !== null ? (
              <StatusBadge word={job.lastOutcome} />
            ) : (
              <StatusBadge tone="quiet" label="not run yet" />
            )}
            <span className="y-d">
              last run <When iso={job.lastRunAt} now={now} />
            </span>
          </div>
        </div>
      </header>
      <div className="y-db">
        <section className="y-sec" aria-label="Last run">
          <h2 className="y-h2">Last run</h2>
          <dl className="y-kv">
            <dt>When</dt>
            <dd>{job.lastRunAt === null ? 'never' : formatDateTime(job.lastRunAt)}</dd>
            <dt>Result</dt>
            <dd>{job.lastOutcome === null ? 'none yet' : wordLabel(job.lastOutcome)}</dd>
          </dl>
        </section>
        <details className="y-fold" open={keys > 0 || undefined}>
          <summary>Details</summary>
          <dl className="y-kv mt-3">
            <dt>Job name</dt>
            <dd>
              <span className="y-mono">{job.name}</span>
            </dd>
            <dt>Kept state</dt>
            <dd>{keys === 0 ? 'nothing' : `${String(keys)} ${keys === 1 ? 'key' : 'keys'}`}</dd>
          </dl>
          {keys > 0 && (
            <div className="mt-3">
              <JsonBlock value={job.state} maxChars={3000} />
            </div>
          )}
        </details>
      </div>
    </>
  );
}

/** Reminders by due time: the note, for whom, when, its status and the run that made it. */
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
    <table className="y-tbl" data-stack="true">
      <caption className="sr-only">Reminders</caption>
      <thead>
        <tr>
          <th scope="col">What</th>
          <th scope="col">For whom</th>
          <th scope="col">When</th>
          <th scope="col">Status</th>
          <th scope="col">Run</th>
        </tr>
      </thead>
      <tbody>
        {items.map((r) => (
          <tr key={r.id}>
            <th scope="row" className="max-w-md">
              <span className="line-clamp-3 break-words whitespace-pre-wrap">{r.note}</span>
              <span className="y-d block font-normal">{r.origin.replace(/_/g, ' ')}</span>
            </th>
            <td>
              {r.personId !== null ? (
                <PersonChip id={r.personId} name={personLabel(r.personId, people)} />
              ) : (
                <span className="text-subtle">—</span>
              )}
              {r.channel !== null && <span className="y-d ml-2">{r.channel}</span>}
            </td>
            <td data-l="When" className="whitespace-nowrap text-muted">
              <When iso={r.dueAt} now={now} />
            </td>
            <td>
              <StatusBadge word={r.status} />
              {r.error !== undefined && r.error !== null && (
                <span className="y-err mt-1 block text-[12px]">{r.error}</span>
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
  );
}
