import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { request as httpRequest, createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccountStore } from '../src/account-store.js';
import { createAdminFiles, createFsLiveReader } from '../src/admin-files.js';
import { createAdminRoutes } from '../src/admin-routes.js';
import { createApp } from '../src/app.js';
import { createAuditStore } from '../src/audit-store.js';
import { createAuthService } from '../src/auth-service.js';
import { createManualClock, type ManualClock } from '../src/clock.js';
import { createContractMonitor, type StatusReader } from '../src/contract-check.js';
import { sha256Hex } from '../src/crypto-util.js';
import { openDatabase } from '../src/db.js';
import { createLogger } from '../src/logger.js';
import { createApiProxy } from '../src/proxy.js';
import { createRateLimiter } from '../src/rate-limiter.js';
import { createRequestStore } from '../src/request-store.js';
import { createSessionStore } from '../src/session-store.js';
import { createVoicelabRatingsStore } from '../src/voicelab-ratings.js';
import { createSetupTokenFile } from '../src/setup-token.js';
import { createStaticFiles } from '../src/static-files.js';
import { ok } from '../src/result.js';

export const API_TOKEN = 'test-owner-token-0123456789abcdefghijklmnop';
export const START = Date.parse('2026-12-15T10:00:00.000Z');

/** Writes a setup-token file like `yukictl web setup` does. */
export function writeSetupToken(
  dir: string,
  token: string,
  opts: { expiresAt: number; purpose?: 'setup' | 'reset' },
): void {
  writeFileSync(
    join(dir, 'setup-token'),
    JSON.stringify({
      sha256: sha256Hex(token),
      expiresAt: new Date(opts.expiresAt).toISOString(),
      purpose: opts.purpose ?? 'setup',
    }),
    { mode: 0o600 },
  );
}

export interface Harness {
  clock: ManualClock;
  dataDir: string;
  /** The live persona dir (`<dataDir>/persona`), created empty. */
  personaDir: string;
  /** Root's admin dir (`<dataDir>/admin`), created empty. */
  adminDir: string;
  publicDir: string;
  logs: string[];
  fetchCalls: { url: string; init: RequestInit | undefined }[];
  setUpstream(
    fn: (url: string, init: RequestInit | undefined) => Response | Promise<Response>,
  ): void;
  setStatus(read: StatusReader): void;
  deps: ReturnType<typeof build>;
  server: Server;
  port: number;
  close(): Promise<void>;
}

function build(
  clock: ManualClock,
  dataDir: string,
  publicDir: string,
  logs: string[],
  fetchFn: typeof fetch,
  read: StatusReader,
  persona: { personaDir: string; adminDir: string } | null,
) {
  const logger = createLogger({ clock, write: (l) => logs.push(l), level: 'debug' });
  const db = openDatabase(':memory:');
  const accounts = createAccountStore({ db });
  const sessions = createSessionStore({ db, clock });
  const audit = createAuditStore({ db });
  const auth = createAuthService({
    clock,
    logger,
    accounts,
    sessions,
    audit,
    setupToken: createSetupTokenFile({ path: join(dataDir, 'setup-token') }),
    loginLimiter: createRateLimiter({ clock, limit: 5, windowMs: 60_000 }),
    setupLimiter: createRateLimiter({ clock, limit: 10, windowMs: 60_000 }),
    stepUpLimiter: createRateLimiter({ clock, limit: 5, windowMs: 60_000 }),
  });
  const requests = createRequestStore({
    clock,
    file: join(dataDir, 'requests.db'),
    kickFile: join(dataDir, 'requests.kick'),
  });
  const admin = createAdminRoutes({
    clock,
    logger,
    auth,
    audit,
    requests,
    ratings: createVoicelabRatingsStore({ db }),
    files:
      persona === null
        ? null
        : createAdminFiles({
            adminDir: persona.adminDir,
            readLive: createFsLiveReader(persona.personaDir),
          }),
  });
  const contract = createContractMonitor({ clock, logger, supports: '^2.10.0', read });
  const proxy = createApiProxy({
    apiUrl: 'http://core.test:8787',
    apiToken: API_TOKEN,
    fetchFn,
    logger,
    clock,
  });
  const app = createApp({
    clock,
    logger,
    version: '0.1.0',
    auth,
    sessions,
    audit,
    contract,
    proxy,
    admin,
    staticFiles: createStaticFiles({ root: publicDir, logger }),
    talkAvatarPath: join(dataDir, 'talk', 'avatar.vrm'),
  });
  return { db, accounts, sessions, audit, auth, contract, proxy, requests, app, logger };
}

/**
 * Starts the app on a random loopback port with a manual clock and fake upstreams.
 * @param opts.persona false leaves YUKI_PERSONA_DIR/YUKI_ADMIN_DIR unset
 */
export async function startHarness(opts: { persona?: boolean } = {}): Promise<Harness> {
  const clock = createManualClock(START);
  const dataDir = mkdtempSync(join(tmpdir(), 'yuki-web-test-'));
  const personaDir = join(dataDir, 'persona');
  const adminDir = join(dataDir, 'admin');
  mkdirSync(personaDir);
  mkdirSync(adminDir);
  const publicDir = join(dataDir, 'public');
  mkdirSync(join(publicDir, 'assets'), { recursive: true });
  writeFileSync(
    join(publicDir, 'index.html'),
    '<!doctype html><html><head><script type="module" src="/assets/app.js"></script></head><body><div id="root"></div></body></html>',
  );
  writeFileSync(join(publicDir, 'assets', 'app.js'), 'export {};');
  const logs: string[] = [];
  const fetchCalls: Harness['fetchCalls'] = [];
  let upstream: (url: string, init: RequestInit | undefined) => Response | Promise<Response> = () =>
    Response.json({ items: [], nextCursor: null });
  let status: StatusReader = () => Promise.resolve(ok('2.10.0'));
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchCalls.push({ url, init });
    return upstream(url, init);
  }) as typeof fetch;
  const deps = build(
    clock,
    dataDir,
    publicDir,
    logs,
    fetchFn,
    () => status(),
    opts.persona === false ? null : { personaDir, adminDir },
  );
  await deps.contract.check();
  const server = createServer(deps.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    clock,
    dataDir,
    personaDir,
    adminDir,
    publicDir,
    logs,
    fetchCalls,
    setUpstream: (fn) => {
      upstream = fn;
    },
    setStatus: (r) => {
      status = r;
    },
    deps,
    server,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          deps.db.close();
          deps.requests.close();
          resolve();
        });
      }),
  };
}

/** The error body shape of this server and of yuki-core. */
export interface ErrorBody {
  error: { code: string; message: string };
}

export interface TestResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  /** Parses the body as JSON, typed by the caller. */
  json<T = ErrorBody>(): T;
}

/** A raw HTTP request with full control over the headers (fetch would add its own). */
export function req(
  port: number,
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const r = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          host: `127.0.0.1:${port}`,
          ...(payload !== undefined
            ? {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(payload)),
              }
            : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            json: <T>() => JSON.parse(body) as T,
          });
        });
        res.on('error', reject);
      },
    );
    r.on('error', reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

/** Headers of a same-origin browser request. */
export function sameOrigin(port: number): Record<string, string> {
  return { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' };
}

/** Creates the owner account directly (bypassing setup) and logs in. */
export async function createAccountAndLogin(
  h: Harness,
  password = 'correct horse battery',
): Promise<{ cookie: string; csrf: string }> {
  const { hashPassword } = await import('../src/passwords.js');
  h.deps.accounts.replace({
    passwordHash: await hashPassword(password),
    totpSecret: 'JBSWY3DPEHPK3PXP',
    recoveryCodeHashes: [],
    now: h.clock.now(),
  });
  const res = await req(h.port, 'POST', '/auth/login', {
    headers: sameOrigin(h.port),
    body: { password },
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.body}`);
  const setCookie = res.headers['set-cookie']?.[0] ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  return { cookie, csrf: res.json<{ csrfToken: string }>().csrfToken };
}
