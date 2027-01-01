import { useNow } from '../lib/shell-data';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestOutcome, useAdminRequest } from '../components/admin-requests';
import { RequestsFold } from '../components/requests-fold';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { AnswerHead, Fold, Folds } from '../components/system-frame';
import { ExportPage } from './export';
import { BackupStatusView } from '../components/backup-view';
import { IconBackup } from '../components/icons';
import { RunChip } from '../components/kit/chips';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { SendingBanner } from '../components/request-status';
import { Link } from 'react-router';
import { usePagedList } from '../lib/paged';
import { runPagePath } from '../lib/runs';
import { activityEntrySchema } from '../lib/schemas';
import { ApiError, errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  BACKUP_POLL_MS,
  backupKeys,
  backupStatusSchema,
  backupEntryFailed,
  BACKUP_STEPS,
  backupWatchPhase,
  stepMarker,
  targetHealth,
  watchOf,
  type BackupStatus,
  type BackupStep,
  type BackupWatchPhase,
} from '../lib/backup';
import { browserClock } from '../lib/clock';
import { backupItems } from '../lib/attention';
import { createdSchema } from '../lib/persona';
import { clockTime } from '../lib/time';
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
    <section className="y-sec" aria-label="History">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="y-h2">History</h2>
        <Link to="/activity?category=backup" className="y-link text-[12.5px]">
          All in Activity →
        </Link>
      </div>
      {list.isPending ? (
        <SkeletonRows rows={3} lines={1} tight label="Loading the backup history" />
      ) : list.isError ? (
        <LoadFailed what="The history" error={list.error} onRetry={() => void list.refetch()} />
      ) : list.items.length === 0 ? (
        <EmptyCard title="No backup activity yet">
          Backups, checks and restore tests are listed here once they ran.
        </EmptyCard>
      ) : (
        <div className="y-card overflow-hidden">
          <table className="y-tbl" data-stack="true">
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
                  <th scope="row" className="whitespace-nowrap font-normal text-muted">
                    <RelTime iso={e.time} now={now} />
                  </th>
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

/** The answer Backup opens with: fine and when the last copy was made, or which copy failed. */
export function backupAnswer(
  status: BackupStatus | undefined,
  now: number,
): { title: string; tone: 'ok' | 'bad' | 'quiet'; sub?: string } {
  if (status === undefined) return { title: 'Backups', tone: 'quiet' };
  const failed = status.targets.filter((t) => targetHealth(t) === 'failed');
  if (failed.length > 0)
    return {
      title:
        failed.length === 1 ? `The ${failed[0]?.name ?? ''} copy failed` : 'Backup copies failed',
      tone: 'bad',
      ...(failed.length < status.targets.length ? { sub: 'The other copies are fine' } : {}),
    };
  if (backupItems(status, now).length > 0) return { title: 'A backup failed', tone: 'bad' };
  if (status.lastRunAt === null) return { title: 'No backup yet', tone: 'quiet' };
  return { title: 'Backups are fine', tone: 'ok', sub: `Last copy ${clockTime(status.lastRunAt)}` };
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
  const now = useNow(5_000);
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
  const answer = backupAnswer(status.data, now);
  const requestOpen =
    run !== null &&
    (request.data === undefined ||
      request.data.status === 'pending' ||
      request.data.status === 'running');
  const busy = start.isPending || requestOpen || phase === 'running';

  // Check and restore test read the off-site copies: only with a restic target.
  const stepButtons =
    (status.data?.targets.length ?? 0) > 0 ? (
      <div className="y-line">
        {(['check', 'restore-test'] as const).map((step) => (
          <button
            key={step}
            type="button"
            className="y-btn"
            aria-busy={busy && run?.step === step ? 'true' : undefined}
            disabled={busy || status.isPending}
            onClick={() => {
              start.mutate(step);
            }}
          >
            {busy && run?.step === step ? BACKUP_STEPS[step].running : BACKUP_STEPS[step].button}
          </button>
        ))}
      </div>
    ) : undefined;

  return (
    <div className="y-page">
      <AnswerHead
        title={answer.title}
        tone={answer.tone}
        {...(answer.sub !== undefined ? { sub: answer.sub } : {})}
        action={
          unsupported ? undefined : (
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              aria-busy={busy && (run?.step ?? 'run') === 'run' ? 'true' : undefined}
              disabled={busy || status.isPending}
              onClick={() => {
                start.mutate('run');
              }}
            >
              {!(busy && (run?.step ?? 'run') === 'run') && <IconBackup className="size-4" />}
              {busy && (run?.step ?? 'run') === 'run' ? 'Backing up…' : 'Back up now'}
            </button>
          )
        }
      />
      {start.isError && (
        <p className="y-request" data-tone="bad" role="alert">
          <span className="y-request-dot" aria-hidden="true" />
          <span>{errorMessage(start.error)}</span>
        </p>
      )}
      {run !== null && (
        <div className="flex flex-col gap-2">
          {request.isError ? (
            <LoadFailed
              what="The request"
              error={request.error}
              onRetry={() => void request.refetch()}
            />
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
        <>
          <div className="y-tiles" role="status" aria-label="Loading the backup state">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="y-card y-tile gap-2">
                <span className="y-sk" data-w="2" />
                <span className="y-sk" data-w="1" />
              </div>
            ))}
          </div>
          <SkeletonRows rows={2} label="Loading the off-site copies" />
        </>
      ) : unsupported ? (
        <EmptyCard title="Not available on this core">
          This core does not report its backups. Update yuki-core to a release with contract 2.10.0
          or later to see and start backups here; until then use{' '}
          <code className="font-mono text-xs">sudo yukictl backup status</code> on the server.
        </EmptyCard>
      ) : status.isError ? (
        <LoadFailed what="The backups" error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <Folds>
          <Fold title="Copies and checks" bad={answer.tone === 'bad'} open={answer.tone === 'bad'}>
            <BackupStatusView status={status.data} now={now} actions={stepButtons} />
          </Fold>
          <Fold title="Older copies">
            <BackupHistory now={now} />
          </Fold>
          <Fold title="Download an export">
            <ExportPage embedded />
          </Fold>
        </Folds>
      )}

      <RequestsFold
        title="Details"
        actions={['backup_run', 'backup_check', 'backup_restore_test']}
      />
    </div>
  );
}
