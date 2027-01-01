import { ApiError } from './api';
import {
  BACKUP_STEPS,
  formatRelative,
  openJobFailures,
  targetHealth,
  type BackupStatus,
} from './backup';
import { formatUsd } from './format';
import { heartbeatWarningOf, type OpenPromise } from './promises';
import { recommendedRelease, type Releases } from './releases';
import { firstLine, statusTone } from './runs';
import type { Status } from './schemas';

/*
 * What needs the owner's attention, from data the console already reads: the daemon's status
 * (budget, heartbeat balance, reachability), the backup state, the open promises and root's
 * release list. The same items feed the "Needs you" drawer and the Live page, the thin alert
 * strip under the top bar (only when something is wrong) and the sidebar badges.
 */

/** One thing to look at. */
export interface AttentionItem {
  /** Stable key (also used to dismiss it in the alert strip). */
  key:
    | 'offline'
    | 'budget'
    | 'budget-near'
    | 'heartbeat'
    | 'backup'
    | 'promises'
    | 'update'
    | 'content'
    | 'merges';
  tone: 'bad' | 'warn' | 'info';
  title: string;
  detail: string;
  /** Where its cause is shown. */
  to: string;
  /** The link's label. */
  action: string;
}

/** What the attention items are computed from; anything not loaded (or unsupported) is undefined. */
export interface AttentionInput {
  status: Status | undefined;
  /** The status request's error, when the core did not answer. */
  statusError: unknown;
  backup: BackupStatus | undefined;
  promises: readonly OpenPromise[] | undefined;
  releases: Releases | undefined;
  /** The open merge proposals (absent on an older core). */
  merges?: readonly { status: string }[] | undefined;
  now: number;
}

/** Whether a status error means the daemon is offline (not a logged-out session). */
export function isOffline(error: unknown): boolean {
  if (error === null || error === undefined) return false;
  if (error instanceof ApiError) return error.status !== 401 && error.status !== 403;
  return true;
}

/** Whether today's spend reached the daily budget. */
export function budgetExceeded(status: Pick<Status, 'budget'>): boolean {
  const b = status.budget;
  return b.level === 'exceeded' || (b.dailyUsd > 0 && b.spentUsd >= b.dailyUsd);
}

/** Whether today's spend is close to the daily budget (the core's soft level, or 80 %). */
export function budgetNear(status: Pick<Status, 'budget'>): boolean {
  const b = status.budget;
  if (budgetExceeded(status)) return false;
  return b.level === 'soft' || (b.dailyUsd > 0 && b.spentUsd >= b.dailyUsd * 0.8);
}

/** The backup targets whose last backup, check or restore test failed. */
export function failedBackups(backup: BackupStatus | undefined): BackupStatus['targets'] {
  if (backup === undefined) return [];
  return backup.targets.filter((t) => targetHealth(t) === 'failed');
}

/**
 * Whether the backups need attention: a failed target, or a scheduled job that failed and that no
 * later success on every target made good.
 */
export function backupFailed(backup: BackupStatus | undefined): boolean {
  if (backup === undefined) return false;
  if (failedBackups(backup).length > 0) return true;
  return openJobFailures(backup).some((j) => statusTone(j.outcome) === 'bad');
}

/** The open promises that made no progress for days. */
export function stalePromises(promises: readonly OpenPromise[] | undefined): OpenPromise[] {
  return (promises ?? []).filter((p) => p.stale);
}

/** Every attention item, most serious first. */
export function attentionItems(input: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  const { status, now } = input;
  if (isOffline(input.statusError) && status === undefined) {
    out.push({
      key: 'offline',
      tone: 'bad',
      title: 'yuki-core is not answering',
      detail: 'The daemon did not answer the status request. Pages that read it show errors.',
      to: '/health',
      action: 'Open Health',
    });
  }
  if (status !== undefined && budgetExceeded(status)) {
    out.push({
      key: 'budget',
      tone: 'bad',
      title: 'Budget exceeded',
      detail: `${formatUsd(status.budget.spentUsd)} of ${formatUsd(status.budget.dailyUsd)} spent today.`,
      to: '/costs',
      action: 'Open Costs',
    });
  }
  out.push(...backupItems(input.backup, now));
  const hb = heartbeatWarningOf(status);
  if (hb !== null) {
    out.push({
      key: 'heartbeat',
      tone: 'warn',
      title: 'Heartbeats unbalanced',
      detail: hb.text,
      to: hb.kind === 'promise' ? '/promises' : '/heartbeats',
      action: hb.kind === 'promise' ? 'Review promises' : 'Open Heartbeats',
    });
  }
  const stale = stalePromises(input.promises);
  if (stale.length > 0) {
    const first = stale[0];
    const days =
      first === undefined ? NaN : Math.floor((now - Date.parse(first.progressAt)) / 86_400_000);
    out.push({
      key: 'promises',
      tone: 'warn',
      title: stale.length === 1 ? '1 promise is stale' : `${stale.length} promises are stale`,
      detail:
        first === undefined
          ? ''
          : `${firstLine(first.content, 90) ?? ''}${Number.isFinite(days) && days >= 1 ? ` · no progress for ${days} days` : ''}`,
      to: '/promises',
      action: 'Decide',
    });
  }
  if (status !== undefined && budgetNear(status)) {
    out.push({
      key: 'budget-near',
      tone: 'warn',
      title: 'Budget nearly used',
      detail: `${formatUsd(status.budget.spentUsd)} of ${formatUsd(status.budget.dailyUsd)} spent today.`,
      to: '/costs',
      action: 'Open Costs',
    });
  }
  const release = input.releases === undefined ? null : recommendedRelease(input.releases);
  if (release !== null) {
    out.push({
      key: 'update',
      tone: 'info',
      title: `Update available · ${release.version}`,
      detail: firstLine(release.notes.replace(/^#+\s*/gm, ''), 110) ?? 'A newer yuki-core release.',
      to: '/update',
      action: 'Review',
    });
  }
  return out;
}

/** The items worth a strip across every page: only when something is wrong. */
export const STRIP_KEYS: readonly AttentionItem['key'][] = [
  'offline',
  'budget',
  'backup',
  'heartbeat',
];

/** The alert strip's items: daemon offline, budget exceeded, backup failed, heartbeat imbalance. */
export function alertStripItems(items: readonly AttentionItem[]): AttentionItem[] {
  return items.filter((i) => STRIP_KEYS.includes(i.key));
}

/** A sidebar badge: a count, a failure mark, or "new". */
export interface NavBadge {
  tone: 'warn' | 'bad' | 'new';
  text: string;
  title: string;
}

/** The sidebar badges by route, from data the console already has. */
export function navBadges(input: AttentionInput): Record<string, NavBadge> {
  const out: Record<string, NavBadge> = {};
  const stale = stalePromises(input.promises).length;
  if (stale > 0)
    out['/promises'] = {
      tone: 'warn',
      text: String(stale),
      title: `${stale} stale ${stale === 1 ? 'promise' : 'promises'}`,
    };
  if (backupFailed(input.backup))
    out['/backup'] = { tone: 'bad', text: '!', title: 'Backup failed' };
  const merges = input.merges?.filter((m) => m.status === 'open').length ?? 0;
  if (merges > 0)
    out['/memory'] = {
      tone: 'new',
      text: String(merges),
      title: `${String(merges)} merge ${merges === 1 ? 'proposal' : 'proposals'} to review`,
    };
  if (input.releases !== undefined && recommendedRelease(input.releases) !== null)
    out['/update'] = { tone: 'new', text: 'new', title: 'Update available' };
  return out;
}

/** What a failed backup step is called, and what to press on the Backup page to run it again. */
const STEP_WORDS = {
  backup: { what: 'Backup', button: BACKUP_STEPS.run.button },
  check: { what: 'Backup check', button: BACKUP_STEPS.check.button },
  restoreTest: { what: 'Restore test', button: BACKUP_STEPS['restore-test'].button },
} as const;

/** A backup error in plain words (restic stopped by a signal says "exited with null"). */
export function backupErrorWords(error: string | undefined): string {
  if (error === undefined || error.trim() === '') return '';
  if (error.includes('exited with null'))
    return 'restic was stopped before it finished (the service restarted, e.g. during an update)';
  return firstLine(error, 120) ?? '';
}

/**
 * The backup lines of "Needs you": one per target and failed step, from the newest result of
 * each step, so a step that later succeeded is gone at once. Each says what to run again.
 */
export function backupItems(backup: BackupStatus | undefined, now: number): AttentionItem[] {
  if (backup === undefined) return [];
  const out: AttentionItem[] = [];
  for (const t of backup.targets) {
    for (const key of ['backup', 'check', 'restoreTest'] as const) {
      const step = t[key];
      if (step === null || step.ok) continue;
      const words = STEP_WORDS[key];
      const why = backupErrorWords(step.error);
      out.push({
        key: 'backup',
        tone: 'bad',
        title: `${words.what} to ${t.name} failed`,
        detail: `${formatRelative(step.at, now)}${why !== '' ? ` · ${why}` : ''}. Press ${words.button} on the Backup page; this goes away when it succeeds.`,
        to: '/backup',
        action: 'Open Backup',
      });
    }
  }
  if (out.length === 0 && backupFailed(backup))
    out.push({
      key: 'backup',
      tone: 'bad',
      title: 'A scheduled backup job failed',
      detail: `The last scheduled run did not finish cleanly. Press ${BACKUP_STEPS.run.button} on the Backup page; this goes away when it succeeds.`,
      to: '/backup',
      action: 'Open Backup',
    });
  return out;
}
