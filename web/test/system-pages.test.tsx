import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { JobPanel, jobNeedsLook, JobsTable } from '../src/components/jobs-view';
import { BackupStatusView } from '../src/components/backup-view';
import type { Job } from '../src/lib/schemas';

const NOW = Date.parse('2026-12-30T12:00:00.000Z');
const job = (over: Partial<Job> = {}): Job => ({
  name: 'nightly',
  lastRunAt: '2026-12-30T03:30:00.000Z',
  lastOutcome: 'ok',
  state: {},
  ...over,
});

describe('jobs', () => {
  it('a job is worth a look when its last run failed or warned', () => {
    expect(jobNeedsLook(job({ lastOutcome: 'failed' }))).toBe(true);
    expect(jobNeedsLook(job({ lastOutcome: 'error' }))).toBe(true);
    expect(jobNeedsLook(job({ lastOutcome: 'ok' }))).toBe(false);
    expect(jobNeedsLook(job({ lastOutcome: null }))).toBe(false);
  });

  it('the table names each job, its state and last run; with onOpen the name is a button', () => {
    const plain = renderToStaticMarkup(<JobsTable items={[job()]} now={NOW} />);
    expect(plain).toContain('Nightly consolidation');
    expect(plain).not.toContain('<button');
    const open = renderToStaticMarkup(
      <JobsTable
        items={[job(), job({ name: 'backup', lastRunAt: null, lastOutcome: null })]}
        now={NOW}
        selected="backup"
        onOpen={() => undefined}
      />,
    );
    expect(open).toContain('<button');
    expect(open).toContain('not run yet');
    expect(open).toContain('aria-selected="true"');
  });

  it('the drawer shows the last run and the kept state under Details, open when there is one', () => {
    const html = renderToStaticMarkup(
      <JobPanel job={job({ lastOutcome: 'failed', state: { tries: 2 } })} now={NOW} />,
    );
    expect(html).toContain('Nightly consolidation');
    expect(html).toContain('>failed<');
    expect(html).toContain('1 key');
    expect(html).toMatch(/<details class="y-fold" open/);
    const empty = renderToStaticMarkup(<JobPanel job={job()} now={NOW} />);
    expect(empty).toContain('nothing');
    expect(empty).not.toMatch(/<details[^>]*open/);
  });
});

describe('backup numbers', () => {
  it('counts this server and every off-site target as places, and the newest restore test', () => {
    const html = renderToStaticMarkup(
      <BackupStatusView
        now={NOW}
        status={{
          lastRunAt: '2026-12-30T03:15:00.000Z',
          local: { exportFiles: 12 },
          jobs: [],
          targets: [
            {
              name: 'home',
              backup: { at: '2026-12-30T03:15:00.000Z', ok: true },
              check: null,
              restoreTest: { at: '2026-12-01T03:00:00.000Z', ok: true },
            },
            {
              name: 'cloud',
              backup: { at: '2026-12-30T03:15:00.000Z', ok: true },
              check: null,
              restoreTest: { at: '2026-12-20T03:00:00.000Z', ok: false },
            },
          ],
        }}
      />,
    );
    expect(html).toContain('3 places');
    expect(html).toContain('12 export files');
    expect(html).toContain('· failed');
  });
});
