import { z } from 'zod';

/*
 * zod mirror of yuki-core's admin contracts (contract 2.35.0): `contracts/admin-request.schema.json`,
 * `persona-apply-params.schema.json`, `persona-rollback-params.schema.json`,
 * `update-params.schema.json`, `admin-result.schema.json`, `persona-history.schema.json`,
 * `releases.schema.json`, `voicelab-params.schema.json`, `voicelab-variants.schema.json`,
 * `persona-epoch-new-params.schema.json` and `persona-epoch-revert-params.schema.json`, and the
 * `backup_run` action (its params are exactly `{}`; the contract has no schema file for them), and
 * `promise-action-params.schema.json` (`promise_close` / `promise_drop`) and
 * `memory-revert-params.schema.json` (`memory_revert`), and `config-apply-params.schema.json`,
 * `config-rollback-params.schema.json` and `config-history.schema.json` (the config editor), and
 * `merge-action-params.schema.json` (`merge_apply` / `merge_reject`) and the `doctor_run` action
 * (its params are exactly `{}`), `idea-decide-params.schema.json` (`idea_decide`),
 * `production-review-params.schema.json` (`production_review`),
 * `production-new-params.schema.json` (`production_new`), and
 * `mind-revert-params.schema.json` (`mind_revert`), and
 * `influence-label-params.schema.json` (`influence_label`), and
 * `talk-revoke-params.schema.json` (`talk_revoke`), and the content actions of contract 2.34.0
 * (`content-new-params.schema.json`, `content-decide-params.schema.json`,
 * `content-approve-params.schema.json`, `content-edit-params.schema.json` and
 * `content-publish-params.schema.json`), and the monitor actions of contract 2.35.0
 * (`mind-transition-params.schema.json`, `capability-decide-params.schema.json`,
 * `ask-answer-params.schema.json` and `mode-set-params.schema.json`). A test
 * checks this mirror against the copied JSON Schemas. Root re-validates every request; this is
 * the web's own gate.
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
/** A local time of a voicelab span, `YYYY-MM-DD HH:MM`. */
export const VOICELAB_LOCAL_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
/** A promise id as `promise_close` / `promise_drop` take it. */
export const PROMISE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A memory id as `memory_revert` takes it. */
export const MEMORY_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A merge proposal id as `merge_apply` / `merge_reject` take it. */
export const MERGE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A video idea's node id as `idea_decide` takes it. */
export const IDEA_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A production id as `production_review` takes it. */
export const PRODUCTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The longest note of a `production_review`. */
export const PRODUCTION_NOTE_MAX = 2000;
/** The longest title of a `production_new`. */
export const PRODUCTION_TITLE_MAX = 120;
/** The longest pitch ("what it should be about") of a `production_new`. */
export const PRODUCTION_PITCH_MAX = 600;
/** The largest mind event id `mind_revert` takes (the contract's bound: a safe integer). */
export const MIND_EVENT_ID_MAX = Number.MAX_SAFE_INTEGER;
/** Config history version ids, e.g. `20261215T143005Z-1a2b3c`. */
export const CONFIG_HISTORY_ID = /^\d{8}T\d{6}Z-[0-9a-f]{6}$/;
/** Most changes in one `config_apply`. */
export const CONFIG_MAX_CHANGES = 200;
/** Deepest key path of one config change. */
export const CONFIG_MAX_PATH = 12;
/** Longest key of a config change path. */
export const CONFIG_MAX_KEY = 100;
/** Largest whole config file a `config_apply` may send, in characters. */
export const CONFIG_MAX_YAML = 200_000;
/** Highest revision number a `memory_revert` may name. */
export const MEMORY_MAX_REV = 1_000_000;
/** A voicelab variant id. */
export const VOICELAB_VARIANT_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** Most variants in one voicelab run. */
export const VOICELAB_MAX_VARIANTS = 6;
/** Most samples per variant and turn. */
export const VOICELAB_MAX_SAMPLES = 3;
/** Highest spend cap of one voicelab run, in USD. */
export const VOICELAB_MAX_USD = 20;
/** Most files in one `persona_apply`. */
export const PERSONA_MAX_FILES = 20;
/** Longest note of a `persona_apply`. */
export const PERSONA_MAX_NOTE = 200;
/** Longest persona name a `persona_epoch_new` may confirm. */
export const PERSONA_NAME_MAX = 40;
/** Longest epoch id a `persona_epoch_revert` may name. */
export const EPOCH_ID_MAX = 40;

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
  'voicelab_estimate',
  'voicelab_run',
  'persona_epoch_new',
  'persona_epoch_revert',
  'backup_run',
  'backup_check',
  'backup_restore_test',
  'promise_close',
  'promise_drop',
  'memory_revert',
  'config_apply',
  'config_rollback',
  'merge_apply',
  'merge_reject',
  'doctor_run',
  'idea_decide',
  'influence_label',
  'production_review',
  'production_new',
  'mind_revert',
  'talk_revoke',
  'talk_applicant_decide',
  'content_new',
  'content_decide',
  'content_approve',
  'content_edit',
  'content_publish',
  'mind_transition',
  'content_plan',
  'content_image',
  'capability_decide',
  'ask_answer',
  'mode_set',
  'talk_applicant_voice',
  'talk_applicant_invite',
  'memory_forget',
  'person_rename',
  'person_forget',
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
  'voicelab_failed',
  'no_epoch',
  'epoch_failed',
  'backup_failed',
  'unknown_promise',
  'promise_failed',
  'unknown_memory',
  'memory_failed',
  'invalid_config',
  'read_only_key',
  'secret_value',
  'unknown_merge',
  'merge_failed',
  'unknown_idea',
  'idea_failed',
  'unknown_production',
  'production_failed',
  'unknown_event',
  'not_revertible',
  'revert_failed',
  'unknown_candidate',
  'label_failed',
  'unknown_person',
  'not_found',
  'talk_failed',
  'unknown_content',
  'not_allowed',
  'content_failed',
  'invalid_transition',
  'mind_failed',
  // Contract 2.43.0: the talk page's voice and invitations, and the owner's changes to people.
  'not_approved',
  'listed',
  'exists',
  'blocked',
  'invited',
  'owner',
  'name_mismatch',
  'people_failed',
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
  /** update: the doctor run after installing (before any rollback); doctor_run: its summary. */
  doctor: z.strictObject({ passed: z.number().int(), failed: z.array(z.string()) }).optional(),
  /** update / config_apply / config_rollback: the previous release or config was restored. */
  rolledBack: z.boolean().optional(),
  /** doctor_run: every check root ran, with its detail (never a secret). */
  checks: z
    .array(
      z.strictObject({
        name: z.string(),
        ok: z.boolean(),
        warn: z.boolean().optional(),
        detail: z.string().optional(),
      }),
    )
    .optional(),
  /** config_apply / config_rollback: the keys that changed (no values). */
  paths: z.array(z.string()).optional(),
  /** config_apply / config_rollback: old keys the new file still uses. */
  deprecations: z.array(z.string()).optional(),
  /** voicelab_estimate / voicelab_run: the estimate and the run. */
  voicelab: z
    .strictObject({
      turns: z.number().int().optional(),
      estimate: z
        .strictObject({ calls: z.number().int(), usd: z.number(), unpriced: z.array(z.string()) })
        .optional(),
      /** The run's name; its files are in `<admin_dir>/voicelab/<request id>/`. */
      run: z.string().optional(),
      costUsd: z.number().optional(),
    })
    .optional(),
  /** persona_epoch_new / persona_epoch_revert: what changed. */
  epoch: z
    .strictObject({
      id: z.string(),
      startedAt: iso,
      name: z.string(),
      /** Memories archived (new) or restored (revert). */
      memories: z.number().int(),
      /** Share pool items archived or restored. */
      shares: z.number().int(),
      /** Note files moved to the archive or back. */
      notes: z.number().int(),
      /** revert: archived notes left in the archive because a note with that path exists now. */
      kept: z.array(z.string()).optional(),
    })
    .optional(),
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

/**
 * `voicelab_estimate` / `voicelab_run` params: a replay of the owner's DM over one local day
 * with the chosen variants, and optionally persona files that replace the live ones for this
 * run only.
 */
export const voicelabParamsSchema = z.strictObject({
  /** Local time. */
  from: z.string().regex(VOICELAB_LOCAL_TIME),
  to: z.string().regex(VOICELAB_LOCAL_TIME),
  variants: z.array(z.string().regex(VOICELAB_VARIANT_ID)).min(1).max(VOICELAB_MAX_VARIANTS),
  samples: z.number().int().min(1).max(VOICELAB_MAX_SAMPLES),
  /** Spend cap of the run. */
  maxUsd: z.number().positive().max(VOICELAB_MAX_USD),
  persona: z.array(personaFileSchema).max(PERSONA_MAX_FILES).optional(),
});
export type VoicelabParams = z.infer<typeof voicelabParamsSchema>;

/** `<admin_dir>/voicelab/variants.json`: the voicelab variants a run may use. */
export const voicelabVariantsSchema = z.strictObject({
  variants: z.array(z.strictObject({ id: z.string(), model: z.string() })),
});
export type VoicelabVariants = z.infer<typeof voicelabVariantsSchema>;

/**
 * `persona_epoch_new` params: the live persona's name (its character.md title) the owner
 * confirmed. Root refuses the request as `stale` when the live persona has another name.
 */
export const personaEpochNewParamsSchema = z.strictObject({
  name: z.string().min(1).max(PERSONA_NAME_MAX),
});
export type PersonaEpochNewParams = z.infer<typeof personaEpochNewParamsSchema>;

/**
 * `persona_epoch_revert` params: the active epoch the owner chose to revert. Root refuses it as
 * `stale` when another epoch is active, and as `no_epoch` when none is.
 */
export const personaEpochRevertParamsSchema = z.strictObject({
  epochId: z.string().min(1).max(EPOCH_ID_MAX),
});
export type PersonaEpochRevertParams = z.infer<typeof personaEpochRevertParamsSchema>;

/**
 * `backup_run` params: exactly an empty object. Root starts `yukictl backup run` in the
 * background and answers at once; the backup's own outcome shows in `GET /api/v1/backup` and in
 * the activity log.
 */
export const backupRunParamsSchema = z.strictObject({});
export type BackupRunParams = z.infer<typeof backupRunParamsSchema>;

/**
 * `promise_close` / `promise_drop` params: the promise's id. Closing marks it kept; dropping
 * archives it (kept in the database, no longer open). Root answers `unknown_promise` when no open
 * promise has that id. Neither restarts the daemon.
 */
export const promiseActionParamsSchema = z.strictObject({
  id: z.string().regex(PROMISE_ID),
});
export type PromiseActionParams = z.infer<typeof promiseActionParamsSchema>;

/**
 * `memory_revert` params: the memory and the revision to restore. Root answers `unknown_memory`
 * when there is no such memory or revision and `memory_failed` when the memory store refuses it
 * (its own code leads the message, e.g. `rewrite_loses_lessons`). The revert is a new revision,
 * so nothing is lost, and it does not restart the daemon.
 */
export const memoryRevertParamsSchema = z.strictObject({
  id: z.string().regex(MEMORY_ID),
  rev: z.number().int().min(1).max(MEMORY_MAX_REV),
});
export type MemoryRevertParams = z.infer<typeof memoryRevertParamsSchema>;

const configPath = z
  .array(
    z.union([
      z.string().min(1).max(CONFIG_MAX_KEY),
      z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    ]),
  )
  .min(1)
  .max(CONFIG_MAX_PATH);

/** One change of a `config_apply`: set a key to a value, or remove it. */
export const configChangeSchema = z.union([
  z.strictObject({ path: configPath, value: z.unknown() }),
  z.strictObject({ path: configPath, remove: z.literal(true) }),
]);
export type ConfigChange = z.infer<typeof configChangeSchema>;

/**
 * `config_apply` params: the hash of the live file the edit was made against, and either key
 * changes (root splices them into the text, so comments stay) or the whole new file, never both.
 */
export const configApplyParamsSchema = z
  .strictObject({
    base: sha256Hex,
    changes: z.array(configChangeSchema).min(1).max(CONFIG_MAX_CHANGES).optional(),
    yaml: z.string().min(1).max(CONFIG_MAX_YAML).optional(),
    note: z.string().max(PERSONA_MAX_NOTE).optional(),
  })
  .refine((p) => (p.changes === undefined) !== (p.yaml === undefined), {
    error: 'send exactly one of changes and yaml',
  });
export type ConfigApplyParams = z.infer<typeof configApplyParamsSchema>;

/** `config_rollback` params: the saved version to restore and the live file's hash. */
export const configRollbackParamsSchema = z.strictObject({
  historyId: z.string().regex(CONFIG_HISTORY_ID),
  base: sha256Hex,
});
export type ConfigRollbackParams = z.infer<typeof configRollbackParamsSchema>;

/** `<admin_dir>/config-history/index.json`: saved config versions, newest first. */
export const configHistorySchema = z.strictObject({
  versions: z.array(
    z.strictObject({
      id: z.string().regex(CONFIG_HISTORY_ID),
      createdAt: iso,
      requestId: z.string().regex(ADMIN_REQUEST_ID),
      action: z.string(),
      sha256: sha256Hex,
      /** The keys the change after it touched. */
      paths: z.array(z.string()),
      note: z.string().optional(),
    }),
  ),
});
export type ConfigHistory = z.infer<typeof configHistorySchema>;

/**
 * `merge_apply` / `merge_reject` params: the merge proposal's id. Applying merges the proposal's
 * source memory into its target (the target gets a new revision, the source is archived), so it
 * can be undone from the memory's history; rejecting marks the pair so it is not proposed again.
 * Root answers `unknown_merge` when no open proposal has that id and `merge_failed` when the
 * memory store refuses it. Neither restarts the daemon.
 */
export const mergeActionParamsSchema = z.strictObject({
  id: z.string().regex(MERGE_ID),
});
export type MergeActionParams = z.infer<typeof mergeActionParamsSchema>;

/**
 * `doctor_run` params: exactly an empty object. Root runs the same checks as
 * `sudo yukictl doctor` and answers when they finish, with every check in `checks`.
 */
export const doctorRunParamsSchema = z.strictObject({});
export type DoctorRunParams = z.infer<typeof doctorRunParamsSchema>;

/** What the owner decides about one of her video ideas. */
export const IDEA_DECISIONS = ['accept', 'defer', 'decline'] as const;

/**
 * `idea_decide` params: the idea's node id and the owner's decision. Accepting makes the idea one
 * of her projects (nothing is produced automatically), deferring keeps it open for later, and
 * declining closes it. Root answers `unknown_idea` when no open idea has that id and
 * `idea_failed` when the mind store refuses it. It does not restart the daemon.
 */
export const ideaDecideParamsSchema = z.strictObject({
  id: z.string().regex(IDEA_ID),
  decision: z.enum(IDEA_DECISIONS),
});
export type IdeaDecideParams = z.infer<typeof ideaDecideParamsSchema>;

/** What kind of mind item an influence candidate is about. */
export const INFLUENCE_KINDS = ['finding', 'thought', 'opinion'] as const;
/** The owner's labels on an influence candidate. */
export const INFLUENCE_LABELS = ['uses', 'no', 'unsure'] as const;
/** The reply run of a candidate. */
export const INFLUENCE_RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The item of a candidate: a node id, a thought id, or an opinion statement `<node>@<time>`. */
export const INFLUENCE_ITEM_ID = /^[A-Za-z0-9_:.@-]{1,120}$/;

/**
 * `influence_label` params: the owner labels one influence candidate (whether the reply of `runId`
 * demonstrably used the finding, thought or opinion statement `itemId`). Root answers
 * `unknown_candidate` when the reply had no such candidate and `label_failed` when it could not be
 * stored. A label changes nothing about her and does not restart the daemon.
 */
export const influenceLabelParamsSchema = z.strictObject({
  kind: z.enum(INFLUENCE_KINDS),
  runId: z.string().regex(INFLUENCE_RUN_ID),
  itemId: z.string().regex(INFLUENCE_ITEM_ID),
  label: z.enum(INFLUENCE_LABELS),
});
export type InfluenceLabelParams = z.infer<typeof influenceLabelParamsSchema>;

/** `talk_revoke` params: one talk page session to end. */
export const talkRevokeParamsSchema = z.strictObject({ id: z.string().min(1).max(64) });
export type TalkRevokeParams = z.infer<typeof talkRevokeParamsSchema>;

/**
 * `talk_applicant_decide` params (contract 2.40.0): let a request to talk in, turn it down, or
 * block it; since 2.43.0 also `undo` (a decided request waits again, without her voice; an
 * invitation nobody used yet is withdrawn).
 */
export const talkApplicantDecideParamsSchema = z.strictObject({
  personId: z.string().regex(/^discord:\d{15,21}$/),
  decision: z.enum(['approve', 'reject', 'block', 'undo']),
});
export type TalkApplicantDecideParams = z.infer<typeof talkApplicantDecideParamsSchema>;

/**
 * `talk_applicant_voice` params (contract 2.43.0): give an approved request her voice, or take it
 * away. Root refuses `not_approved` (not approved) and `not_found`.
 */
export const talkApplicantVoiceParamsSchema = z.strictObject({
  personId: z.string().regex(/^discord:\d{15,21}$/),
  voice: z.boolean(),
});
export type TalkApplicantVoiceParams = z.infer<typeof talkApplicantVoiceParamsSchema>;

/**
 * `talk_applicant_invite` params (contract 2.43.0): invite a Discord account by its numeric id
 * before it asks. Root refuses `listed`, `exists`, `blocked` and `invited`.
 */
export const talkApplicantInviteParamsSchema = z.strictObject({
  discordId: z.string().regex(/^\d{15,21}$/),
  name: z.string().trim().min(1).max(100).optional(),
  voice: z.boolean().optional(),
});
export type TalkApplicantInviteParams = z.infer<typeof talkApplicantInviteParamsSchema>;

/**
 * `memory_forget` params (contract 2.43.0): forget one memory entry for good (its text and
 * revisions overwritten, its mind node gone). Root refuses `unknown_memory`; `memory_failed`.
 */
export const memoryForgetParamsSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
});
export type MemoryForgetParams = z.infer<typeof memoryForgetParamsSchema>;

/** A person id as the core gives it (`discord:<id>`, …); never one that reads as an option. */
const PERSON_ID = /^[a-z][a-z0-9_]{0,30}:[A-Za-z0-9_.:-]{1,100}$/;

/** `person_rename` params (contract 2.43.0): the name she knows a person by. */
export const personRenameParamsSchema = z.strictObject({
  personId: z.string().regex(PERSON_ID),
  name: z.string().trim().min(1).max(100),
});
export type PersonRenameParams = z.infer<typeof personRenameParamsSchema>;

/**
 * `person_forget` params (contract 2.43.0): forget a person as their own talk-page deletion does.
 * `confirmName` must be their current name (`name_mismatch`); the owner is refused (`owner`).
 */
export const personForgetParamsSchema = z.strictObject({
  personId: z.string().regex(PERSON_ID),
  confirmName: z.string().min(1).max(100),
});
export type PersonForgetParams = z.infer<typeof personForgetParamsSchema>;

/** What the owner decides about a production: start an accepted idea, or review its script. */
export const PRODUCTION_DECISIONS = ['start', 'approve', 'changes', 'reject'] as const;

/**
 * `production_review` params: the production's id, the owner's decision and an optional note.
 * Starting moves an accepted idea (waiting for the owner, or deferred) to research: nothing is
 * researched for a video before the owner starts it. Approving freezes the revision in review, asking for changes sends the note back to her for the
 * next revision (so `changes` needs a note that is not blank; root refuses it without one), and
 * rejecting ends the production. Root answers `unknown_production` when there is no such
 * production, `production_failed` when the productions store refuses it, and `invalid_request`
 * for a decision the production's state does not allow. It does not restart the daemon.
 */
export const productionReviewParamsSchema = z
  .strictObject({
    id: z.string().regex(PRODUCTION_ID),
    decision: z.enum(PRODUCTION_DECISIONS),
    note: z.string().max(PRODUCTION_NOTE_MAX).optional(),
  })
  .refine((p) => p.decision !== 'changes' || (p.note !== undefined && p.note.trim() !== ''), {
    error: 'asking for changes needs a note',
  });
export type ProductionReviewParams = z.infer<typeof productionReviewParamsSchema>;

/**
 * `production_new` params: a video on the owner's own topic, its title and what it should be
 * about. Root starts the production and its research at once and answers
 * `production <id>: researching`; `production_failed` when the productions store refuses it. It
 * does not restart the daemon.
 */
export const productionNewParamsSchema = z.strictObject({
  title: z.string().min(1).max(PRODUCTION_TITLE_MAX),
  pitch: z.string().min(1).max(PRODUCTION_PITCH_MAX),
});
export type ProductionNewParams = z.infer<typeof productionNewParamsSchema>;

/**
 * `mind_revert` params: the id of one mind event to undo. A change gets its previous values back
 * and a creation archives the node; the undo is itself a `reverted` event. Root answers
 * `unknown_event` when there is no such event, `not_revertible` for an undo, a link or a thought
 * (or an event that kept no previous values), and `revert_failed` when the mind command fails. It
 * does not restart the daemon.
 */
export const mindRevertParamsSchema = z.strictObject({
  eventId: z.number().int().positive().max(MIND_EVENT_ID_MAX),
});
export type MindRevertParams = z.infer<typeof mindRevertParamsSchema>;

/** A content item, version or approval id as the content actions take it. */
export const CONTENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The kinds the owner can start as a new content item (videos start on the Productions page). */
export const CONTENT_NEW_KINDS = ['post', 'thread', 'reply'] as const;
/** The platforms a content item can target. */
export const CONTENT_PLATFORMS = ['x'] as const;
/** The longest title of a `content_new`. */
export const CONTENT_TITLE_MAX = 120;
/** The longest pitch of a `content_new`. */
export const CONTENT_PITCH_MAX = 600;
/** What the owner decides about a content item. */
export const CONTENT_DECISIONS = ['accept', 'defer', 'reject', 'changes', 'withdraw'] as const;
/** The longest note of a `content_decide`. */
export const CONTENT_NOTE_MAX = 2000;
/** Most posts in one version (a thread). */
export const CONTENT_MAX_POSTS = 25;
/** Longest text of one post the owner can send (the length check against X's limit is the core's). */
export const CONTENT_POST_MAX = 4000;
/** Longest target URL (the post a reply answers). */
export const CONTENT_URL_MAX = 2048;
/** Longest image brief. */
export const CONTENT_IMAGE_BRIEF_MAX = 1000;
/** A publication URL: a post on X, https on x.com or twitter.com. */
export const CONTENT_PUBLISH_URL = /^https:\/\/(?:x\.com|twitter\.com)\/\S+$/;
/** The hosts a publication URL may have. */
export const CONTENT_PUBLISH_HOSTS = ['x.com', 'twitter.com'] as const;

const contentId = z.string().regex(CONTENT_ID);
const contentPlatforms = z.array(z.enum(CONTENT_PLATFORMS)).min(1).max(1);

/**
 * `content_new` params: a content item on the owner's own topic (a post, thread or reply for X),
 * its title and what it should be about. Root answers `content <id>: drafting` (the owner asked,
 * so she drafts it), `content_failed` when the mind store refuses it. It does not restart the
 * daemon.
 */
export const contentNewParamsSchema = z.strictObject({
  kind: z.enum(CONTENT_NEW_KINDS),
  platforms: contentPlatforms,
  title: z.string().min(1).max(CONTENT_TITLE_MAX),
  pitch: z.string().min(1).max(CONTENT_PITCH_MAX),
});
export type ContentNewParams = z.infer<typeof contentNewParamsSchema>;

/**
 * `content_decide` params: the item, the owner's decision and an optional note. Accepting starts
 * drafting an idea, deferring keeps it for later, rejecting ends it, asking for changes sends the
 * note back to her for the next version (so `changes` needs a note that is not blank), and
 * withdrawing revokes an approval (the item waits for review again). Root answers
 * `unknown_content`, `not_allowed` for a decision the item's status does not allow, and
 * `content_failed` when the mind store refuses it.
 */
export const contentDecideParamsSchema = z
  .strictObject({
    id: contentId,
    decision: z.enum(CONTENT_DECISIONS),
    note: z.string().max(CONTENT_NOTE_MAX).optional(),
  })
  .refine((p) => p.decision !== 'changes' || (p.note !== undefined && p.note.trim() !== ''), {
    error: 'asking for changes needs a note',
  });
export type ContentDecideParams = z.infer<typeof contentDecideParamsSchema>;

/**
 * `content_approve` params: the item, and the exact version and hash the owner read. Approving
 * declassifies the version (only the owner's approval makes a private draft public). Root
 * answers `stale` when the version or its hash is no longer the one waiting for review.
 */
export const contentApproveParamsSchema = z.strictObject({
  id: contentId,
  versionId: contentId,
  hash: sha256Hex,
});
export type ContentApproveParams = z.infer<typeof contentApproveParamsSchema>;

/**
 * `content_edit` params: the owner's own text as a new version, written against `baseVersionId`
 * (root answers `stale` when that is no longer the current version). The new version is checked
 * again; any approval is revoked.
 */
export const contentEditParamsSchema = z.strictObject({
  id: contentId,
  baseVersionId: contentId,
  posts: z
    .array(z.strictObject({ text: z.string().min(1).max(CONTENT_POST_MAX) }))
    .min(1)
    .max(CONTENT_MAX_POSTS),
  targetUrl: z.string().min(1).max(CONTENT_URL_MAX).optional(),
  imageBrief: z.string().min(1).max(CONTENT_IMAGE_BRIEF_MAX).optional(),
});
export type ContentEditParams = z.infer<typeof contentEditParamsSchema>;

/** Whether a URL is a post on X: https, host exactly x.com or twitter.com. */
export function isXPostUrl(url: string): boolean {
  if (!CONTENT_PUBLISH_URL.test(url)) return false;
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      u.username === '' &&
      u.password === '' &&
      u.port === '' &&
      (CONTENT_PUBLISH_HOSTS as readonly string[]).includes(u.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * `content_publish` params: the owner posted the approved text by hand and records where. Root
 * re-hashes the approved version, checks the approval is not revoked and the version is public,
 * and answers `stale` otherwise; recording it again returns the existing publication.
 */
export const contentPublishParamsSchema = z.strictObject({
  id: contentId,
  approvalId: contentId,
  platform: z.enum(CONTENT_PLATFORMS),
  url: z.string().max(CONTENT_URL_MAX).refine(isXPostUrl, { error: 'not a post on X' }),
});
export type ContentPublishParams = z.infer<typeof contentPublishParamsSchema>;

/** A local day as `content_plan` takes it. */
export const CONTENT_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `content_plan` params (contract 2.38.0): the local day the owner plans to post an item in
 * review or approved, or null to clear it. The owner's own note: it moves nothing. Root answers
 * `not_allowed` for an item in another status, `invalid_request` for a day that does not exist.
 */
export const contentPlanParamsSchema = z.strictObject({
  id: contentId,
  day: z.string().regex(CONTENT_DAY).nullable(),
});
export type ContentPlanParams = z.infer<typeof contentPlanParamsSchema>;

/** The picture types `content_image` takes. */
export const CONTENT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** The largest picture in bytes (it travels base64 in one admin request). */
export const CONTENT_IMAGE_MAX_BYTES = 1_400_000;
/** The longest base64 text of a picture. */
export const CONTENT_IMAGE_MAX_BASE64 = 1_866_668;
/** Base64 as `content_image` takes it (no line breaks, no data: prefix). */
export const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * `content_image` params (contract 2.38.0): the picture the owner made for an item, base64, or
 * null to remove it. Root checks the bytes are the declared type and within the size, and answers
 * `invalid_request` otherwise, `not_allowed` on a video or rejected item.
 */
export const contentImageParamsSchema = z.strictObject({
  id: contentId,
  image: z
    .strictObject({
      mime: z.enum(CONTENT_IMAGE_TYPES),
      data: z.string().min(1).max(CONTENT_IMAGE_MAX_BASE64).regex(BASE64),
    })
    .nullable(),
});
export type ContentImageParams = z.infer<typeof contentImageParamsSchema>;

/** A mind node id as the monitor actions take it (a commitment, an ask, a capability, a gap). */
export const MIND_NODE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A node status as `mind_transition` names it (`open`, `in_progress`, `delivered`, …). */
export const MIND_STATUS = /^[a-z_]{1,30}$/;
/** The longest reason of a `mind_transition`. */
export const MIND_REASON_MAX = 300;
/** What the owner decides about a capability she asked for, or a gap. */
export const CAPABILITY_DECISIONS = ['grant', 'decline', 'defer'] as const;
/** The longest note of a `capability_decide`. */
export const CAPABILITY_NOTE_MAX = 500;
/** The longest answer of an `ask_answer`. */
export const ASK_ANSWER_MAX = 4000;
/** The daemon modes `mode_set` can switch to. */
export const DAEMON_MODES = ['private', 'stream', 'quiet'] as const;
/** The longest a `mode_set` change may last, in minutes (a week). */
export const MODE_MAX_MINUTES = 7 * 24 * 60;

const mindNodeId = z.string().regex(MIND_NODE_ID);
const mindStatus = z.string().regex(MIND_STATUS);

/**
 * `mind_transition` params: move one node of her mind to another status, as the owner (close a
 * commitment, mark it delivered, park a curiosity). `from` is the status the owner saw: root
 * answers `stale` when the node has moved since, `invalid_transition` when the node's type does
 * not allow the move, `mind_failed` when the mind store refuses it.
 */
export const mindTransitionParamsSchema = z.strictObject({
  nodeId: mindNodeId,
  to: mindStatus,
  from: mindStatus.optional(),
  reason: z.string().min(1).max(MIND_REASON_MAX).optional(),
});
export type MindTransitionParams = z.infer<typeof mindTransitionParamsSchema>;

/** `capability_decide` params: grant, decline or defer a capability she asked for, or a gap. */
export const capabilityDecideParamsSchema = z.strictObject({
  id: mindNodeId,
  decision: z.enum(CAPABILITY_DECISIONS),
  note: z.string().min(1).max(CAPABILITY_NOTE_MAX).optional(),
});
export type CapabilityDecideParams = z.infer<typeof capabilityDecideParamsSchema>;

/** `ask_answer` params: the owner's answer to one of her asks (it closes the ask). */
export const askAnswerParamsSchema = z.strictObject({
  askId: mindNodeId,
  text: z.string().min(1).max(ASK_ANSWER_MAX),
});
export type AskAnswerParams = z.infer<typeof askAnswerParamsSchema>;

/**
 * `mode_set` params: the daemon's mode, or a pause of her own initiative (replies still go), for
 * `minutes` or until changed again. At least one of `mode` and `paused`.
 */
export const modeSetParamsSchema = z
  .strictObject({
    mode: z.enum(DAEMON_MODES).optional(),
    paused: z.boolean().optional(),
    minutes: z.number().int().min(1).max(MODE_MAX_MINUTES).optional(),
  })
  .refine((p) => p.mode !== undefined || p.paused !== undefined, {
    error: 'mode or paused is required',
  });
export type ModeSetParams = z.infer<typeof modeSetParamsSchema>;
