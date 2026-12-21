import { z } from 'zod';
import type { AdminRequest } from './persona';

/*
 * The Backup page: yuki-core's `GET /api/v1/backup` (contract 2.10.0) and how the page follows a
 * backup started from the web. Root answers a `backup_run` request at once ("backup started");
 * the backup itself finishes later, so the page re-reads the backup state until its last run
 * changes.
 */

/** How often the backup state is re-read while a backup started here is running. */
export const BACKUP_POLL_MS = 10_000;
/** How long the page waits for a started backup to show up before it stops re-reading. */
export const BACKUP_WATCH_MAX_MS = 15 * 60 * 1000;

/** `GET /api/v1/backup`. Unknown fields are ignored (the contract only adds them). */
export const backupStatusSchema = z.object({
  lastRunAt: z.string().nullable(),
  local: z.object({ exportFiles: z.number() }).nullable(),
  jobs: z.array(
    z.object({
      /** `backup`, `backup_check` or `restore_test`. */
      name: z.string(),
      lastRunAt: z.string().nullable(),
      outcome: z.string().nullable(),
    }),
  ),
  targets: z.array(
    z.object({
      name: z.string(),
      backup: z
        .object({
          at: z.string(),
          ok: z.boolean(),
          snapshot: z.string().optional(),
          files: z.number().optional(),
          error: z.string().optional(),
        })
        .nullable(),
      check: z.object({ at: z.string(), ok: z.boolean(), error: z.string().optional() }).nullable(),
      restoreTest: z
        .object({
          at: z.string(),
          ok: z.boolean(),
          snapshot: z.string().optional(),
          error: z.string().optional(),
        })
        .nullable(),
      /** The last failed step, kept after later successes (contract 2.20.0; absent before). */
      lastProblem: z
        .object({
          at: z.string(),
          /** `backup`, `check` or `restore_test`. */
          step: z.string(),
          code: z.string(),
          message: z.string(),
        })
        .nullable()
        .optional(),
    }),
  ),
});
export type BackupStatus = z.infer<typeof backupStatusSchema>;
export type BackupTarget = BackupStatus['targets'][number];

/** Query keys of the Backup page. */
export const backupKeys = { status: ['backup', 'status'] as const };

const JOB_LABEL: Record<string, string> = {
  backup: 'Backup',
  backup_check: 'Repository check',
  restore_test: 'Restore test',
};

/** A readable name for a scheduled backup job. */
export function backupJobLabel(name: string): string {
  return JOB_LABEL[name] ?? name;
}

/** A backup step the page can start. */
export type BackupStep = 'run' | 'check' | 'restore-test';

/** Per step: the route, the request action, and the words for its button and progress. */
export const BACKUP_STEPS: Record<
  BackupStep,
  { path: string; action: string; button: string; running: string; finished: string }
> = {
  run: {
    path: '/admin/backup/run',
    action: 'backup_run',
    button: 'Back up now',
    running: 'Backing up…',
    finished: 'The backup finished ✓',
  },
  check: {
    path: '/admin/backup/check',
    action: 'backup_check',
    button: 'Check now',
    running: 'Checking the repository…',
    finished: 'The repository check finished ✓',
  },
  'restore-test': {
    path: '/admin/backup/restore-test',
    action: 'backup_restore_test',
    button: 'Test restore',
    running: 'Testing a restore…',
    finished: 'The restore test finished ✓',
  },
};

/**
 * What changes when a step finishes: the last run for a backup, the newest check or restore test
 * of any target for those. Null when there is none yet.
 */
export function stepMarker(status: BackupStatus | undefined, step: BackupStep): string | null {
  if (status === undefined) return null;
  if (step === 'run') return status.lastRunAt;
  const times = status.targets
    .map((t) => (step === 'check' ? t.check?.at : t.restoreTest?.at))
    .filter((x): x is string => x !== undefined)
    .sort();
  return times.at(-1) ?? null;
}

/** A backup started from this page, followed until the core's last run changes. */
export interface BackupWatch {
  /** When root reported the backup as started (ms). */
  since: number;
  /** The core's `lastRunAt` when the backup was asked for. */
  baseline: string | null;
}

/** Where a followed backup is. */
export type BackupWatchPhase = 'running' | 'finished' | 'timed_out';

/**
 * The phase of a followed backup: finished once the core reports a last run other than the one
 * before, timed out after {@link BACKUP_WATCH_MAX_MS}, running otherwise.
 */
export function backupWatchPhase(
  watch: BackupWatch,
  lastRunAt: string | null | undefined,
  now: number,
): BackupWatchPhase {
  if (lastRunAt !== undefined && lastRunAt !== null && lastRunAt !== watch.baseline)
    return 'finished';
  if (now - watch.since >= BACKUP_WATCH_MAX_MS) return 'timed_out';
  return 'running';
}

/**
 * The backup to follow for a request filed on the page: once root started it (`applied`, `ok`),
 * or when root says one is already running (`busy`), from root's answer on. Null while the
 * request waits, and when it was refused or failed otherwise.
 */
export function watchOf(
  run: { id: string; baseline: string | null } | null,
  request: Pick<AdminRequest, 'id' | 'createdAt' | 'result'> | undefined,
): BackupWatch | null {
  if (run === null || request?.id !== run.id) return null;
  const r = request.result;
  if (r === null) return null;
  const started = r.status === 'applied' && r.code === 'ok';
  const running = r.status === 'refused' && r.code === 'busy';
  if (!started && !running) return null;
  const processed = Date.parse(r.processedAt);
  const since = Number.isFinite(processed) ? processed : Date.parse(request.createdAt);
  return { since: Number.isFinite(since) ? since : 0, baseline: run.baseline };
}

/** `just now`, `5 min ago`, `3 h ago`, `2 d ago` (or `in …` for a time ahead of the clock). */
export function formatRelative(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const diff = now - t;
  const abs = Math.abs(diff);
  if (abs < 45_000) return 'just now';
  const minutes = Math.round(abs / 60_000);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  const text =
    abs < 3_600_000 ? `${Math.max(1, minutes)} min` : abs < 86_400_000 ? `${hours} h` : `${days} d`;
  return diff >= 0 ? `${text} ago` : `in ${text}`;
}

/** The overall state of a target: ok when everything that ran passed, failed when anything failed. */
export function targetHealth(t: BackupTarget): 'ok' | 'failed' | 'never' {
  const parts = [t.backup, t.check, t.restoreTest].filter((p) => p !== null);
  if (parts.length === 0) return 'never';
  return parts.every((p) => p.ok) ? 'ok' : 'failed';
}

/** How long a problem stays on its target card after a later success. */
export const PROBLEM_SHOWN_MS = 24 * 3_600_000;

/** A target's newest successful step (snapshot, check or restore test), in ms, or null. */
function lastSuccess(t: BackupTarget): number | null {
  const times = [t.backup, t.check, t.restoreTest]
    .filter((s) => s?.ok === true)
    .map((s) => Date.parse(s?.at ?? ''))
    .filter((x) => Number.isFinite(x));
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * The target's last problem when it is worth showing: newer than its last success, or within the
 * last 24 hours (a failure that a manual backup made good stays visible for a day). Null otherwise.
 */
export function visibleProblem(
  t: BackupTarget,
  now: number,
): NonNullable<BackupTarget['lastProblem']> | null {
  const p = t.lastProblem;
  if (p === undefined || p === null) return null;
  const at = Date.parse(p.at);
  if (!Number.isFinite(at)) return null;
  const good = lastSuccess(t);
  return good === null || at > good || now - at < PROBLEM_SHOWN_MS ? p : null;
}

const STEP_WORDS: Record<string, string> = {
  backup: 'backup',
  check: 'check',
  restore_test: 'restore test',
};

/** `Last problem: 4 h ago · unreachable (backup)`. */
export function problemLine(p: NonNullable<BackupTarget['lastProblem']>, now: number): string {
  return `Last problem: ${formatRelative(p.at, now)} · ${p.code} (${STEP_WORDS[p.step] ?? p.step})`;
}

/** The outcomes of a scheduled job that are no failure. */
const JOB_OK = new Set(['ok', 'local only', 'no targets']);

/**
 * Scheduled jobs whose last run failed and that nothing has made good since: a
 * failure counts as cleared once the same step (backup, check or restore test)
 * later succeeded on every target, e.g. a backup started by hand after a night
 * the target could not be reached.
 */
export function openJobFailures(status: BackupStatus): BackupStatus['jobs'] {
  return status.jobs.filter((j) => {
    if (j.outcome === null || j.lastRunAt === null || JOB_OK.has(j.outcome)) return false;
    const after = Date.parse(j.lastRunAt);
    const later = (step: { at: string; ok: boolean } | null): boolean =>
      step !== null && step.ok && Date.parse(step.at) > after;
    const pick =
      j.name === 'backup'
        ? (t: BackupTarget) => t.backup
        : j.name === 'backup_check'
          ? (t: BackupTarget) => t.check
          : j.name === 'restore_test'
            ? (t: BackupTarget) => t.restoreTest
            : undefined;
    if (pick === undefined) return true;
    if (status.targets.length === 0)
      return !(
        j.name === 'backup' &&
        status.lastRunAt !== null &&
        Date.parse(status.lastRunAt) > after
      );
    return !status.targets.every((t) => later(pick(t)));
  });
}

/** The big answer at the top of the Backup page: am I safe? */
export interface BackupHeadline {
  tone: 'ok' | 'warn' | 'bad' | 'quiet';
  title: string;
  detail: string;
}

/** A target's newest successful snapshot time (ms), or null. */
function lastGood(t: BackupTarget): number | null {
  if (!t.backup?.ok) return null;
  const at = Date.parse(t.backup.at);
  return Number.isFinite(at) ? at : null;
}

/** Days after which a backup counts as old (a nightly backup that stopped running). */
export const BACKUP_OLD_DAYS = 2;

/**
 * The headline of the backup state: nothing ran yet; every target failed; some failed (partly
 * safe, naming the failed ones); the newest backup is older than {@link BACKUP_OLD_DAYS} days;
 * or all fresh. Local-only setups are judged by the last run alone.
 */
export function backupHeadline(status: BackupStatus, now: number): BackupHeadline {
  if (status.lastRunAt === null && status.targets.every((t) => t.backup === null))
    return {
      tone: 'quiet',
      title: 'No backup yet',
      detail: 'The first one runs at the scheduled time, or start one now.',
    };
  const failed = status.targets.filter((t) => targetHealth(t) === 'failed');
  const last = status.lastRunAt !== null ? Date.parse(status.lastRunAt) : NaN;
  const when = status.lastRunAt !== null ? formatRelative(status.lastRunAt, now) : 'never';
  if (status.targets.length > 0 && failed.length === status.targets.length)
    return {
      tone: 'bad',
      title: `Last backup failed · ${when}`,
      detail: `No target has a good copy from the last run: ${failed.map((t) => t.name).join(', ')}.`,
    };
  if (failed.length > 0) {
    const good = status.targets
      .map(lastGood)
      .filter((x): x is number => x !== null)
      .sort((a, b) => b - a)[0];
    return {
      tone: 'bad',
      title: `Last backup partly failed · ${when}`,
      detail: `${failed.map((t) => t.name).join(', ')} failed${
        good !== undefined
          ? `; the newest good copy is from ${formatRelative(new Date(good).toISOString(), now)}`
          : ''
      }.`,
    };
  }
  // A backup started by hand does not touch the scheduled job's record: a scheduled run that
  // failed stays visible until a later backup succeeded on every target.
  const scheduled = openJobFailures(status).find((j) => j.name === 'backup');
  if (scheduled?.lastRunAt != null && scheduled.outcome !== null)
    return {
      tone: 'warn',
      title: `Backed up ${when}`,
      detail: `The scheduled backup ${formatRelative(scheduled.lastRunAt, now)} ${
        scheduled.outcome === 'partial' ? 'partly failed' : 'failed'
      } and no backup since has reached every target. The history below says why.`,
    };
  if (Number.isFinite(last) && now - last > BACKUP_OLD_DAYS * 86_400_000)
    return {
      tone: 'warn',
      title: `Last backup ${when}`,
      detail: 'That is older than expected: check that the backup timer runs on the server.',
    };
  return {
    tone: 'ok',
    title: `Backed up ${when}`,
    detail:
      status.targets.length === 0
        ? 'Kept on this server only (no off-site target is configured).'
        : `Every copy is fresh: ${status.targets.map((t) => t.name).join(', ')}.`,
  };
}

/** Whether a backup activity line reports a failure (by its type, e.g. `backup_failed`). */
export function backupEntryFailed(type: string): boolean {
  return /fail|error/i.test(type);
}
