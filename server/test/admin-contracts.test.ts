import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ADMIN_REQUEST_ID,
  adminRequestSchema,
  ASK_ANSWER_MAX,
  askAnswerParamsSchema,
  CAPABILITY_DECISIONS,
  CAPABILITY_NOTE_MAX,
  capabilityDecideParamsSchema,
  DAEMON_MODES,
  MIND_NODE_ID,
  MIND_REASON_MAX,
  MIND_STATUS,
  mindTransitionParamsSchema,
  MODE_MAX_MINUTES,
  modeSetParamsSchema,
  adminResultSchema,
  backupRunParamsSchema,
  CONFIG_HISTORY_ID,
  CONFIG_MAX_CHANGES,
  CONFIG_MAX_YAML,
  configApplyParamsSchema,
  configHistorySchema,
  configRollbackParamsSchema,
  CONTENT_DECISIONS,
  CONTENT_ID,
  CONTENT_MAX_POSTS,
  CONTENT_NEW_KINDS,
  CONTENT_NOTE_MAX,
  CONTENT_PITCH_MAX,
  CONTENT_POST_MAX,
  CONTENT_TITLE_MAX,
  contentApproveParamsSchema,
  contentDecideParamsSchema,
  contentEditParamsSchema,
  contentNewParamsSchema,
  contentPublishParamsSchema,
  doctorRunParamsSchema,
  EPOCH_ID_MAX,
  IDEA_DECISIONS,
  IDEA_ID,
  MIND_EVENT_ID_MAX,
  mindRevertParamsSchema,
  ideaDecideParamsSchema,
  influenceLabelParamsSchema,
  INFLUENCE_KINDS,
  INFLUENCE_LABELS,
  INFLUENCE_ITEM_ID,
  INFLUENCE_RUN_ID,
  MERGE_ID,
  mergeActionParamsSchema,
  PERSONA_FILE_NAME,
  PERSONA_HISTORY_ID,
  PERSONA_MAX_FILE_BYTES,
  PERSONA_NAME_MAX,
  MEMORY_ID,
  MEMORY_MAX_REV,
  memoryRevertParamsSchema,
  PRODUCTION_DECISIONS,
  PRODUCTION_ID,
  PRODUCTION_NOTE_MAX,
  PRODUCTION_PITCH_MAX,
  PRODUCTION_TITLE_MAX,
  productionNewParamsSchema,
  productionReviewParamsSchema,
  PROMISE_ID,
  promiseActionParamsSchema,
  personaApplyParamsSchema,
  personaEpochNewParamsSchema,
  personaEpochRevertParamsSchema,
  personaHistorySchema,
  personaRollbackParamsSchema,
  RELEASE_TAG,
  releaseSchema,
  releasesSchema,
  updateParamsSchema,
  VOICELAB_LOCAL_TIME,
  VOICELAB_MAX_SAMPLES,
  VOICELAB_MAX_USD,
  VOICELAB_MAX_VARIANTS,
  VOICELAB_VARIANT_ID,
  voicelabParamsSchema,
  voicelabVariantsSchema,
  CONTENT_IMAGE_MAX_BASE64,
  CONTENT_IMAGE_TYPES,
  contentImageParamsSchema,
  contentPlanParamsSchema,
} from '../src/admin-contracts.js';

/** A JSON Schema node, as much of it as this test reads. */
interface Node {
  type?: string | string[];
  properties?: Record<string, Node>;
  required?: string[];
  additionalProperties?: boolean | Node;
  propertyNames?: Node;
  items?: Node;
  pattern?: string;
  enum?: string[];
  const?: string;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  'x-contract-version'?: string;
}

function load(name: string): Node {
  return JSON.parse(
    readFileSync(new URL(`../../contracts/${name}`, import.meta.url), 'utf8'),
  ) as Node;
}

const prop = (n: Node, key: string): Node => {
  const p = n.properties?.[key];
  if (p === undefined) throw new Error(`missing property ${key}`);
  return p;
};

/** The JSON Schema's keys and required keys equal the zod object's (and both are strict). */
function expectSameShape(json: Node, schema: z.ZodObject): void {
  expect(json.additionalProperties).toBe(false);
  expect(Object.keys(json.properties ?? {}).sort()).toEqual(Object.keys(schema.shape).sort());
  const required = Object.entries(schema.shape)
    .filter(([, v]) => !(v as z.ZodType).safeParse(undefined).success)
    .map(([k]) => k)
    .sort();
  // `params` is z.unknown() (accepts undefined) but required in the JSON Schema.
  expect([...(json.required ?? [])].filter((k) => k !== 'params').sort()).toEqual(required);
}

const sha = 'a'.repeat(64);
const uuid = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const historyId = '20261215T143005Z-1a2b3c';

describe('admin contract mirror', () => {
  it('copies contract 2.39.0', () => {
    for (const f of [
      'persona-apply-params.schema.json',
      'persona-rollback-params.schema.json',
      'persona-history.schema.json',
      'update-params.schema.json',
      'releases.schema.json',
      'voicelab-params.schema.json',
      'voicelab-variants.schema.json',
      'persona-epoch-new-params.schema.json',
      'persona-epoch-revert-params.schema.json',
      'backup-status.schema.json',
      'open-promises.schema.json',
      'closed-promise.schema.json',
      'promise-action-params.schema.json',
      'mind-graph.schema.json',
      'mind-event.schema.json',
      'mind-node-detail.schema.json',
      'thought.schema.json',
      'memory-item.schema.json',
      'memory-detail.schema.json',
      'memory-revert-params.schema.json',
      'person-summary.schema.json',
      'person-detail.schema.json',
      'search-result.schema.json',
      'turn-stats.schema.json',
      'activity-log-stats.schema.json',
      'mind-export.schema.json',
      'config-apply-params.schema.json',
      'config-rollback-params.schema.json',
      'config-history.schema.json',
      'config-view.schema.json',
      'merge-list.schema.json',
      'merge-action-params.schema.json',
      'idea-decide-params.schema.json',
      'mind-timeline.schema.json',
      'mind-ideas.schema.json',
      'production-list.schema.json',
      'production-detail.schema.json',
      'production-review-params.schema.json',
      'production-new-params.schema.json',
      'mind-revert-params.schema.json',
      'influence-label-params.schema.json',
      'mind-transition-params.schema.json',
      'capability-decide-params.schema.json',
      'ask-answer-params.schema.json',
      'mode-set-params.schema.json',
    ])
      expect(load(f)['x-contract-version']).toBe('2.39.0');
  });

  it('has the content documents as the core generates them (no hand-written copies left)', () => {
    for (const f of [
      'admin-request.schema.json',
      'admin-result.schema.json',
      'content-list.schema.json',
      'content-detail.schema.json',
      'content-new-params.schema.json',
      'content-decide-params.schema.json',
      'content-approve-params.schema.json',
      'content-edit-params.schema.json',
      'content-publish-params.schema.json',
    ]) {
      const doc = load(f) as Node & { 'x-hand-written'?: string };
      expect(doc['x-contract-version']).toBe('2.39.0');
      expect(doc['x-hand-written']).toBeUndefined();
    }
  });

  it('mirrors the planned day and the picture of contract 2.38.0', () => {
    const actions = prop(load('admin-request.schema.json'), 'action').enum ?? [];
    for (const a of ['content_plan', 'content_image']) {
      expect(actions).toContain(a);
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    }
    const plan = load('content-plan-params.schema.json');
    expect(plan['x-contract-version']).toBe('2.39.0');
    expectSameShape(plan, contentPlanParamsSchema);
    const okPlan = (v: unknown): boolean => contentPlanParamsSchema.safeParse(v).success;
    expect(okPlan({ id: 'c_1', day: '2026-12-30' })).toBe(true);
    expect(okPlan({ id: 'c_1', day: null })).toBe(true);
    expect(okPlan({ id: 'c_1', day: '2026-12-30T10:00' })).toBe(false);
    expect(okPlan({ id: 'c_1' })).toBe(false);
    const image = load('content-image-params.schema.json');
    expectSameShape(image, contentImageParamsSchema);
    const okImage = (v: unknown): boolean => contentImageParamsSchema.safeParse(v).success;
    expect(okImage({ id: 'c_1', image: null })).toBe(true);
    for (const mime of CONTENT_IMAGE_TYPES)
      expect(okImage({ id: 'c_1', image: { mime, data: 'AAAA' } })).toBe(true);
    expect(okImage({ id: 'c_1', image: { mime: 'image/gif', data: 'AAAA' } })).toBe(false);
    expect(
      okImage({
        id: 'c_1',
        image: { mime: 'image/png', data: 'A'.repeat(CONTENT_IMAGE_MAX_BASE64) },
      }),
    ).toBe(true);
    expect(
      okImage({
        id: 'c_1',
        image: { mime: 'image/png', data: 'A'.repeat(CONTENT_IMAGE_MAX_BASE64 + 4) },
      }),
    ).toBe(false);
    const json = JSON.stringify(image);
    expect(json).toContain(String(CONTENT_IMAGE_MAX_BASE64));
  });

  it('mirrors the content actions, their params and result codes', () => {
    const actions = prop(load('admin-request.schema.json'), 'action').enum ?? [];
    for (const a of [
      'content_new',
      'content_decide',
      'content_approve',
      'content_edit',
      'content_publish',
    ]) {
      expect(actions).toContain(a);
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    }
    for (const c of [
      'ok',
      'stale',
      'invalid_request',
      'unknown_content',
      'not_allowed',
      'content_failed',
    ]) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }

    const add = load('content-new-params.schema.json');
    expectSameShape(add, contentNewParamsSchema);
    expect(prop(add, 'kind').enum).toEqual([...CONTENT_NEW_KINDS]);
    expect(prop(add, 'title').maxLength).toBe(CONTENT_TITLE_MAX);
    expect(prop(add, 'pitch').maxLength).toBe(CONTENT_PITCH_MAX);
    const okNew = (v: unknown): boolean => contentNewParamsSchema.safeParse(v).success;
    const base = { kind: 'post', platforms: ['x'], title: 'Tides', pitch: 'why they turn' };
    expect(okNew(base)).toBe(true);
    expect(okNew({ ...base, title: 't'.repeat(120), pitch: 'p'.repeat(600) })).toBe(true);
    expect(okNew({ ...base, title: 't'.repeat(121) })).toBe(false);
    expect(okNew({ ...base, pitch: 'p'.repeat(601) })).toBe(false);
    expect(okNew({ ...base, title: '' })).toBe(false);
    expect(okNew({ ...base, kind: 'short_video' })).toBe(false);
    expect(okNew({ ...base, platforms: [] })).toBe(false);
    expect(okNew({ ...base, platforms: ['tiktok'] })).toBe(false);
    expect(okNew({ ...base, totpCode: '1' })).toBe(false);

    const decide = load('content-decide-params.schema.json');
    expectSameShape(decide, contentDecideParamsSchema);
    expect(prop(decide, 'id').pattern).toBe(CONTENT_ID.source);
    expect(prop(decide, 'decision').enum).toEqual([...CONTENT_DECISIONS]);
    expect(prop(decide, 'note').maxLength).toBe(CONTENT_NOTE_MAX);
    const okDecide = (v: unknown): boolean => contentDecideParamsSchema.safeParse(v).success;
    for (const d of CONTENT_DECISIONS.filter((x) => x !== 'changes'))
      expect(okDecide({ id: 'c_1', decision: d })).toBe(true);
    expect(okDecide({ id: 'c_1', decision: 'changes', note: 'shorter' })).toBe(true);
    expect(okDecide({ id: 'c_1', decision: 'changes' })).toBe(false);
    expect(okDecide({ id: 'c_1', decision: 'changes', note: '  ' })).toBe(false);
    expect(okDecide({ id: 'c_1', decision: 'changes', note: 'x'.repeat(2001) })).toBe(false);
    expect(okDecide({ id: 'c_1', decision: 'approve' })).toBe(false);
    expect(okDecide({ id: 'c/1', decision: 'reject' })).toBe(false);

    const approve = load('content-approve-params.schema.json');
    expectSameShape(approve, contentApproveParamsSchema);
    expect(prop(approve, 'hash').pattern).toBe('^[0-9a-f]{64}$');
    const okApprove = (v: unknown): boolean => contentApproveParamsSchema.safeParse(v).success;
    expect(okApprove({ id: 'c1', versionId: 'v1', hash: sha })).toBe(true);
    expect(okApprove({ id: 'c1', versionId: 'v1', hash: 'A'.repeat(64) })).toBe(false);
    expect(okApprove({ id: 'c1', versionId: 'v1' })).toBe(false);
    expect(okApprove({ id: 'c1', hash: sha })).toBe(false);

    const edit = load('content-edit-params.schema.json');
    expectSameShape(edit, contentEditParamsSchema);
    expect(prop(edit, 'posts').maxItems).toBe(CONTENT_MAX_POSTS);
    expect(prop(prop(edit, 'posts').items ?? {}, 'text').maxLength).toBe(CONTENT_POST_MAX);
    const okEdit = (v: unknown): boolean => contentEditParamsSchema.safeParse(v).success;
    const e = { id: 'c1', baseVersionId: 'v2', posts: [{ text: 'hello' }] };
    expect(okEdit(e)).toBe(true);
    expect(okEdit({ ...e, targetUrl: 'https://x.com/a/status/1', imageBrief: 'chibi' })).toBe(true);
    expect(okEdit({ ...e, baseVersionId: undefined })).toBe(false);
    expect(okEdit({ ...e, posts: [] })).toBe(false);
    expect(okEdit({ ...e, posts: [{ text: '' }] })).toBe(false);
    expect(okEdit({ ...e, posts: Array.from({ length: 26 }, () => ({ text: 'a' })) })).toBe(false);

    const publish = load('content-publish-params.schema.json');
    expectSameShape(publish, contentPublishParamsSchema);
    expect(prop(publish, 'platform').enum).toEqual(['x']);
    const okPublish = (url: string): boolean =>
      contentPublishParamsSchema.safeParse({ id: 'c1', approvalId: 'a1', platform: 'x', url })
        .success;
    const pattern = new RegExp(prop(publish, 'url').pattern ?? '^$');
    for (const url of [
      'https://x.com/someone/status/1874000000000000000',
      'https://twitter.com/someone/status/1?s=20',
    ]) {
      expect(okPublish(url)).toBe(true);
      expect(pattern.test(url)).toBe(true);
    }
    for (const url of [
      'http://x.com/someone/status/1',
      'https://evil.com/x.com/status/1',
      'https://x.com.evil.com/status/1',
      'https://x.com@evil.com/status/1',
      'https://notx.com/status/1',
      'https://x.com:8443/someone/status/1',
      'https://www.youtube.com/watch?v=1',
      'x.com/someone/status/1',
    ])
      expect(okPublish(url)).toBe(false);
  });

  it('mirrors the monitor actions of contract 2.35.0, their params and result codes', () => {
    const actions = prop(load('admin-request.schema.json'), 'action').enum ?? [];
    for (const a of ['mind_transition', 'capability_decide', 'ask_answer', 'mode_set']) {
      expect(actions).toContain(a);
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    }
    for (const c of ['invalid_transition', 'mind_failed', 'stale']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }

    const transition = load('mind-transition-params.schema.json');
    expectSameShape(transition, mindTransitionParamsSchema);
    expect(prop(transition, 'nodeId').pattern).toBe(MIND_NODE_ID.source);
    expect(prop(transition, 'to').pattern).toBe(MIND_STATUS.source);
    expect(prop(transition, 'from').pattern).toBe(MIND_STATUS.source);
    expect(prop(transition, 'reason').maxLength).toBe(MIND_REASON_MAX);
    const okT = (v: unknown): boolean => mindTransitionParamsSchema.safeParse(v).success;
    expect(okT({ nodeId: 'n_1', to: 'in_progress' })).toBe(true);
    expect(okT({ nodeId: 'n_1', to: 'closed', from: 'open', reason: 'done' })).toBe(true);
    expect(okT({ nodeId: 'n_1', to: 'Closed' })).toBe(false);
    expect(okT({ nodeId: 'n/1', to: 'closed' })).toBe(false);
    expect(okT({ nodeId: 'n_1', to: 'closed', reason: '' })).toBe(false);

    const decide = load('capability-decide-params.schema.json');
    expectSameShape(decide, capabilityDecideParamsSchema);
    expect(prop(decide, 'decision').enum).toEqual([...CAPABILITY_DECISIONS]);
    expect(prop(decide, 'note').maxLength).toBe(CAPABILITY_NOTE_MAX);

    const answer = load('ask-answer-params.schema.json');
    expectSameShape(answer, askAnswerParamsSchema);
    expect(prop(answer, 'text').maxLength).toBe(ASK_ANSWER_MAX);
    expect(prop(answer, 'text').minLength).toBe(1);

    const mode = load('mode-set-params.schema.json');
    expectSameShape(mode, modeSetParamsSchema);
    expect(prop(mode, 'mode').enum).toEqual([...DAEMON_MODES]);
    expect(prop(mode, 'minutes').maximum).toBe(MODE_MAX_MINUTES);
    const okM = (v: unknown): boolean => modeSetParamsSchema.safeParse(v).success;
    expect(okM({ paused: true })).toBe(true);
    expect(okM({ mode: 'quiet', minutes: 30 })).toBe(true);
    expect(okM({ minutes: 30 })).toBe(false);
    expect(okM({ paused: true, minutes: 0 })).toBe(false);
  });

  it('mirrors the mind_revert action, its params and result codes', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('mind_revert');
    expect(adminRequestSchema.shape.action.safeParse('mind_revert').success).toBe(true);
    for (const c of ['unknown_event', 'not_revertible', 'revert_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('mind-revert-params.schema.json');
    expectSameShape(params, mindRevertParamsSchema);
    expect(prop(params, 'eventId').type).toBe('integer');
    expect(prop(params, 'eventId').exclusiveMinimum).toBe(0);
    expect(prop(params, 'eventId').maximum).toBe(MIND_EVENT_ID_MAX);
    const ok = (v: unknown): boolean => mindRevertParamsSchema.safeParse(v).success;
    expect(ok({ eventId: 1 })).toBe(true);
    expect(ok({ eventId: 9007199254740991 })).toBe(true);
    expect(ok({ eventId: 0 })).toBe(false);
    expect(ok({ eventId: -3 })).toBe(false);
    expect(ok({ eventId: 1.5 })).toBe(false);
    expect(ok({ eventId: '12' })).toBe(false);
    expect(ok({ eventId: 9007199254740992 })).toBe(false);
    expect(ok({})).toBe(false);
    expect(ok({ eventId: 12, totpCode: '123456' })).toBe(false);
  });

  it('mirrors the production_review action, its params and result codes', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('production_review');
    expect(adminRequestSchema.shape.action.safeParse('production_review').success).toBe(true);
    for (const c of ['unknown_production', 'production_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('production-review-params.schema.json');
    expectSameShape(params, productionReviewParamsSchema);
    expect(prop(params, 'id').pattern).toBe(PRODUCTION_ID.source);
    expect(prop(params, 'decision').enum).toEqual([...PRODUCTION_DECISIONS]);
    expect(prop(params, 'note').maxLength).toBe(PRODUCTION_NOTE_MAX);
    const ok = (v: unknown): boolean => productionReviewParamsSchema.safeParse(v).success;
    expect(ok({ id: 'p_1', decision: 'start' })).toBe(true);
    expect(ok({ id: 'p_1', decision: 'start', note: 'keep it short' })).toBe(true);
    expect(ok({ id: 'p_1', decision: 'approve' })).toBe(true);
    expect(ok({ id: 'p_1', decision: 'reject', note: 'not for us' })).toBe(true);
    expect(ok({ id: 'p_1', decision: 'changes', note: 'shorter intro' })).toBe(true);
    // Asking for changes needs a note that says something (root refuses it without one).
    expect(ok({ id: 'p_1', decision: 'changes' })).toBe(false);
    expect(ok({ id: 'p_1', decision: 'changes', note: '   ' })).toBe(false);
    expect(ok({ id: 'p_1', decision: 'changes', note: 'x'.repeat(2001) })).toBe(false);
    expect(ok({ id: 'p/1', decision: 'approve' })).toBe(false);
    expect(ok({ id: 'p1', decision: 'publish' })).toBe(false);
    expect(ok({ id: 'p1', decision: 'approve', totpCode: '1' })).toBe(false);
  });

  it('mirrors the production_new action and its params', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('production_new');
    expect(adminRequestSchema.shape.action.safeParse('production_new').success).toBe(true);
    const params = load('production-new-params.schema.json');
    expectSameShape(params, productionNewParamsSchema);
    expect(prop(params, 'title').minLength).toBe(1);
    expect(prop(params, 'title').maxLength).toBe(PRODUCTION_TITLE_MAX);
    expect(prop(params, 'pitch').minLength).toBe(1);
    expect(prop(params, 'pitch').maxLength).toBe(PRODUCTION_PITCH_MAX);
    const ok = (v: unknown): boolean => productionNewParamsSchema.safeParse(v).success;
    expect(ok({ title: 'Tides', pitch: 'why they turn' })).toBe(true);
    expect(ok({ title: 't'.repeat(120), pitch: 'p'.repeat(600) })).toBe(true);
    expect(ok({ title: 't'.repeat(121), pitch: 'p' })).toBe(false);
    expect(ok({ title: 't', pitch: 'p'.repeat(601) })).toBe(false);
    expect(ok({ title: '', pitch: 'p' })).toBe(false);
    expect(ok({ title: 't' })).toBe(false);
    expect(ok({ title: 't', pitch: 'p', totpCode: '1' })).toBe(false);
  });

  it('mirrors the influence_label action, its params and result codes', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('influence_label');
    expect(adminRequestSchema.shape.action.safeParse('influence_label').success).toBe(true);
    for (const c of ['unknown_candidate', 'label_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('influence-label-params.schema.json');
    expectSameShape(params, influenceLabelParamsSchema);
    expect(prop(params, 'kind').enum).toEqual([...INFLUENCE_KINDS]);
    expect(prop(params, 'label').enum).toEqual([...INFLUENCE_LABELS]);
    expect(prop(params, 'runId').pattern).toBe(INFLUENCE_RUN_ID.source);
    expect(prop(params, 'itemId').pattern).toBe(INFLUENCE_ITEM_ID.source);
    const ok = {
      kind: 'opinion',
      runId: 'R1',
      itemId: 'N1@2026-12-22T10:00:00.000Z',
      label: 'uses',
    };
    expect(influenceLabelParamsSchema.safeParse(ok).success).toBe(true);
    expect(influenceLabelParamsSchema.safeParse({ ...ok, label: 'maybe' }).success).toBe(false);
    expect(influenceLabelParamsSchema.safeParse({ ...ok, itemId: 'a b' }).success).toBe(false);
  });

  it('mirrors the idea_decide action, its params and result codes', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('idea_decide');
    expect(adminRequestSchema.shape.action.safeParse('idea_decide').success).toBe(true);
    for (const c of ['unknown_idea', 'idea_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('idea-decide-params.schema.json');
    expectSameShape(params, ideaDecideParamsSchema);
    expect(prop(params, 'id').pattern).toBe(IDEA_ID.source);
    expect(prop(params, 'decision').enum).toEqual([...IDEA_DECISIONS]);
    expect(ideaDecideParamsSchema.safeParse({ id: 'n_1', decision: 'defer' }).success).toBe(true);
    expect(ideaDecideParamsSchema.safeParse({ id: 'n/1', decision: 'defer' }).success).toBe(false);
    expect(ideaDecideParamsSchema.safeParse({ id: 'n1', decision: 'produce' }).success).toBe(false);
    expect(
      ideaDecideParamsSchema.safeParse({ id: 'n1', decision: 'accept', totpCode: '1' }).success,
    ).toBe(false);
  });

  it('mirrors the merge actions, their params and result codes', () => {
    for (const a of ['merge_apply', 'merge_reject']) {
      expect(prop(load('admin-request.schema.json'), 'action').enum).toContain(a);
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    }
    for (const c of ['unknown_merge', 'merge_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('merge-action-params.schema.json');
    expectSameShape(params, mergeActionParamsSchema);
    expect(prop(params, 'id').pattern).toBe(MERGE_ID.source);
    expect(mergeActionParamsSchema.safeParse({ id: 'mp_1' }).success).toBe(true);
    expect(mergeActionParamsSchema.safeParse({ id: 'm/1' }).success).toBe(false);
    expect(mergeActionParamsSchema.safeParse({ id: 'm1', totpCode: '123456' }).success).toBe(false);
  });

  it('mirrors the doctor_run action and its checks', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('doctor_run');
    expect(adminRequestSchema.shape.action.safeParse('doctor_run').success).toBe(true);
    expect(doctorRunParamsSchema.safeParse({}).success).toBe(true);
    expect(doctorRunParamsSchema.safeParse({ x: 1 }).success).toBe(false);
    const checks = prop(load('admin-result.schema.json'), 'checks').items ?? {};
    expectSameShape(checks, adminResultSchema.shape.checks.unwrap().element);
    const ok = adminResultSchema.safeParse({
      id: uuid,
      action: 'doctor_run',
      status: 'applied',
      code: 'ok',
      message: '2 passed, 1 failed, 1 warning(s)',
      processedAt: '2026-12-21T10:00:00.000Z',
      checks: [
        { name: 'daemon', ok: true },
        { name: 'backup', ok: true, warn: true, detail: 'last backup 3 days ago' },
        { name: 'api', ok: false, detail: 'connection refused' },
      ],
      doctor: { passed: 2, failed: ['api'] },
    });
    expect(ok.success).toBe(true);
  });

  it('mirrors the config actions, their params, the history and the result fields', () => {
    for (const a of ['config_apply', 'config_rollback'])
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    for (const c of ['invalid_config', 'read_only_key', 'secret_value', 'stale', 'rolled_back'])
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    const result = load('admin-result.schema.json');
    expect(prop(result, 'paths').items?.type).toBe('string');
    expect(prop(result, 'deprecations').items?.type).toBe('string');

    const apply = load('config-apply-params.schema.json');
    expectSameShape(apply, configApplyParamsSchema);
    expect(prop(apply, 'base').pattern).toBe('^[0-9a-f]{64}$');
    expect(prop(apply, 'changes').maxItems).toBe(CONFIG_MAX_CHANGES);
    expect(prop(apply, 'yaml').maxLength).toBe(CONFIG_MAX_YAML);
    expect(prop(apply, 'note').maxLength).toBe(200);
    const base = 'a'.repeat(64);
    const ok = (p: unknown) => configApplyParamsSchema.safeParse(p).success;
    expect(ok({ base, changes: [{ path: ['a', 0, 'b'], value: { x: 1 } }] })).toBe(true);
    expect(ok({ base, changes: [{ path: ['a'], remove: true }] })).toBe(true);
    expect(ok({ base, yaml: 'a: 1\n' })).toBe(true);
    expect(ok({ base })).toBe(false);
    expect(ok({ base, yaml: 'a: 1\n', changes: [{ path: ['a'], value: 1 }] })).toBe(false);
    expect(ok({ base, changes: [{ path: Array(13).fill('a'), value: 1 }] })).toBe(false);

    const rollback = load('config-rollback-params.schema.json');
    expectSameShape(rollback, configRollbackParamsSchema);
    expect(prop(rollback, 'historyId').pattern).toBe(CONFIG_HISTORY_ID.source);

    const history = load('config-history.schema.json');
    expectSameShape(history, configHistorySchema);
    const version = prop(history, 'versions').items ?? {};
    expectSameShape(version, configHistorySchema.shape.versions.element);
    expect(prop(version, 'id').pattern).toBe(CONFIG_HISTORY_ID.source);
  });

  it('mirrors the promise actions, their params and result codes', () => {
    for (const a of ['promise_close', 'promise_drop']) {
      expect(prop(load('admin-request.schema.json'), 'action').enum).toContain(a);
      expect(adminRequestSchema.shape.action.safeParse(a).success).toBe(true);
    }
    for (const c of ['unknown_promise', 'promise_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('promise-action-params.schema.json');
    expectSameShape(params, promiseActionParamsSchema);
    expect(prop(params, 'id').pattern).toBe(PROMISE_ID.source);
  });

  it('mirrors the memory revert action, its params and result codes', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('memory_revert');
    expect(adminRequestSchema.shape.action.safeParse('memory_revert').success).toBe(true);
    for (const c of ['unknown_memory', 'memory_failed']) {
      expect(prop(load('admin-result.schema.json'), 'code').enum).toContain(c);
      expect(adminResultSchema.shape.code.safeParse(c).success).toBe(true);
    }
    const params = load('memory-revert-params.schema.json');
    expectSameShape(params, memoryRevertParamsSchema);
    expect(prop(params, 'id').pattern).toBe(MEMORY_ID.source);
    expect(prop(params, 'rev').minimum).toBe(1);
    expect(prop(params, 'rev').maximum).toBe(MEMORY_MAX_REV);
    expect(memoryRevertParamsSchema.safeParse({ id: 'm1', rev: 0 }).success).toBe(false);
    expect(memoryRevertParamsSchema.safeParse({ id: 'm1', rev: 1.5 }).success).toBe(false);
    expect(memoryRevertParamsSchema.safeParse({ id: 'm/1', rev: 1 }).success).toBe(false);
    expect(memoryRevertParamsSchema.safeParse({ id: 'm1', rev: 3 }).success).toBe(true);
  });

  it('knows the backup_run action and the backup_failed code', () => {
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('backup_run');
    expect(prop(load('admin-result.schema.json'), 'code').enum).toContain('backup_failed');
    expect(adminRequestSchema.shape.action.safeParse('backup_run').success).toBe(true);
    expect(adminResultSchema.shape.code.safeParse('backup_failed').success).toBe(true);
  });

  it('mirrors the persona epoch params and the epoch result field', () => {
    const create = load('persona-epoch-new-params.schema.json');
    expectSameShape(create, personaEpochNewParamsSchema);
    expect(prop(create, 'name').minLength).toBe(1);
    expect(prop(create, 'name').maxLength).toBe(PERSONA_NAME_MAX);

    const revert = load('persona-epoch-revert-params.schema.json');
    expectSameShape(revert, personaEpochRevertParamsSchema);
    expect(prop(revert, 'epochId').minLength).toBe(1);
    expect(prop(revert, 'epochId').maxLength).toBe(EPOCH_ID_MAX);

    const epoch = prop(load('admin-result.schema.json'), 'epoch');
    expect(epoch.additionalProperties).toBe(false);
    const shape = adminResultSchema.shape.epoch.unwrap().shape;
    expect(Object.keys(epoch.properties ?? {}).sort()).toEqual(Object.keys(shape).sort());
    expect(epoch.required?.slice().sort()).toEqual(
      ['id', 'memories', 'name', 'notes', 'shares', 'startedAt'].sort(),
    );
    expect(prop(epoch, 'kept').items?.type).toBe('string');
  });

  it('mirrors the voicelab params, the variant list and the voicelab result fields', () => {
    const params = load('voicelab-params.schema.json');
    expectSameShape(params, voicelabParamsSchema);
    expect(prop(params, 'from').pattern).toBe(VOICELAB_LOCAL_TIME.source);
    expect(prop(params, 'to').pattern).toBe(VOICELAB_LOCAL_TIME.source);
    const variants = prop(params, 'variants');
    expect(variants.items?.pattern).toBe(VOICELAB_VARIANT_ID.source);
    expect(variants.minItems).toBe(1);
    expect(variants.maxItems).toBe(VOICELAB_MAX_VARIANTS);
    expect(prop(params, 'samples').minimum).toBe(1);
    expect(prop(params, 'samples').maximum).toBe(VOICELAB_MAX_SAMPLES);
    expect(prop(params, 'maxUsd').exclusiveMinimum).toBe(0);
    expect(prop(params, 'maxUsd').maximum).toBe(VOICELAB_MAX_USD);
    const persona = prop(params, 'persona');
    expect(persona.maxItems).toBe(20);
    expect(persona.items?.additionalProperties).toBe(false);
    expect(prop(persona.items ?? {}, 'name').pattern).toBe(PERSONA_FILE_NAME.source);

    const list = load('voicelab-variants.schema.json');
    expectSameShape(list, voicelabVariantsSchema);
    const variant = prop(list, 'variants').items ?? {};
    expect(variant.additionalProperties).toBe(false);
    expect(variant.required?.slice().sort()).toEqual(['id', 'model']);

    const result = load('admin-result.schema.json');
    const voicelab = prop(result, 'voicelab');
    expect(voicelab.additionalProperties).toBe(false);
    expect(Object.keys(voicelab.properties ?? {}).sort()).toEqual(
      Object.keys(adminResultSchema.shape.voicelab.unwrap().shape).sort(),
    );
    const estimate = prop(voicelab, 'estimate');
    expect(estimate.additionalProperties).toBe(false);
    expect(estimate.required?.slice().sort()).toEqual(['calls', 'unpriced', 'usd']);
  });

  it('mirrors the update params, the release list and the update result fields', () => {
    const update = load('update-params.schema.json');
    expect(prop(update, 'tag').pattern).toBe(RELEASE_TAG.source);
    expectSameShape(update, updateParamsSchema);

    const list = load('releases.schema.json');
    expectSameShape(list, releasesSchema);
    const installed = prop(list, 'installed');
    expect(installed.additionalProperties).toBe(false);
    expect(Object.keys(installed.properties ?? {}).sort()).toEqual(
      Object.keys(releasesSchema.shape.installed.shape).sort(),
    );
    expect(prop(installed, 'web').type).toEqual(['string', 'null']);
    const release = prop(list, 'releases').items ?? {};
    expectSameShape(release, releaseSchema);
    expect(prop(release, 'tag').pattern).toBe(RELEASE_TAG.source);
    expect(prop(release, 'web').type).toEqual(['string', 'null']);
    expect(prop(release, 'installable').type).toBe('boolean');

    const result = load('admin-result.schema.json');
    const step = prop(result, 'steps').items ?? {};
    expect(step.additionalProperties).toBe(false);
    expect(step.required?.slice().sort()).toEqual(['name', 'ok']);
    const doctor = prop(result, 'doctor');
    expect(doctor.additionalProperties).toBe(false);
    expect(doctor.required?.slice().sort()).toEqual(['failed', 'passed']);
    expect(prop(result, 'rolledBack').type).toBe('boolean');
  });

  it('uses the same patterns, limits and enums as the JSON Schemas', () => {
    const apply = load('persona-apply-params.schema.json');
    const files = prop(apply, 'files');
    const file = files.items ?? {};
    expect(prop(file, 'name').pattern).toBe(PERSONA_FILE_NAME.source);
    expect(files.minItems).toBe(1);
    expect(files.maxItems).toBe(20);
    expect(prop(apply, 'note').maxLength).toBe(200);
    expect(prop(apply, 'base').propertyNames?.pattern).toBe(PERSONA_FILE_NAME.source);
    expect((prop(apply, 'base').additionalProperties as Node).pattern).toBe('^[0-9a-f]{64}$');
    expect(file.additionalProperties).toBe(false);
    expectSameShape(apply, personaApplyParamsSchema);

    const rollback = load('persona-rollback-params.schema.json');
    expect(prop(rollback, 'historyId').pattern).toBe(PERSONA_HISTORY_ID.source);
    expectSameShape(rollback, personaRollbackParamsSchema);

    const request = load('admin-request.schema.json');
    expect(prop(request, 'id').pattern).toBe(ADMIN_REQUEST_ID.source);
    expect(prop(request, 'action').enum).toEqual(adminRequestSchema.shape.action.options);
    expect(prop(request, 'requested_by').const).toBe('owner');
    expect(prop(request, 'status').const).toBe('pending');
    expectSameShape(request, adminRequestSchema);

    const result = load('admin-result.schema.json');
    expect(prop(result, 'status').enum).toEqual(adminResultSchema.shape.status.options);
    expect(prop(result, 'code').enum).toEqual(adminResultSchema.shape.code.options);
    expect(prop(result, 'historyId').pattern).toBe(PERSONA_HISTORY_ID.source);
    expectSameShape(result, adminResultSchema);

    const history = load('persona-history.schema.json');
    expectSameShape(history, personaHistorySchema);
    const version = prop(history, 'versions').items ?? {};
    expect(Object.keys(version.properties ?? {}).sort()).toEqual(
      Object.keys(personaHistorySchema.shape.versions.element.shape).sort(),
    );
  });

  it('accepts the same timestamps as the JSON Schema pattern', () => {
    const pattern = new RegExp(prop(load('admin-request.schema.json'), 'created_at').pattern ?? '');
    const row = (created_at: string) =>
      adminRequestSchema.safeParse({
        id: uuid,
        action: 'persona_apply',
        params: {},
        requested_by: 'owner',
        created_at,
        status: 'pending',
      }).success;
    for (const t of [
      '2026-12-15T10:00:00.000Z',
      '2026-12-15T10:00:00Z',
      '2026-12-15T11:00:00+01:00',
      '2026-12-15 10:00:00Z',
      '2026-12-15T10:00:00',
      '2026-02-30T10:00:00Z',
    ])
      expect(row(t), t).toBe(pattern.test(t));
  });
});

describe('persona_apply params', () => {
  const good = {
    files: [{ name: 'character.md', content: '# Hi\n' }],
    base: { 'rules.yaml': sha },
  };

  it('accepts valid params, new files and a note', () => {
    expect(personaApplyParamsSchema.safeParse(good).success).toBe(true);
    expect(
      personaApplyParamsSchema.safeParse({
        ...good,
        files: [
          { name: 'a.yml', content: '' },
          { name: 'B-2_x.y.yaml', content: 'k: v' },
        ],
        note: 'n'.repeat(200),
      }).success,
    ).toBe(true);
    expect(
      personaApplyParamsSchema.safeParse({
        files: [{ name: 'big.md', content: 'x'.repeat(PERSONA_MAX_FILE_BYTES) }],
        base: {},
      }).success,
    ).toBe(true);
  });

  it.each([
    ['no files', { files: [], base: {} }],
    [
      '21 files',
      {
        files: Array.from({ length: 21 }, (_, i) => ({ name: `f${i}.md`, content: '' })),
        base: {},
      },
    ],
    ['traversal', { files: [{ name: '../etc.md', content: '' }], base: {} }],
    ['sub dir', { files: [{ name: 'sub/x.md', content: '' }], base: {} }],
    ['hidden', { files: [{ name: '.x.md', content: '' }], base: {} }],
    ['wrong ext', { files: [{ name: 'x.txt', content: '' }], base: {} }],
    [
      'too large',
      { files: [{ name: 'x.md', content: 'é'.repeat(PERSONA_MAX_FILE_BYTES / 2 + 1) }], base: {} },
    ],
    ['bad hash', { files: [{ name: 'x.md', content: '' }], base: { 'x.md': 'ABC' } }],
    ['bad base name', { files: [{ name: 'x.md', content: '' }], base: { '../x.md': sha } }],
    ['long note', { ...good, note: 'n'.repeat(201) }],
    ['extra key', { ...good, totpCode: '123456' }],
    ['extra file key', { files: [{ name: 'x.md', content: '', mode: 7 }], base: {} }],
    ['no base', { files: [{ name: 'x.md', content: '' }] }],
  ])('refuses %s', (_label, params) => {
    expect(personaApplyParamsSchema.safeParse(params).success).toBe(false);
  });
});

describe('persona_rollback params', () => {
  it('accepts a history id and base', () => {
    expect(
      personaRollbackParamsSchema.safeParse({ historyId, base: { 'a.md': sha } }).success,
    ).toBe(true);
  });
  it.each(['../20261215T143005Z-1a2b3c', '20261215T143005Z-1A2B3C', '2026-12-15', ''])(
    'refuses history id %j',
    (id) => {
      expect(personaRollbackParamsSchema.safeParse({ historyId: id, base: {} }).success).toBe(
        false,
      );
    },
  );
});

describe('update params and release list', () => {
  it.each(['v0.3.0', 'v10.20.30'])('accepts tag %j', (tag) => {
    expect(updateParamsSchema.safeParse({ tag }).success).toBe(true);
  });
  it.each(['0.3.0', 'v0.3', 'v0.3.0-rc.1', 'v0.3.0\n', '../v0.3.0', 'latest', ''])(
    'refuses tag %j',
    (tag) => {
      expect(updateParamsSchema.safeParse({ tag }).success).toBe(false);
    },
  );
  it('refuses extra keys', () => {
    expect(updateParamsSchema.safeParse({ tag: 'v0.3.0', force: true }).success).toBe(false);
  });

  it('parses a release list and the running and final update results', () => {
    expect(
      releasesSchema.safeParse({
        fetchedAt: '2026-12-15T10:00:00.000Z',
        installed: { core: '0.2.3', web: null },
        releases: [
          {
            tag: 'v0.3.0',
            version: '0.3.0',
            publishedAt: '2026-12-14T10:00:00Z',
            notes: '## Added',
            web: '0.2.0',
            installable: true,
          },
        ],
        error: 'rate limited',
      }).success,
    ).toBe(true);
    const base = {
      id: uuid,
      action: 'update',
      message: 'm',
      processedAt: '2026-12-15T10:00:00.000Z',
      from: '0.2.3',
      to: 'v0.3.0',
    };
    expect(adminResultSchema.safeParse({ ...base, status: 'running', code: 'ok' }).success).toBe(
      true,
    );
    expect(
      adminResultSchema.safeParse({
        ...base,
        status: 'failed',
        code: 'rolled_back',
        steps: [{ name: 'backup', ok: true }],
        doctor: { passed: 9, failed: ['api'] },
        rolledBack: true,
      }).success,
    ).toBe(true);
  });
});

describe('persona epoch params', () => {
  it('accepts a name and an epoch id within the limits', () => {
    expect(personaEpochNewParamsSchema.safeParse({ name: 'Morgan' }).success).toBe(true);
    expect(personaEpochNewParamsSchema.safeParse({ name: 'n'.repeat(40) }).success).toBe(true);
    expect(personaEpochRevertParamsSchema.safeParse({ epochId: 'ep-1' }).success).toBe(true);
  });
  it.each([
    ['an empty name', personaEpochNewParamsSchema, { name: '' }],
    ['a long name', personaEpochNewParamsSchema, { name: 'n'.repeat(41) }],
    ['a name that is not text', personaEpochNewParamsSchema, { name: 7 }],
    ['an extra key', personaEpochNewParamsSchema, { name: 'Morgan', totpCode: '123456' }],
    ['an empty epoch id', personaEpochRevertParamsSchema, { epochId: '' }],
    ['a long epoch id', personaEpochRevertParamsSchema, { epochId: 'e'.repeat(41) }],
    ['an extra revert key', personaEpochRevertParamsSchema, { epochId: 'e', force: true }],
  ])('refuses %s', (_label, schema: z.ZodType, params) => {
    expect(schema.safeParse(params).success).toBe(false);
  });

  it('parses an epoch result, with kept paths on a revert', () => {
    expect(
      adminResultSchema.safeParse({
        id: uuid,
        action: 'persona_epoch_revert',
        status: 'applied',
        code: 'ok',
        message: 'epoch reverted',
        processedAt: '2026-12-15T10:00:00.000Z',
        epoch: {
          id: 'ep-1',
          startedAt: '2026-12-14T10:00:00.000Z',
          name: 'Morgan',
          memories: 12,
          shares: 3,
          notes: 2,
          kept: ['notes/a.md'],
        },
      }).success,
    ).toBe(true);
    for (const code of ['no_epoch', 'epoch_failed'])
      expect(adminResultSchema.shape.code.safeParse(code).success).toBe(true);
  });
});

describe('backup_run params', () => {
  it('accepts exactly an empty object', () => {
    expect(backupRunParamsSchema.safeParse({}).success).toBe(true);
  });
  it.each([
    ['an extra key', { force: true }],
    ['a target', { target: 'offsite' }],
    ['null', null],
    ['an array', []],
    ['a string', ''],
  ])('refuses %s', (_label, params) => {
    expect(backupRunParamsSchema.safeParse(params).success).toBe(false);
  });

  it('parses the result of a started backup and of one that could not start', () => {
    const base = { id: uuid, action: 'backup_run', processedAt: '2026-12-15T10:00:00.000Z' };
    expect(
      adminResultSchema.safeParse({
        ...base,
        status: 'applied',
        code: 'ok',
        message: 'backup started; its result appears on the backup page and in the activity log',
      }).success,
    ).toBe(true);
    expect(
      adminResultSchema.safeParse({
        ...base,
        status: 'failed',
        code: 'backup_failed',
        message: 'the backup could not be started',
      }).success,
    ).toBe(true);
  });
});

describe('promise action params', () => {
  it.each(['01JABCDEF0123456789', 'p_1-a', 'a'.repeat(64)])('accepts %s', (id) => {
    expect(promiseActionParamsSchema.safeParse({ id }).success).toBe(true);
  });
  it.each([
    ['an empty id', { id: '' }],
    ['a too long id', { id: 'a'.repeat(65) }],
    ['a path', { id: '../x' }],
    ['a space', { id: 'a b' }],
    ['a number', { id: 42 }],
    ['an extra key', { id: 'abc', reason: 'done' }],
    ['no id', {}],
    ['null', null],
  ])('refuses %s', (_label, params) => {
    expect(promiseActionParamsSchema.safeParse(params).success).toBe(false);
  });
});

describe('voicelab params', () => {
  const good = {
    from: '2026-12-14 18:00',
    to: '2026-12-14 23:30',
    variants: ['gemma-tuned', 'sonnet-ref'],
    samples: 2,
    maxUsd: 2,
  };

  it('accepts valid params, with and without persona files', () => {
    expect(voicelabParamsSchema.safeParse(good).success).toBe(true);
    expect(
      voicelabParamsSchema.safeParse({
        ...good,
        persona: [{ name: 'character.md', content: '# Hi' }],
        maxUsd: 20,
      }).success,
    ).toBe(true);
  });

  it.each([
    ['no variants', { ...good, variants: [] }],
    ['7 variants', { ...good, variants: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }],
    ['bad variant id', { ...good, variants: ['../x'] }],
    ['upper-case variant', { ...good, variants: ['Gemma'] }],
    ['0 samples', { ...good, samples: 0 }],
    ['4 samples', { ...good, samples: 4 }],
    ['fractional samples', { ...good, samples: 1.5 }],
    ['zero cap', { ...good, maxUsd: 0 }],
    ['cap above 20', { ...good, maxUsd: 20.01 }],
    ['ISO time', { ...good, from: '2026-12-14T18:00' }],
    ['seconds', { ...good, to: '2026-12-14 23:30:00' }],
    ['persona traversal', { ...good, persona: [{ name: '../x.md', content: '' }] }],
    ['extra key', { ...good, totpCode: '123456' }],
    ['no cap', { from: good.from, to: good.to, variants: good.variants, samples: 1 }],
  ])('refuses %s', (_label, params) => {
    expect(voicelabParamsSchema.safeParse(params).success).toBe(false);
  });
});
