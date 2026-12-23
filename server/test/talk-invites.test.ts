import { createHash } from 'node:crypto';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { talkInviteParamsSchema } from '../src/admin-contracts.js';
import { totpCode } from '../src/totp.js';
import { createAccountAndLogin, req, sameOrigin, startHarness, type Harness } from './helpers.js';

const SECRET = 'JBSWY3DPEHPK3PXP';

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const post = (path: string, body: unknown) => req(h.port, 'POST', path, { headers: write(), body });
const code = (): string => totpCode(SECRET, h.clock.now());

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

describe('talk invites from the web', () => {
  it('makes the code here, shows it once, and files only its hash after a step-up', async () => {
    const r = await post('/admin/talk/invite', {
      label: 'the book club',
      uses: 3,
      totpCode: code(),
    });
    expect(r.status).toBe(202);
    const { id, code: invite } = r.json<{ id: string; code: string }>();
    expect(invite).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = rows();
    expect(row?.action).toBe('talk_invite');
    const params = talkInviteParamsSchema.parse(JSON.parse(row?.params ?? ''));
    expect(params).toEqual({
      codeHash: createHash('sha256').update(invite, 'utf8').digest('hex'),
      label: 'the book club',
      uses: 3,
    });
    // The code itself is nowhere: not in the request, not in the audit log.
    expect(JSON.stringify(rows())).not.toContain(invite);
    const audit = h.deps.audit.list({ limit: 10 });
    expect(JSON.stringify(audit)).not.toContain(invite);
    expect(audit[0]?.detail).toBe(`talk_invite ${id} the book club, 3 use(s)`);
  });

  it('refuses an invite without a right authenticator code or with bad params', async () => {
    const wrong = await post('/admin/talk/invite', { label: 'x', totpCode: '000000' });
    expect(wrong.status).toBe(403);
    const bad = await post('/admin/talk/invite', { label: '', uses: 500, totpCode: code() });
    expect(bad.status).toBe(400);
    const noCsrf = await req(h.port, 'POST', '/admin/talk/invite', {
      headers: { ...sameOrigin(h.port), cookie: auth.cookie },
      body: { label: 'x', totpCode: code() },
    });
    expect(noCsrf.status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('files a revoke without a step-up, and refuses an id that is not one', async () => {
    const ok = await post('/admin/talk/revoke', { id: '01MAINVITE00000000000000' });
    expect(ok.status).toBe(202);
    expect((await post('/admin/talk/revoke', { id: '--json' })).status).toBe(400);
    expect((await post('/admin/talk/revoke', { id: 'x', extra: 1 })).status).toBe(400);
    expect(
      rows().map((r): [string | undefined, unknown] => [r.action, JSON.parse(r.params ?? '')]),
    ).toEqual([['talk_revoke', { id: '01MAINVITE00000000000000' }]]);
  });
});
