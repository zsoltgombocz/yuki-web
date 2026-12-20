import { describe, expect, it } from 'vitest';
import type { AdminRequest } from '../src/lib/persona';
import {
  compareVersions,
  newerReleases,
  recommendedRelease,
  type Release,
  type Releases,
} from '../src/lib/releases';
import {
  HEALTH_MAX_MS,
  initialProgress,
  nextStep,
  progressSteps,
  TRACK_POLL_MS,
  updateReducer,
  webWasUpdated,
  type UpdateEvent,
  type UpdateProgress,
} from '../src/lib/update-progress';

const request = (
  status: AdminRequest['status'],
  extra: Partial<AdminRequest> = {},
): AdminRequest => ({
  id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
  action: 'update',
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: { tag: 'v0.3.0' },
  result:
    status === 'pending'
      ? null
      : {
          id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
          action: 'update',
          status,
          code: status === 'failed' ? 'rolled_back' : 'ok',
          message: 'm',
          processedAt: '2026-12-15T10:00:10.000Z',
          from: '0.2.3',
          to: 'v0.3.0',
        },
  resultError: null,
  hint: null,
  ...extra,
});

const run = (events: UpdateEvent[], from: UpdateProgress = initialProgress()): UpdateProgress =>
  events.reduce(updateReducer, from);

describe('update progress state machine', () => {
  it('reads the request at once, then polls it every 2 s while pending or running', () => {
    const s0 = initialProgress();
    expect(nextStep(s0)).toEqual({ action: 'request', delayMs: 0 });
    const s1 = run([{ type: 'request', request: request('pending') }]);
    expect(s1.phase).toBe('tracking');
    expect(nextStep(s1)).toEqual({ action: 'request', delayMs: TRACK_POLL_MS });
    const s2 = updateReducer(s1, { type: 'request', request: request('running') });
    expect(s2.phase).toBe('tracking');
    expect(s2.request?.result?.status).toBe('running');
    expect(nextStep(s2)).toEqual({ action: 'request', delayMs: TRACK_POLL_MS });
    // Every event is a new state, so the next poll is scheduled even if nothing changed.
    expect(updateReducer(s2, { type: 'request', request: request('running') })).not.toBe(s2);
  });

  it('treats a lost connection as a restart and backs off on the health checks', () => {
    const lost = run([
      { type: 'health', ok: true, version: '0.1.1' },
      { type: 'request', request: request('running') },
      { type: 'lost', at: 1_000 },
    ]);
    expect(lost.phase).toBe('restarting');
    expect(lost.lostAt).toBe(1_000);
    expect(lost.request?.status).toBe('running');
    const delays: number[] = [];
    let s = lost;
    for (let i = 0; i < 7; i++) {
      const step = nextStep(s);
      expect(step?.action).toBe('health');
      delays.push(step?.delayMs ?? -1);
      s = updateReducer(s, { type: 'health', ok: false });
    }
    expect(delays).toEqual([
      1_000,
      2_000,
      4_000,
      8_000,
      HEALTH_MAX_MS,
      HEALTH_MAX_MS,
      HEALTH_MAX_MS,
    ]);
    expect(s.phase).toBe('restarting');
    // The first loss time is kept for "offline for …".
    expect(updateReducer(s, { type: 'lost', at: 99_000 }).lostAt).toBe(1_000);
  });

  it('goes back to the request when the web answers again, and ends on the final result', () => {
    const back = run([
      { type: 'health', ok: true, version: '0.1.1' },
      { type: 'request', request: request('running') },
      { type: 'lost', at: 1_000 },
      { type: 'health', ok: false },
      { type: 'health', ok: true, version: '0.2.0' },
    ]);
    expect(back.phase).toBe('tracking');
    expect(back.lostAt).toBeNull();
    expect(back.attempt).toBe(0);
    expect(nextStep(back)?.action).toBe('request');
    // A request that fails again right after (the core still starting) is another restart.
    expect(updateReducer(back, { type: 'lost', at: 5_000 }).phase).toBe('restarting');

    const done = updateReducer(back, { type: 'request', request: request('applied') });
    expect(done.phase).toBe('done');
    expect(nextStep(done)).toBeNull();
    expect(webWasUpdated(done)).toBe(true);
    expect(done.webBefore).toBe('0.1.1');
    expect(done.webNow).toBe('0.2.0');
  });

  it('ends on a rollback like on any final result', () => {
    const s = run([
      { type: 'request', request: request('running') },
      { type: 'request', request: request('failed', {}) },
    ]);
    expect(s.phase).toBe('done');
    expect(webWasUpdated(s)).toBe(false);
  });

  it('stops on a session that ended and on a request that cannot be read', () => {
    const out = run([
      { type: 'lost', at: 1 },
      { type: 'health', ok: true, version: '0.2.0' },
      { type: 'unauthorized' },
    ]);
    expect(out.phase).toBe('signed_out');
    expect(nextStep(out)).toBeNull();
    const gone = run([{ type: 'failed', message: 'No such request.' }]);
    expect(gone.phase).toBe('error');
    expect(gone.error).toBe('No such request.');
    expect(nextStep(gone)).toBeNull();
  });

  it('ignores late events after the end, except a newer web version', () => {
    const done = run([{ type: 'request', request: request('applied') }]);
    expect(updateReducer(done, { type: 'lost', at: 5 })).toBe(done);
    expect(updateReducer(done, { type: 'request', request: request('running') })).toBe(done);
    expect(updateReducer(done, { type: 'health', ok: true, version: '0.2.0' }).webNow).toBe(
      '0.2.0',
    );
  });

  it('keeps tracking while pending with an unreadable result (it may be rewritten)', () => {
    const s = run([
      {
        type: 'request',
        request: request('pending', { resultError: { code: 'result_invalid', message: 'x' } }),
      },
    ]);
    expect(s.phase).toBe('tracking');
  });
});

describe('release list helpers', () => {
  const rel = (version: string, installable = true): Release => ({
    tag: `v${version}`,
    version,
    publishedAt: '2026-12-14T10:00:00Z',
    notes: '',
    web: null,
    installable,
  });
  const list: Releases = {
    fetchedAt: '2026-12-15T10:00:00Z',
    installed: { core: '0.2.3', web: '0.1.1' },
    releases: [rel('0.10.0', false), rel('0.3.0'), rel('0.2.3'), rel('0.2.0')],
  };

  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('x', '1.0.0')).toBeNull();
  });

  it('lists only newer releases and recommends the newest installable one', () => {
    expect(newerReleases(list).map((r) => r.tag)).toEqual(['v0.10.0', 'v0.3.0']);
    expect(recommendedRelease(list)?.tag).toBe('v0.3.0');
    expect(recommendedRelease({ ...list, releases: [rel('0.2.0')] })).toBeNull();
    expect(newerReleases({ ...list, installed: null }).length).toBe(4);
  });
});

describe('update progress steps', () => {
  const states = (s: UpdateProgress) => progressSteps(s).map((x) => `${x.key}:${x.state}`);

  it('waits for the server after the code was accepted', () => {
    expect(states(run([{ type: 'request', request: request('pending') }]))).toEqual([
      'approved:done',
      'picked:active',
      'restart:pending',
      'doctor:pending',
      'end:pending',
    ]);
  });

  it('shows the restart while the connection is gone', () => {
    const s = run([
      { type: 'request', request: request('running') },
      { type: 'lost', at: 1 },
    ]);
    expect(progressSteps(s).find((x) => x.key === 'restart')?.state).toBe('active');
  });

  it('ends updated, with the installer steps and the checks', () => {
    const s = run([
      {
        type: 'request',
        request: request('applied', {
          result: {
            id: 'x',
            action: 'update',
            status: 'applied',
            code: 'ok',
            message: 'Updated.',
            processedAt: '2026-12-15T10:05:00.000Z',
            to: 'v0.3.0',
            steps: [
              { name: 'download', ok: true },
              { name: 'verify_signature', ok: true },
            ],
            doctor: { passed: 5, failed: [] },
          },
        }),
      },
    ]);
    const steps = progressSteps(s);
    expect(steps.map((x) => x.title)).toEqual([
      'Approved with your code',
      'Taken by the server',
      'download',
      'verify signature',
      'Installing and restarting',
      'Checks after installing',
      'Updated to v0.3.0',
    ]);
    expect(steps.every((x) => x.state === 'done')).toBe(true);
    expect(steps[5]?.detail).toBe('5 checks passed');
  });

  it('ends rolled back when the checks failed', () => {
    const s = run([
      {
        type: 'request',
        request: request('failed', {
          result: {
            id: 'x',
            action: 'update',
            status: 'failed',
            code: 'rolled_back',
            message: 'm',
            processedAt: '2026-12-15T10:05:00.000Z',
            from: '0.2.3',
            rolledBack: true,
            doctor: { passed: 3, failed: ['discord'] },
          },
        }),
      },
    ]);
    const steps = progressSteps(s);
    expect(steps.find((x) => x.key === 'doctor')).toMatchObject({
      state: 'failed',
      detail: 'Failed: discord',
    });
    expect(steps.at(-1)).toMatchObject({ title: 'Rolled back to 0.2.3', state: 'failed' });
  });

  it('stops at a refusal', () => {
    const s = run([{ type: 'request', request: request('refused') }]);
    expect(states(s)).toEqual(['approved:done', 'picked:failed']);
  });
});
