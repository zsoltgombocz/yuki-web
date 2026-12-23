import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { AdminRoutes } from './admin-routes.js';
import type { AuditStore } from './audit-store.js';
import type {
  AuthService,
  ClientMeta,
  PasswordChangeError,
  SetupError,
  TotpChangeError,
} from './auth-service.js';
import type { Clock } from './clock.js';
import { incompatibleMessage, type ContractMonitor } from './contract-check.js';
import {
  clearedSessionCookie,
  CSRF_HEADER,
  header,
  isSameOrigin,
  parseCookies,
  readJsonBody,
  sendError,
  sendJson,
  SESSION_COOKIE,
  sessionCookie,
} from './http-util.js';
import type { Logger } from './logger.js';
import { MIN_PASSWORD_LENGTH } from './passwords.js';
import { matchProxyRoute, type ApiProxy } from './proxy.js';
import { applySecurityHeaders } from './security-headers.js';
import { SESSION_ABSOLUTE_MS, type SessionStore, type ValidSession } from './session-store.js';
import { SETUP_TOKEN_MESSAGES } from './setup-token.js';
import type { StaticFiles } from './static-files.js';

/** Dependencies of {@link createApp}. */
export interface AppDeps {
  clock: Clock;
  logger: Logger;
  /** This yuki-web's version (package.json). */
  version: string;
  auth: AuthService;
  sessions: SessionStore;
  audit: AuditStore;
  contract: ContractMonitor;
  proxy: ApiProxy;
  /** The admin endpoints (persona editing, admin requests) under `/admin/`. */
  admin: AdminRoutes;
  staticFiles: StaticFiles;
  /**
   * The avatar model the talk page loads (a VRM file on this server), served at
   * `/talk/avatar.vrm` to a logged-in owner; absent or missing: the page draws a placeholder.
   */
  talkAvatarPath?: string;
}

/** Where the talk page loads her avatar model from. */
export const TALK_AVATAR_PATH = '/talk/avatar.vrm';

/** Largest avatar file served (a VRM with textures is usually 10–60 MB). */
const MAX_AVATAR_BYTES = 200 * 1024 * 1024;

/** Sends the avatar file, or 404 when there is none (the page then draws a placeholder). */
async function serveAvatar(
  req: IncomingMessage,
  res: ServerResponse,
  file: string | undefined,
): Promise<void> {
  const st = file === undefined ? null : await stat(file).catch(() => null);
  if (file === undefined || st === null || !st.isFile() || st.size > MAX_AVATAR_BYTES) {
    sendError(res, 404, 'not_found', 'no avatar model on this server');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'model/gltf-binary',
    'Content-Length': st.size,
    'Cache-Control': 'private, no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  await pipeline(createReadStream(file), res);
}

/** The HTTP request handler. */
export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

const loginBody = z.object({ password: z.string().max(1024) });
const setupBeginBody = z.object({ token: z.string().min(1).max(200) });
const setupCompleteBody = z.object({
  token: z.string().min(1).max(200),
  enrolmentId: z.string().min(1).max(100),
  password: z.string().max(1024),
  totpCode: z.string().max(20),
});
const revokeBody = z.object({ id: z.string().max(64) });
const totpChangeBeginBody = z.object({
  password: z.string().max(1024),
  totpCode: z.string().min(1).max(40),
});
const totpChangeCompleteBody = z.object({
  enrolmentId: z.string().min(1).max(100),
  code: z.string().min(1).max(20),
});
const passwordChangeBody = z.object({
  currentPassword: z.string().max(1024),
  newPassword: z.string().max(1024),
  totpCode: z.string().min(1).max(40),
});
const auditQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function setupErrorResponse(res: ServerResponse, e: SetupError): void {
  switch (e.code) {
    case 'rate_limited':
      sendError(res, 429, 'rate_limited', 'Too many attempts. Wait a minute and try again.', {
        'Retry-After': String(e.retryAfterSeconds),
      });
      return;
    case 'token':
      sendError(
        res,
        e.reason === 'expired' ? 410 : 400,
        `setup_${e.reason}`,
        SETUP_TOKEN_MESSAGES[e.reason],
      );
      return;
    case 'unknown_enrolment':
      sendError(
        res,
        400,
        'unknown_enrolment',
        'The enrolment expired or was replaced. Reload the setup page.',
      );
      return;
    case 'weak_password':
      sendError(res, 400, 'weak_password', 'The password must be at least 12 characters long.');
      return;
    case 'bad_totp':
      sendError(
        res,
        400,
        'bad_totp',
        'That code does not match. Check the time on your phone and try the next code.',
      );
      return;
    case 'token_file':
      sendError(
        res,
        500,
        'token_file',
        'The setup token file could not be removed; setup was refused. Check the data directory permissions.',
      );
      return;
  }
}

function passwordChangeErrorResponse(res: ServerResponse, e: PasswordChangeError): void {
  switch (e.code) {
    case 'rate_limited':
      sendError(res, 429, 'rate_limited', 'Too many attempts. Wait a minute and try again.', {
        'Retry-After': String(e.retryAfterSeconds),
      });
      return;
    case 'no_account':
      sendError(res, 409, 'no_account', 'No owner account.');
      return;
    case 'weak_password':
      sendError(
        res,
        400,
        'weak_password',
        `The new password must be at least ${String(MIN_PASSWORD_LENGTH)} characters long.`,
      );
      return;
    case 'same_password':
      sendError(res, 400, 'same_password', 'The new password is the same as the current one.');
      return;
    case 'wrong_password':
      sendError(res, 403, 'wrong_password', 'The current password is wrong.');
      return;
    case 'bad_code':
      sendError(
        res,
        403,
        'step_up_failed',
        'That code is wrong or was already used. Wait for the next code from your authenticator app.',
      );
      return;
  }
}

function totpChangeErrorResponse(res: ServerResponse, e: TotpChangeError): void {
  switch (e.code) {
    case 'rate_limited':
      sendError(res, 429, 'rate_limited', 'Too many attempts. Wait a minute and try again.', {
        'Retry-After': String(e.retryAfterSeconds),
      });
      return;
    case 'no_account':
      sendError(res, 409, 'no_account', 'No owner account.');
      return;
    case 'wrong_password':
      sendError(res, 403, 'wrong_password', 'Wrong password.');
      return;
    case 'bad_code':
      sendError(
        res,
        403,
        'step_up_failed',
        'That code is wrong or was already used. Wait for the next code from your authenticator app.',
      );
      return;
    case 'unknown_enrolment':
      sendError(
        res,
        400,
        'unknown_enrolment',
        'The change expired (10 minutes) or was started elsewhere. Start again.',
      );
      return;
    case 'bad_totp':
      sendError(
        res,
        400,
        'bad_totp',
        'That code does not match the new authenticator. Check the time on your phone and try the next code.',
      );
      return;
  }
}

function errorPage(title: string, message: string): string {
  const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head><body><main><h1>${esc(title)}</h1><p>${esc(message)}</p></main></body></html>`;
}

/** Creates the request handler: health, auth endpoints, the API proxy and the static frontend. */
export function createApp(deps: AppDeps): RequestHandler {
  const { clock, logger, auth, sessions, audit, contract, proxy, admin, staticFiles } = deps;

  const meta = (req: IncomingMessage): ClientMeta => ({
    client: req.socket.remoteAddress ?? 'unknown',
    userAgent: header(req, 'user-agent') ?? '',
  });

  const currentSession = (
    req: IncomingMessage,
  ): { token: string; session: ValidSession } | null => {
    const token = parseCookies(header(req, 'cookie')).get(SESSION_COOKIE);
    if (token === undefined) return null;
    const session = sessions.validate(token);
    return session === null ? null : { token, session };
  };

  /** Writes need a same-origin request; session writes also need the CSRF header. */
  const checkWrite = (
    req: IncomingMessage,
    res: ServerResponse,
    session: ValidSession | null,
  ): boolean => {
    if (!isSameOrigin(req)) {
      sendError(res, 403, 'forbidden', 'cross-origin request refused');
      return false;
    }
    if (session !== null && !sessions.checkCsrf(session, header(req, CSRF_HEADER))) {
      sendError(res, 403, 'forbidden', 'missing or wrong CSRF token');
      return false;
    }
    return true;
  };

  const requireSession = (
    req: IncomingMessage,
    res: ServerResponse,
  ): { token: string; session: ValidSession } | null => {
    const s = currentSession(req);
    if (s === null) sendError(res, 401, 'unauthorized', 'not logged in');
    return s;
  };

  const handleAuth = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    const route = `${req.method ?? ''} ${url.pathname}`;
    switch (route) {
      case 'GET /auth/session': {
        const s = currentSession(req);
        if (s !== null) {
          sendJson(res, 200, {
            state: 'authenticated',
            csrfToken: s.session.csrfToken,
            sessionId: s.session.id,
          });
        } else {
          sendJson(res, 200, { state: auth.hasAccount() ? 'anonymous' : 'no_account' });
        }
        return;
      }
      case 'POST /auth/login': {
        if (!checkWrite(req, res, null)) return;
        const body = await readJsonBody(req, loginBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const result = await auth.login(body.value.password, meta(req));
        if (!result.ok) {
          const e = result.error;
          if (e.code === 'rate_limited') {
            sendError(res, 429, 'rate_limited', 'Too many attempts. Wait a minute and try again.', {
              'Retry-After': String(e.retryAfterSeconds),
            });
          } else if (e.code === 'locked') {
            sendError(
              res,
              423,
              'locked',
              `Too many failed logins. The account is locked for ${Math.ceil(e.retryAfterSeconds / 60)} more minutes.`,
              {
                'Retry-After': String(e.retryAfterSeconds),
              },
            );
          } else if (e.code === 'no_account') {
            sendError(
              res,
              409,
              'no_account',
              'No owner account yet. Run `sudo yukictl web setup` on the server.',
            );
          } else {
            sendError(res, 401, 'invalid', 'Wrong password.');
          }
          return;
        }
        sendJson(
          res,
          200,
          {
            state: 'authenticated',
            csrfToken: result.value.session.csrfToken,
            sessionId: result.value.session.id,
          },
          { 'Set-Cookie': sessionCookie(result.value.token, SESSION_ABSOLUTE_MS / 1000) },
        );
        return;
      }
      case 'POST /auth/logout':
      case 'POST /auth/logout-all': {
        const s = requireSession(req, res);
        if (s === null || !checkWrite(req, res, s.session)) return;
        req.resume();
        if (url.pathname === '/auth/logout') {
          sessions.revokeToken(s.token);
          audit.record({ time: clock.now(), event: 'logout', ...meta(req), detail: null });
        } else {
          const n = sessions.revokeAll();
          audit.record({
            time: clock.now(),
            event: 'logout_all',
            ...meta(req),
            detail: `${n} sessions ended`,
          });
        }
        sendJson(res, 200, { state: 'anonymous' }, { 'Set-Cookie': clearedSessionCookie() });
        return;
      }
      case 'POST /auth/sessions/revoke': {
        const s = requireSession(req, res);
        if (s === null || !checkWrite(req, res, s.session)) return;
        const body = await readJsonBody(req, revokeBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const done = sessions.revokeId(body.value.id);
        if (done)
          audit.record({
            time: clock.now(),
            event: 'session_revoked',
            ...meta(req),
            detail: body.value.id,
          });
        sendJson(res, done ? 200 : 404, { revoked: done });
        return;
      }
      case 'GET /auth/sessions': {
        const s = requireSession(req, res);
        if (s === null) return;
        sendJson(res, 200, { items: sessions.list(), currentId: s.session.id });
        return;
      }
      case 'GET /auth/audit': {
        const s = requireSession(req, res);
        if (s === null) return;
        const q = auditQuery.safeParse(Object.fromEntries(url.searchParams));
        if (!q.success) {
          sendError(res, 400, 'bad_request', 'invalid query');
          return;
        }
        const items = audit.list(
          q.data.before === undefined
            ? { limit: q.data.limit }
            : { limit: q.data.limit, before: q.data.before },
        );
        const last = items[items.length - 1];
        sendJson(res, 200, {
          items,
          nextCursor: items.length === q.data.limit && last !== undefined ? String(last.id) : null,
        });
        return;
      }
      case 'POST /auth/totp/change/begin': {
        const s = requireSession(req, res);
        if (s === null || !checkWrite(req, res, s.session)) {
          req.resume();
          return;
        }
        const body = await readJsonBody(req, totpChangeBeginBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const r = await auth.totpChangeBegin(
          { password: body.value.password, code: body.value.totpCode, sessionId: s.session.id },
          meta(req),
        );
        if (!r.ok) totpChangeErrorResponse(res, r.error);
        else sendJson(res, 200, r.value);
        return;
      }
      case 'POST /auth/totp/change/complete': {
        const s = requireSession(req, res);
        if (s === null || !checkWrite(req, res, s.session)) {
          req.resume();
          return;
        }
        const body = await readJsonBody(req, totpChangeCompleteBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const r = auth.totpChangeComplete(
          {
            enrolmentId: body.value.enrolmentId,
            code: body.value.code,
            sessionId: s.session.id,
            keepToken: s.token,
          },
          meta(req),
        );
        if (!r.ok) totpChangeErrorResponse(res, r.error);
        else sendJson(res, 200, r.value);
        return;
      }
      case 'POST /auth/password': {
        const s = requireSession(req, res);
        if (s === null || !checkWrite(req, res, s.session)) {
          req.resume();
          return;
        }
        const body = await readJsonBody(req, passwordChangeBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const r = await auth.passwordChange(
          {
            currentPassword: body.value.currentPassword,
            newPassword: body.value.newPassword,
            code: body.value.totpCode,
            keepToken: s.token,
          },
          meta(req),
        );
        if (!r.ok) passwordChangeErrorResponse(res, r.error);
        else sendJson(res, 200, r.value);
        return;
      }
      case 'POST /auth/setup/begin': {
        if (!checkWrite(req, res, null)) return;
        const body = await readJsonBody(req, setupBeginBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const r = auth.setupBegin(body.value.token, meta(req));
        if (!r.ok) {
          setupErrorResponse(res, r.error);
          return;
        }
        sendJson(res, 200, r.value);
        return;
      }
      case 'POST /auth/setup/complete': {
        if (!checkWrite(req, res, null)) return;
        const body = await readJsonBody(req, setupCompleteBody);
        if (!body.ok) {
          sendError(res, body.error.status, 'bad_request', body.error.message);
          return;
        }
        const r = await auth.setupComplete(body.value, meta(req));
        if (!r.ok) {
          setupErrorResponse(res, r.error);
          return;
        }
        // Every session ended: clear this browser's cookie too.
        sendJson(res, 200, r.value, { 'Set-Cookie': clearedSessionCookie() });
        return;
      }
      default: {
        req.resume();
        const known = [
          '/auth/session',
          '/auth/login',
          '/auth/logout',
          '/auth/logout-all',
          '/auth/sessions',
          '/auth/sessions/revoke',
          '/auth/audit',
          '/auth/setup/begin',
          '/auth/setup/complete',
          '/auth/totp/change/begin',
          '/auth/totp/change/complete',
          '/auth/password',
        ];
        if (known.includes(url.pathname))
          sendError(res, 405, 'method_not_allowed', 'method not allowed');
        else sendError(res, 404, 'not_found', 'not found');
      }
    }
  };

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      sendError(res, 400, 'bad_request', 'bad URL');
      return;
    }
    const path = url.pathname;

    if (path === '/healthz') {
      const st = contract.state();
      sendJson(res, 200, {
        ok: st.compatible && st.lastError === null,
        version: deps.version,
        coreContract: st.coreContract,
        supports: st.supports,
        compatible: st.compatible,
      });
      return;
    }

    const st = contract.state();
    if (st.blocked && st.coreContract !== null) {
      req.resume();
      const message = incompatibleMessage(st.coreContract, st.supports);
      if (path.startsWith('/api/') || path.startsWith('/auth/') || path.startsWith('/admin/')) {
        sendError(res, 503, 'incompatible', message);
      } else {
        const html = errorPage('yuki-web cannot talk to this yuki-core', message);
        res.writeHead(503, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
      }
      return;
    }

    if (path.startsWith('/auth/')) {
      await handleAuth(req, res, url);
      return;
    }
    if (path === '/admin' || path.startsWith('/admin/')) {
      const s = requireSession(req, res);
      if (s === null) {
        req.resume();
        return;
      }
      // Every method that changes something (POST, PUT) needs the CSRF token and the same origin.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        if (!checkWrite(req, res, s.session)) {
          req.resume();
          return;
        }
      } else {
        req.resume();
      }
      await admin.handle(req, res, url, meta(req));
      return;
    }
    if (path === '/api' || path.startsWith('/api/')) {
      const s = requireSession(req, res);
      if (s === null) {
        req.resume();
        return;
      }
      // The talk page's message is the one write through the proxy: CSRF and same origin first.
      // Any other method goes on to the proxy, which answers 405.
      if (req.method === 'POST' && matchProxyRoute(url.pathname)?.kind === 'post') {
        if (!checkWrite(req, res, s.session)) {
          req.resume();
          return;
        }
      } else {
        req.resume();
      }
      await proxy.handle(req, res, url);
      return;
    }
    if (path === TALK_AVATAR_PATH) {
      req.resume();
      if (requireSession(req, res) === null) return;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendError(res, 405, 'method_not_allowed', 'method not allowed', { Allow: 'GET, HEAD' });
        return;
      }
      await serveAvatar(req, res, deps.talkAvatarPath);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      req.resume();
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }
    await staticFiles.serve(req, res, path);
  };

  return (req, res) => {
    const started = clock.now();
    applySecurityHeaders(res);
    res.on('finish', () => {
      logger.info('request', {
        method: req.method,
        path: new URL(req.url ?? '/', 'http://localhost').pathname,
        status: res.statusCode,
        ms: clock.now() - started,
      });
    });
    route(req, res).catch((e: unknown) => {
      logger.error('request failed', { error: e instanceof Error ? e.message : 'error' });
      if (!res.headersSent) sendError(res, 500, 'internal', 'internal error');
      else res.destroy();
    });
  };
}
