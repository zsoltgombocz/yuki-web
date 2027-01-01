import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { gzipSync, gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { matchProxyRoute, PROXY_ROUTES } from '../src/proxy.js';
import { API_TOKEN, createAccountAndLogin, req, startHarness, type Harness } from './helpers.js';

let h: Harness;
let cookie: string;
beforeEach(async () => {
  h = await startHarness();
  cookie = (await createAccountAndLogin(h)).cookie;
});
afterEach(async () => {
  await h.close();
});

describe('proxy allowlist', () => {
  it("matches exactly the GET routes of contracts/openapi.json (not the talk app's)", () => {
    const openapi = z
      .object({
        info: z.object({ version: z.string() }),
        paths: z.record(z.string(), z.record(z.string(), z.unknown())),
      })
      .parse(
        JSON.parse(readFileSync(new URL('../../contracts/openapi.json', import.meta.url), 'utf8')),
      );
    expect(openapi.info.version).toBe('2.45.0');
    // The /api/v1/talk/ routes take only the talk app's own token, never the owner's.
    const gets = Object.entries(openapi.paths)
      .filter(([p, ops]) => 'get' in ops && !p.startsWith('/api/v1/talk/'))
      .map(([p]) => p)
      .sort();
    expect(PROXY_ROUTES.map((r) => r.template).sort()).toEqual(gets);
  });

  it('accepts only safe path parameters', () => {
    expect(matchProxyRoute('/api/v1/runs/01JABCDEF')?.template).toBe('/api/v1/runs/{id}');
    // The talk app's routes are never forwarded with the owner's token.
    for (const p of ['/api/v1/talk/history', '/api/v1/talk/messages', '/api/v1/talk/stream'])
      expect(matchProxyRoute(p)).toBeFalsy();
    expect(matchProxyRoute('/api/v1/messages/123456789012345678/run')?.template).toBe(
      '/api/v1/messages/{id}/run',
    );
    expect(matchProxyRoute('/api/v1/runs/..')).toBeNull();
    expect(matchProxyRoute('/api/v1/runs/a%2Fb')).toBeNull();
    expect(matchProxyRoute('/api/v1/runs/a/b')).toBeNull();
    expect(matchProxyRoute('/api/v1/turns/')).toBeNull();
    expect(matchProxyRoute('/api/v2/turns')).toBeNull();
  });

  it('allowlists the memory, people, search and count routes', () => {
    expect(matchProxyRoute('/api/v1/memories')?.template).toBe('/api/v1/memories');
    expect(matchProxyRoute('/api/v1/memories/01JMEM_a-1')?.template).toBe('/api/v1/memories/{id}');
    expect(matchProxyRoute('/api/v1/people')?.template).toBe('/api/v1/people');
    expect(matchProxyRoute('/api/v1/people/discord:123456789012345678')?.template).toBe(
      '/api/v1/people/{id}',
    );
    expect(matchProxyRoute('/api/v1/people/web.owner')?.template).toBe('/api/v1/people/{id}');
    expect(matchProxyRoute('/api/v1/search')?.template).toBe('/api/v1/search');
    expect(matchProxyRoute('/api/v1/turns/stats')?.template).toBe('/api/v1/turns/stats');
    expect(matchProxyRoute('/api/v1/activity-log/stats')?.template).toBe(
      '/api/v1/activity-log/stats',
    );
    // A dot is allowed in a person id only, and never a path of dots.
    expect(matchProxyRoute('/api/v1/people/..')).toBeNull();
    expect(matchProxyRoute('/api/v1/people/.')).toBeNull();
    expect(matchProxyRoute('/api/v1/people/a/b')).toBeNull();
    expect(matchProxyRoute('/api/v1/people/a%2Fb')).toBeNull();
    expect(matchProxyRoute(`/api/v1/people/${'a'.repeat(101)}`)).toBeNull();
    expect(matchProxyRoute('/api/v1/memories/a.b')).toBeNull();
    expect(matchProxyRoute('/api/v1/memories/a/revisions')).toBeNull();
    expect(matchProxyRoute('/api/v1/search/x')).toBeNull();
    expect(matchProxyRoute('/api/v1/merges')?.template).toBe('/api/v1/merges');
    expect(matchProxyRoute('/api/v1/merges/m1')).toBeNull();
    expect(matchProxyRoute('/api/v1/mind/timeline')?.template).toBe('/api/v1/mind/timeline');
    expect(matchProxyRoute('/api/v1/mind/ideas')?.template).toBe('/api/v1/mind/ideas');
    expect(matchProxyRoute('/api/v1/mind/ideas/n1')).toBeNull();
    expect(matchProxyRoute('/api/v1/productions')?.template).toBe('/api/v1/productions');
    expect(matchProxyRoute('/api/v1/productions/01JPROD1')?.template).toBe(
      '/api/v1/productions/{id}',
    );
    expect(matchProxyRoute('/api/v1/productions/01JPROD1/review')).toBeNull();
    expect(matchProxyRoute('/api/v1/productions/..%2Fetc')).toBeNull();
    expect(matchProxyRoute('/api/v1/content')?.template).toBe('/api/v1/content');
    expect(matchProxyRoute('/api/v1/content/01JCONT1')?.template).toBe('/api/v1/content/{id}');
    expect(matchProxyRoute('/api/v1/content/01JCONT1/versions')).toBeNull();
    expect(matchProxyRoute('/api/v1/content/..%2Fetc')).toBeNull();
    expect(matchProxyRoute('/api/v1/content/a.b')).toBeNull();
    expect(matchProxyRoute('/api/v1/content/')).toBeNull();
    expect(matchProxyRoute('/api/v1/analysis')?.template).toBe('/api/v1/analysis');
    expect(matchProxyRoute('/api/v1/analysis/x')).toBeNull();
  });

  it('404 for anything not allowlisted, 405 for non-GET', async () => {
    expect((await req(h.port, 'GET', '/api/v1/secrets', { headers: { cookie } })).status).toBe(404);
    expect((await req(h.port, 'GET', '/api/v1/runs/x/y/z', { headers: { cookie } })).status).toBe(
      404,
    );
    expect((await req(h.port, 'GET', '/api', { headers: { cookie } })).status).toBe(404);
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH', 'HEAD']) {
      expect((await req(h.port, m, '/api/v1/turns', { headers: { cookie } })).status).toBe(405);
    }
    expect(h.fetchCalls).toHaveLength(0);
  });

  it('needs a logged-in session', async () => {
    const r = await req(h.port, 'GET', '/api/v1/status');
    expect(r.status).toBe(401);
    expect(h.fetchCalls).toHaveLength(0);
  });
});

describe('proxy forwarding', () => {
  it('adds the bearer token, passes the query, forwards no browser headers and never returns the token', async () => {
    h.setUpstream(() =>
      Response.json(
        { items: [{ runId: '01A' }], nextCursor: 'c2' },
        {
          headers: { 'set-cookie': 'core=1', 'x-yuki-contract': '2.3.0', 'x-internal': 'drop me' },
        },
      ),
    );
    const r = await req(
      h.port,
      'GET',
      '/api/v1/turns?since=2026-12-01T00%3A00%3A00Z&q=hello%20world&limit=20',
      {
        headers: {
          cookie,
          authorization: 'Bearer browser-supplied',
          'x-forwarded-for': '1.2.3.4',
          'user-agent': 'browser',
        },
      },
    );
    expect(r.status).toBe(200);
    expect(r.json<{ nextCursor: string }>().nextCursor).toBe('c2');
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.headers['x-internal']).toBeUndefined();
    expect(r.headers['x-yuki-contract']).toBe('2.3.0');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).not.toContain(API_TOKEN);
    expect(JSON.stringify(r.headers)).not.toContain(API_TOKEN);

    expect(h.fetchCalls).toHaveLength(1);
    const call = h.fetchCalls[0]!;
    expect(call.url).toBe(
      'http://core.test:8787/api/v1/turns?since=2026-12-01T00%3A00%3A00Z&q=hello%20world&limit=20',
    );
    const sent = call.init?.headers as Record<string, string>;
    expect(sent.authorization).toBe(`Bearer ${API_TOKEN}`);
    expect(Object.keys(sent).sort()).toEqual(['accept', 'accept-encoding', 'authorization']);
    expect(call.init?.method).toBe('GET');
  });

  it('passes the API status and error body through', async () => {
    h.setUpstream(() =>
      Response.json(
        { error: { code: 'bad_request', message: 'unknown parameter foo' } },
        { status: 400 },
      ),
    );
    const r = await req(h.port, 'GET', '/api/v1/logs?foo=1', { headers: { cookie } });
    expect(r.status).toBe(400);
    expect(r.json().error.code).toBe('bad_request');
  });

  it('maps an API 401 (wrong server token) to 502 so the browser does not think it was logged out', async () => {
    h.setUpstream(() =>
      Response.json({ error: { code: 'unauthorized', message: 'x' } }, { status: 401 }),
    );
    const r = await req(h.port, 'GET', '/api/v1/status', { headers: { cookie } });
    expect(r.status).toBe(502);
    expect(r.json().error.code).toBe('upstream_auth');
  });

  it('proxies the backup state and passes the 503 of an older core through', async () => {
    const state = { lastRunAt: null, local: null, jobs: [], targets: [] };
    h.setUpstream(() => Response.json(state));
    const r = await req(h.port, 'GET', '/api/v1/backup', { headers: { cookie } });
    expect(r.status).toBe(200);
    expect(r.json()).toEqual(state);
    expect(h.fetchCalls[0]?.url).toBe('http://core.test:8787/api/v1/backup');
    expect(h.fetchCalls[0]?.init?.method).toBe('GET');

    h.setUpstream(() =>
      Response.json({ error: { code: 'unavailable', message: 'no backups' } }, { status: 503 }),
    );
    const old = await req(h.port, 'GET', '/api/v1/backup', { headers: { cookie } });
    expect(old.status).toBe(503);
    expect(old.json().error.code).toBe('unavailable');
    expect((await req(h.port, 'POST', '/api/v1/backup', { headers: { cookie } })).status).toBe(405);
    expect((await req(h.port, 'GET', '/api/v1/backup')).status).toBe(401);
  });

  it('proxies the open promises and passes the 404 of an older core through', async () => {
    const list = {
      items: [
        {
          id: '01JPROMISE0000000000000001',
          content: 'send Morgan the recipe',
          person: { id: 'p1', name: 'Morgan' },
          createdAt: '2026-12-10T10:00:00.000Z',
          status: 'open',
          dueAt: null,
          progressAt: '2026-12-10T10:00:00.000Z',
          heartbeatAt: null,
          stale: true,
        },
      ],
    };
    h.setUpstream(() => Response.json(list));
    const r = await req(h.port, 'GET', '/api/v1/promises', { headers: { cookie } });
    expect(r.status).toBe(200);
    expect(r.json()).toEqual(list);
    expect(h.fetchCalls[0]?.url).toBe('http://core.test:8787/api/v1/promises');

    h.setUpstream(() =>
      Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 }),
    );
    const old = await req(h.port, 'GET', '/api/v1/promises', { headers: { cookie } });
    expect(old.status).toBe(404);
    expect((await req(h.port, 'POST', '/api/v1/promises', { headers: { cookie } })).status).toBe(
      405,
    );
    expect((await req(h.port, 'GET', '/api/v1/promises')).status).toBe(401);
  });

  it.each([
    '/api/v1/memories?q=tide&kind=lesson&person=Morgan&status=open&limit=50',
    '/api/v1/memories/01JMEM0000000000000000001',
    '/api/v1/people',
    '/api/v1/people/discord:123456789012345678',
    '/api/v1/search?q=tide&limit=5',
    '/api/v1/turns/stats?kind=chat&since=2026-12-01T00:00:00.000Z',
    '/api/v1/activity-log/stats?person=Morgan&category=memory',
    '/api/v1/merges?status=all&limit=100',
    '/api/v1/mind/timeline?before=2026-12-21T10:00:00.000Z&limit=50',
    '/api/v1/mind/ideas',
    '/api/v1/productions',
    '/api/v1/productions/01JPROD1',
    '/api/v1/content',
    '/api/v1/content?status=review&kind=thread&limit=200',
    '/api/v1/content/01JCONT1',
  ])('proxies %s with its query and passes the 404 of an older core through', async (path) => {
    h.setUpstream(() => Response.json({ ok: true }));
    const r = await req(h.port, 'GET', path, { headers: { cookie } });
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expect(h.fetchCalls[0]?.url).toBe(`http://core.test:8787${path}`);
    expect((h.fetchCalls[0]?.init?.headers as Record<string, string>).authorization).toBe(
      `Bearer ${API_TOKEN}`,
    );

    h.setUpstream(() =>
      Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 }),
    );
    const old = await req(h.port, 'GET', path, { headers: { cookie } });
    expect(old.status).toBe(404);
    expect(old.json()).toEqual({ error: { code: 'not_found', message: 'not found' } });
    expect((await req(h.port, 'POST', path, { headers: { cookie } })).status).toBe(405);
    expect((await req(h.port, 'GET', path)).status).toBe(401);
  });

  it('proxies the mind routes with their query and passes the 404 of an older core through', async () => {
    const graph = {
      at: '2026-12-15T10:00:00.000Z',
      nodes: [],
      edges: [],
      people: [{ id: 'discord:1', name: 'Morgan' }],
      lastEventId: 7,
    };
    h.setUpstream(() => Response.json(graph));
    const r = await req(
      h.port,
      'GET',
      '/api/v1/mind/graph?to=2026-12-15T10%3A00%3A00.000Z&types=curiosity%2Copinion',
      { headers: { cookie } },
    );
    expect(r.status).toBe(200);
    expect(r.json()).toEqual(graph);
    expect(h.fetchCalls[0]?.url).toBe(
      'http://core.test:8787/api/v1/mind/graph?to=2026-12-15T10%3A00%3A00.000Z&types=curiosity%2Copinion',
    );
    expect((h.fetchCalls[0]?.init?.headers as Record<string, string>).accept).toBe(
      'application/json',
    );

    h.setUpstream(() => Response.json({ items: [], nextAfter: null }));
    for (const path of [
      '/api/v1/mind/events?after=0&limit=5000',
      '/api/v1/mind/nodes/01JNODE0000000000000000001',
      '/api/v1/mind/thoughts?before=2026-12-15T10%3A00%3A00.000Z&limit=50',
    ]) {
      const ok = await req(h.port, 'GET', path, { headers: { cookie } });
      expect(ok.status).toBe(200);
      expect(h.fetchCalls.at(-1)?.url).toBe(`http://core.test:8787${path}`);
    }
    expect(matchProxyRoute('/api/v1/mind/nodes/a/b')).toBeNull();
    expect(matchProxyRoute('/api/v1/mind/nodes/..')).toBeNull();

    h.setUpstream(() =>
      Response.json({ error: { code: 'not_found', message: 'not found' } }, { status: 404 }),
    );
    const old = await req(h.port, 'GET', '/api/v1/mind/graph', { headers: { cookie } });
    expect(old.status).toBe(404);
    expect(old.json().error.code).toBe('not_found');
    expect((await req(h.port, 'POST', '/api/v1/mind/graph', { headers: { cookie } })).status).toBe(
      405,
    );
    expect((await req(h.port, 'GET', '/api/v1/mind/graph')).status).toBe(401);
  });

  it('streams the mind events as SSE with Last-Event-ID, unbuffered', async () => {
    const encoder = new TextEncoder();
    const event = { id: 8, ts: '2026-12-15T10:00:00.000Z', nodeId: 'n1', type: 'score' };
    h.setUpstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(': connected\n\n'));
              controller.enqueue(
                encoder.encode(`id: 8\nevent: mind\ndata: ${JSON.stringify(event)}\n\n`),
              );
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
        ),
    );
    const r = await req(h.port, 'GET', '/api/v1/mind/stream', {
      headers: { cookie, 'last-event-id': '7' },
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(r.headers['x-accel-buffering']).toBe('no');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toContain('id: 8\nevent: mind\n');
    expect(r.body).toContain('"nodeId":"n1"');
    const sent = h.fetchCalls[0]!.init?.headers as Record<string, string>;
    expect(sent['last-event-id']).toBe('7');
    expect(sent.accept).toBe('text/event-stream');
    expect(h.fetchCalls[0]!.init?.signal).toBeDefined();
  });

  it('gives 502 when the API is down', async () => {
    h.setUpstream(() => Promise.reject(new Error('connect ECONNREFUSED')));
    const r = await req(h.port, 'GET', '/api/v1/status', { headers: { cookie } });
    expect(r.status).toBe(502);
    expect(r.json().error.code).toBe('upstream_unreachable');
  });

  it('streams the export as a download', async () => {
    const doc = gzipSync(
      Buffer.from(JSON.stringify({ exportVersion: 1, from: '2026-12-01', to: '2026-12-02' })),
    );
    h.setUpstream(
      () =>
        new Response(doc, {
          headers: {
            'content-type': 'application/gzip',
            'content-disposition':
              'attachment; filename="yuki-export-2026-12-01_2026-12-02.json.gz"',
          },
        }),
    );
    const body = await new Promise<{ headers: Record<string, unknown>; data: Buffer }>(
      (resolve, reject) => {
        httpRequest(
          {
            host: '127.0.0.1',
            port: h.port,
            path: '/api/v1/export?from=2026-12-01&to=2026-12-02&traces=true',
            headers: { cookie },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              resolve({ headers: res.headers, data: Buffer.concat(chunks) });
            });
          },
        )
          .on('error', reject)
          .end();
      },
    );
    expect(body.headers['content-type']).toBe('application/gzip');
    expect(body.headers['content-disposition']).toContain(
      'yuki-export-2026-12-01_2026-12-02.json.gz',
    );
    expect(JSON.parse(gunzipSync(body.data).toString('utf8'))).toMatchObject({ exportVersion: 1 });
    expect(h.fetchCalls[0]!.url).toContain(
      '/api/v1/export?from=2026-12-01&to=2026-12-02&traces=true',
    );
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>).accept).toBe(
      'application/gzip',
    );
  });

  it("proxies a content item's picture as bytes, refuses another type and passes an older core's 404 through", async () => {
    expect(matchProxyRoute('/api/v1/content/01JC_a-1/image')?.kind).toBe('image');
    expect(matchProxyRoute('/api/v1/content/../image')).toBeNull();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    h.setUpstream(() => new Response(png, { headers: { 'content-type': 'image/png' } }));
    const got = await new Promise<{ headers: Record<string, unknown>; data: Buffer }>(
      (resolve, reject) => {
        httpRequest(
          {
            host: '127.0.0.1',
            port: h.port,
            path: '/api/v1/content/C1/image',
            headers: { cookie },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              resolve({ headers: res.headers, data: Buffer.concat(chunks) });
            });
          },
        )
          .on('error', reject)
          .end();
      },
    );
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['cache-control']).toBe('no-store');
    expect(got.data.equals(png)).toBe(true);
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>).accept).toContain(
      'image/png',
    );
    h.setUpstream(
      () => new Response('<script>alert(1)</script>', { headers: { 'content-type': 'text/html' } }),
    );
    const html = await req(h.port, 'GET', '/api/v1/content/C1/image', { headers: { cookie } });
    expect(html.status).toBe(502);
    expect(html.json().error.code).toBe('upstream_type');
    h.setUpstream(
      () =>
        new Response(
          JSON.stringify({ error: { code: 'not_found', message: 'no such endpoint' } }),
          {
            status: 404,
            headers: { 'content-type': 'application/json' },
          },
        ),
    );
    expect(
      (await req(h.port, 'GET', '/api/v1/content/C1/image', { headers: { cookie } })).status,
    ).toBe(404);
  });

  it("streams the mind export as a download and passes an older core's 404 through", async () => {
    expect(matchProxyRoute('/api/v1/mind/export')).toEqual({
      template: '/api/v1/mind/export',
      kind: 'download',
    });
    expect(matchProxyRoute('/api/v1/mind/export/x')).toBeNull();
    const doc = gzipSync(Buffer.from(JSON.stringify({ exportVersion: 1, from: '2026-12-14' })));
    h.setUpstream(
      () =>
        new Response(doc, {
          headers: {
            'content-type': 'application/gzip',
            'content-length': String(doc.byteLength),
            'content-disposition': 'attachment; filename="yuki-mind-2026-12-14_2026-12-20.json.gz"',
          },
        }),
    );
    const body = await new Promise<{ headers: Record<string, unknown>; data: Buffer }>(
      (resolve, reject) => {
        httpRequest(
          {
            host: '127.0.0.1',
            port: h.port,
            path: '/api/v1/mind/export?from=2026-12-14&to=2026-12-20',
            headers: { cookie },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              resolve({ headers: res.headers, data: Buffer.concat(chunks) });
            });
          },
        )
          .on('error', reject)
          .end();
      },
    );
    expect(body.headers['content-type']).toBe('application/gzip');
    expect(body.headers['content-length']).toBe(String(doc.byteLength));
    expect(body.headers['content-disposition']).toContain(
      'yuki-mind-2026-12-14_2026-12-20.json.gz',
    );
    expect(JSON.parse(gunzipSync(body.data).toString('utf8'))).toMatchObject({ exportVersion: 1 });
    expect(h.fetchCalls[0]!.url).toContain('/api/v1/mind/export?from=2026-12-14&to=2026-12-20');
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>).accept).toBe(
      'application/gzip',
    );

    h.setUpstream(
      () =>
        new Response(JSON.stringify({ error: { code: 'not_found', message: 'no such route' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const old = await req(h.port, 'GET', '/api/v1/mind/export?from=2026-12-14', {
      headers: { cookie },
    });
    expect(old.status).toBe(404);
    expect(old.json().error.code).toBe('not_found');
  });

  it('streams one run as a download with its options', async () => {
    expect(matchProxyRoute('/api/v1/runs/01JABCDEF/export')).toEqual({
      template: '/api/v1/runs/{id}/export',
      kind: 'download',
    });
    const doc = gzipSync(Buffer.from(JSON.stringify({ exportVersion: 1, runId: '01JABCDEF' })));
    h.setUpstream(
      () =>
        new Response(doc, {
          headers: {
            'content-type': 'application/gzip',
            'content-length': String(doc.byteLength),
            'content-disposition': 'attachment; filename="yuki-run-01JABCDEF.json.gz"',
          },
        }),
    );
    const body = await new Promise<{ headers: Record<string, unknown>; data: Buffer }>(
      (resolve, reject) => {
        httpRequest(
          {
            host: '127.0.0.1',
            port: h.port,
            path: '/api/v1/runs/01JABCDEF/export?trace=true&conversation=true',
            headers: { cookie },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              resolve({ headers: res.headers, data: Buffer.concat(chunks) });
            });
          },
        )
          .on('error', reject)
          .end();
      },
    );
    expect(body.headers['content-disposition']).toContain('yuki-run-01JABCDEF.json.gz');
    expect(JSON.parse(gunzipSync(body.data).toString('utf8'))).toMatchObject({
      runId: '01JABCDEF',
    });
    expect(h.fetchCalls[0]!.url).toContain(
      '/api/v1/runs/01JABCDEF/export?trace=true&conversation=true',
    );
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>).accept).toBe(
      'application/gzip',
    );
  });

  it('forwards the SSE log stream with Last-Event-ID', async () => {
    const encoder = new TextEncoder();
    h.setUpstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(': connected\n\n'));
              controller.enqueue(
                encoder.encode('id: 43\nevent: log\ndata: {"id":43,"msg":"hi"}\n\n'),
              );
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const r = await req(h.port, 'GET', '/api/v1/logs/stream?level=warn', {
      headers: { cookie, 'last-event-id': '42' },
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/event-stream');
    expect(r.body).toContain('id: 43');
    const sent = h.fetchCalls[0]!.init?.headers as Record<string, string>;
    expect(sent['last-event-id']).toBe('42');
    expect(sent.accept).toBe('text/event-stream');
  });

  it('drops a malformed Last-Event-ID', async () => {
    h.setUpstream(() => new Response('', { headers: { 'content-type': 'text/event-stream' } }));
    await req(h.port, 'GET', '/api/v1/logs/stream', {
      headers: { cookie, 'last-event-id': '1\r\nx: y' },
    }).catch(() => undefined);
    await req(h.port, 'GET', '/api/v1/logs/stream', {
      headers: { cookie, 'last-event-id': 'abc' },
    });
    const sent = h.fetchCalls.at(-1)!.init?.headers as Record<string, string>;
    expect(sent['last-event-id']).toBeUndefined();
  });

  it('allowlists the monitor routes of contract 2.35.0 with their kinds and safe parameters', () => {
    const json = [
      '/api/v1/mind/state',
      '/api/v1/mind/steps',
      '/api/v1/mind/stimuli',
      '/api/v1/mind/capabilities',
      '/api/v1/mind/nodes',
      '/api/v1/fronts',
      '/api/v1/conversations',
      '/api/v1/attention',
      '/api/v1/health/activity',
    ];
    for (const p of json) expect(matchProxyRoute(p)).toEqual({ template: p, kind: 'json' });
    expect(matchProxyRoute('/api/v1/live/stream')?.kind).toBe('sse');
    expect(matchProxyRoute('/api/v1/export/analysis')?.kind).toBe('download');
    expect(matchProxyRoute('/api/v1/people/discord:123456789012345678/now')?.template).toBe(
      '/api/v1/people/{id}/now',
    );
    expect(matchProxyRoute('/api/v1/people/web.owner/now')?.template).toBe(
      '/api/v1/people/{id}/now',
    );
    expect(matchProxyRoute('/api/v1/people/../now')).toBeNull();
    expect(matchProxyRoute('/api/v1/people/a%2Fb/now')).toBeNull();
    expect(matchProxyRoute('/api/v1/mind/state/x')).toBeNull();
    expect(matchProxyRoute('/api/v1/attention/1')).toBeNull();
  });

  it('streams the live timeline with its four-part Last-Event-ID and drops any other id', async () => {
    const encoder = new TextEncoder();
    h.setUpstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode('id: 1-2-3-5\nevent: live\ndata: {"source":"message"}\n\n'),
              );
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const r = await req(h.port, 'GET', '/api/v1/live/stream?audience=public', {
      headers: { cookie, 'last-event-id': '1-2-3-4' },
    });
    expect(r.status).toBe(200);
    expect(r.headers['x-accel-buffering']).toBe('no');
    expect(r.body).toContain('id: 1-2-3-5');
    expect(h.fetchCalls[0]!.url).toContain('/api/v1/live/stream?audience=public');
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>)['last-event-id']).toBe(
      '1-2-3-4',
    );
    for (const bad of ['7', '1-2-3', '1-2-3-4-5', 'a-b-c-d']) {
      await req(h.port, 'GET', '/api/v1/live/stream', {
        headers: { cookie, 'last-event-id': bad },
      });
      const sent = h.fetchCalls.at(-1)!.init?.headers as Record<string, string>;
      expect(sent['last-event-id']).toBeUndefined();
    }
  });

  it('streams the analysis bundle as a download with its query', async () => {
    const doc = gzipSync(Buffer.from(JSON.stringify({ bundleVersion: 1, anonymized: true })));
    h.setUpstream(
      () =>
        new Response(doc, {
          headers: {
            'content-type': 'application/gzip',
            'content-disposition': 'attachment; filename="yuki-analysis-2026-12-20.json.gz"',
          },
        }),
    );
    const r = await req(
      h.port,
      'GET',
      '/api/v1/export/analysis?from=2026-12-20&to=2026-12-21&anonymize=true',
      { headers: { cookie } },
    );
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('yuki-analysis-2026-12-20.json.gz');
    expect(h.fetchCalls[0]!.url).toContain(
      '/api/v1/export/analysis?from=2026-12-20&to=2026-12-21&anonymize=true',
    );
    expect((h.fetchCalls[0]!.init?.headers as Record<string, string>).accept).toBe(
      'application/gzip',
    );
  });
});
