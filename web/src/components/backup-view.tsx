import type { ReactNode } from 'react';
import {
  backupHeadline,
  backupJobLabel,
  formatRelative,
  problemLine,
  targetHealth,
  visibleProblem,
  type BackupStatus,
  type BackupTarget,
} from '../lib/backup';
import { formatDateTime, formatInt } from '../lib/format';
import { CopyButton } from './kit/details-block';
import { StatusBadge } from './kit/status-badge';

/** A time as `5 min ago` with the full local time on hover, or `never`. */
export function When({ iso, now }: { iso: string | null; now: number }) {
  if (iso === null) return <span className="text-muted">never</span>;
  return (
    <time dateTime={iso} title={formatDateTime(iso)}>
      {formatRelative(iso, now)}
    </time>
  );
}

/** An ok / failed badge. */
export function OkBadge({ ok }: { ok: boolean }) {
  return <StatusBadge tone={ok ? 'ok' : 'bad'} label={ok ? 'ok' : 'failed'} />;
}

/** One step of a target (snapshot, check, restore test): when and ok/failed, or never. */
function Step({
  label,
  step,
  now,
  children,
}: {
  label: string;
  step: { at: string; ok: boolean } | null;
  now: number;
  children?: ReactNode;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="flex flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2 tabular-nums">
          {step === null ? (
            <StatusBadge tone="quiet" label="never" />
          ) : (
            <>
              <When iso={step.at} now={now} />
              <OkBadge ok={step.ok} />
            </>
          )}
        </span>
        {step !== null && children}
      </dd>
    </>
  );
}

/** One restic target: its last snapshot, repository check and restore test. Values are text. */
export function TargetCard({ target, now }: { target: BackupTarget; now: number }) {
  const health = targetHealth(target);
  const b = target.backup;
  const r = target.restoreTest;
  // The last problem stays visible after a later success; it does not change the health badge.
  const problem = visibleProblem(target, now);
  const errors = [b?.error, target.check?.error, r?.error].filter(
    (e): e is string => e !== undefined && e !== '',
  );
  return (
    <article className="y-row" aria-label={target.name}>
      <div className="y-rt">
        <h3 className="y-t break-all">{target.name}</h3>
        {health === 'never' ? (
          <StatusBadge tone="quiet" label="never" />
        ) : health === 'ok' ? (
          <StatusBadge tone="ok" label="ok" />
        ) : (
          <StatusBadge tone="bad" label="needs attention" />
        )}
      </div>
      <dl className="y-kv">
        <Step label="Last snapshot" step={b} now={now}>
          {b !== null && (b.snapshot !== undefined || b.files !== undefined) && (
            <span className="y-d">
              {b.snapshot !== undefined && (
                <>
                  snapshot{' '}
                  <span className="font-mono" title={b.snapshot}>
                    {b.snapshot.slice(0, 8)}
                  </span>
                </>
              )}
              {b.snapshot !== undefined && b.files !== undefined && ' · '}
              {b.files !== undefined && `${formatInt(b.files)} files`}
            </span>
          )}
        </Step>
        <Step label="Repository check" step={target.check} now={now} />
        <Step label="Restore test" step={r} now={now}>
          {r?.snapshot !== undefined && (
            <span className="y-d">
              from snapshot{' '}
              <span className="font-mono" title={r.snapshot}>
                {r.snapshot.slice(0, 8)}
              </span>
            </span>
          )}
        </Step>
      </dl>
      {problem !== null && (
        <details className="y-fold">
          <summary className="text-warn-fg" title={problem.message}>
            {problemLine(problem, now)}
          </summary>
          <div className="mt-1.5 flex items-start gap-2">
            <p className="y-code min-w-0 flex-1">
              {formatDateTime(problem.at)}: {problem.message}
            </p>
            <CopyButton text={problem.message} />
          </div>
        </details>
      )}
      {errors.map((e, i) => (
        <div key={i} className="flex items-start gap-2">
          <p className="y-code y-err min-w-0 flex-1">{e}</p>
          <CopyButton text={e} />
        </div>
      ))}
    </article>
  );
}

/** The big answer: am I safe? (its state, title and what it means), as the page's first row. */
export function BackupHeadlineView({
  status,
  now,
  action,
}: {
  status: BackupStatus;
  now: number;
  action?: ReactNode;
}) {
  const h = backupHeadline(status, now);
  return (
    <section className="y-card" aria-label="Backup state">
      <div className="y-row">
        <div className="y-rt">
          <h2 className="y-t">{h.title}</h2>
          <StatusBadge
            tone={h.tone}
            label={
              h.tone === 'ok'
                ? 'safe'
                : h.tone === 'bad'
                  ? 'needs attention'
                  : h.tone === 'warn'
                    ? 'worth a look'
                    : 'no backup yet'
            }
          />
        </div>
        <p className="y-m">{h.detail}</p>
        {action}
      </div>
    </section>
  );
}

/** The newest restore test of any target, or null. */
function lastRestoreTest(status: BackupStatus): { at: string; ok: boolean } | null {
  let best: { at: string; ok: boolean } | null = null;
  for (const t of status.targets) {
    const r = t.restoreTest;
    if (r !== null && (best === null || Date.parse(r.at) > Date.parse(best.at))) best = r;
  }
  return best;
}

/**
 * The backup state: the headline, four numbers (last backup, places, local copy, last restore
 * test), a row per restic target and the scheduled jobs. Every value from the core is text.
 */
export function BackupStatusView({
  status,
  now,
  actions,
}: {
  status: BackupStatus;
  now: number;
  /** A line of moves under the numbers (check the off-site copies, test a restore). */
  actions?: ReactNode;
}) {
  const restore = lastRestoreTest(status);
  return (
    <div className="flex flex-col gap-7">
      <BackupHeadlineView status={status} now={now} />
      <div className="y-tiles">
        <div className="y-card y-tile">
          <span>Last backup</span>
          <strong>
            <When iso={status.lastRunAt} now={now} />
          </strong>
        </div>
        <div className="y-card y-tile">
          <span>{status.targets.length === 0 ? 'Kept on' : 'This server and off-site'}</span>
          <strong>
            {status.targets.length === 0
              ? 'this server'
              : `${String(status.targets.length + 1)} places`}
          </strong>
        </div>
        <div className="y-card y-tile">
          <span>Local copy</span>
          <strong>
            {status.local === null
              ? 'none yet'
              : `${formatInt(status.local.exportFiles)} export files`}
          </strong>
        </div>
        <div className="y-card y-tile">
          <span>Last restore test</span>
          <strong>
            {restore === null ? 'never' : <When iso={restore.at} now={now} />}
            {restore !== null && !restore.ok && <span className="y-err"> · failed</span>}
          </strong>
        </div>
      </div>
      {actions}
      <section className="y-sec" aria-label="Off-site copies">
        <h2 className="y-h2">
          Off-site copies <span className="y-h2-n">{status.targets.length}</span>
        </h2>
        {status.targets.length === 0 ? (
          <div className="y-card y-empty">
            <p className="y-t">Only on this server</p>
            <p className="y-m">
              No restic targets are configured: backups are kept on this server only (the local
              database copy and export). Add a target in the core&apos;s configuration to keep
              copies elsewhere.
            </p>
          </div>
        ) : (
          <div className="y-card">
            {status.targets.map((t, i) => (
              <TargetCard key={i} target={t} now={now} />
            ))}
          </div>
        )}
      </section>
      <section className="y-sec" aria-label="Scheduled jobs">
        <h2 className="y-h2">Scheduled jobs</h2>
        <p className="y-m">
          Their last scheduled runs (a backup started by hand is not one). By default the repository
          check runs weekly and the restore test on the 1st of the month.
        </p>
        {status.jobs.length === 0 ? (
          <div className="y-card y-empty">
            <p className="y-m">The core reports no backup jobs.</p>
          </div>
        ) : (
          <div className="y-card overflow-hidden">
            <table className="y-tbl" data-stack="true">
              <caption className="sr-only">Scheduled backup jobs</caption>
              <thead>
                <tr>
                  <th scope="col">Job</th>
                  <th scope="col">Last run</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {status.jobs.map((j, i) => (
                  <tr key={i}>
                    <th scope="row">{backupJobLabel(j.name)}</th>
                    <td data-l="Last run" className="text-muted">
                      <When iso={j.lastRunAt} now={now} />
                    </td>
                    <td>
                      {j.outcome !== null ? (
                        <StatusBadge word={j.outcome} />
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
