import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TargetCard } from '../src/components/backup-view';
import {
  BACKUP_WATCH_MAX_MS,
  backupJobLabel,
  backupStatusSchema,
  backupWatchPhase,
  formatRelative,
  targetHealth,
  watchOf,
  type BackupTarget,
  backupHeadline,
  openJobFailures,
  stepMarker,
  backupEntryFailed,
  problemLine,
  visibleProblem,
} from '../src/lib/backup';
import type { AdminRequest } from '../src/lib/persona';

const T0 = Date.parse('2026-12-15T12:00:00.000Z');
const ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

const request = (
  result: Pick<NonNullable<AdminRequest['result']>, 'status' | 'code'> | null,
): Pick<AdminRequest, 'id' | 'createdAt' | 'result'> => ({
  id: ID,
  createdAt: '2026-12-15T11:59:58.000Z',
  result:
    result === null
      ? null
      : {
          id: ID,
          action: 'backup_run',
          message: 'm',
          processedAt: '2026-12-15T12:00:00.000Z',
          ...result,
        },
});

describe('backupWatchPhase', () => {
  const watch = { since: T0, baseline: '2026-12-14T03:00:00.000Z' };
  it('runs until the last run changes', () => {
    expect(backupWatchPhase(watch, undefined, T0)).toBe('running');
    expect(backupWatchPhase(watch, watch.baseline, T0 + 60_000)).toBe('running');
    expect(backupWatchPhase(watch, '2026-12-15T12:03:00.000Z', T0 + 180_000)).toBe('finished');
  });
  it('finishes on the first run ever', () => {
    const first = { since: T0, baseline: null };
    expect(backupWatchPhase(first, null, T0 + 10_000)).toBe('running');
    expect(backupWatchPhase(first, '2026-12-15T12:01:00.000Z', T0 + 70_000)).toBe('finished');
  });
  it('times out after the longest wait', () => {
    expect(backupWatchPhase(watch, watch.baseline, T0 + BACKUP_WATCH_MAX_MS - 1)).toBe('running');
    expect(backupWatchPhase(watch, watch.baseline, T0 + BACKUP_WATCH_MAX_MS)).toBe('timed_out');
    // A run that shows up late still counts as finished.
    expect(
      backupWatchPhase(watch, '2026-12-15T12:20:00.000Z', T0 + BACKUP_WATCH_MAX_MS + 10_000),
    ).toBe('finished');
  });
});

describe('watchOf', () => {
  const run = { id: ID, baseline: '2026-12-14T03:00:00.000Z' };
  it('follows a started backup from root’s answer', () => {
    expect(watchOf(run, request({ status: 'applied', code: 'ok' }))).toEqual({
      since: T0,
      baseline: run.baseline,
    });
  });
  it('follows the backup that is already running when root says busy', () => {
    expect(watchOf(run, request({ status: 'refused', code: 'busy' }))).not.toBeNull();
  });
  it('follows nothing while waiting, after a refusal or failure, or for another request', () => {
    expect(watchOf(null, request({ status: 'applied', code: 'ok' }))).toBeNull();
    expect(watchOf(run, undefined)).toBeNull();
    expect(watchOf(run, request(null))).toBeNull();
    expect(watchOf(run, request({ status: 'failed', code: 'backup_failed' }))).toBeNull();
    expect(watchOf(run, request({ status: 'refused', code: 'not_supported' }))).toBeNull();
    expect(watchOf({ ...run, id: 'other' }, request({ status: 'applied', code: 'ok' }))).toBeNull();
  });
});

describe('formatRelative', () => {
  it.each([
    ['2026-12-15T11:59:30.000Z', 'just now'],
    ['2026-12-15T11:55:00.000Z', '5 min ago'],
    ['2026-12-15T09:00:00.000Z', '3 h ago'],
    ['2026-12-13T12:00:00.000Z', '2 d ago'],
    ['2026-12-15T12:10:00.000Z', 'in 10 min'],
    ['not a time', 'not a time'],
  ])('%s → %s', (iso, expected) => {
    expect(formatRelative(iso, T0)).toBe(expected);
  });
});

describe('targetHealth and job labels', () => {
  const at = '2026-12-15T11:00:00.000Z';
  const base: BackupTarget = { name: 'offsite', backup: null, check: null, restoreTest: null };
  it('is never, ok or failed', () => {
    expect(targetHealth(base)).toBe('never');
    expect(targetHealth({ ...base, backup: { at, ok: true } })).toBe('ok');
    expect(
      targetHealth({ ...base, backup: { at, ok: true }, check: { at, ok: false, error: 'x' } }),
    ).toBe('failed');
  });
  it('names the jobs', () => {
    expect(backupJobLabel('backup_check')).toBe('Repository check');
    expect(backupJobLabel('restore_test')).toBe('Restore test');
    expect(backupJobLabel('other')).toBe('other');
  });
});

describe('backupStatusSchema', () => {
  it('reads the contract example and ignores unknown fields', () => {
    expect(
      backupStatusSchema.safeParse({
        lastRunAt: null,
        local: null,
        jobs: [{ name: 'backup', lastRunAt: null, outcome: null }],
        targets: [{ name: 'a', backup: null, check: null, restoreTest: null, extra: 1 }],
        future: true,
      }).success,
    ).toBe(true);
    expect(backupStatusSchema.safeParse({ lastRunAt: null }).success).toBe(false);
  });
});

describe('backup headline', () => {
  const HNOW = Date.parse('2026-12-20T12:00:00.000Z');
  const target = (name: string, ok: boolean | null, at = '2026-12-20T03:00:00.000Z') => ({
    name,
    backup: ok === null ? null : { at, ok },
    check: null,
    restoreTest: null,
  });
  const st = (
    targets: ReturnType<typeof target>[],
    lastRunAt: string | null = '2026-12-20T03:17:00.000Z',
  ) => ({
    lastRunAt,
    local: { exportFiles: 1 },
    jobs: [],
    targets,
  });

  it('says when nothing ran yet', () => {
    expect(backupHeadline(st([], null), HNOW).tone).toBe('quiet');
  });

  it('is partly safe when one target failed, naming it and the newest good copy', () => {
    const h = backupHeadline(
      st([target('homelab', false), target('cloud', true, '2026-12-20T03:12:00.000Z')]),
      HNOW,
    );
    expect(h.tone).toBe('bad');
    expect(h.title).toBe('Last backup partly failed · 9 h ago');
    expect(h.detail).toBe('homelab failed; the newest good copy is from 9 h ago.');
  });

  it('fails when every target failed', () => {
    expect(backupHeadline(st([target('homelab', false)]), HNOW).title).toBe(
      'Last backup failed · 9 h ago',
    );
  });

  it('warns about an old backup and is fine when fresh', () => {
    expect(backupHeadline(st([target('cloud', true)], '2026-12-16T03:00:00.000Z'), HNOW).tone).toBe(
      'warn',
    );
    const ok = backupHeadline(st([target('cloud', true)]), HNOW);
    expect(ok).toEqual({
      tone: 'ok',
      title: 'Backed up 9 h ago',
      detail: 'Every copy is fresh: cloud.',
    });
    expect(backupHeadline(st([]), HNOW).detail).toContain('this server only');
  });

  it('a failed scheduled backup counts until a later backup reached every target', () => {
    const job = { name: 'backup', lastRunAt: '2026-12-20T09:00:00.000Z', outcome: 'failed' };
    // A backup by hand afterwards succeeded on every target: nothing to warn about.
    const cleared = {
      ...st([target('homelab', true, '2026-12-20T11:59:50.000Z')], '2026-12-20T11:59:50.000Z'),
      jobs: [job],
    };
    expect(openJobFailures(cleared)).toEqual([]);
    expect(backupHeadline(cleared, HNOW)).toMatchObject({
      tone: 'ok',
      title: 'Backed up just now',
    });
    // The last good copy is older than the failed run: still a warning.
    const open = {
      ...st([target('homelab', true, '2026-12-20T03:00:00.000Z')], '2026-12-20T09:00:00.000Z'),
      jobs: [job],
    };
    expect(openJobFailures(open)).toEqual([job]);
    const h = backupHeadline(open, HNOW);
    expect(h.tone).toBe('warn');
    expect(h.detail).toContain('The scheduled backup 3 h ago failed');
    // A check without targets is no failure.
    expect(
      openJobFailures({
        ...cleared,
        jobs: [{ name: 'backup_check', lastRunAt: job.lastRunAt, outcome: 'no targets' }],
      }),
    ).toEqual([]);
  });

  it('reads failures from activity types', () => {
    expect(backupEntryFailed('backup_failed')).toBe(true);
    expect(backupEntryFailed('backup_done')).toBe(false);
  });
});

describe('following a step started from the page', () => {
  it('watches the last run for a backup and the newest check or restore test for those', () => {
    const status = {
      lastRunAt: '2026-12-21T03:17:00.000Z',
      local: null,
      jobs: [],
      targets: [
        {
          name: 'a',
          backup: null,
          check: { at: '2026-12-20T04:40:00.000Z', ok: true },
          restoreTest: null,
        },
        {
          name: 'b',
          backup: null,
          check: { at: '2026-12-21T09:00:00.000Z', ok: true },
          restoreTest: null,
        },
      ],
    };
    expect(stepMarker(status, 'run')).toBe('2026-12-21T03:17:00.000Z');
    expect(stepMarker(status, 'check')).toBe('2026-12-21T09:00:00.000Z');
    expect(stepMarker(status, 'restore-test')).toBeNull();
    expect(stepMarker(undefined, 'check')).toBeNull();
  });
});

describe('the last problem of a target', () => {
  const PNOW = Date.parse('2026-12-20T12:00:00.000Z');
  const problem = {
    at: '2026-12-20T08:00:00.000Z',
    step: 'backup',
    code: 'unreachable',
    message: 'dial tcp 100.64.1.2:8000: i/o timeout',
  };
  const target = (over: Partial<BackupTarget> = {}): BackupTarget => ({
    name: 'homelab',
    backup: { at: '2026-12-20T09:00:00.000Z', ok: true, snapshot: 'abc12345' },
    check: null,
    restoreTest: null,
    lastProblem: problem,
    ...over,
  });

  it('shows within 24 hours even after a later success, with the code and the step', () => {
    const t = target();
    expect(visibleProblem(t, PNOW)).toEqual(problem);
    expect(problemLine(problem, PNOW)).toBe('Last problem: 4 h ago · unreachable (backup)');
    expect(problemLine({ ...problem, step: 'restore_test' }, PNOW)).toBe(
      'Last problem: 4 h ago · unreachable (restore test)',
    );
  });

  it('after a day it shows only while it is newer than the last success', () => {
    const later = PNOW + 2 * 86_400_000;
    expect(visibleProblem(target(), later)).toBeNull();
    const stillFailing = target({ backup: { at: '2026-12-19T09:00:00.000Z', ok: true } });
    expect(visibleProblem(stillFailing, later)).toEqual(problem);
    expect(visibleProblem(target({ backup: null }), later)).toEqual(problem);
  });

  it('is nothing for an older core or a target without problems', () => {
    expect(visibleProblem(target({ lastProblem: undefined }), PNOW)).toBeNull();
    expect(visibleProblem(target({ lastProblem: null }), PNOW)).toBeNull();
    expect(
      backupStatusSchema.safeParse({
        lastRunAt: null,
        local: null,
        jobs: [],
        targets: [{ name: 'a', backup: null, check: null, restoreTest: null }],
      }).success,
    ).toBe(true);
  });

  it('the card shows the line with the message on hover and expand; the headline stays green', () => {
    const html = renderToStaticMarkup(<TargetCard target={target()} now={PNOW} />);
    expect(html).toContain('Last problem: 4 h ago · unreachable (backup)');
    expect(html).toContain('title="dial tcp 100.64.1.2:8000: i/o timeout"');
    expect(html).toContain('<details');
    expect(html).toContain('>ok<');
    const status = {
      lastRunAt: '2026-12-20T09:00:00.000Z',
      local: null,
      jobs: [],
      targets: [target()],
    };
    expect(backupHeadline(status, PNOW).tone).toBe('ok');
    const old = renderToStaticMarkup(<TargetCard target={target()} now={PNOW + 3 * 86_400_000} />);
    expect(old).not.toContain('Last problem');
  });
});
