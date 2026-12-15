import { describe, expect, it } from 'vitest';
import { createApiLiveReader } from '../src/admin-files.js';

const SHA = 'a'.repeat(64);
const live = {
  files: [{ name: 'voice.md', content: 'Short.\n', sha256: SHA, bytes: 7 }],
  base: { 'voice.md': SHA, 'big.md': 'b'.repeat(64) },
  skipped: [{ name: 'big.md', reason: 'too_large' }],
};

function reader(answer: () => Response | Promise<Response>) {
  const seen: { url: string; auth: string | undefined }[] = [];
  const fetchFn = ((url: string, init?: { headers?: Record<string, string> }) => {
    seen.push({ url, auth: init?.headers?.authorization });
    return Promise.resolve(answer());
  }) as unknown as typeof fetch;
  return {
    seen,
    read: createApiLiveReader({ apiUrl: 'http://127.0.0.1:8787', apiToken: 'tok', fetchFn }),
  };
}

describe('live persona through the core API (no access to the persona dir needed)', () => {
  it('reads GET /api/v1/persona with the API token and validates it', async () => {
    const r = reader(() => Response.json(live));
    expect(await r.read()).toEqual({ ok: true, value: live });
    expect(r.seen).toEqual([{ url: 'http://127.0.0.1:8787/api/v1/persona', auth: 'Bearer tok' }]);
  });

  it('maps a core that cannot read its persona, a bad answer and an unreachable core to clear errors', async () => {
    const unavailable = await reader(() => new Response('', { status: 503 })).read();
    expect(!unavailable.ok && unavailable.error.code).toBe('persona_dir_missing');
    const odd = await reader(() => Response.json({ files: 'no' })).read();
    expect(!odd.ok && odd.error.code).toBe('io');
    const old = await reader(() => new Response('', { status: 404 })).read();
    expect(!old.ok && old.error.message).toContain('404');
    const down = await reader(() => Promise.reject(new Error('ECONNREFUSED'))).read();
    expect(!down.ok && down.error.message).toContain('not reachable');
  });
});
