import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/clock.js';
import { createContractMonitor, satisfiesRange } from '../src/contract-check.js';
import { createLogger } from '../src/logger.js';
import { err, ok } from '../src/result.js';
import { req, startHarness, type Harness } from './helpers.js';

describe('satisfiesRange', () => {
  it.each([
    ['2.3.0', '^2.3.0', true],
    ['2.3.5', '^2.3.0', true],
    ['2.9.0', '^2.3.0', true],
    ['2.2.9', '^2.3.0', false],
    ['3.0.0', '^2.3.0', false],
    ['1.9.0', '^2.3.0', false],
    ['0.3.4', '^0.3.1', true],
    ['0.4.0', '^0.3.1', false],
    ['2.3.0', '2.3.0', true],
    ['garbage', '^2.3.0', false],
    ['2.3.0', '>=2', false],
  ])('%s in %s → %s', (v, r, expected) => {
    expect(satisfiesRange(v, r)).toBe(expected);
  });

  it('package.json declares yukiContract ^2.34.0 (the Content page needs contract 2.34.0)', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { yukiContract: string };
    expect(pkg.yukiContract).toBe('^2.34.0');
  });
});

describe('contract monitor', () => {
  it('checks at start and every 60 s, and logs an incompatible core clearly', async () => {
    const clock = createManualClock(0);
    const lines: string[] = [];
    let version = '2.3.0';
    let calls = 0;
    const m = createContractMonitor({
      clock,
      logger: createLogger({ clock, write: (l) => lines.push(l) }),
      supports: '^2.3.0',
      read: () => {
        calls++;
        return Promise.resolve(ok(version));
      },
    });
    m.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(1);
    expect(m.state()).toMatchObject({ coreContract: '2.3.0', compatible: true, blocked: false });

    version = '3.0.0';
    clock.advance(59_000);
    expect(calls).toBe(1);
    clock.advance(1_000);
    await new Promise<void>((r) => {
      queueMicrotask(r);
    });
    await Promise.resolve();
    expect(calls).toBe(2);
    expect(m.state()).toMatchObject({ coreContract: '3.0.0', compatible: false, blocked: true });
    expect(lines.join('')).toContain(
      'yuki-core contract 3.0.0, this yuki-web supports ^2.3.0: update yuki-web',
    );
    m.stop();
  });

  it('rechecks every 5 s while the core is incompatible, so a restarted core is seen quickly', async () => {
    const clock = createManualClock(0);
    let version = '2.3.0';
    let calls = 0;
    const m = createContractMonitor({
      clock,
      logger: createLogger({ clock, write: () => undefined }),
      supports: '^2.4.0',
      read: () => {
        calls++;
        return Promise.resolve(ok(version));
      },
    });
    const settle = async (): Promise<void> => {
      await new Promise<void>((r) => {
        queueMicrotask(r);
      });
      await Promise.resolve();
    };
    m.start();
    await settle();
    expect(m.state()).toMatchObject({ compatible: false, blocked: true });
    version = '2.4.0';
    clock.advance(5_000);
    await settle();
    expect(calls).toBe(2);
    expect(m.state()).toMatchObject({ coreContract: '2.4.0', compatible: true, blocked: false });
    // Compatible again: back to once a minute.
    clock.advance(5_000);
    await settle();
    expect(calls).toBe(2);
    m.stop();
  });

  it('an unreachable core is not compatible but does not block', async () => {
    const clock = createManualClock(0);
    const m = createContractMonitor({
      clock,
      logger: createLogger({ clock, write: () => undefined }),
      supports: '^2.3.0',
      read: () => Promise.resolve(err('connect ECONNREFUSED')),
    });
    await m.check();
    expect(m.state()).toMatchObject({
      coreContract: null,
      compatible: false,
      blocked: false,
      lastError: 'connect ECONNREFUSED',
    });
  });
});

describe('contract check in the server', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await startHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it('compatible: /healthz says so and the app is served', async () => {
    const health = await req(h.port, 'GET', '/healthz');
    expect(health.json()).toEqual({
      ok: true,
      version: '0.1.0',
      coreContract: '2.10.0',
      supports: '^2.10.0',
      compatible: true,
    });
    expect((await req(h.port, 'GET', '/')).status).toBe(200);
  });

  it('incompatible: only the error page, and /healthz with compatible false', async () => {
    h.setStatus(() => Promise.resolve(ok('3.1.0')));
    await h.deps.contract.check();
    const health = await req(h.port, 'GET', '/healthz');
    expect(health.status).toBe(200);
    expect(health.json()).toEqual({
      ok: false,
      version: '0.1.0',
      coreContract: '3.1.0',
      supports: '^2.10.0',
      compatible: false,
    });

    const page = await req(h.port, 'GET', '/runs/01ABC');
    expect(page.status).toBe(503);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain(
      'yuki-core contract 3.1.0, this yuki-web supports ^2.10.0: update yuki-web',
    );

    const api = await req(h.port, 'GET', '/api/v1/turns');
    expect(api.status).toBe(503);
    expect(api.json().error.code).toBe('incompatible');
    expect((await req(h.port, 'POST', '/auth/login', { body: { password: 'x' } })).status).toBe(
      503,
    );
    expect(h.logs.join('')).toContain('this yuki-web supports ^2.10.0: update yuki-web');

    // Recovers once the core is compatible again.
    h.setStatus(() => Promise.resolve(ok('2.10.0')));
    await h.deps.contract.check();
    expect((await req(h.port, 'GET', '/')).status).toBe(200);
  });
});
