import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  ADMIN_MAX_PARAMS_BYTES,
  ADMIN_REQUEST_ID,
  personaApplyParamsSchema,
  personaRollbackParamsSchema,
  type AdminAction,
  type AdminResult,
} from './admin-contracts.js';
import type { AdminFiles, AdminFsError } from './admin-files.js';
import type { AuditStore } from './audit-store.js';
import type { AuthService, ClientMeta } from './auth-service.js';
import type { Clock } from './clock.js';
import { readJsonBody, sendError, sendJson } from './http-util.js';
import type { Logger } from './logger.js';
import type { RequestStore, StoredRequest } from './request-store.js';

/** After this long without a result, a pending request gets a hint about the processor. */
export const PENDING_HINT_AFTER_MS = 3 * 60 * 1000;

/** The persona endpoints' answer when the persona or admin directory is not configured. */
export const PERSONA_NOT_CONFIGURED_MESSAGE =
  'Persona editing is not configured: YUKI_PERSONA_DIR and YUKI_ADMIN_DIR are not set. Run `sudo yukictl web enable` again on the server (or set both in .env for local development).';

const PENDING_HINT =
  'Not processed after 3 minutes: the admin request processor may not be running. Check `systemctl status yuki-admin.path yuki-admin.timer` on the server.';

/** Dependencies of {@link createAdminRoutes}. */
export interface AdminRoutesDeps {
  clock: Clock;
  logger: Logger;
  auth: AuthService;
  audit: AuditStore;
  requests: RequestStore;
  /** Null when YUKI_PERSONA_DIR or YUKI_ADMIN_DIR is not set. */
  files: AdminFiles | null;
}

/**
 * The admin endpoints under `/admin/`: the persona editor's reads, apply and rollback requests
 * (TOTP step-up, written to `requests.db` for root), the history and the request status. The
 * caller has already checked the session and, for POST, the CSRF token and the origin.
 */
export interface AdminRoutes {
  handle(req: IncomingMessage, res: ServerResponse, url: URL, meta: ClientMeta): Promise<void>;
}

const totpCode = z.string().min(1).max(40);
const applyBody = z.object({
  files: z.unknown(),
  base: z.unknown(),
  note: z.string().optional(),
  totpCode,
});
const rollbackBody = z.object({ historyId: z.unknown(), base: z.unknown(), totpCode });
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

/** Status of a request as the UI shows it. */
export type RequestStatus = 'pending' | AdminResult['status'];

/** One request as the UI sees it: no file contents, only names. */
export interface RequestView {
  id: string;
  action: AdminAction;
  createdAt: string;
  status: RequestStatus;
  summary: { files?: string[]; note?: string; historyId?: string };
  result: AdminResult | null;
  resultError: { code: string; message: string } | null;
  hint: string | null;
}

const summarySchema = z.object({
  files: z.array(z.object({ name: z.string() })).optional(),
  note: z.string().optional(),
  historyId: z.string().optional(),
});

function summarize(params: string): RequestView['summary'] {
  let json: unknown;
  try {
    json = JSON.parse(params);
  } catch {
    return {};
  }
  const p = summarySchema.safeParse(json);
  if (!p.success) return {};
  return {
    ...(p.data.files !== undefined ? { files: p.data.files.map((f) => f.name) } : {}),
    ...(p.data.note !== undefined ? { note: p.data.note } : {}),
    ...(p.data.historyId !== undefined ? { historyId: p.data.historyId } : {}),
  };
}

function sameBase(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && b[k] === a[k]);
}

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function issuesText(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || 'params'}: ${i.message}`)
    .join('; ');
}

function fsErrorStatus(e: AdminFsError): number {
  switch (e.code) {
    case 'bad_id':
      return 400;
    case 'unknown_history':
      return 404;
    case 'history_invalid':
    case 'result_invalid':
      return 502;
    case 'persona_dir_missing':
      return 503;
    case 'io':
      return 500;
  }
}

/** Creates the {@link AdminRoutes}. */
export function createAdminRoutes(deps: AdminRoutesDeps): AdminRoutes {
  const { clock, logger, auth, audit, requests, files } = deps;

  const notConfigured = (res: ServerResponse): void => {
    sendError(res, 503, 'persona_not_configured', PERSONA_NOT_CONFIGURED_MESSAGE);
  };

  const view = async (r: StoredRequest): Promise<RequestView> => {
    let result: AdminResult | null = null;
    let resultError: RequestView['resultError'] = null;
    if (files !== null) {
      const read = await files.readResult(r.id);
      if (read.ok) result = read.value;
      else resultError = { code: read.error.code, message: read.error.message };
    }
    const status: RequestStatus = result?.status ?? 'pending';
    const created = Date.parse(r.createdAt);
    const hint =
      status === 'pending' && resultError === null
        ? files === null
          ? PERSONA_NOT_CONFIGURED_MESSAGE
          : Number.isFinite(created) && clock.now() - created > PENDING_HINT_AFTER_MS
            ? PENDING_HINT
            : null
        : null;
    return {
      id: r.id,
      action: r.action,
      createdAt: r.createdAt,
      status,
      summary: summarize(r.params),
      result,
      resultError,
      hint,
    };
  };

  /** Step-up, insert, kick and audit; answers 202 `{ id }`. */
  const createRequest = (
    res: ServerResponse,
    meta: ClientMeta,
    action: AdminAction,
    params: unknown,
    code: string,
    detail: string,
  ): void => {
    const size = Buffer.byteLength(JSON.stringify(params), 'utf8');
    if (size > ADMIN_MAX_PARAMS_BYTES) {
      sendError(res, 413, 'params_too_large', 'The change is larger than 2 MiB.');
      return;
    }
    const step = auth.verifyStepUp(code, meta, action);
    if (!step.ok) {
      if (step.error === 'rate_limited')
        sendError(
          res,
          429,
          'rate_limited',
          'Too many authenticator codes. Wait a minute and try again.',
          {
            'Retry-After': '60',
          },
        );
      else if (step.error === 'no_account') sendError(res, 409, 'no_account', 'No owner account.');
      else
        sendError(
          res,
          403,
          'step_up_failed',
          'That code is wrong or was already used. Wait for the next code from your authenticator app.',
        );
      return;
    }
    const { id, kicked } = requests.insert(action, params);
    audit.record({
      time: clock.now(),
      event: 'admin_request',
      client: meta.client,
      userAgent: meta.userAgent,
      detail: `${action} ${id} ${detail}`,
    });
    logger.info('admin request created', { action, id, kicked });
    if (!kicked)
      logger.warn('could not write requests.kick; the one-minute timer will pick it up', { id });
    sendJson(res, 202, { id });
  };

  const persona = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const historyMatch = /^GET \/admin\/persona\/history\/([^/]+)$/.exec(route);
    if (
      route !== 'GET /admin/persona' &&
      route !== 'POST /admin/persona/apply' &&
      route !== 'POST /admin/persona/rollback' &&
      route !== 'GET /admin/persona/history' &&
      historyMatch === null
    )
      return false;
    if (files === null) {
      req.resume();
      notConfigured(res);
      return true;
    }

    if (route === 'GET /admin/persona') {
      const live = await files.readLive();
      if (!live.ok) {
        sendError(res, fsErrorStatus(live.error), live.error.code, live.error.message);
        return true;
      }
      sendJson(res, 200, live.value);
      return true;
    }

    if (route === 'GET /admin/persona/history') {
      const index = await files.readHistoryIndex();
      if (!index.ok) {
        sendError(res, fsErrorStatus(index.error), index.error.code, index.error.message);
        return true;
      }
      sendJson(res, 200, index.value);
      return true;
    }

    if (historyMatch !== null) {
      let id: string;
      try {
        id = decodeURIComponent(historyMatch[1] ?? '');
      } catch {
        sendError(res, 400, 'bad_id', 'Not a persona history id.');
        return true;
      }
      const version = await files.readHistoryVersion(id);
      if (!version.ok) {
        sendError(res, fsErrorStatus(version.error), version.error.code, version.error.message);
        return true;
      }
      sendJson(res, 200, version.value);
      return true;
    }

    if (route === 'POST /admin/persona/apply') {
      const body = await readJsonBody(req, applyBody, ADMIN_MAX_PARAMS_BYTES + 64 * 1024);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const note = body.value.note?.trim();
      const parsed = personaApplyParamsSchema.safeParse({
        files: body.value.files,
        base: body.value.base,
        ...(note !== undefined && note !== '' ? { note } : {}),
      });
      if (!parsed.success) {
        sendError(res, 400, 'invalid_params', issuesText(parsed.error));
        return true;
      }
      const params = parsed.data;
      const names = params.files.map((f) => f.name);
      if (new Set(names).size !== names.length) {
        sendError(res, 400, 'invalid_params', 'A file is listed twice.');
        return true;
      }
      const live = await files.readLive();
      if (!live.ok) {
        sendError(res, fsErrorStatus(live.error), live.error.code, live.error.message);
        return true;
      }
      if (!sameBase(params.base, live.value.base)) {
        sendError(
          res,
          409,
          'stale',
          'The persona changed since you loaded it. Reload the live files and review your changes again.',
        );
        return true;
      }
      const changed = params.files.filter((f) => live.value.base[f.name] !== sha256Utf8(f.content));
      if (changed.length === 0) {
        sendError(res, 400, 'no_changes', 'Every file is identical to the live one.');
        return true;
      }
      createRequest(
        res,
        meta,
        'persona_apply',
        params,
        body.value.totpCode,
        `(${params.files.length} files)`,
      );
      return true;
    }

    // POST /admin/persona/rollback
    const body = await readJsonBody(req, rollbackBody);
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = personaRollbackParamsSchema.safeParse({
      historyId: body.value.historyId,
      base: body.value.base,
    });
    if (!parsed.success) {
      sendError(res, 400, 'invalid_params', issuesText(parsed.error));
      return true;
    }
    const params = parsed.data;
    const live = await files.readLive();
    if (!live.ok) {
      sendError(res, fsErrorStatus(live.error), live.error.code, live.error.message);
      return true;
    }
    if (!sameBase(params.base, live.value.base)) {
      sendError(
        res,
        409,
        'stale',
        'The persona changed since you loaded it. Reload and choose the version again.',
      );
      return true;
    }
    const version = await files.readHistoryVersion(params.historyId);
    if (!version.ok) {
      sendError(res, fsErrorStatus(version.error), version.error.code, version.error.message);
      return true;
    }
    const target = Object.fromEntries(version.value.files.map((f) => [f.name, f.sha256]));
    if (sameBase(target, live.value.base)) {
      sendError(res, 400, 'no_changes', 'This version is identical to the live persona.');
      return true;
    }
    createRequest(
      res,
      meta,
      'persona_rollback',
      params,
      body.value.totpCode,
      `to ${params.historyId}`,
    );
    return true;
  };

  return {
    async handle(req, res, url, meta) {
      const route = `${req.method ?? ''} ${url.pathname}`;
      if (await persona(req, res, route, meta)) return;

      if (route === 'GET /admin/requests') {
        const q = listQuery.safeParse(Object.fromEntries(url.searchParams));
        if (!q.success) {
          sendError(res, 400, 'bad_request', 'invalid query');
          return;
        }
        const items = await Promise.all(requests.list(q.data.limit).map(view));
        sendJson(res, 200, { items });
        return;
      }
      const one = /^GET \/admin\/requests\/([^/]+)$/.exec(route);
      if (one !== null) {
        const id = one[1] ?? '';
        const row = ADMIN_REQUEST_ID.test(id) ? requests.get(id) : null;
        if (row === null) {
          sendError(res, 404, 'not_found', 'No such request.');
          return;
        }
        sendJson(res, 200, await view(row));
        return;
      }

      req.resume();
      const p = url.pathname;
      const known =
        p === '/admin/persona' ||
        p === '/admin/persona/apply' ||
        p === '/admin/persona/rollback' ||
        p === '/admin/persona/history' ||
        p.startsWith('/admin/persona/history/') ||
        p === '/admin/requests' ||
        p.startsWith('/admin/requests/');
      if (known) sendError(res, 405, 'method_not_allowed', 'method not allowed');
      else sendError(res, 404, 'not_found', 'not found');
    },
  };
}
