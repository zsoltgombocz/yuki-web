import { describe, expect, it } from 'vitest';
import type { AdminRequest } from '../src/lib/persona';
import {
  codeBoxes,
  codeReady,
  normalizeCode,
  requestBanner,
  stepUpPhase,
} from '../src/lib/step-up';

function request(patch: Partial<AdminRequest>): AdminRequest {
  return {
    id: 'r1',
    action: 'persona_apply',
    createdAt: '2026-12-20T10:00:00Z',
    status: 'pending',
    summary: {},
    result: null,
    resultError: null,
    hint: null,
    ...patch,
  };
}

function result(patch: Partial<NonNullable<AdminRequest['result']>>) {
  return {
    id: 'r1',
    action: 'persona_apply',
    status: 'applied' as const,
    code: 'ok',
    message: 'Applied 2 files.',
    processedAt: '2026-12-20T10:00:05Z',
    ...patch,
  };
}

describe('step-up code field', () => {
  it('keeps six digits of a typed or pasted authenticator code', () => {
    expect(normalizeCode('419 203', 'totp')).toBe('419203');
    expect(normalizeCode('419-2031234', 'totp')).toBe('419203');
    expect(normalizeCode('abc', 'totp')).toBe('');
  });

  it('keeps a recovery code as typed, capped', () => {
    expect(normalizeCode('abcd-efgh', 'recovery')).toBe('abcd-efgh');
    expect(normalizeCode('x'.repeat(60), 'recovery')).toHaveLength(40);
  });

  it('is ready with six digits, or any recovery code', () => {
    expect(codeReady('41920', 'totp')).toBe(false);
    expect(codeReady('419203', 'totp')).toBe(true);
    expect(codeReady('  ', 'recovery')).toBe(false);
    expect(codeReady('abcd-efgh', 'recovery')).toBe(true);
  });

  it('draws six boxes with the caret on the next empty one, the last when full', () => {
    expect(codeBoxes('41').map((b) => b.digit)).toEqual(['4', '1', '', '', '', '']);
    expect(codeBoxes('41').findIndex((b) => b.active)).toBe(2);
    expect(codeBoxes('419203').findIndex((b) => b.active)).toBe(5);
  });
});

describe('step-up flow', () => {
  const base = { dialogOpen: false, sending: false, request: undefined, filed: false };

  it('goes idle → confirming → sending → waiting → done', () => {
    expect(stepUpPhase(base)).toBe('idle');
    expect(stepUpPhase({ ...base, dialogOpen: true })).toBe('confirming');
    expect(stepUpPhase({ ...base, dialogOpen: true, sending: true })).toBe('sending');
    expect(stepUpPhase({ ...base, filed: true })).toBe('waiting');
    expect(stepUpPhase({ ...base, filed: true, request: request({}) })).toBe('waiting');
    expect(stepUpPhase({ ...base, filed: true, request: request({ status: 'running' }) })).toBe(
      'waiting',
    );
    expect(stepUpPhase({ ...base, filed: true, request: request({ status: 'applied' }) })).toBe(
      'done',
    );
  });

  it('ends refused for a refusal, a failure, an expiry and an unreadable result', () => {
    for (const status of ['refused', 'failed', 'expired'] as const)
      expect(stepUpPhase({ ...base, filed: true, request: request({ status }) })).toBe('refused');
    expect(
      stepUpPhase({
        ...base,
        filed: true,
        request: request({ resultError: { code: 'bad_result', message: 'x' } }),
      }),
    ).toBe('refused');
  });
});

describe('request status line', () => {
  it('waits with what the server is doing, or root’s hint', () => {
    expect(requestBanner(request({}))).toEqual({
      tone: 'run',
      title: 'Waiting for the server…',
      detail: 'applying the persona',
    });
    expect(requestBanner(request({ hint: 'Root has not picked it up yet.' })).detail).toBe(
      'Root has not picked it up yet.',
    );
  });

  it('says what was done with a tick, per action', () => {
    expect(requestBanner(request({ status: 'applied', result: result({}) }))).toEqual({
      tone: 'ok',
      title: 'Applied ✓',
      detail: 'Applied 2 files.',
    });
    expect(
      requestBanner(request({ action: 'persona_rollback', status: 'applied', result: result({}) }))
        .title,
    ).toBe('Rolled back ✓');
  });

  it('gives the reason of a refusal and marks an update rollback', () => {
    const refused = requestBanner(
      request({
        status: 'refused',
        result: result({ status: 'refused', code: 'totp_invalid', message: 'Wrong code.' }),
      }),
    );
    expect(refused).toEqual({ tone: 'bad', title: 'Refused: totp invalid', detail: 'Wrong code.' });
    const rolled = requestBanner(
      request({
        action: 'update',
        status: 'failed',
        result: result({ status: 'failed', code: 'doctor_failed', rolledBack: true }),
      }),
    );
    expect(rolled.tone).toBe('warn');
    expect(rolled.title).toBe('Failed and rolled back');
  });

  it('names an unreadable result and an expired request', () => {
    expect(
      requestBanner(request({ resultError: { code: 'bad_json', message: 'Unreadable.' } })),
    ).toEqual({
      tone: 'bad',
      title: 'The result could not be read',
      detail: 'bad_json: Unreadable.',
    });
    expect(requestBanner(request({ status: 'expired' })).tone).toBe('warn');
  });
});
