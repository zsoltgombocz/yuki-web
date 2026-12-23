import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  API_TOKEN,
  createAccountAndLogin,
  req,
  sameOrigin,
  startHarness,
  type Harness,
} from './helpers.js';

let h: Harness;
let cookie: string;
let csrf: string;
beforeEach(async () => {
  h = await startHarness();
  ({ cookie, csrf } = await createAccountAndLogin(h));
});
afterEach(async () => {
  await h.close();
});

describe('the talk page message (the one write through the proxy)', () => {
  it('passes the JSON body on with the token, after the session, CSRF and origin checks', async () => {
    h.setUpstream(() => Response.json({ eventId: '01MAH76R3V8KPCQJDNZCJNNMMM' }, { status: 202 }));
    const res = await req(h.port, 'POST', '/api/v1/talk/messages', {
      headers: { cookie, 'x-csrf-token': csrf, ...sameOrigin(h.port) },
      body: { text: 'hi from the page' },
    });
    expect(res.status).toBe(202);
    expect(res.json()).toEqual({ eventId: '01MAH76R3V8KPCQJDNZCJNNMMM' });
    const call = h.fetchCalls.at(-1);
    expect(call?.url).toBe('http://core.test:8787/api/v1/talk/messages');
    expect(call?.init?.method).toBe('POST');
    const headers = call?.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${API_TOKEN}`);
    expect(headers['content-type']).toBe('application/json');
    expect(headers.cookie).toBeUndefined();
    expect(new TextDecoder().decode(call?.init?.body as Uint8Array)).toBe(
      JSON.stringify({ text: 'hi from the page' }),
    );
  });

  it('refuses without a session, without CSRF, cross-origin, with another type, and GET on it', async () => {
    const calls = h.fetchCalls.length;
    const body = { text: 'hi' };
    expect(
      (await req(h.port, 'POST', '/api/v1/talk/messages', { headers: sameOrigin(h.port), body }))
        .status,
    ).toBe(401);
    expect(
      (
        await req(h.port, 'POST', '/api/v1/talk/messages', {
          headers: { cookie, ...sameOrigin(h.port) },
          body,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(h.port, 'POST', '/api/v1/talk/messages', {
          headers: { cookie, 'x-csrf-token': csrf, origin: 'https://evil.example' },
          body,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(h.port, 'POST', '/api/v1/talk/messages', {
          headers: {
            cookie,
            'x-csrf-token': csrf,
            ...sameOrigin(h.port),
            'content-type': 'text/plain',
          },
          body,
        })
      ).status,
    ).toBe(415);
    expect(
      (await req(h.port, 'GET', '/api/v1/talk/messages', { headers: { cookie } })).status,
    ).toBe(405);
    expect(
      (
        await req(h.port, 'POST', '/api/v1/talk/history', {
          headers: { cookie, 'x-csrf-token': csrf, ...sameOrigin(h.port) },
          body,
        })
      ).status,
    ).toBe(405);
    expect(h.fetchCalls.length).toBe(calls);
  });
});

describe('the avatar model', () => {
  it('is served to the owner when the server has one, else 404; never without a session', async () => {
    expect((await req(h.port, 'GET', '/talk/avatar.vrm', { headers: { cookie } })).status).toBe(
      404,
    );
    mkdirSync(join(h.dataDir, 'talk'), { recursive: true });
    writeFileSync(join(h.dataDir, 'talk', 'avatar.vrm'), 'glTF-binary-bytes');
    const res = await req(h.port, 'GET', '/talk/avatar.vrm', { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('model/gltf-binary');
    expect(res.body).toBe('glTF-binary-bytes');
    expect((await req(h.port, 'GET', '/talk/avatar.vrm')).status).toBe(401);
    expect(
      (
        await req(h.port, 'POST', '/talk/avatar.vrm', {
          headers: { cookie, ...sameOrigin(h.port) },
        })
      ).status,
    ).toBe(405);
  });
});
