import type { ReactNode } from 'react';
import {
  backupJobLabel,
  formatRelative,
  targetHealth,
  type BackupStatus,
  type BackupTarget,
} from '../lib/backup';
import { formatDateTime, formatInt } from '../lib/format';
import { Badge, Card, KeyValues, outcomeTone } from './ui';

/** A time as `5 min ago` with the full local time next to it, or `never`. */
export function When({ iso, now }: { iso: string | null; now: number }) {
  if (iso === null) return <span className="text-zinc-500">never</span>;
  return (
    <span>
      {formatRelative(iso, now)}{' '}
      <time dateTime={iso} className="text-xs text-zinc-500">
        ({formatDateTime(iso)})
      </time>
    </span>
  );
}

/** An ok / failed badge. */
export function OkBadge({ ok }: { ok: boolean }) {
  return ok ? <Badge tone="good">ok</Badge> : <Badge tone="bad">failed</Badge>;
}

/** One step of a target (snapshot, check, restore test): when, ok/failed, details or the error. */
function Step({
  label,
  step,
  now,
  children,
}: {
  label: string;
  step: { at: string; ok: boolean; error?: string | undefined } | null;
  now: number;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-zinc-100 py-2 first:pt-0 last:border-0 last:pb-0 dark:border-zinc-800/60">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">{label}</h3>
        {step === null ? (
          <Badge>never</Badge>
        ) : (
          <>
            <OkBadge ok={step.ok} />
            <When iso={step.at} now={now} />
          </>
        )}
      </div>
      {step !== null && children}
      {step?.error !== undefined && (
        <p className="break-words text-red-700 dark:text-red-300">{step.error}</p>
      )}
    </div>
  );
}

/** One restic target: its last snapshot, repository check and restore test. Values are text. */
export function TargetCard({ target, now }: { target: BackupTarget; now: number }) {
  const health = targetHealth(target);
  const b = target.backup;
  const r = target.restoreTest;
  return (
    <Card
      title={<span className="break-all">{target.name}</span>}
      actions={
        health === 'never' ? (
          <Badge>never</Badge>
        ) : health === 'ok' ? (
          <Badge tone="good">ok</Badge>
        ) : (
          <Badge tone="bad">needs attention</Badge>
        )
      }
    >
      <Step label="Last snapshot" step={b} now={now}>
        {b !== null && (b.snapshot !== undefined || b.files !== undefined) && (
          <p className="text-zinc-700 dark:text-zinc-300">
            {b.snapshot !== undefined && (
              <>
                snapshot <span className="font-mono text-xs">{b.snapshot}</span>
              </>
            )}
            {b.snapshot !== undefined && b.files !== undefined && ' · '}
            {b.files !== undefined && `${formatInt(b.files)} files`}
          </p>
        )}
      </Step>
      <Step label="Repository check" step={target.check} now={now} />
      <Step label="Restore test" step={r} now={now}>
        {r?.snapshot !== undefined && (
          <p className="text-zinc-700 dark:text-zinc-300">
            from snapshot <span className="font-mono text-xs">{r.snapshot}</span>
          </p>
        )}
      </Step>
    </Card>
  );
}

/**
 * The backup state: last run, the local copy, the three scheduled jobs and a card per restic
 * target. Every value from the core is rendered as text.
 */
export function BackupStatusView({ status, now }: { status: BackupStatus; now: number }) {
  return (
    <div className="flex flex-col gap-4">
      <Card title="Last run">
        <KeyValues
          items={[
            ['Last backup', <When key="last" iso={status.lastRunAt} now={now} />],
            [
              'Local copy',
              status.local === null ? (
                <span key="local" className="text-zinc-500">
                  none yet
                </span>
              ) : (
                <span key="local">
                  database copy and export ({formatInt(status.local.exportFiles)} export files)
                </span>
              ),
            ],
          ]}
        />
      </Card>

      <Card title="Scheduled jobs">
        {status.jobs.length === 0 ? (
          <p className="text-zinc-500">The core reports no backup jobs.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Last run</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {status.jobs.map((j, i) => (
                  <tr key={i}>
                    <td>{backupJobLabel(j.name)}</td>
                    <td>
                      <When iso={j.lastRunAt} now={now} />
                    </td>
                    <td>
                      {j.outcome === null ? (
                        <span className="text-zinc-500">–</span>
                      ) : (
                        <Badge tone={outcomeTone(j.outcome)}>{j.outcome}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {status.targets.length === 0 ? (
        <Card title="Off-site targets">
          <p className="text-zinc-600 dark:text-zinc-400">
            No restic targets are configured: backups are kept on this server only (the local
            database copy and export). Add a target in the core&apos;s configuration to keep copies
            elsewhere.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {status.targets.map((t, i) => (
            <TargetCard key={i} target={t} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}
