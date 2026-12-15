import { z } from 'zod';

/*
 * zod mirror of yuki-core's admin contracts (contract 2.7.0): `contracts/admin-request.schema.json`,
 * `persona-apply-params.schema.json`, `persona-rollback-params.schema.json`,
 * `update-params.schema.json`, `admin-result.schema.json`, `persona-history.schema.json` and
 * `releases.schema.json`. A test checks this mirror against the copied JSON Schemas. Root
 * re-validates every request; this is the web's own gate.
 */

/** A persona file name: top level, Markdown or YAML. */
export const PERSONA_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:md|ya?ml)$/;
/** Largest persona file accepted, in bytes (UTF-8). */
export const PERSONA_MAX_FILE_BYTES = 256 * 1024;
/** Largest `params` of an admin request, in bytes (UTF-8 JSON). */
export const ADMIN_MAX_PARAMS_BYTES = 2 * 1024 * 1024;
/** Admin request ids: lowercase UUID v4 (they name result files). */
export const ADMIN_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** Persona history version ids, e.g. `20261215T143005Z-1a2b3c`. */
export const PERSONA_HISTORY_ID = /^\d{8}T\d{6}Z-[0-9a-f]{6}$/;
/** A release tag, e.g. `v0.3.0`. */
export const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;
/** Most files in one `persona_apply`. */
export const PERSONA_MAX_FILES = 20;
/** Longest note of a `persona_apply`. */
export const PERSONA_MAX_NOTE = 200;

const iso = z.iso.datetime({ offset: true });
const personaFileName = z.string().regex(PERSONA_FILE_NAME);
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
const personaBase = z.record(personaFileName, sha256Hex);

/** One file of a `persona_apply`: the full new content. */
export const personaFileSchema = z.strictObject({
  name: personaFileName,
  content: z.string().refine((t) => Buffer.byteLength(t, 'utf8') <= PERSONA_MAX_FILE_BYTES, {
    error: `larger than ${String(PERSONA_MAX_FILE_BYTES)} bytes`,
  }),
});

/** `persona_apply` params: changed or new files in full, and the live set they were edited against. */
export const personaApplyParamsSchema = z.strictObject({
  files: z.array(personaFileSchema).min(1).max(PERSONA_MAX_FILES),
  base: personaBase,
  note: z.string().max(PERSONA_MAX_NOTE).optional(),
});
export type PersonaApplyParams = z.infer<typeof personaApplyParamsSchema>;

/** `persona_rollback` params: the history version to restore and the live set it was chosen against. */
export const personaRollbackParamsSchema = z.strictObject({
  historyId: z.string().regex(PERSONA_HISTORY_ID),
  base: personaBase,
});
export type PersonaRollbackParams = z.infer<typeof personaRollbackParamsSchema>;

/** `update` params: the release to install (root checks it against its own release list). */
export const updateParamsSchema = z.strictObject({ tag: z.string().regex(RELEASE_TAG) });
export type UpdateParams = z.infer<typeof updateParamsSchema>;

/** Admin request actions. */
export const adminActionSchema = z.enum([
  'persona_apply',
  'persona_rollback',
  'update',
  'refresh_releases',
]);
export type AdminAction = z.infer<typeof adminActionSchema>;

/** One row of the `requests` table, with `params` parsed, exactly as root reads it. */
export const adminRequestSchema = z.strictObject({
  id: z.string().regex(ADMIN_REQUEST_ID),
  action: adminActionSchema,
  params: z.unknown(),
  requested_by: z.literal('owner'),
  created_at: iso,
  status: z.literal('pending'),
});

/** Result codes of an admin request. */
export const adminResultCodeSchema = z.enum([
  'ok',
  'stale',
  'invalid_persona',
  'invalid_request',
  'unknown_action',
  'not_owner',
  'expired',
  'unknown_history',
  'install_failed',
  'not_supported',
  'unknown_tag',
  'not_newer',
  'not_installable',
  'busy',
  'update_failed',
  'rolled_back',
]);

/** Root's result of one admin request (`<admin_dir>/results/<id>.json`). */
export const adminResultSchema = z.strictObject({
  id: z.string().regex(ADMIN_REQUEST_ID),
  action: z.string(),
  /** `running`: an update in progress; the installer replaces it with the final result. */
  status: z.enum(['applied', 'refused', 'failed', 'expired', 'running']),
  code: adminResultCodeSchema,
  message: z.string(),
  processedAt: iso,
  historyId: z.string().regex(PERSONA_HISTORY_ID).optional(),
  changed: z.array(personaFileName).optional(),
  removed: z.array(personaFileName).optional(),
  problems: z.array(z.string()).optional(),
  restarted: z.boolean().optional(),
  /** update: the release before. */
  from: z.string().optional(),
  /** update: the release asked for. */
  to: z.string().optional(),
  /** update: the installer steps that ran. */
  steps: z.array(z.strictObject({ name: z.string(), ok: z.boolean() })).optional(),
  /** update: the doctor run after installing (before any rollback). */
  doctor: z.strictObject({ passed: z.number().int(), failed: z.array(z.string()) }).optional(),
  /** update: the previous release was restored. */
  rolledBack: z.boolean().optional(),
});
export type AdminResult = z.infer<typeof adminResultSchema>;

/** `<admin_dir>/persona-history/index.json`: saved persona versions, newest first. */
export const personaHistorySchema = z.strictObject({
  versions: z.array(
    z.strictObject({
      id: z.string().regex(PERSONA_HISTORY_ID),
      createdAt: iso,
      requestId: z.string().regex(ADMIN_REQUEST_ID),
      action: z.string(),
      files: z.array(
        z.strictObject({ name: personaFileName, sha256: sha256Hex, bytes: z.number().int() }),
      ),
    }),
  ),
});
export type PersonaHistory = z.infer<typeof personaHistorySchema>;

/** One release of yuki-core in root's list. */
export const releaseSchema = z.strictObject({
  tag: z.string().regex(RELEASE_TAG),
  version: z.string(),
  publishedAt: iso,
  /** Markdown release notes: render sanitized. */
  notes: z.string(),
  /** The yuki-web version the release pins. */
  web: z.string().nullable(),
  installable: z.boolean(),
});
export type Release = z.infer<typeof releaseSchema>;

/** `<admin_dir>/releases.json`: root's release list (newest first), fetched by root itself. */
export const releasesSchema = z.strictObject({
  fetchedAt: iso,
  installed: z.strictObject({ core: z.string(), web: z.string().nullable() }),
  releases: z.array(releaseSchema),
  error: z.string().optional(),
});
export type Releases = z.infer<typeof releasesSchema>;
