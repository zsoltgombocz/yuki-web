import { describe, expect, it } from 'vitest';
import { backupErrorWords, backupItems } from '../src/lib/attention';
import type { BackupStatus } from '../src/lib/backup';
import { serverNeedsYouItems } from '../src/lib/needs-you';

const NOW = Date.parse('2027-01-01T12:00:00.000Z');
const PUBLIC = { kind: 'public' } as const;

const status = (
  backup: { at: string; ok: boolean; error?: string },
  check: { at: string; ok: boolean; error?: string } | null = null,
): BackupStatus => ({
  lastRunAt: backup.at,
  local: null,
  jobs: [],
  targets: [
    {
      name: 'offsite',
      backup,
      check,
      restoreTest: null,
      lastProblem: { at: '2027-01-01T09:00:00.000Z', step: 'backup', code: 'exit', message: 'x' },
    },
  ],
});

const serverBackup = {
  items: [
    {
      id: 'backup:last',
      kind: 'backup',
      severity: 'alert',
      title: 'backup failed',
      detail: 'restic exited with null',
      at: null,
      ref: null,
      visibility: PUBLIC,
    },
    {
      id: 'analysis_warning:topic_dominates',
      kind: 'analysis_warning',
      severity: 'info',
      title: 'One topic took 100% of the research',
      detail: 'topic_dominates',
      at: null,
      ref: null,
      visibility: PUBLIC,
    },
  ],
  counts: {},
};

describe('the backup lines of Needs you', () => {
  it('are gone as soon as the same step succeeds again (a manual backup after a failed one)', () => {
    const s = status({ at: '2027-01-01T10:00:00.000Z', ok: true });
    expect(backupItems(s, NOW)).toEqual([]);
    const items = serverNeedsYouItems(serverBackup, null, { items: backupItems(s, NOW) });
    expect(items).toEqual([]);
  });

  it('name the target and the step, say it in plain words and what to press', () => {
    const s = status(
      { at: '2027-01-01T10:00:00.000Z', ok: true },
      { at: '2027-01-01T11:00:00.000Z', ok: false, error: 'restic exited with null' },
    );
    const [item, ...rest] = backupItems(s, NOW);
    expect(rest).toEqual([]);
    expect(item?.title).toBe('Backup check to offsite failed');
    expect(item?.detail).toContain('restic was stopped before it finished');
    expect(item?.detail).toContain('Press Check now on the Backup page');
    expect(item?.to).toBe('/backup');
  });

  it('keep the server line only when the backup state is not read', () => {
    const items = serverNeedsYouItems(serverBackup);
    expect(items.map((i) => i.title)).toEqual(['backup failed']);
  });
});

describe("the analysis's notes", () => {
  it('are not in Needs you: nothing to decide there (they stay on the Analysis page)', () => {
    const items = serverNeedsYouItems(serverBackup, null, { items: [] });
    expect(items).toEqual([]);
  });

  it('plain words for a stopped restic, the first line otherwise', () => {
    expect(backupErrorWords('restic exited with null')).toMatch(/stopped before it finished/);
    expect(backupErrorWords('repository locked\nmore')).toBe('repository locked');
    expect(backupErrorWords(undefined)).toBe('');
  });
});
