import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminRequestSchema } from '../src/admin-contracts.js';
import {
  createAccountAndLogin,
  req,
  sameOrigin,
  START,
  startHarness,
  type Harness,
} from './helpers.js';

const LABEL = '/admin/influence/label';
const OK = { kind: 'opinion', runId: 'R1', itemId: 'N1@2026-12-22T10:00:00.000Z', label: 'uses' };

let h: Harness;
let auth: { cookie: string; csrf: string };

const write = (): Record<string, string> => ({
  ...sameOrigin(h.port),
  cookie: auth.cookie,
  'x-csrf-token': auth.csrf,
});
const post = (body: unknown) => req(h.port, 'POST', LABEL, { headers: write(), body });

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

describe('POST /admin/influence/label', () => {
  it('needs a session (401) and the CSRF token (403)', async () => {
    expect(
      (await req(h.port, 'POST', LABEL, { headers: sameOrigin(h.port), body: OK })).status,
    ).toBe(401);
    expect(
      (
        await req(h.port, 'POST', LABEL, {
          headers: { ...sameOrigin(h.port), cookie: auth.cookie },
          body: OK,
        })
      ).status,
    ).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('writes an influence_label request without an authenticator code and audits it', async () => {
    const r = await post(OK);
    expect(r.status).toBe(202);
    const { id } = r.json<{ id: string }>();
    const [row] = rows();
    expect(adminRequestSchema.parse({ ...row, params: JSON.parse(row?.params ?? '') })).toEqual({
      id,
      action: 'influence_label',
      params: OK,
      requested_by: 'owner',
      created_at: new Date(START).toISOString(),
      status: 'pending',
    });
    expect(h.deps.audit.list({ limit: 1 })[0]?.detail).toBe(
      `influence_label ${id} uses opinion N1@2026-12-22T10:00:00.000Z in R1`,
    );
  });

  it.each([
    ['an unknown kind', { ...OK, kind: 'memory' }],
    ['an unknown label', { ...OK, label: 'maybe' }],
    ['an item id with a space', { ...OK, itemId: 'a b' }],
    ['an extra key', { ...OK, note: 'x' }],
  ])('refuses %s (400)', async (_l, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('invalid_params');
    expect(rows()).toHaveLength(0);
  });

  it('answers 503 when the admin directory is not configured', async () => {
    await h.close();
    h = await startHarness({ persona: false });
    auth = await createAccountAndLogin(h);
    expect((await post(OK)).status).toBe(503);
  });
});
