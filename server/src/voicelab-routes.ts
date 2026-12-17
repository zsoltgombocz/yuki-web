import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  ADMIN_MAX_PARAMS_BYTES,
  ADMIN_REQUEST_ID,
  voicelabParamsSchema,
  type AdminAction,
  type VoicelabParams,
} from './admin-contracts.js';
import {
  adminFsErrorStatus as fsErrorStatus,
  type AdminFiles,
  type AdminFsError,
} from './admin-files.js';
import type { ClientMeta } from './auth-service.js';
import type { Clock } from './clock.js';
import { readJsonBody, sendError, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limiter.js';
import type { RequestStore, StoredRequest } from './request-store.js';
import type { VoicelabRatingsStore } from './voicelab-ratings.js';
import {
  computeResults,
  isCompleteOrder,
  validRatings,
  type BlindReport,
  type SituationRating,
} from './voicelab-report.js';

/** The voicelab endpoints' answer when the admin directory is not configured. */
export const VOICELAB_NOT_CONFIGURED_MESSAGE =
  'Voicelab is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A voicelab run without a final result older than this no longer blocks a new one (root expires it). */
const RUN_BUSY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Most runs the list shows. */
const RUNS_LIST_LIMIT = 50;
/** Longest note of a rating. */
export const RATING_MAX_NOTE = 1000;

/** What the voicelab routes need from the admin routes (shared with persona and update). */
export interface AdminRequestOps {
  /** The request with its status and result, as `/admin/requests` shows it. */
  view(r: StoredRequest): Promise<{
    status: string;
    result: unknown;
    resultError: { code: string; message: string } | null;
    hint: string | null;
  }>;
  /** Records a request refused before it reached root (codes only). */
  auditRefused(meta: ClientMeta, action: AdminAction, detail: string): void;
  /** Inserts, kicks and audits; answers 202 `{ id }`. */
  insertRequest(
    res: ServerResponse,
    meta: ClientMeta,
    action: AdminAction,
    params: unknown,
    detail: string,
  ): void;
  /** TOTP step-up, then like {@link insertRequest}. */
  createRequest(
    res: ServerResponse,
    meta: ClientMeta,
    action: AdminAction,
    params: unknown,
    code: string,
    detail: string,
  ): void;
}

/** Dependencies of {@link createVoicelabRoutes}. */
export interface VoicelabRoutesDeps {
  clock: Clock;
  files: AdminFiles | null;
  requests: RequestStore;
  ratings: VoicelabRatingsStore;
  ops: AdminRequestOps;
  /** Limits estimate requests per client (they cost nothing, but each starts a job on the server). */
  estimateLimiter: RateLimiter;
}

/** Handles a `/admin/voicelab/...` route; false when the route is not one of them. */
export type VoicelabRoutes = (
  req: IncomingMessage,
  res: ServerResponse,
  route: string,
  meta: ClientMeta,
) => Promise<boolean>;

const paramsBody = {
  from: z.unknown(),
  to: z.unknown(),
  variants: z.unknown(),
  samples: z.unknown(),
  maxUsd: z.unknown(),
  persona: z.unknown().optional(),
};
const estimateBody = z.object(paramsBody);
const runBody = z.object({ ...paramsBody, totpCode: z.string().min(1).max(40) });
const ratingBody = z.object({
  order: z.array(z.string().max(8)).max(100),
  note: z.string().max(RATING_MAX_NOTE).nullable().optional(),
});

/** `YYYY-MM-DD HH:MM` as its day and minutes since midnight, or null when it is no real time. */
function parseLocal(text: string): { day: string; minutes: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(text);
  if (m === null) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return null;
  if (h > 23 || mi > 59) return null;
  return { day: text.slice(0, 10), minutes: h * 60 + mi };
}

/**
 * Why a voicelab span is not accepted, or null. The replay covers one local day of the owner's
 * DM, so both ends must be on the same day and `from` before `to`.
 */
export function voicelabSpanProblem(from: string, to: string): string | null {
  const a = parseLocal(from);
  const b = parseLocal(to);
  if (a === null || b === null) return 'The start and end must be real local times.';
  if (a.day !== b.day) return 'The span must be on one local day.';
  if (b.minutes <= a.minutes) return 'The end must be after the start.';
  return null;
}

function issuesText(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || 'params'}: ${i.message}`)
    .join('; ');
}

/** A short audit line of voicelab params: no times, no persona contents. */
function describe(p: VoicelabParams): string {
  const persona = p.persona === undefined ? '' : `, persona ${String(p.persona.length)} files`;
  return `(${String(p.variants.length)} variants, ${String(p.samples)} samples, cap ${p.maxUsd.toFixed(2)} USD${persona})`;
}

/** The params of a stored voicelab request, as the runs list shows them. */
function summarizeParams(params: string): {
  from: string;
  to: string;
  variants: string[];
  samples: number;
  maxUsd: number;
  personaFiles: string[];
} | null {
  let json: unknown;
  try {
    json = JSON.parse(params);
  } catch {
    return null;
  }
  const p = voicelabParamsSchema.safeParse(json);
  if (!p.success) return null;
  return {
    from: p.data.from,
    to: p.data.to,
    variants: p.data.variants,
    samples: p.data.samples,
    maxUsd: p.data.maxUsd,
    personaFiles: (p.data.persona ?? []).map((f) => f.name),
  };
}

/** Creates the voicelab routes. */
export function createVoicelabRoutes(deps: VoicelabRoutesDeps): VoicelabRoutes {
  const { clock, files, requests, ratings, ops } = deps;
  /** Situation labels of published reports (a report never changes once published). */
  const reportShapes = new Map<string, BlindReport>();

  const fail = (res: ServerResponse, e: AdminFsError): void => {
    sendError(res, fsErrorStatus(e), e.code, e.message);
  };

  /** The slim shape of a run's report (labels only), cached; null while not published. */
  const reportShape = async (
    f: AdminFiles,
    id: string,
  ): Promise<{ ok: true; value: BlindReport | null } | { ok: false; error: AdminFsError }> => {
    const cached = reportShapes.get(id);
    if (cached !== undefined) return { ok: true, value: cached };
    const r = await f.readVoicelabFile(id, 'report');
    if (!r.ok) return r;
    if (r.value === null) return { ok: true, value: null };
    const slim: BlindReport = {
      run: r.value.run,
      labels: r.value.labels,
      situations: r.value.situations.map((s) => ({
        ...s,
        turn: '',
        lookFor: '',
        history: [],
        reference: null,
        cells: s.cells.map((c) => ({ ...c, reply: '', mood: null, expression: null })),
      })),
    };
    if (reportShapes.size > 200) reportShapes.clear();
    reportShapes.set(id, slim);
    return { ok: true, value: slim };
  };

  /** Validates estimate/run params against the contract, the span rule and root's variants. */
  const checkParams = async (
    res: ServerResponse,
    meta: ClientMeta,
    action: AdminAction,
    f: AdminFiles,
    body: z.infer<typeof estimateBody>,
  ): Promise<VoicelabParams | null> => {
    const persona =
      Array.isArray(body.persona) && body.persona.length === 0 ? undefined : body.persona;
    const parsed = voicelabParamsSchema.safeParse({
      from: body.from,
      to: body.to,
      variants: body.variants,
      samples: body.samples,
      maxUsd: body.maxUsd,
      ...(persona !== undefined ? { persona } : {}),
    });
    if (!parsed.success) {
      ops.auditRefused(meta, action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', issuesText(parsed.error));
      return null;
    }
    const p = parsed.data;
    const span = voicelabSpanProblem(p.from, p.to);
    if (span !== null) {
      ops.auditRefused(meta, action, '(invalid_span)');
      sendError(res, 400, 'invalid_span', span);
      return null;
    }
    if (new Set(p.variants).size !== p.variants.length) {
      sendError(res, 400, 'invalid_params', 'A variant is listed twice.');
      return null;
    }
    const names = (p.persona ?? []).map((x) => x.name);
    if (new Set(names).size !== names.length) {
      sendError(res, 400, 'invalid_params', 'A persona file is listed twice.');
      return null;
    }
    if (Buffer.byteLength(JSON.stringify(p), 'utf8') > ADMIN_MAX_PARAMS_BYTES) {
      sendError(res, 413, 'params_too_large', 'The request is larger than 2 MiB.');
      return null;
    }
    const list = await f.readVoicelabVariants();
    if (!list.ok) {
      fail(res, list.error);
      return null;
    }
    const known = new Set((list.value?.variants ?? []).map((v) => v.id));
    const unknown = p.variants.filter((v) => !known.has(v));
    if (unknown.length > 0) {
      ops.auditRefused(meta, action, '(unknown_variant)');
      sendError(
        res,
        400,
        'unknown_variant',
        `Not in the server's variant list: ${unknown.join(', ')}.`,
      );
      return null;
    }
    return p;
  };

  /** Whether a voicelab run is still waiting for root or running. */
  const runInProgress = async (f: AdminFiles): Promise<boolean> => {
    for (const r of requests.listByAction('voicelab_run', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > RUN_BUSY_MAX_AGE_MS) continue;
      const result = await f.readResult(r.id);
      if (!result.ok) continue;
      if (result.value === null || result.value.status === 'running') return true;
    }
    return false;
  };

  /** The stored voicelab run with this id, or null (answered 404). */
  const findRun = (res: ServerResponse, rawId: string): StoredRequest | null => {
    const row = ADMIN_REQUEST_ID.test(rawId) ? requests.get(rawId) : null;
    if (row?.action !== 'voicelab_run') {
      sendError(res, 404, 'not_found', 'No such voicelab run.');
      return null;
    }
    return row;
  };

  /** The run's full report; answers 404 while it is not published. */
  const readReport = async (
    res: ServerResponse,
    f: AdminFiles,
    id: string,
  ): Promise<BlindReport | null> => {
    const r = await f.readVoicelabFile(id, 'report');
    if (!r.ok) {
      fail(res, r.error);
      return null;
    }
    if (r.value === null) {
      sendError(res, 404, 'not_finished', 'This run has no report yet.');
      return null;
    }
    return r.value;
  };

  const runMatch = (route: string, method: string, tail: string): string | null => {
    const m = new RegExp(`^${method} /admin/voicelab/runs/([^/]+)/${tail}$`).exec(route);
    return m === null ? null : (m[1] ?? '');
  };

  return async (req, res, route, meta) => {
    const path = route.slice(route.indexOf(' ') + 1);
    if (path !== '/admin/voicelab' && !path.startsWith('/admin/voicelab/')) return false;

    const reportId = runMatch(route, 'GET', 'report');
    const ratingsId = runMatch(route, 'GET', 'ratings');
    const resultsId = runMatch(route, 'GET', 'results');
    const put = /^PUT \/admin\/voicelab\/runs\/([^/]+)\/ratings\/([^/]+)$/.exec(route);
    const handled =
      route === 'GET /admin/voicelab/variants' ||
      route === 'POST /admin/voicelab/estimate' ||
      route === 'POST /admin/voicelab/run' ||
      route === 'GET /admin/voicelab/runs' ||
      reportId !== null ||
      ratingsId !== null ||
      resultsId !== null ||
      put !== null;
    if (!handled) {
      req.resume();
      const known =
        /^\/admin\/voicelab\/(?:variants|estimate|run|runs)$/.test(path) ||
        /^\/admin\/voicelab\/runs\/[^/]+\/(?:report|ratings|results)$/.test(path) ||
        /^\/admin\/voicelab\/runs\/[^/]+\/ratings\/[^/]+$/.test(path);
      if (known) sendError(res, 405, 'method_not_allowed', 'method not allowed');
      else sendError(res, 404, 'not_found', 'not found');
      return true;
    }
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', VOICELAB_NOT_CONFIGURED_MESSAGE);
      return true;
    }

    if (route === 'GET /admin/voicelab/variants') {
      const list = await files.readVoicelabVariants();
      if (!list.ok) fail(res, list.error);
      else sendJson(res, 200, list.value ?? { variants: [] });
      return true;
    }

    if (route === 'POST /admin/voicelab/estimate') {
      const body = await readJsonBody(req, estimateBody, ADMIN_MAX_PARAMS_BYTES + 64 * 1024);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const limited = deps.estimateLimiter.hit(meta.client);
      if (!limited.allowed) {
        sendError(
          res,
          429,
          'rate_limited',
          'Several estimates were asked for a moment ago. Wait a little and try again.',
          { 'Retry-After': String(limited.retryAfterSeconds) },
        );
        return true;
      }
      const p = await checkParams(res, meta, 'voicelab_estimate', files, body.value);
      if (p === null) return true;
      // Spends nothing and changes nothing (root only counts the calls), so no step-up.
      ops.insertRequest(res, meta, 'voicelab_estimate', p, describe(p));
      return true;
    }

    if (route === 'POST /admin/voicelab/run') {
      const body = await readJsonBody(req, runBody, ADMIN_MAX_PARAMS_BYTES + 64 * 1024);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const p = await checkParams(res, meta, 'voicelab_run', files, body.value);
      if (p === null) return true;
      if (await runInProgress(files)) {
        ops.auditRefused(meta, 'voicelab_run', '(busy)');
        sendError(
          res,
          409,
          'busy',
          'A voicelab run is already waiting or running. Wait for it to finish.',
        );
        return true;
      }
      ops.createRequest(res, meta, 'voicelab_run', p, body.value.totpCode, describe(p));
      return true;
    }

    if (route === 'GET /admin/voicelab/runs') {
      const items = [];
      for (const r of requests.listByAction('voicelab_run', RUNS_LIST_LIMIT)) {
        const v = await ops.view(r);
        let situations: number | null = null;
        let rated = 0;
        let reportError: { code: string; message: string } | null = null;
        if (v.status === 'applied') {
          const shape = await reportShape(files, r.id);
          if (!shape.ok) reportError = { code: shape.error.code, message: shape.error.message };
          else if (shape.value !== null) {
            situations = shape.value.situations.length;
            rated = validRatings(shape.value, ratings.list(r.id)).size;
          }
        }
        items.push({
          id: r.id,
          createdAt: r.createdAt,
          status: v.status,
          params: summarizeParams(r.params),
          result: v.result,
          resultError: v.resultError,
          hint: v.hint,
          report: situations === null ? null : { situations },
          reportError,
          rated,
        });
      }
      sendJson(res, 200, { items });
      return true;
    }

    if (reportId !== null) {
      const run = findRun(res, reportId);
      if (run === null) return true;
      const report = await readReport(res, files, run.id);
      // The blind report only: the key stays on the server until every situation is rated.
      if (report !== null) sendJson(res, 200, report);
      return true;
    }

    if (ratingsId !== null) {
      const run = findRun(res, ratingsId);
      if (run === null) return true;
      sendJson(res, 200, { items: ratings.list(run.id) });
      return true;
    }

    if (put !== null) {
      const run = findRun(res, put[1] ?? '');
      if (run === null) {
        req.resume();
        return true;
      }
      let situation: string;
      try {
        situation = decodeURIComponent(put[2] ?? '');
      } catch {
        req.resume();
        sendError(res, 400, 'bad_request', 'Not a situation id.');
        return true;
      }
      const body = await readJsonBody(req, ratingBody);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const report = await readReport(res, files, run.id);
      if (report === null) return true;
      const s = report.situations.find((x) => x.id === situation);
      if (s === undefined) {
        sendError(res, 404, 'unknown_situation', 'The report has no such situation.');
        return true;
      }
      const labels = s.cells.map((c) => c.label);
      if (!isCompleteOrder(body.value.order, labels)) {
        sendError(
          res,
          400,
          'invalid_order',
          `Rank every reply exactly once, best first: ${labels.join(', ')}.`,
        );
        return true;
      }
      const note = body.value.note?.trim() ?? '';
      const saved: SituationRating = ratings.put({
        requestId: run.id,
        situation,
        order: body.value.order,
        note: note === '' ? null : note,
        now: clock.now(),
      });
      sendJson(res, 200, saved);
      return true;
    }

    // GET /admin/voicelab/runs/:id/results
    const run = findRun(res, resultsId ?? '');
    if (run === null) return true;
    const report = await readReport(res, files, run.id);
    if (report === null) return true;
    const all = ratings.list(run.id);
    const rated = validRatings(report, all).size;
    if (rated < report.situations.length) {
      sendError(
        res,
        409,
        'not_rated',
        `Rate every situation first (${String(rated)} of ${String(report.situations.length)} rated).`,
      );
      return true;
    }
    const key = await files.readVoicelabFile(run.id, 'key');
    if (!key.ok) {
      fail(res, key.error);
      return true;
    }
    if (key.value === null) {
      sendError(res, 502, 'voicelab_invalid', "The run's key file is missing.");
      return true;
    }
    const metrics = await files.readVoicelabFile(run.id, 'metrics');
    if (!metrics.ok) {
      fail(res, metrics.error);
      return true;
    }
    const results = computeResults(report, all, key.value, metrics.value);
    if (!results.ok) {
      if (results.error.code === 'not_rated')
        sendError(res, 409, 'not_rated', 'Rate every situation first.');
      else sendError(res, 502, 'voicelab_invalid', results.error.message);
      return true;
    }
    sendJson(res, 200, results.value);
    return true;
  };
}
