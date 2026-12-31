import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  ADMIN_MAX_PARAMS_BYTES,
  ADMIN_REQUEST_ID,
  adminActionSchema,
  backupRunParamsSchema,
  configApplyParamsSchema,
  configRollbackParamsSchema,
  contentApproveParamsSchema,
  contentDecideParamsSchema,
  contentEditParamsSchema,
  contentNewParamsSchema,
  contentPublishParamsSchema,
  contentPlanParamsSchema,
  contentImageParamsSchema,
  doctorRunParamsSchema,
  ideaDecideParamsSchema,
  influenceLabelParamsSchema,
  talkRevokeParamsSchema,
  talkApplicantDecideParamsSchema,
  talkApplicantInviteParamsSchema,
  talkApplicantVoiceParamsSchema,
  memoryForgetParamsSchema,
  personForgetParamsSchema,
  personRenameParamsSchema,
  mergeActionParamsSchema,
  mindRevertParamsSchema,
  mindTransitionParamsSchema,
  capabilityDecideParamsSchema,
  askAnswerParamsSchema,
  modeSetParamsSchema,
  productionNewParamsSchema,
  productionReviewParamsSchema,
  personaApplyParamsSchema,
  personaEpochNewParamsSchema,
  personaEpochRevertParamsSchema,
  personaRollbackParamsSchema,
  memoryRevertParamsSchema,
  promiseActionParamsSchema,
  RELEASE_TAG,
  updateParamsSchema,
  type AdminAction,
  type AdminResult,
  type Releases,
} from './admin-contracts.js';
import { adminFsErrorStatus as fsErrorStatus, type AdminFiles } from './admin-files.js';
import type { AuditStore } from './audit-store.js';
import type { AuthService, ClientMeta } from './auth-service.js';
import type { Clock } from './clock.js';
import { readJsonBody, sendError, sendJson } from './http-util.js';
import type { Logger } from './logger.js';
import { createRateLimiter, type RateLimiter } from './rate-limiter.js';
import type { RequestStore, StoredRequest } from './request-store.js';
import type { VoicelabRatingsStore } from './voicelab-ratings.js';
import { createVoicelabRoutes, type AdminRequestOps } from './voicelab-routes.js';

/** After this long without a result, a pending request gets a hint about the processor. */
export const PENDING_HINT_AFTER_MS = 3 * 60 * 1000;

/** The persona endpoints' answer when the persona or admin directory is not configured. */
export const PERSONA_NOT_CONFIGURED_MESSAGE =
  'Persona editing is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** After this long `running`, an update gets a hint about the installer unit. */
export const RUNNING_HINT_AFTER_MS = 30 * 60 * 1000;

/** An update request without a final result older than this no longer blocks a new one (root expires it). */
const UPDATE_BUSY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** A `backup_run` request without a result older than this no longer blocks a new one (root expires it). */
const BACKUP_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The backup endpoint's answer when the admin directory is not configured. */
export const BACKUP_NOT_CONFIGURED_MESSAGE =
  'Backups from the web are not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A promise request without a result older than this no longer blocks another for the same promise. */
const PROMISE_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The promise endpoints' answer when the admin directory is not configured. */
export const PROMISES_NOT_CONFIGURED_MESSAGE =
  'Closing and dropping promises from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A memory revert without a result older than this no longer blocks another for the same memory. */
const MEMORY_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The memory revert endpoint's answer when the admin directory is not configured. */
export const MEMORIES_NOT_CONFIGURED_MESSAGE =
  'Reverting memories from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A config request without a result older than this no longer blocks a new one (root expires it). */
const CONFIG_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The config endpoints' answer when the admin directory is not configured. */
export const CONFIG_NOT_CONFIGURED_MESSAGE =
  'Editing the config from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A merge request without a result older than this no longer blocks another for the same proposal. */
const MERGE_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The merge endpoints' answer when the admin directory is not configured. */
export const MERGES_NOT_CONFIGURED_MESSAGE =
  'Merging memories from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** An idea decision without a result older than this no longer blocks another for the same idea. */
const IDEA_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The idea endpoint's answer when the admin directory is not configured. */
export const IDEAS_NOT_CONFIGURED_MESSAGE =
  'Deciding video ideas from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** The label endpoint's answer when the admin directory is not configured. */
export const LABELS_NOT_CONFIGURED_MESSAGE =
  'Labelling influence candidates from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

export const TALK_NOT_CONFIGURED_MESSAGE =
  'Talk sessions from the web are not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A production review without a result older than this no longer blocks another for the same production. */
const PRODUCTION_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The production endpoint's answer when the admin directory is not configured. */
export const PRODUCTIONS_NOT_CONFIGURED_MESSAGE =
  'Reviewing productions from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A content request without a result older than this no longer blocks another for the same item. */
const CONTENT_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The largest body of a content request (an edit carries a whole thread). */
const CONTENT_MAX_BODY_BYTES = 512 * 1024;

/** How long a picture request keeps its picture (root expires requests after a day). */
const IMAGE_REQUEST_KEEP_MS = 25 * 60 * 60 * 1000;

/** The largest body of a picture request (about 1.4 MB of picture as base64, and the id). */
const CONTENT_IMAGE_MAX_BODY_BYTES = 1_900_000;

/** The content endpoints' answer when the admin directory is not configured. */
export const CONTENT_NOT_CONFIGURED_MESSAGE =
  'Deciding content from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** An undo without a result older than this no longer blocks another of the same event. */
const MIND_REVERT_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The undo endpoint's answer when the admin directory is not configured. */
export const MIND_REVERT_NOT_CONFIGURED_MESSAGE =
  'Undoing a change of her mind from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A monitor request without a result older than this no longer blocks another for the same node. */
const MONITOR_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The monitor actions' answer when the admin directory is not configured. */
export const MONITOR_NOT_CONFIGURED_MESSAGE =
  'Acting on her mind from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** A `doctor_run` request without a result older than this no longer blocks a new one (root expires it). */
const DOCTOR_BUSY_MAX_AGE_MS = 15 * 60 * 1000;

/** The doctor endpoint's answer when the admin directory is not configured. */
export const DOCTOR_NOT_CONFIGURED_MESSAGE =
  'Running the doctor from the web is not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

/** The release endpoints' answer when the admin directory is not configured. */
export const ADMIN_NOT_CONFIGURED_MESSAGE =
  'Updates are not configured: YUKI_ADMIN_DIR is not set. Run `sudo yukictl web enable` again on the server (or set it in .env for local development).';

const PENDING_HINT =
  'Not processed after 3 minutes: the admin request processor may not be running. Check `systemctl status yuki-admin.path yuki-admin.timer` on the server.';

const RUNNING_HINT =
  'Still running after 30 minutes. Check `systemctl status yuki-update` and `journalctl -u yuki-update` on the server.';

/** After this long `running`, a voicelab run gets a hint about its unit (long spans take a while). */
export const VOICELAB_RUNNING_HINT_AFTER_MS = 2 * 60 * 60 * 1000;

const VOICELAB_RUNNING_HINT =
  'Still running after 2 hours. Check `systemctl status yuki-voicelab` and `journalctl -u yuki-voicelab` on the server.';

/** Dependencies of {@link createAdminRoutes}. */
export interface AdminRoutesDeps {
  clock: Clock;
  logger: Logger;
  auth: AuthService;
  audit: AuditStore;
  requests: RequestStore;
  /** Null when YUKI_ADMIN_DIR is not set. */
  files: AdminFiles | null;
  /** The owner's voicelab rankings (web.db). */
  ratings: VoicelabRatingsStore;
  /** Limits release-list refresh requests; defaults to 1 per 30 s per client. */
  refreshLimiter?: RateLimiter;
  /** Limits voicelab estimate requests; defaults to 6 per minute per client. */
  estimateLimiter?: RateLimiter;
}

/**
 * The admin endpoints under `/admin/`: the persona editor's reads, apply and rollback requests
 * (TOTP step-up, written to `requests.db` for root), the persona's clean start and its revert
 * (TOTP step-up), the history, root's release list, the
 * refresh and update requests, the voicelab runs and their ratings, the backup request (no
 * step-up: a backup changes nothing that is live), closing and dropping a promise (no step-up:
 * a dropped promise is archived, not deleted), reverting a memory to an older revision (no
 * step-up: the revert is a new revision, so nothing is lost), the config editor's apply and
 * rollback requests (TOTP step-up; every one restarts the daemon) and its history, applying or
 * rejecting a merge proposal (no step-up: an applied merge is a new revision of the kept memory
 * and can be reverted from its history), deciding one of her video ideas (no step-up: nothing is
 * produced automatically, and a deferred idea stays open), starting or reviewing a production (no
 * step-up: nothing is published by her, starting only begins research, and approving only
 * freezes the script), a new production on the owner's own topic (no step-up, like a review), the
 * content requests (a new item, a decision, an approval, an edit, a recorded publication; no
 * step-up: nothing is published by her, the owner posts by hand), undoing one
 * change of her mind (no step-up: the undo is itself an event, so nothing is lost), the monitor
 * moves (a node transition, a capability decision, an answer to her ask, a mode change or pause;
 * no step-up), running the
 * doctor (no step-up: it only reads), and the request status. The
 * caller has already checked the session and, for writes (POST, PUT), the CSRF token and the
 * origin.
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
const updateBody = z.object({ tag: z.unknown().optional(), totpCode });
const epochNewBody = z.object({ name: z.unknown(), totpCode });
const epochRevertBody = z.object({ epochId: z.unknown(), totpCode });
const configApplyBody = z.object({
  base: z.unknown(),
  changes: z.unknown().optional(),
  yaml: z.unknown().optional(),
  note: z.string().optional(),
  totpCode,
});
const configRollbackBody = z.object({ historyId: z.unknown(), base: z.unknown(), totpCode });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** Only this action's requests (newest first). */
  action: adminActionSchema.optional(),
});

/** Status of a request as the UI shows it. */
export type RequestStatus = 'pending' | AdminResult['status'];

/** One request as the UI sees it: no file contents, only names. */
export interface RequestView {
  id: string;
  action: AdminAction;
  createdAt: string;
  status: RequestStatus;
  summary: {
    files?: string[];
    note?: string;
    historyId?: string;
    tag?: string;
    /** voicelab: `from – to` (local) and the variant ids. */
    span?: string;
    variants?: string[];
    /** persona_epoch_new: the persona name the owner confirmed. */
    name?: string;
    /** persona_epoch_revert: the epoch to revert. */
    epochId?: string;
    /** config_apply: the changed keys (dotted; never the values). */
    keys?: string[];
    /** config_apply: the whole file was sent (YAML mode). */
    wholeFile?: boolean;
  };
  result: AdminResult | null;
  resultError: { code: string; message: string } | null;
  hint: string | null;
}

const summarySchema = z.object({
  files: z.array(z.object({ name: z.string() })).optional(),
  note: z.string().optional(),
  historyId: z.string().optional(),
  tag: z.string().regex(RELEASE_TAG).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  variants: z.array(z.string()).optional(),
  name: z.string().optional(),
  epochId: z.string().optional(),
  changes: z.array(z.object({ path: z.array(z.union([z.string(), z.number()])) })).optional(),
  yaml: z.string().optional(),
});

/** A config key path as text: `slowloop.backup.targets[0].name`. */
function formatKeyPath(path: readonly (string | number)[]): string {
  return path
    .map((k, i) => (typeof k === 'number' ? `[${String(k)}]` : i === 0 ? k : `.${k}`))
    .join('');
}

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
    ...(p.data.tag !== undefined ? { tag: p.data.tag } : {}),
    ...(p.data.from !== undefined && p.data.to !== undefined
      ? { span: `${p.data.from} – ${p.data.to.slice(11)}` }
      : {}),
    ...(p.data.variants !== undefined ? { variants: p.data.variants } : {}),
    ...(p.data.name !== undefined ? { name: p.data.name } : {}),
    ...(p.data.epochId !== undefined ? { epochId: p.data.epochId } : {}),
    ...(p.data.changes !== undefined
      ? { keys: p.data.changes.map((c) => formatKeyPath(c.path)) }
      : {}),
    ...(p.data.yaml !== undefined ? { wholeFile: true } : {}),
  };
}

/** `[major, minor, patch]` of `1.2.3` or `v1.2.3` (a pre-release or build suffix is ignored). */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  if (m === null) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Negative, zero or positive as `a` is older, equal or newer than `b`; null if either is unreadable. */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null || pb === null) return null;
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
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

/** Creates the {@link AdminRoutes}. */
export function createAdminRoutes(deps: AdminRoutesDeps): AdminRoutes {
  const { clock, logger, auth, audit, requests, files } = deps;
  const refreshLimiter =
    deps.refreshLimiter ?? createRateLimiter({ clock, limit: 1, windowMs: 30_000 });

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
    const processed = result === null ? Number.NaN : Date.parse(result.processedAt);
    const hint =
      status === 'pending' && resultError === null
        ? files === null
          ? PERSONA_NOT_CONFIGURED_MESSAGE
          : Number.isFinite(created) && clock.now() - created > PENDING_HINT_AFTER_MS
            ? PENDING_HINT
            : null
        : status === 'running' && Number.isFinite(processed)
          ? r.action === 'voicelab_run'
            ? clock.now() - processed > VOICELAB_RUNNING_HINT_AFTER_MS
              ? VOICELAB_RUNNING_HINT
              : null
            : clock.now() - processed > RUNNING_HINT_AFTER_MS
              ? RUNNING_HINT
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

  /** Records an admin request the web refused before it reached root (codes only). */
  const auditRefused = (meta: ClientMeta, action: AdminAction, detail: string): void => {
    audit.record({
      time: clock.now(),
      event: 'admin_request',
      client: meta.client,
      userAgent: meta.userAgent,
      detail: `${action} refused ${detail}`,
    });
  };

  /** Inserts, kicks and audits; answers 202 `{ id }`. */
  const insertRequest = (
    res: ServerResponse,
    meta: ClientMeta,
    action: AdminAction,
    params: unknown,
    detail: string,
  ): void => {
    const { id, kicked } = requests.insert(action, params);
    audit.record({
      time: clock.now(),
      event: 'admin_request',
      client: meta.client,
      userAgent: meta.userAgent,
      detail: `${action} ${id} ${detail}`.trimEnd(),
    });
    logger.info('admin request created', { action, id, kicked });
    if (!kicked)
      logger.warn('could not write requests.kick; the one-minute timer will pick it up', { id });
    sendJson(res, 202, { id });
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
    insertRequest(res, meta, action, params, detail);
  };

  const ops: AdminRequestOps = { view, auditRefused, insertRequest, createRequest };
  const voicelab = createVoicelabRoutes({
    clock,
    files,
    requests,
    ratings: deps.ratings,
    ops,
    estimateLimiter:
      deps.estimateLimiter ?? createRateLimiter({ clock, limit: 6, windowMs: 60_000 }),
  });

  /** Whether an update request is still waiting for root or running. */
  const updateInProgress = async (): Promise<boolean> => {
    for (const r of requests.listByAction('update', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > UPDATE_BUSY_MAX_AGE_MS) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (!result.ok) continue;
      if (result.value === null || result.value.status === 'running') return true;
    }
    return false;
  };

  /** Why `tag` cannot be installed according to the current list, or null when it can. */
  const tagProblem = (
    list: Releases | null,
    tag: string,
  ): { status: number; code: string; message: string } | null => {
    const release = list?.releases.find((r) => r.tag === tag);
    if (list === null || release === undefined)
      return {
        status: 409,
        code: 'unknown_tag',
        message: `${tag} is not in the release list. Check for updates and try again.`,
      };
    if (!release.installable)
      return {
        status: 409,
        code: 'not_installable',
        message: `${tag} has no installable release files.`,
      };
    const cmp = compareVersions(release.version, list.installed.core);
    if (cmp !== null && cmp <= 0)
      return {
        status: 409,
        code: 'not_newer',
        message: `${tag} is not newer than the installed release ${list.installed.core}.`,
      };
    return null;
  };

  const releases = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (
      route !== 'GET /admin/releases' &&
      route !== 'POST /admin/releases/refresh' &&
      route !== 'POST /admin/update'
    )
      return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', ADMIN_NOT_CONFIGURED_MESSAGE);
      return true;
    }

    if (route === 'GET /admin/releases') {
      const list = await files.readReleases();
      if (!list.ok) {
        sendError(res, fsErrorStatus(list.error), list.error.code, list.error.message);
        return true;
      }
      sendJson(res, 200, list.value ?? { fetchedAt: null, installed: null, releases: [] });
      return true;
    }

    if (route === 'POST /admin/releases/refresh') {
      req.resume();
      const limited = refreshLimiter.hit(meta.client);
      if (!limited.allowed) {
        sendError(
          res,
          429,
          'rate_limited',
          'The release list was refreshed a moment ago. Wait a little and try again.',
          { 'Retry-After': String(limited.retryAfterSeconds) },
        );
        return true;
      }
      // Changes nothing on the server, so no step-up: root only fetches the list again.
      insertRequest(res, meta, 'refresh_releases', {}, '');
      return true;
    }

    // POST /admin/update
    const body = await readJsonBody(req, updateBody);
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = updateParamsSchema.safeParse({ tag: body.value.tag });
    if (!parsed.success) {
      auditRefused(meta, 'update', '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'The release tag must look like v1.2.3.');
      return true;
    }
    const params = parsed.data;
    const list = await files.readReleases();
    if (!list.ok) {
      sendError(res, fsErrorStatus(list.error), list.error.code, list.error.message);
      return true;
    }
    const problem = tagProblem(list.value, params.tag);
    if (problem !== null) {
      auditRefused(meta, 'update', `(${problem.code}) ${params.tag}`);
      sendError(res, problem.status, problem.code, problem.message);
      return true;
    }
    if (await updateInProgress()) {
      auditRefused(meta, 'update', `(busy) ${params.tag}`);
      sendError(
        res,
        409,
        'busy',
        'An update is already waiting or running. Wait for its result in the Requests list.',
      );
      return true;
    }
    createRequest(res, meta, 'update', params, body.value.totpCode, `to ${params.tag}`);
    return true;
  };

  /** The backup steps the web can start: route → action, and what to call it. */
  const BACKUP_ROUTES: Record<
    string,
    { action: 'backup_run' | 'backup_check' | 'backup_restore_test'; what: string }
  > = {
    'POST /admin/backup/run': { action: 'backup_run', what: 'backup' },
    'POST /admin/backup/check': { action: 'backup_check', what: 'repository check' },
    'POST /admin/backup/restore-test': { action: 'backup_restore_test', what: 'restore test' },
  };

  /**
   * Whether a backup, check or restore test request is still waiting for root (root itself
   * refuses while one runs: restic locks the repository).
   */
  const backupWaiting = async (): Promise<boolean> => {
    const pending = [
      ...requests.listByAction('backup_run', 5),
      ...requests.listByAction('backup_check', 5),
      ...requests.listByAction('backup_restore_test', 5),
    ];
    for (const r of pending) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > BACKUP_BUSY_MAX_AGE_MS) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  const backup = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const step = BACKUP_ROUTES[route];
    if (step === undefined) return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', BACKUP_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = backupRunParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, step.action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', `A ${step.what} request takes no parameters.`);
      return true;
    }
    if (await backupWaiting()) {
      auditRefused(meta, step.action, '(busy)');
      sendError(
        res,
        409,
        'busy',
        'A backup, check or restore test request is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // A backup, check or restore test only reads and copies data and changes nothing that is
    // live, so no step-up (like the voicelab estimate); the session, CSRF token and same-origin
    // checks still apply.
    insertRequest(res, meta, step.action, parsed.data, '');
    return true;
  };

  /** The promise id of a stored close or drop request (its params are JSON text). */
  const promiseIdOf = (params: string): string | null => {
    try {
      const parsed = promiseActionParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name a promise.
      return null;
    }
  };

  /** Whether a close or drop request for this promise is still waiting for root. */
  const promiseWaiting = async (id: string): Promise<boolean> => {
    for (const action of ['promise_close', 'promise_drop'] as const) {
      for (const r of requests.listByAction(action, 20)) {
        const created = Date.parse(r.createdAt);
        if (!Number.isFinite(created) || clock.now() - created > PROMISE_BUSY_MAX_AGE_MS) continue;
        if (promiseIdOf(r.params) !== id) continue;
        if (files === null) return true;
        const result = await files.readResult(r.id);
        if (result.ok && result.value === null) return true;
      }
    }
    return false;
  };

  const promises = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const action =
      route === 'POST /admin/promises/close'
        ? 'promise_close'
        : route === 'POST /admin/promises/drop'
          ? 'promise_drop'
          : null;
    if (action === null) return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', PROMISES_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = promiseActionParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'A promise request takes exactly { id }.');
      return true;
    }
    if (await promiseWaiting(parsed.data.id)) {
      auditRefused(meta, action, `(busy) ${parsed.data.id}`);
      sendError(
        res,
        409,
        'busy',
        'A request for this promise is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // Closing or dropping a promise only changes what Yuki works on next; a dropped promise is
    // archived, not deleted. So no step-up (like a backup); the session, CSRF token and
    // same-origin checks still apply.
    insertRequest(res, meta, action, parsed.data, parsed.data.id);
    return true;
  };

  /** The memory id of a stored revert request (its params are JSON text). */
  const memoryIdOf = (params: string): string | null => {
    try {
      const parsed = memoryRevertParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name a memory.
      return null;
    }
  };

  /** Whether a revert of this memory is still waiting for root. */
  const memoryWaiting = async (id: string): Promise<boolean> => {
    for (const r of requests.listByAction('memory_revert', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > MEMORY_BUSY_MAX_AGE_MS) continue;
      if (memoryIdOf(r.params) !== id) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  const memories = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/memories/revert') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', MEMORIES_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = memoryRevertParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'memory_revert', '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'A memory revert takes exactly { id, rev }.');
      return true;
    }
    if (await memoryWaiting(parsed.data.id)) {
      auditRefused(meta, 'memory_revert', `(busy) ${parsed.data.id}`);
      sendError(
        res,
        409,
        'busy',
        'A revert of this memory is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // A revert is written as a new revision, so the version it replaces stays in the history and
    // can be restored the same way; the memory store also never loosens a label or drops a
    // lesson. So no step-up (like closing a promise); the session, CSRF token and same-origin
    // checks still apply.
    insertRequest(
      res,
      meta,
      'memory_revert',
      parsed.data,
      `${parsed.data.id} rev ${String(parsed.data.rev)}`,
    );
    return true;
  };

  /** The proposal id of a stored merge request (its params are JSON text). */
  const mergeIdOf = (params: string): string | null => {
    try {
      const parsed = mergeActionParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name a proposal.
      return null;
    }
  };

  /** Whether an apply or reject of this merge proposal is still waiting for root. */
  const mergeWaiting = async (id: string): Promise<boolean> => {
    for (const action of ['merge_apply', 'merge_reject'] as const) {
      for (const r of requests.listByAction(action, 20)) {
        const created = Date.parse(r.createdAt);
        if (!Number.isFinite(created) || clock.now() - created > MERGE_BUSY_MAX_AGE_MS) continue;
        if (mergeIdOf(r.params) !== id) continue;
        if (files === null) return true;
        const result = await files.readResult(r.id);
        if (result.ok && result.value === null) return true;
      }
    }
    return false;
  };

  const merges = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const action =
      route === 'POST /admin/merges/apply'
        ? 'merge_apply'
        : route === 'POST /admin/merges/reject'
          ? 'merge_reject'
          : null;
    if (action === null) return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', MERGES_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = mergeActionParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'A merge request takes exactly { id }.');
      return true;
    }
    if (await mergeWaiting(parsed.data.id)) {
      auditRefused(meta, action, `(busy) ${parsed.data.id}`);
      sendError(
        res,
        409,
        'busy',
        'A request for this merge proposal is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // An applied merge is a new revision of the kept memory (the merged one is archived, not
    // deleted), so it can be reverted from the memory's history; a rejected one only stops the
    // pair from being proposed again. So no step-up (like a memory revert); the session, CSRF
    // token and same-origin checks still apply.
    insertRequest(res, meta, action, parsed.data, parsed.data.id);
    return true;
  };

  /** The idea id of a stored `idea_decide` request (its params are JSON text). */
  const ideaIdOf = (params: string): string | null => {
    try {
      const parsed = ideaDecideParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name an idea.
      return null;
    }
  };

  /** Whether a decision about this idea is still waiting for root. */
  const ideaWaiting = async (id: string): Promise<boolean> => {
    for (const r of requests.listByAction('idea_decide', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > IDEA_BUSY_MAX_AGE_MS) continue;
      if (ideaIdOf(r.params) !== id) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  const ideas = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/ideas/decide') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', IDEAS_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = ideaDecideParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'idea_decide', '(invalid_params)');
      sendError(
        res,
        400,
        'invalid_params',
        'An idea decision takes exactly { id, decision: accept | defer | decline }.',
      );
      return true;
    }
    if (await ideaWaiting(parsed.data.id)) {
      auditRefused(meta, 'idea_decide', `(busy) ${parsed.data.id}`);
      sendError(
        res,
        409,
        'busy',
        'A decision about this idea is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // Deciding an idea produces nothing by itself (an accepted idea becomes one of her projects,
    // a deferred one stays open), so no step-up, like a merge; the session, CSRF token and
    // same-origin checks still apply.
    insertRequest(
      res,
      meta,
      'idea_decide',
      parsed.data,
      `${parsed.data.decision} ${parsed.data.id}`,
    );
    return true;
  };

  const labels = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/influence/label') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', LABELS_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = influenceLabelParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'influence_label', '(invalid_params)');
      sendError(
        res,
        400,
        'invalid_params',
        'A label takes exactly { kind: finding | thought | opinion, runId, itemId, label: uses | no | unsure }.',
      );
      return true;
    }
    // A label changes nothing about her (it only rates the measuring), so no step-up and no busy
    // check: a second label of the same candidate simply replaces the first. The session, CSRF
    // token and same-origin checks still apply.
    insertRequest(
      res,
      meta,
      'influence_label',
      parsed.data,
      `${parsed.data.label} ${parsed.data.kind} ${parsed.data.itemId} in ${parsed.data.runId}`,
    );
    return true;
  };

  const talk = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/talk/revoke' && route !== 'POST /admin/talk/decide') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', TALK_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    if (route === 'POST /admin/talk/decide') {
      const decided = talkApplicantDecideParamsSchema.safeParse(body.value);
      if (!decided.success) {
        auditRefused(meta, 'talk_applicant_decide', '(invalid_params)');
        sendError(
          res,
          400,
          'invalid_params',
          'A decision takes exactly { personId: discord:<id>, decision: approve | reject | block | undo }.',
        );
        return true;
      }
      // Answering a request to talk: the session, CSRF token and same-origin checks apply.
      insertRequest(res, meta, 'talk_applicant_decide', decided.data, decided.data.personId);
      return true;
    }
    const parsed = talkRevokeParamsSchema.safeParse(body.value);
    if (!parsed.success || !/^[A-Za-z0-9]+$/.test(parsed.data.id)) {
      auditRefused(meta, 'talk_revoke', '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'A revoke takes exactly { id } of a session.');
      return true;
    }
    // Ending a session only takes access away, so no step-up; the session, CSRF token and
    // same-origin checks still apply.
    insertRequest(res, meta, 'talk_revoke', parsed.data, parsed.data.id);
    return true;
  };

  /** The production id of a stored `production_review` request (its params are JSON text). */
  const productionIdOf = (params: string): string | null => {
    try {
      const parsed = productionReviewParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name a production.
      return null;
    }
  };

  /** Whether a review of this production is still waiting for root. */
  const productionWaiting = async (id: string): Promise<boolean> => {
    for (const r of requests.listByAction('production_review', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > PRODUCTION_BUSY_MAX_AGE_MS) continue;
      if (productionIdOf(r.params) !== id) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  /** The title of a stored `production_new` request (its params are JSON text). */
  const newTitleOf = (params: string): string | null => {
    try {
      const parsed = productionNewParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.title : null;
    } catch {
      // Never written by this server; such a row cannot name a title.
      return null;
    }
  };

  /** Whether a new production with this title is still waiting for root (a double submit). */
  const productionNewWaiting = async (title: string): Promise<boolean> => {
    for (const r of requests.listByAction('production_new', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > PRODUCTION_BUSY_MAX_AGE_MS) continue;
      if (newTitleOf(r.params) !== title) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  /** `POST /admin/productions/new`: a video on the owner's own topic. */
  const productionNew = async (
    req: IncomingMessage,
    res: ServerResponse,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', PRODUCTIONS_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = productionNewParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'production_new', '(invalid_params)');
      sendError(
        res,
        400,
        'invalid_params',
        'A new production takes exactly { title, pitch } (a title of 1 to 120 characters, what it should be about in 1 to 600).',
      );
      return true;
    }
    if (await productionNewWaiting(parsed.data.title)) {
      auditRefused(meta, 'production_new', '(busy)');
      sendError(
        res,
        409,
        'busy',
        'A video with this title is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // A new production only starts research on the owner's own topic and publishes nothing, so no
    // step-up, like a review; the session, CSRF token and same-origin checks still apply. Neither
    // the title nor the pitch goes into the audit line (free text of the owner).
    insertRequest(res, meta, 'production_new', parsed.data, '');
    return true;
  };

  const productions = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route === 'POST /admin/productions/new') return productionNew(req, res, meta);
    if (route !== 'POST /admin/productions/review') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', PRODUCTIONS_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = productionReviewParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'production_review', '(invalid_params)');
      sendError(
        res,
        400,
        'invalid_params',
        'A production review takes exactly { id, decision: start | approve | changes | reject, note? } (changes needs a note, at most 2000 characters).',
      );
      return true;
    }
    if (await productionWaiting(parsed.data.id)) {
      auditRefused(meta, 'production_review', `(busy) ${parsed.data.id}`);
      sendError(
        res,
        409,
        'busy',
        'A review of this production is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // Reviewing publishes nothing (starting begins the research of an accepted idea, approving
    // freezes the script, asking for changes sends it back to her, rejecting ends it), so no
    // step-up, like an idea decision; the session, CSRF token
    // and same-origin checks still apply. The note stays out of the audit line.
    insertRequest(
      res,
      meta,
      'production_review',
      parsed.data,
      `${parsed.data.decision} ${parsed.data.id}`,
    );
    return true;
  };

  /** The item id of a stored content request other than `content_new` (its params are JSON text). */
  const contentIdOf = (params: string): string | null => {
    try {
      const json: unknown = JSON.parse(params);
      const parsed = z.object({ id: z.string() }).safeParse(json);
      return parsed.success ? parsed.data.id : null;
    } catch {
      // Never written by this server; such a row cannot name an item.
      return null;
    }
  };

  /** The content actions that name an item; one of them at a time per item waits for root. */
  const CONTENT_ITEM_ACTIONS = [
    'content_decide',
    'content_approve',
    'content_edit',
    'content_publish',
    'content_plan',
    'content_image',
  ] as const satisfies readonly AdminAction[];

  /** Whether a request of this action whose params match is still waiting for root. */
  const waitingFor = async (
    action: AdminAction,
    matches: (params: string) => boolean,
  ): Promise<boolean> => {
    for (const r of requests.listByAction(action, 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > CONTENT_BUSY_MAX_AGE_MS) continue;
      if (!matches(r.params)) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  /** Whether any request about this content item is still waiting for root. */
  const contentWaiting = async (id: string): Promise<boolean> => {
    for (const action of CONTENT_ITEM_ACTIONS)
      if (await waitingFor(action, (p) => contentIdOf(p) === id)) return true;
    return false;
  };

  /** The title of a stored `content_new` request (its params are JSON text). */
  const contentTitleOf = (params: string): string | null => {
    try {
      const parsed = contentNewParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.title : null;
    } catch {
      // Never written by this server; such a row cannot name a title.
      return null;
    }
  };

  /** One content route: what it files, how its params are checked and what the audit line says. */
  interface ContentRoute {
    action: AdminAction;
    usage: string;
    parse: (body: unknown) => { params: unknown; id: string; detail: string } | null;
    /** The largest body (default {@link CONTENT_MAX_BODY_BYTES}). */
    maxBytes?: number;
  }
  const contentRoute = <T extends { id: string }>(
    action: AdminAction,
    schema: z.ZodType<T>,
    usage: string,
    detail: (p: T) => string,
    maxBytes?: number,
  ): ContentRoute => ({
    action,
    usage,
    ...(maxBytes !== undefined ? { maxBytes } : {}),
    parse: (body) => {
      const r = schema.safeParse(body);
      return r.success ? { params: r.data, id: r.data.id, detail: detail(r.data) } : null;
    },
  });
  const CONTENT_ROUTES = new Map<string, ContentRoute>([
    [
      'POST /admin/content/decide',
      contentRoute(
        'content_decide',
        contentDecideParamsSchema,
        'A content decision takes exactly { id, decision: accept | defer | reject | changes | withdraw, note? } (changes needs a note, at most 2000 characters).',
        // The note stays out of the audit line (free text of the owner).
        (p) => `${p.decision} ${p.id}`,
      ),
    ],
    [
      'POST /admin/content/approve',
      contentRoute(
        'content_approve',
        contentApproveParamsSchema,
        'An approval takes exactly { id, versionId, hash } of the version you read (the hash is 64 lowercase hex characters).',
        (p) => `${p.id} ${p.versionId}`,
      ),
    ],
    [
      'POST /admin/content/edit',
      contentRoute(
        'content_edit',
        contentEditParamsSchema,
        'An edit takes exactly { id, baseVersionId, posts: [{ text }], targetUrl?, imageBrief? } (1 to 25 posts of at most 4000 characters).',
        // The text stays out of the audit line.
        (p) => `${p.id} on ${p.baseVersionId}`,
      ),
    ],
    [
      'POST /admin/content/publish',
      contentRoute(
        'content_publish',
        contentPublishParamsSchema,
        'Recording a post takes exactly { id, approvalId, platform: x, url } with the https URL of the post on x.com or twitter.com.',
        (p) => `${p.id} ${p.platform}`,
      ),
    ],
    [
      'POST /admin/content/plan',
      contentRoute(
        'content_plan',
        contentPlanParamsSchema,
        'Planning takes exactly { id, day } with day a local day YYYY-MM-DD, or null to clear it.',
        (p) => `${p.id} ${p.day ?? 'cleared'}`,
      ),
    ],
    [
      'POST /admin/content/image',
      contentRoute(
        'content_image',
        contentImageParamsSchema,
        'A picture takes exactly { id, image: { mime: image/png | image/jpeg | image/webp, data } } with the picture as base64 (at most 1.4 MB), or { id, image: null } to remove it.',
        // The picture stays out of the audit line; its type and size go in.
        (p) =>
          p.image === null
            ? `${p.id} removed`
            : `${p.id} ${p.image.mime} ${String(Math.floor((p.image.data.length * 3) / 4))} bytes`,
        CONTENT_IMAGE_MAX_BODY_BYTES,
      ),
    ],
  ]);

  /**
   * `POST /admin/content/new|decide|approve|edit|publish|plan|image`: the owner's content requests. None
   * needs a step-up: nothing is published by her (the owner posts the approved text by hand and
   * records the URL), an approval only declassifies the exact version the owner read, and every
   * change is a new version or event; the session, CSRF token and same-origin checks still apply.
   * One request per item waits for root at a time.
   */
  const content = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const isNew = route === 'POST /admin/content/new';
    const spec = CONTENT_ROUTES.get(route) ?? null;
    if (!isNew && spec === null) return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', CONTENT_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown(), spec?.maxBytes ?? CONTENT_MAX_BODY_BYTES);
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    if (isNew) {
      const parsed = contentNewParamsSchema.safeParse(body.value);
      if (!parsed.success) {
        auditRefused(meta, 'content_new', '(invalid_params)');
        sendError(
          res,
          400,
          'invalid_params',
          'A new content item takes exactly { kind: post | thread | reply, platforms: [x], title, pitch } (a title of 1 to 120 characters, what it should be about in 1 to 600).',
        );
        return true;
      }
      const title = parsed.data.title;
      if (await waitingFor('content_new', (p) => contentTitleOf(p) === title)) {
        auditRefused(meta, 'content_new', '(busy)');
        sendError(
          res,
          409,
          'busy',
          'An item with this title is already waiting for the server. Wait for its result.',
        );
        return true;
      }
      // Neither the title nor the pitch goes into the audit line (free text of the owner).
      insertRequest(res, meta, 'content_new', parsed.data, parsed.data.kind);
      return true;
    }
    if (spec === null) return false;
    const parsed = spec.parse(body.value);
    if (parsed === null) {
      auditRefused(meta, spec.action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', spec.usage);
      return true;
    }
    if (await contentWaiting(parsed.id)) {
      auditRefused(meta, spec.action, `(busy) ${parsed.id}`);
      sendError(
        res,
        409,
        'busy',
        'A request about this item is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // Pictures of requests root can no longer run leave requests.db before a new one comes in.
    if (spec.action === 'content_image') requests.dropOldImages(IMAGE_REQUEST_KEEP_MS);
    insertRequest(res, meta, spec.action, parsed.params, parsed.detail);
    return true;
  };

  /** The event id of a stored `mind_revert` request (its params are JSON text). */
  const revertEventOf = (params: string): number | null => {
    try {
      const parsed = mindRevertParamsSchema.safeParse(JSON.parse(params));
      return parsed.success ? parsed.data.eventId : null;
    } catch {
      // Never written by this server; such a row cannot name an event.
      return null;
    }
  };

  /** Whether an undo of this event is still waiting for root. */
  const revertWaiting = async (eventId: number): Promise<boolean> => {
    for (const r of requests.listByAction('mind_revert', 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > MIND_REVERT_BUSY_MAX_AGE_MS)
        continue;
      if (revertEventOf(r.params) !== eventId) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  const mind = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/mind/revert') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', MIND_REVERT_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = mindRevertParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'mind_revert', '(invalid_params)');
      sendError(
        res,
        400,
        'invalid_params',
        'Undoing a change of her mind takes exactly { eventId } (a positive whole number).',
      );
      return true;
    }
    const eventId = parsed.data.eventId;
    if (await revertWaiting(eventId)) {
      auditRefused(meta, 'mind_revert', `(busy) event ${String(eventId)}`);
      sendError(
        res,
        409,
        'busy',
        'An undo of this change is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // An undo loses nothing (it is itself an event, which root refuses to undo again only for
    // undos, links and thoughts), so no step-up, like a memory revert; the session, CSRF token and
    // same-origin checks still apply.
    insertRequest(res, meta, 'mind_revert', parsed.data, `event ${String(eventId)}`);
    return true;
  };

  /** One monitor route: what it files, how its params are checked and what the audit line says. */
  interface MonitorRoute {
    action: AdminAction;
    usage: string;
    /** The params, the key one request at a time waits on, and the audit detail (no free text). */
    parse: (body: unknown) => { params: unknown; key: string; detail: string } | null;
    /** The same key of a stored request of this action (its params are JSON text). */
    keyOf: (params: unknown) => string | null;
  }
  const monitorRoute = <T>(
    action: AdminAction,
    schema: z.ZodType<T>,
    usage: string,
    key: (p: T) => string,
    detail: (p: T) => string,
  ): MonitorRoute => ({
    action,
    usage,
    parse: (body) => {
      const r = schema.safeParse(body);
      return r.success ? { params: r.data, key: key(r.data), detail: detail(r.data) } : null;
    },
    keyOf: (params) => {
      const r = schema.safeParse(params);
      return r.success ? key(r.data) : null;
    },
  });
  const MONITOR_ROUTES = new Map<string, MonitorRoute>([
    [
      'POST /admin/mind/transition',
      monitorRoute(
        'mind_transition',
        mindTransitionParamsSchema,
        'Moving a node takes exactly { nodeId, to, from?, reason? } (statuses are lowercase words with _, a reason at most 300 characters).',
        (p) => p.nodeId,
        // The reason stays out of the audit line (free text of the owner).
        (p) => `${p.nodeId} ${p.from ?? '?'} -> ${p.to}`,
      ),
    ],
    [
      'POST /admin/capabilities/decide',
      monitorRoute(
        'capability_decide',
        capabilityDecideParamsSchema,
        'A capability decision takes exactly { id, decision: grant | decline | defer, note? } (a note of at most 500 characters).',
        (p) => p.id,
        // The note stays out of the audit line.
        (p) => `${p.decision} ${p.id}`,
      ),
    ],
    [
      'POST /admin/asks/answer',
      monitorRoute(
        'ask_answer',
        askAnswerParamsSchema,
        'An answer takes exactly { askId, text } (1 to 4000 characters).',
        (p) => p.askId,
        // The answer stays out of the audit line.
        (p) => p.askId,
      ),
    ],
    [
      'POST /admin/mode',
      monitorRoute(
        'mode_set',
        modeSetParamsSchema,
        'A mode change takes exactly { mode?: private | stream | quiet, paused?: true | false, minutes? } with mode or paused (minutes 1 to 10080).',
        // One mode change at a time.
        () => 'mode',
        (p) =>
          [
            p.mode !== undefined ? `mode=${p.mode}` : '',
            p.paused !== undefined ? `paused=${String(p.paused)}` : '',
            p.minutes !== undefined ? `minutes=${String(p.minutes)}` : '',
          ]
            .filter((x) => x !== '')
            .join(' '),
      ),
    ],
    // Since contract 2.43.0: the talk page's voice and invitations, forgetting one memory, and
    // the owner's changes to a person. Like the other monitor moves they need no step-up: the
    // voice and an invitation are undone the same way, and the two that cannot be undone (forget
    // a memory, forget a person) are confirmed on the page (the person by their typed name, which
    // root checks again); the session, CSRF token and same-origin checks still apply. Audit lines
    // carry ids and switches, never a name.
    [
      'POST /admin/talk/voice',
      monitorRoute(
        'talk_applicant_voice',
        talkApplicantVoiceParamsSchema,
        'A voice change takes exactly { personId: discord:<id>, voice: true | false }.',
        (p) => p.personId,
        (p) => `${p.personId} voice=${String(p.voice)}`,
      ),
    ],
    [
      'POST /admin/talk/invite',
      monitorRoute(
        'talk_applicant_invite',
        talkApplicantInviteParamsSchema,
        'An invitation takes exactly { discordId: 15 to 21 digits, name?: 1 to 100 characters, voice?: true | false }.',
        (p) => `discord:${p.discordId}`,
        (p) => `discord:${p.discordId} voice=${String(p.voice ?? false)}`,
      ),
    ],
    [
      'POST /admin/memories/forget',
      monitorRoute(
        'memory_forget',
        memoryForgetParamsSchema,
        'Forgetting a memory takes exactly { id }.',
        (p) => p.id,
        (p) => p.id,
      ),
    ],
    [
      'POST /admin/people/rename',
      monitorRoute(
        'person_rename',
        personRenameParamsSchema,
        'A rename takes exactly { personId, name: 1 to 100 characters }.',
        (p) => p.personId,
        (p) => p.personId,
      ),
    ],
    [
      'POST /admin/people/forget',
      monitorRoute(
        'person_forget',
        personForgetParamsSchema,
        'Forgetting a person takes exactly { personId, confirmName: their current name }.',
        (p) => p.personId,
        (p) => p.personId,
      ),
    ],
  ]);

  /** Whether a request of this monitor route with the same key is still waiting for root. */
  const monitorWaiting = async (spec: MonitorRoute, key: string): Promise<boolean> => {
    for (const r of requests.listByAction(spec.action, 20)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > MONITOR_BUSY_MAX_AGE_MS) continue;
      let json: unknown;
      try {
        json = JSON.parse(r.params);
      } catch {
        // Never written by this server; such a row cannot name a node.
        continue;
      }
      if (spec.keyOf(json) !== key) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && result.value === null) return true;
    }
    return false;
  };

  /**
   * `POST /admin/mind/transition`, `/admin/capabilities/decide`, `/admin/asks/answer` and
   * `/admin/mode`: the owner's moves on the monitor pages. None needs a step-up: a transition is
   * an event of her mind (revertible), a capability decision only records the owner's answer (the
   * capability modules are installed by code), an answer is the owner's own words to her, and a
   * mode change or pause is undone the same way; the session, CSRF token and same-origin checks
   * still apply. One request per node (one mode change) waits for root at a time. Audit lines
   * carry ids, statuses and decisions, never the owner's text.
   */
  const monitor = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const spec = MONITOR_ROUTES.get(route);
    if (spec === undefined) return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', MONITOR_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = spec.parse(body.value);
    if (parsed === null) {
      auditRefused(meta, spec.action, '(invalid_params)');
      sendError(res, 400, 'invalid_params', spec.usage);
      return true;
    }
    if (await monitorWaiting(spec, parsed.key)) {
      auditRefused(meta, spec.action, `(busy) ${parsed.key}`);
      sendError(
        res,
        409,
        'busy',
        'A request about this is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    insertRequest(res, meta, spec.action, parsed.params, parsed.detail);
    return true;
  };

  /** Whether a doctor run is still waiting for root. */
  const doctorWaiting = async (): Promise<boolean> => {
    for (const r of requests.listByAction('doctor_run', 5)) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > DOCTOR_BUSY_MAX_AGE_MS) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && (result.value === null || result.value.status === 'running')) return true;
    }
    return false;
  };

  const doctor = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    if (route !== 'POST /admin/doctor/run') return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', DOCTOR_NOT_CONFIGURED_MESSAGE);
      return true;
    }
    const body = await readJsonBody(req, z.unknown());
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = doctorRunParamsSchema.safeParse(body.value);
    if (!parsed.success) {
      auditRefused(meta, 'doctor_run', '(invalid_params)');
      sendError(res, 400, 'invalid_params', 'A doctor run takes no parameters.');
      return true;
    }
    if (await doctorWaiting()) {
      auditRefused(meta, 'doctor_run', '(busy)');
      sendError(
        res,
        409,
        'busy',
        'A doctor run is already waiting for the server. Wait for its result.',
      );
      return true;
    }
    // The doctor only reads (files, services, the API), so no step-up; the session, CSRF token
    // and same-origin checks still apply.
    insertRequest(res, meta, 'doctor_run', parsed.data, '');
    return true;
  };

  /** Whether a config apply or rollback is still waiting for root (root restarts the daemon). */
  const configWaiting = async (): Promise<boolean> => {
    const pending = [
      ...requests.listByAction('config_apply', 10),
      ...requests.listByAction('config_rollback', 10),
    ];
    for (const r of pending) {
      const created = Date.parse(r.createdAt);
      if (!Number.isFinite(created) || clock.now() - created > CONFIG_BUSY_MAX_AGE_MS) continue;
      if (files === null) return true;
      const result = await files.readResult(r.id);
      if (result.ok && (result.value === null || result.value.status === 'running')) return true;
    }
    return false;
  };

  const refuseBusy = (res: ServerResponse, meta: ClientMeta, action: AdminAction): void => {
    auditRefused(meta, action, '(busy)');
    sendError(
      res,
      409,
      'busy',
      'A config change is already waiting for the server. Wait for its result before sending another.',
    );
  };

  const config = async (
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    meta: ClientMeta,
  ): Promise<boolean> => {
    const historyMatch = /^GET \/admin\/config\/history\/([^/]+)$/.exec(route);
    if (
      route !== 'GET /admin/config/history' &&
      route !== 'POST /admin/config/apply' &&
      route !== 'POST /admin/config/rollback' &&
      historyMatch === null
    )
      return false;
    if (files === null) {
      req.resume();
      sendError(res, 503, 'admin_not_configured', CONFIG_NOT_CONFIGURED_MESSAGE);
      return true;
    }

    if (route === 'GET /admin/config/history') {
      const index = await files.readConfigHistoryIndex();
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
        sendError(res, 400, 'bad_id', 'Not a config history id.');
        return true;
      }
      const version = await files.readConfigHistoryVersion(id);
      if (!version.ok) {
        sendError(res, fsErrorStatus(version.error), version.error.code, version.error.message);
        return true;
      }
      sendJson(res, 200, version.value);
      return true;
    }

    if (route === 'POST /admin/config/apply') {
      const body = await readJsonBody(req, configApplyBody, ADMIN_MAX_PARAMS_BYTES + 64 * 1024);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const note = body.value.note?.trim();
      const parsed = configApplyParamsSchema.safeParse({
        base: body.value.base,
        ...(body.value.changes !== undefined ? { changes: body.value.changes } : {}),
        ...(body.value.yaml !== undefined ? { yaml: body.value.yaml } : {}),
        ...(note !== undefined && note !== '' ? { note } : {}),
      });
      if (!parsed.success) {
        auditRefused(meta, 'config_apply', '(invalid_params)');
        sendError(res, 400, 'invalid_params', issuesText(parsed.error));
        return true;
      }
      const params = parsed.data;
      if (await configWaiting()) {
        refuseBusy(res, meta, 'config_apply');
        return true;
      }
      // Root checks `base` against the live file (stale), validates the result with the daemon's
      // own loader and refuses read-only keys and secret-looking values.
      createRequest(
        res,
        meta,
        'config_apply',
        params,
        body.value.totpCode,
        params.changes !== undefined
          ? `(${String(params.changes.length)} changes)`
          : '(whole file)',
      );
      return true;
    }

    // POST /admin/config/rollback
    const body = await readJsonBody(req, configRollbackBody);
    if (!body.ok) {
      sendError(res, body.error.status, 'bad_request', body.error.message);
      return true;
    }
    const parsed = configRollbackParamsSchema.safeParse({
      historyId: body.value.historyId,
      base: body.value.base,
    });
    if (!parsed.success) {
      auditRefused(meta, 'config_rollback', '(invalid_params)');
      sendError(res, 400, 'invalid_params', issuesText(parsed.error));
      return true;
    }
    const params = parsed.data;
    const version = await files.readConfigHistoryVersion(params.historyId);
    if (!version.ok) {
      sendError(res, fsErrorStatus(version.error), version.error.code, version.error.message);
      return true;
    }
    if (await configWaiting()) {
      refuseBusy(res, meta, 'config_rollback');
      return true;
    }
    createRequest(
      res,
      meta,
      'config_rollback',
      params,
      body.value.totpCode,
      `to ${params.historyId}`,
    );
    return true;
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
      route !== 'POST /admin/persona/epoch' &&
      route !== 'POST /admin/persona/epoch/revert' &&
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

    if (route === 'POST /admin/persona/epoch') {
      const body = await readJsonBody(req, epochNewBody);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const parsed = personaEpochNewParamsSchema.safeParse({ name: body.value.name });
      if (!parsed.success) {
        auditRefused(meta, 'persona_epoch_new', '(invalid_params)');
        sendError(res, 400, 'invalid_params', issuesText(parsed.error));
        return true;
      }
      // Root compares the name with the live persona and refuses a stale one.
      createRequest(
        res,
        meta,
        'persona_epoch_new',
        parsed.data,
        body.value.totpCode,
        `for ${JSON.stringify(parsed.data.name)}`,
      );
      return true;
    }

    if (route === 'POST /admin/persona/epoch/revert') {
      const body = await readJsonBody(req, epochRevertBody);
      if (!body.ok) {
        sendError(res, body.error.status, 'bad_request', body.error.message);
        return true;
      }
      const parsed = personaEpochRevertParamsSchema.safeParse({ epochId: body.value.epochId });
      if (!parsed.success) {
        auditRefused(meta, 'persona_epoch_revert', '(invalid_params)');
        sendError(res, 400, 'invalid_params', issuesText(parsed.error));
        return true;
      }
      // Root refuses it when another epoch, or none, is active.
      createRequest(
        res,
        meta,
        'persona_epoch_revert',
        parsed.data,
        body.value.totpCode,
        `of ${JSON.stringify(parsed.data.epochId)}`,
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
      if (await releases(req, res, route, meta)) return;
      if (await voicelab(req, res, route, meta)) return;
      if (await backup(req, res, route, meta)) return;
      if (await promises(req, res, route, meta)) return;
      if (await memories(req, res, route, meta)) return;
      if (await config(req, res, route, meta)) return;
      if (await merges(req, res, route, meta)) return;
      if (await ideas(req, res, route, meta)) return;
      if (await labels(req, res, route, meta)) return;
      if (await talk(req, res, route, meta)) return;
      if (await productions(req, res, route, meta)) return;
      if (await content(req, res, route, meta)) return;
      if (await mind(req, res, route, meta)) return;
      if (await monitor(req, res, route, meta)) return;
      if (await doctor(req, res, route, meta)) return;

      if (route === 'GET /admin/requests') {
        const q = listQuery.safeParse(Object.fromEntries(url.searchParams));
        if (!q.success) {
          sendError(res, 400, 'bad_request', 'invalid query');
          return;
        }
        const rows =
          q.data.action === undefined
            ? requests.list(q.data.limit)
            : requests.listByAction(q.data.action, q.data.limit);
        const items = await Promise.all(rows.map(view));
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
        p === '/admin/persona/epoch' ||
        p === '/admin/persona/epoch/revert' ||
        p === '/admin/releases' ||
        p === '/admin/releases/refresh' ||
        p === '/admin/update' ||
        p === '/admin/backup/run' ||
        p === '/admin/backup/check' ||
        p === '/admin/backup/restore-test' ||
        p === '/admin/promises/close' ||
        p === '/admin/promises/drop' ||
        p === '/admin/memories/revert' ||
        p === '/admin/merges/apply' ||
        p === '/admin/merges/reject' ||
        p === '/admin/ideas/decide' ||
        p === '/admin/productions/review' ||
        p === '/admin/productions/new' ||
        p === '/admin/content/new' ||
        p === '/admin/content/decide' ||
        p === '/admin/content/approve' ||
        p === '/admin/content/edit' ||
        p === '/admin/content/publish' ||
        p === '/admin/content/plan' ||
        p === '/admin/content/image' ||
        p === '/admin/mind/revert' ||
        p === '/admin/mind/transition' ||
        p === '/admin/capabilities/decide' ||
        p === '/admin/asks/answer' ||
        p === '/admin/mode' ||
        p === '/admin/talk/revoke' ||
        p === '/admin/talk/decide' ||
        p === '/admin/talk/voice' ||
        p === '/admin/talk/invite' ||
        p === '/admin/memories/forget' ||
        p === '/admin/people/rename' ||
        p === '/admin/people/forget' ||
        p === '/admin/doctor/run' ||
        p === '/admin/config/apply' ||
        p === '/admin/config/rollback' ||
        p === '/admin/config/history' ||
        p.startsWith('/admin/config/history/') ||
        p === '/admin/requests' ||
        p.startsWith('/admin/requests/');
      if (known) sendError(res, 405, 'method_not_allowed', 'method not allowed');
      else sendError(res, 404, 'not_found', 'not found');
    },
  };
}
