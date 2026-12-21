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
import { IconShield } from './icons';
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
    <div className="flex flex-col gap-0.5 py-1.5">
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="text-muted">{label}</span>
        <span className="flex items-center gap-2 tabular-nums">
          {step === null ? (
            <StatusBadge tone="quiet" label="never" />
          ) : (
            <>
              <When iso={step.at} now={now} />
              <OkBadge ok={step.ok} />
            </>
          )}
        </span>
      </div>
      {step !== null && children}
    </div>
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
    <section className={`y-card p-4 ${health === 'failed' ? 'border-bad/40' : ''}`}>
      <header className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-[14px] font-semibold break-all">{target.name}</h3>
        {health === 'never' ? (
          <StatusBadge tone="quiet" label="never" />
        ) : health === 'ok' ? (
          <StatusBadge tone="ok" label="ok" />
        ) : (
          <StatusBadge tone="bad" label="needs attention" />
        )}
      </header>
      <div className="divide-y divide-line">
        <Step label="Last snapshot" step={b} now={now}>
          {b !== null && (b.snapshot !== undefined || b.files !== undefined) && (
            <p className="text-right text-[12px] text-muted">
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
            </p>
          )}
        </Step>
        <Step label="Repository check" step={target.check} now={now} />
        <Step label="Restore test" step={r} now={now}>
          {r?.snapshot !== undefined && (
            <p className="text-right text-[12px] text-muted">
              from snapshot{' '}
              <span className="font-mono" title={r.snapshot}>
                {r.snapshot.slice(0, 8)}
              </span>
            </p>
          )}
        </Step>
      </div>
      {problem !== null && (
        <details className="mt-2 rounded-lg border border-line bg-sunken px-3 py-1.5 text-[12.5px]">
          <summary className="cursor-pointer text-warn-fg" title={problem.message}>
            {problemLine(problem, now)}
          </summary>
          <div className="mt-1 flex items-start gap-2">
            <p className="min-w-0 flex-1 py-1 font-mono text-[12px] break-words text-muted">
              {formatDateTime(problem.at)}: {problem.message}
            </p>
            <CopyButton text={problem.message} />
          </div>
        </details>
      )}
      {errors.map((e, i) => (
        <div
          key={i}
          className="mt-2 flex items-start gap-2 rounded-lg border border-line bg-sunken py-1.5 pr-1.5 pl-3"
        >
          <p className="min-w-0 flex-1 py-1 font-mono text-[12px] break-words text-bad-fg">{e}</p>
          <CopyButton text={e} />
        </div>
      ))}
    </section>
  );
}

/** The big answer: am I safe? (tone, title and what it means). */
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
    <section className="y-attention items-center p-4" data-tone={h.tone} aria-label="Backup state">
      <span
        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${
          h.tone === 'ok'
            ? 'bg-ok/15 text-ok-fg'
            : h.tone === 'bad'
              ? 'bg-bad/15 text-bad-fg'
              : h.tone === 'warn'
                ? 'bg-warn/15 text-warn-fg'
                : 'bg-control-hover text-muted'
        }`}
        aria-hidden="true"
      >
        <IconShield className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[16px] font-semibold">{h.title}</h2>
        <p className="mt-0.5 text-[13px] text-muted">{h.detail}</p>
      </div>
      {action}
    </section>
  );
}

/**
 * The backup state: the headline, a card per restic target, the local copy and the scheduled
 * jobs. Every value from the core is rendered as text.
 */
export function BackupStatusView({ status, now }: { status: BackupStatus; now: number }) {
  return (
    <div className="flex flex-col gap-4">
      <BackupHeadlineView status={status} now={now} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {status.targets.length === 0 ? (
          <section className="y-card p-4">
            <h3 className="y-card-title">Off-site targets</h3>
            <p className="mt-1 text-[13px] text-muted">
              No restic targets are configured: backups are kept on this server only (the local
              database copy and export). Add a target in the core&apos;s configuration to keep
              copies elsewhere.
            </p>
          </section>
        ) : (
          <div className="flex flex-col gap-4">
            {status.targets.map((t, i) => (
              <TargetCard key={i} target={t} now={now} />
            ))}
          </div>
        )}
        <div className="flex flex-col gap-4">
          <section className="y-card p-4">
            <h3 className="y-card-title">On this server</h3>
            <div className="mt-2 flex flex-col divide-y divide-line text-[13px]">
              <div className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-muted">Last backup</span>
                <When iso={status.lastRunAt} now={now} />
              </div>
              <div className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-muted">Local copy</span>
                {status.local === null ? (
                  <span className="text-muted">none yet</span>
                ) : (
                  <span>
                    database copy and export ({formatInt(status.local.exportFiles)} export files)
                  </span>
                )}
              </div>
            </div>
          </section>
          <section className="y-card p-4">
            <h3 className="y-card-title">Scheduled jobs</h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Their last scheduled runs (a backup started by hand is not one). By default the
              repository check runs weekly and the restore test on the 1st of the month.
            </p>
            {status.jobs.length === 0 ? (
              <p className="mt-1 text-[13px] text-muted">The core reports no backup jobs.</p>
            ) : (
              <div className="mt-2 flex flex-col divide-y divide-line text-[13px]">
                {status.jobs.map((j, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="text-muted">{backupJobLabel(j.name)}</span>
                    <span className="flex items-center gap-2">
                      <When iso={j.lastRunAt} now={now} />
                      {j.outcome !== null && <StatusBadge word={j.outcome} />}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
