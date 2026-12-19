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
