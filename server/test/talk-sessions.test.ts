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

  it('refuses the old link invite (a label and a code): an invitation now names a Discord id', async () => {
    const r = await post('/admin/talk/invite', { label: 'x', totpCode: '000000' });
    expect(r.status).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it('files undo, her voice and an invitation; refuses bad ids and extra keys', async () => {
    const who = 'discord:1000000000000000999';
    expect((await post('/admin/talk/decide', { personId: who, decision: 'undo' })).status).toBe(
      202,
    );
    expect((await post('/admin/talk/voice', { personId: who, voice: true })).status).toBe(202);
    // One voice change of a person waits for root at a time.
    expect((await post('/admin/talk/voice', { personId: who, voice: false })).status).toBe(409);
    expect((await post('/admin/talk/voice', { personId: '--json', voice: true })).status).toBe(400);
    expect((await post('/admin/talk/voice', { personId: who, voice: 'yes' })).status).toBe(400);
    const invite = await post('/admin/talk/invite', {
      discordId: '1000000000000000777',
      name: 'Morgan',
      voice: true,
    });
    expect(invite.status).toBe(202);
    expect((await post('/admin/talk/invite', { discordId: '12345' })).status).toBe(400);
    expect(
      (await post('/admin/talk/invite', { discordId: '1000000000000000778', name: '' })).status,
    ).toBe(400);
    expect(
      (await post('/admin/talk/invite', { discordId: '1000000000000000778', extra: 1 })).status,
    ).toBe(400);
    expect(
      rows().map((r): [string | undefined, unknown] => [r.action, JSON.parse(r.params ?? '')]),
    ).toEqual([
      ['talk_applicant_decide', { personId: who, decision: 'undo' }],
      ['talk_applicant_voice', { personId: who, voice: true }],
      ['talk_applicant_invite', { discordId: '1000000000000000777', name: 'Morgan', voice: true }],
    ]);
    // The audit names ids and switches, never the name typed.
    const audit = h.deps.audit
      .list({ limit: 50 })
      .map((a) => a.detail ?? '')
      .join('\n');
    expect(audit).not.toContain('Morgan');
  });

  it('files forgetting a memory, renaming and forgetting a person; refuses what is not an id', async () => {
    expect((await post('/admin/memories/forget', { id: 'M1' })).status).toBe(202);
    expect((await post('/admin/memories/forget', { id: '../x' })).status).toBe(400);
    expect(
      (await post('/admin/people/rename', { personId: 'discord:100', name: 'Taylor' })).status,
    ).toBe(202);
    expect(
      (await post('/admin/people/rename', { personId: 'discord:101', name: '  ' })).status,
    ).toBe(400);
    expect(
      (await post('/admin/people/rename', { personId: '--help', name: 'Taylor' })).status,
    ).toBe(400);
    expect(
      (await post('/admin/people/forget', { personId: 'discord:102', confirmName: 'Taylor' }))
        .status,
    ).toBe(202);
    expect((await post('/admin/people/forget', { personId: 'discord:103' })).status).toBe(400);
    expect(rows().map((r) => r.action)).toEqual([
      'memory_forget',
      'person_rename',
      'person_forget',
    ]);
    const audit = h.deps.audit
      .list({ limit: 50 })
      .map((a) => a.detail ?? '')
      .join('\n');
    expect(audit).not.toContain('Taylor');
  });
});
