import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { BackupStatusView } from '../components/backup-view';
import { IconBackup } from '../components/icons';
import { RunChip } from '../components/kit/chips';
import { Collapsible } from '../components/kit/details-block';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { SendingBanner } from '../components/request-status';
import { ErrorState } from '../components/ui';
import { Link } from 'react-router';
import { usePagedList } from '../lib/paged';
import { runPagePath } from '../lib/runs';
import { activityEntrySchema } from '../lib/schemas';
import { ApiError, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  BACKUP_POLL_MS,
  backupKeys,
  backupStatusSchema,
  backupEntryFailed,
  BACKUP_STEPS,
  backupWatchPhase,
  stepMarker,
  watchOf,
  type BackupStep,
  type BackupWatchPhase,
} from '../lib/backup';
import { browserClock } from '../lib/clock';
import { createdSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';

/** How often the backup state is re-read when no backup started here is running. */
const IDLE_REFRESH_MS = 60_000;

/** A core older than contract 2.10.0 answers `GET /api/v1/backup` with 503. */
function isUnsupported(e: unknown): boolean {
  return e instanceof ApiError && e.status === 503;
}

/** What the page says about a backup started here. */
function WatchLine({ phase, step }: { phase: BackupWatchPhase; step: BackupStep }) {
  const words = BACKUP_STEPS[step];
  if (phase === 'running')
    return (
      <div className="y-request" data-tone="run" role="status">
        <span className="y-request-dot" aria-hidden="true" />
        <p>
          <span className="font-semibold text-[var(--c-fg)]">{words.running}</span>
          <span className="text-muted">
            {' '}
            · the page re-reads the backup state every {BACKUP_POLL_MS / 1000} seconds until the new
            run shows up
          </span>
        </p>
      </div>
    );
  if (phase === 'finished')
    return (
      <div className="y-request" data-tone="ok" role="status">
        <span className="y-request-dot" aria-hidden="true" />
        <p>
          <span className="font-semibold text-[var(--c-fg)]">{words.finished}</span>
          <span className="text-muted"> · its result is below and in the activity log</span>
        </p>
      </div>
    );
  return (
    <div className="y-request" data-tone="warn" role="status">
      <span className="y-request-dot" aria-hidden="true" />
      <p>
        <span className="font-semibold text-[var(--c-fg)]">No new run within 15 minutes</span>
        <span className="text-muted">
          {' '}
          · a large repository may take longer: reload later and check the activity log
        </span>
      </p>
    </div>
  );
}

/** Backup runs from the activity log, newest first. */
function BackupHistory({ now }: { now: number }) {
  const list = usePagedList('/api/v1/activity-log', activityEntrySchema, { category: 'backup' });
  return (
    <section className="y-card p-4" aria-label="History">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="y-card-title">History</h2>
          <p className="mt-0.5 text-[12px] text-muted">Backups, checks and restore tests</p>
        </div>
        <Link to="/activity?category=backup" className="y-link text-[12.5px]">
          All →
        </Link>
      </header>
      {list.isPending ? (
        <div className="y-skeleton h-24 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.items.length === 0 ? (
        <p className="text-[13px] text-muted">No backup activity yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="y-table" data-density="dense">
            <caption className="sr-only">Backup history</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">What</th>
                <th scope="col">Result</th>
                <th scope="col">Run</th>
              </tr>
            </thead>
            <tbody>
              {list.items.slice(0, 30).map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap text-muted">
                    <RelTime iso={e.time} now={now} />
                  </td>
                  <td className="max-w-[32rem]">
                    <span className="line-clamp-2 break-words">{e.text}</span>
                  </td>
                  <td>
                    <StatusBadge
                      tone={backupEntryFailed(e.type) ? 'bad' : 'ok'}
                      label={backupEntryFailed(e.type) ? 'failed' : e.type.replace(/_/g, ' ')}
                    />
                  </td>
                  <td>
                    {e.runId !== null ? (
                      <RunChip runId={e.runId} to={runPagePath(e.runId)} />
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
  );
}

/**
 * Backup: the state of the backups as the core reports it, and "Back up now", which files a
 * `backup_run` request for root and then follows the backup until its run shows up.
 */
export function BackupPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  /** The request filed here and the last run the core reported when it was filed. */
  const [run, setRun] = useState<{ id: string; baseline: string | null; step: BackupStep } | null>(
    null,
  );
  const request = useAdminRequest(run?.id ?? null);
  const watch = watchOf(run, request.data);

  const status = useQuery({
    queryKey: backupKeys.status,
    queryFn: ({ signal }) => getJson('/api/v1/backup', backupStatusSchema, {}, signal),
    retry: (count, e) => !isUnsupported(e) && count < 2,
    refetchInterval: (q) => {
      if (isUnsupported(q.state.error)) return false;
      if (watch === null) return IDLE_REFRESH_MS;
      return backupWatchPhase(
        watch,
        stepMarker(q.state.data, run?.step ?? 'run'),
        browserClock.now(),
      ) === 'running'
        ? BACKUP_POLL_MS
        : IDLE_REFRESH_MS;
    },
  });
  const now = browserClock.now();
  const phase =
    watch === null || run === null
      ? null
      : backupWatchPhase(watch, stepMarker(status.data, run.step), now);

  // Once the backup finished, the request list shows its final state too.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (phase !== 'finished' || run === null || handled.current === run.id) return;
    handled.current = run.id;
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [phase, run, qc]);

  const start = useMutation({
    mutationFn: (step: BackupStep) => {
      const baseline = stepMarker(status.data, step);
      return postJson(BACKUP_STEPS[step].path, {}, createdSchema, auth.csrfToken).then(
        ({ id }) => ({ id, baseline, step }),
      );
    },
    onSuccess: (r) => {
      setRun(r);
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });

  const unsupported = status.isError && isUnsupported(status.error);
  const requestOpen =
    run !== null &&
    (request.data === undefined ||
      request.data.status === 'pending' ||
      request.data.status === 'running');
  const busy = start.isPending || requestOpen || phase === 'running';

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Backup</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            The last backups, their repository checks and restore tests, and each on demand
          </p>
        </div>
        {!unsupported && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Check and restore test read the off-site copies: only with a restic target. */}
            {(status.data?.targets.length ?? 0) > 0 &&
              (['check', 'restore-test'] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  className="y-btn"
                  disabled={busy || status.isPending}
                  onClick={() => {
                    start.mutate(step);
                  }}
                >
                  {busy && run?.step === step
                    ? BACKUP_STEPS[step].running
                    : BACKUP_STEPS[step].button}
                </button>
              ))}
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={busy || status.isPending}
              onClick={() => {
                start.mutate('run');
              }}
            >
              <IconBackup className="size-4" />
              {busy && (run?.step ?? 'run') === 'run' ? 'Backing up…' : 'Back up now'}
            </button>
          </div>
        )}
      </div>
      {start.isError && <ErrorState error={start.error} />}
      {run !== null && (
        <div className="flex flex-col gap-2">
          {request.isError ? (
            <ErrorState error={request.error} onRetry={() => void request.refetch()} />
          ) : request.data === undefined ? (
            <SendingBanner />
          ) : (
            <RequestOutcome request={request.data} />
          )}
          {phase !== null && <WatchLine phase={phase} step={run.step} />}
          {!busy && (
            <button
              type="button"
              className="y-btn self-start"
              data-size="sm"
              data-variant="ghost"
              onClick={() => {
                setRun(null);
              }}
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {status.isPending ? (
        <div className="y-skeleton h-40 w-full" aria-label="Loading the backup state" />
      ) : unsupported ? (
        <section className="y-card p-4">
          <h2 className="y-card-title">Not available</h2>
          <p className="mt-1 text-[13px] text-muted">
            This core does not report its backups. Update yuki-core to a release with contract
            2.10.0 or later to see and start backups here; until then use{' '}
            <code className="font-mono text-xs">sudo yukictl backup status</code> on the server.
          </p>
        </section>
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <BackupStatusView status={status.data} now={now} />
      )}

      {!unsupported && <BackupHistory now={now} />}

      <p className="text-[12px] text-muted">
        Restoring is done on the server on purpose, never from the web: it replaces the live data.
        For the details on the server, see{' '}
        <code className="font-mono">sudo yukictl backup status</code>.
      </p>

      <Collapsible title="Backup requests" note="what this page asked the server">
        <RequestsPanel actions={['backup_run', 'backup_check', 'backup_restore_test']} />
      </Collapsible>
    </div>
  );
}
