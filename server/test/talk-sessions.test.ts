import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const post = (path: string, body: unknown) => req(h.port, 'POST', path, { headers: write(), body });

function rows(): Record<string, string>[] {
  const db = new Database(join(h.dataDir, 'requests.db'), { readonly: true });
  try {
    return db.prepare('SELECT * FROM requests').all() as Record<string, string>[];
  } catch {
    // No request was ever written, so there is no table yet.
    return [];
  } finally {
    db.close();
  }
}

beforeEach(async () => {
  h = await startHarness();
  auth = await createAccountAndLogin(h);
});
afterEach(async () => {
  await h.close();
});

describe('talk sessions from the web', () => {
  it('files ending a session without a step-up, and refuses an id that is not one', async () => {
    const ok = await post('/admin/talk/revoke', { id: '01MASESSION0000000000000' });
    expect(ok.status).toBe(202);
    expect((await post('/admin/talk/revoke', { id: '--json' })).status).toBe(400);
    expect((await post('/admin/talk/revoke', { id: 'x', extra: 1 })).status).toBe(400);
    const noCsrf = await req(h.port, 'POST', '/admin/talk/revoke', {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: { id: '01MASESSION0000000000001' },
    });
    expect(noCsrf.status).toBe(403);
    expect(
      rows().map((r): [string | undefined, unknown] => [r.action, JSON.parse(r.params ?? '')]),
    ).toEqual([['talk_revoke', { id: '01MASESSION0000000000000' }]]);
  });

  it('files an answer to a request to talk; refuses anything but a Discord account and a known answer', async () => {
    const ok = await post('/admin/talk/decide', {
      personId: 'discord:1000000000000000999',
      decision: 'approve',
    });
    expect(ok.status).toBe(202);
    expect(
      (await post('/admin/talk/decide', { personId: '--json', decision: 'approve' })).status,
    ).toBe(400);
    expect(
      (
        await post('/admin/talk/decide', {
          personId: 'discord:1000000000000000999',
          decision: 'delete',
        })
      ).status,
    ).toBe(400);
    const noCsrf = await req(h.port, 'POST', '/admin/talk/decide', {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: { personId: 'discord:1000000000000000999', decision: 'block' },
    });
    expect(noCsrf.status).toBe(403);
    expect(
      rows().map((r): [string | undefined, unknown] => [r.action, JSON.parse(r.params ?? '')]),
    ).toEqual([
      ['talk_applicant_decide', { personId: 'discord:1000000000000000999', decision: 'approve' }],
    ]);
  });

  it('makes no invites: the invite route is gone', async () => {
    const r = await post('/admin/talk/invite', { label: 'x', totpCode: '000000' });
    expect([404, 405]).toContain(r.status);
    expect(rows()).toHaveLength(0);
  });
});
