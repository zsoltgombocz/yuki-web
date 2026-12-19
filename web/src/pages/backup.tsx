import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { BackupStatusView } from '../components/backup-view';
import { Card, ErrorState, PageHeader, Spinner } from '../components/ui';
import { ApiError, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  BACKUP_POLL_MS,
  backupKeys,
  backupStatusSchema,
  backupWatchPhase,
  watchOf,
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
function WatchLine({ phase }: { phase: BackupWatchPhase }) {
  if (phase === 'running')
    return (
      <p role="status" className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
        <span
          className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-accent-500"
          aria-hidden="true"
        />
        Running… The page re-reads the backup state every {BACKUP_POLL_MS / 1000} seconds until the
        new run shows up.
      </p>
    );
  if (phase === 'finished')
    return (
      <p className="text-emerald-700 dark:text-emerald-300">
        The backup finished. Its result is shown below and in the activity log.
      </p>
    );
  return (
    <p className="text-amber-700 dark:text-amber-300">
      No new run showed up within 15 minutes. A large backup may still be running: reload this page
      later, and check the activity log for its result.
    </p>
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
  const [run, setRun] = useState<{ id: string; baseline: string | null } | null>(null);
  const request = useAdminRequest(run?.id ?? null);
  const watch = watchOf(run, request.data);

  const status = useQuery({
    queryKey: backupKeys.status,
    queryFn: ({ signal }) => getJson('/api/v1/backup', backupStatusSchema, {}, signal),
    retry: (count, e) => !isUnsupported(e) && count < 2,
    refetchInterval: (q) => {
      if (isUnsupported(q.state.error)) return false;
      if (watch === null) return IDLE_REFRESH_MS;
      return backupWatchPhase(watch, q.state.data?.lastRunAt, browserClock.now()) === 'running'
        ? BACKUP_POLL_MS
        : IDLE_REFRESH_MS;
    },
  });
  const now = browserClock.now();
  const phase = watch === null ? null : backupWatchPhase(watch, status.data?.lastRunAt, now);

  // Once the backup finished, the request list shows its final state too.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (phase !== 'finished' || run === null || handled.current === run.id) return;
    handled.current = run.id;
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [phase, run, qc]);

  const start = useMutation({
    mutationFn: (baseline: string | null) =>
      postJson('/admin/backup/run', {}, createdSchema, auth.csrfToken).then(({ id }) => ({
        id,
        baseline,
      })),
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
    <>
      <PageHeader
        title="Backup"
        description="The last backups, their repository checks and restore tests, and a backup on demand."
        actions={
          unsupported ? undefined : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || status.isPending}
              onClick={() => {
                start.mutate(status.data?.lastRunAt ?? null);
              }}
            >
              {busy ? 'Backing up…' : 'Back up now'}
            </button>
          )
        }
      />
      <div className="flex max-w-5xl flex-col gap-4">
        {start.isError && <ErrorState error={start.error} />}
        {run !== null && (
          <Card
            title="Backup request"
            actions={
              !busy ? (
                <button
                  type="button"
                  className="btn px-2 py-1 text-xs"
                  onClick={() => {
                    setRun(null);
                  }}
                >
                  Dismiss
                </button>
              ) : undefined
            }
          >
            <div className="flex flex-col gap-3">
              {request.isError ? (
                <ErrorState error={request.error} onRetry={() => void request.refetch()} />
              ) : request.data === undefined ? (
                <p className="text-zinc-500">Sending…</p>
              ) : (
                <RequestOutcome request={request.data} />
              )}
              {phase !== null && <WatchLine phase={phase} />}
            </div>
          </Card>
        )}

        {status.isPending ? (
          <Spinner />
        ) : unsupported ? (
          <Card title="Not available">
            <p className="text-zinc-600 dark:text-zinc-400">
              This core does not report its backups. Update yuki-core to a release with contract
              2.10.0 or later to see and start backups here; until then use{' '}
              <code className="font-mono text-xs">sudo yukictl backup status</code> on the server.
            </p>
          </Card>
        ) : status.isError ? (
          <ErrorState error={status.error} onRetry={() => void status.refetch()} />
        ) : (
          <BackupStatusView status={status.data} now={now} />
        )}

        <p className="text-xs text-zinc-500">
          Restoring is done on the server on purpose, never from the web: it replaces the live data.
          For the details on the server, see{' '}
          <code className="font-mono">sudo yukictl backup status</code>.
        </p>

        <Card title="Backup requests">
          <RequestsPanel actions={['backup_run']} />
        </Card>
      </div>
    </>
  );
}
