import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { Clock } from './clock.js';
import { header, sendError } from './http-util.js';
import type { Logger } from './logger.js';

/** One allowlisted route of yuki-core's API (`contracts/openapi.json`). */
export interface ProxyRoute {
  /** The OpenAPI path template, e.g. `/api/v1/runs/{id}`. */
  template: string;
  /**
   * What the route returns; `post` is the one route that writes (a talk page message, a JSON
   * body passed on as it is, after the session, CSRF and same-origin checks).
   */
  kind: 'json' | 'sse' | 'download' | 'post';
  /**
   * The pattern of its path parameter when it differs from the default (people ids are
   * `discord:…` and may hold a dot).
   */
  param?: string;
}

/**
 * A person id: like the core's own pattern (letters, digits, `_`, `:`, `.`, `-`), but never only
 * dots, so it cannot step out of the path.
 */
const PERSON_PARAM = '(?!\\.+$)[A-Za-z0-9_:.-]{1,100}';

/** The GET routes of `openapi.json` and the talk page's POST. Everything else under /api is 404. */
export const PROXY_ROUTES: readonly ProxyRoute[] = [
  { template: '/api/v1/turns', kind: 'json' },
  { template: '/api/v1/runs/{id}', kind: 'json' },
  { template: '/api/v1/runs/{id}/trace', kind: 'json' },
  { template: '/api/v1/runs/{id}/export', kind: 'download' },
  { template: '/api/v1/messages/{id}/run', kind: 'json' },
  { template: '/api/v1/logs', kind: 'json' },
  { template: '/api/v1/logs/stream', kind: 'sse' },
  { template: '/api/v1/activity-log', kind: 'json' },
  { template: '/api/v1/costs', kind: 'json' },
  { template: '/api/v1/reminders', kind: 'json' },
  { template: '/api/v1/jobs', kind: 'json' },
  { template: '/api/v1/export', kind: 'download' },
  { template: '/api/v1/persona', kind: 'json' },
  { template: '/api/v1/status', kind: 'json' },
  { template: '/api/v1/backup', kind: 'json' },
  { template: '/api/v1/promises', kind: 'json' },
  { template: '/api/v1/mind/graph', kind: 'json' },
  { template: '/api/v1/mind/events', kind: 'json' },
  { template: '/api/v1/mind/stream', kind: 'sse' },
  { template: '/api/v1/mind/nodes/{id}', kind: 'json' },
  { template: '/api/v1/mind/thoughts', kind: 'json' },
  { template: '/api/v1/mind/export', kind: 'download' },
  { template: '/api/v1/mind/timeline', kind: 'json' },
  { template: '/api/v1/mind/ideas', kind: 'json' },
  { template: '/api/v1/productions', kind: 'json' },
  { template: '/api/v1/productions/{id}', kind: 'json' },
  { template: '/api/v1/memories', kind: 'json' },
  { template: '/api/v1/memories/{id}', kind: 'json' },
  { template: '/api/v1/people', kind: 'json' },
  { template: '/api/v1/people/{id}', kind: 'json', param: PERSON_PARAM },
  { template: '/api/v1/search', kind: 'json' },
  { template: '/api/v1/turns/stats', kind: 'json' },
  { template: '/api/v1/activity-log/stats', kind: 'json' },
  { template: '/api/v1/config', kind: 'json' },
  { template: '/api/v1/merges', kind: 'json' },
  { template: '/api/v1/analysis', kind: 'json' },
  { template: '/api/v1/talk/messages', kind: 'post' },
  { template: '/api/v1/talk/stream', kind: 'sse' },
  { template: '/api/v1/talk/history', kind: 'json' },
  { template: '/api/v1/talk/stage-profile', kind: 'json' },
];

/** Largest body the proxy passes on (a talk message is at most 8000 characters). */
const MAX_POST_BYTES = 64 * 1024;

/** Reads a request body of at most {@link MAX_POST_BYTES}; null when it is larger. */
function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_POST_BYTES) over = true;
      else chunks.push(c);
    });
    req.on('end', () => {
      resolve(over ? null : Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

/** A path parameter: ids are ULID-like or numeric Discord ids; nothing that could change the path. */
const PARAM = '[A-Za-z0-9_:-]{1,128}';

const COMPILED = PROXY_ROUTES.map((r) => ({
  route: r,
  re: new RegExp(`^${r.template.replace(/\{[a-z_]+\}/gi, r.param ?? PARAM)}$`),
}));

/** Finds the allowlisted route for a request path, or null. */
export function matchProxyRoute(pathname: string): ProxyRoute | null {
  return COMPILED.find((c) => c.re.test(pathname))?.route ?? null;
}

const ACCEPT: Record<ProxyRoute['kind'], string> = {
  json: 'application/json',
  post: 'application/json',
  sse: 'text/event-stream',
  download: 'application/gzip',
};

/** Response headers copied from the API. Everything else (cookies included) is dropped. */
const PASS_RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'content-length',
  'retry-after',
  'x-yuki-contract',
];

/** The allowlist proxy to yuki-core's read-only API. The bearer token is added here and only here. */
export interface ApiProxy {
  /**
   * Proxies one request. The caller has already checked the session.
   * @param url the parsed request URL (path and query)
   */
  handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void>;
}

/** Dependencies of {@link createApiProxy}. */
export interface ApiProxyDeps {
  apiUrl: string;
  apiToken: string;
  fetchFn: typeof fetch;
  logger: Logger;
  clock: Clock;
  /** Timeout for JSON requests (streams and downloads have none). */
  timeoutMs?: number;
}

/** Creates the {@link ApiProxy}. */
export function createApiProxy(deps: ApiProxyDeps): ApiProxy {
  const { logger } = deps;
  return {
    async handle(req, res, url) {
      const route = matchProxyRoute(url.pathname);
      if (route === null) {
        sendError(res, 404, 'not_found', 'unknown API route');
        return;
      }
      if (route.kind === 'post' ? req.method !== 'POST' : req.method !== 'GET') {
        req.resume();
        if (route.kind === 'post')
          sendError(res, 405, 'method_not_allowed', 'this route takes POST', { Allow: 'POST' });
        else sendError(res, 405, 'method_not_allowed', 'the API is read-only', { Allow: 'GET' });
        return;
      }
      let body: Buffer | undefined;
      if (route.kind === 'post') {
        const type = header(req, 'content-type') ?? '';
        if (!/^application\/json\b/i.test(type)) {
          req.resume();
          sendError(res, 415, 'unsupported_media_type', 'the body must be application/json');
          return;
        }
        const read = await readBody(req);
        if (read === null) {
          sendError(res, 413, 'too_large', 'the body is too large');
          return;
        }
        body = read;
      }

      // Only these headers go upstream: never the browser's cookies, auth or anything else.
      const headers: Record<string, string> = {
        authorization: `Bearer ${deps.apiToken}`,
        accept: ACCEPT[route.kind],
        'accept-encoding': 'identity',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      };
      if (route.kind === 'sse') {
        const last = header(req, 'last-event-id');
        if (last !== undefined && /^\d{1,16}$/.test(last)) headers['last-event-id'] = last;
      }

      const controller = new AbortController();
      const onClose = (): void => {
        controller.abort();
      };
      res.on('close', onClose);
      const cancelTimeout =
        route.kind === 'json' || route.kind === 'post'
          ? deps.clock.setTimer(() => {
              controller.abort();
            }, deps.timeoutMs ?? 30_000)
          : () => undefined;

      let upstream: Response;
      try {
        upstream = await deps.fetchFn(`${deps.apiUrl}${url.pathname}${url.search}`, {
          method: body !== undefined ? 'POST' : 'GET',
          headers,
          ...(body !== undefined ? { body: new Uint8Array(body) } : {}),
          signal: controller.signal,
          redirect: 'manual',
        });
      } catch (e) {
        cancelTimeout();
        res.off('close', onClose);
        if (res.destroyed) return;
        logger.warn('yuki-core API unreachable', {
          path: url.pathname,
          error: e instanceof Error ? e.message : 'error',
        });
        sendError(res, 502, 'upstream_unreachable', 'yuki-core is not reachable');
        return;
      }

      if (upstream.status === 401 || upstream.status === 403) {
        cancelTimeout();
        res.off('close', onClose);
        await upstream.body?.cancel();
        logger.error('yuki-core refused the API token (check YUKI_API_TOKEN)', {
          status: upstream.status,
        });
        sendError(res, 502, 'upstream_auth', 'yuki-web could not authenticate to yuki-core');
        return;
      }
      if (upstream.status >= 300 && upstream.status < 400) {
        cancelTimeout();
        res.off('close', onClose);
        await upstream.body?.cancel();
        sendError(res, 502, 'upstream_redirect', 'unexpected redirect from yuki-core');
        return;
      }

      const out: Record<string, string> = { 'Cache-Control': 'no-store' };
      for (const name of PASS_RESPONSE_HEADERS) {
        const v = upstream.headers.get(name);
        if (v !== null) out[name] = v;
      }
      if (upstream.headers.get('content-encoding') !== null) delete out['content-length'];
      if (route.kind === 'sse') out['X-Accel-Buffering'] = 'no';
      if (route.kind === 'download' && upstream.ok && out['content-disposition'] === undefined) {
        out['content-disposition'] = 'attachment; filename="yuki-export.json.gz"';
      }
      res.writeHead(upstream.status, out);
      if (route.kind === 'sse') res.flushHeaders();

      try {
        if (upstream.body === null) {
          res.end();
        } else {
          await pipeline(Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>), res);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          logger.warn('API proxy stream ended with an error', {
            path: url.pathname,
            error: e instanceof Error ? e.message : 'error',
          });
        }
        res.destroy();
      } finally {
        cancelTimeout();
        res.off('close', onClose);
      }
    },
  };
}
