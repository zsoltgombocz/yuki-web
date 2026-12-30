import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { analysisSchema } from '../src/lib/analysis';
import { backupStatusSchema } from '../src/lib/backup';
import { MEMORY_KINDS } from '../src/lib/memories';
import { memoryItemSchema, personDetailSchema } from '../src/lib/people';
import { adminRequestSchema, adminResultSchema } from '../src/lib/persona';
import { MERGE_STATUSES, mergeListSchema, mergeProposalSchema } from '../src/lib/merges';
import { MIND_NODE_TYPES, mindNodeSchema } from '../src/lib/mind';
import { revertBody } from '../src/lib/mind-habits';
import {
  IDEA_STATUSES,
  mindIdeaSchema,
  mindIdeasSchema,
  mindTimelineItemSchema,
  mindTimelinePageSchema,
} from '../src/lib/mind-timeline';
import {
  EVENT_ACTORS,
  FACT_VERDICTS,
  LINE_MARKS,
  NEW_PITCH_MAX,
  NEW_TITLE_MAX,
  newProductionBody,
  PRODUCTION_STATES,
  productionDetailSchema,
  productionEventSchema,
  productionListSchema,
  productionRevisionSchema,
  productionSchema,
  productionSourceSchema,
  productionSummarySchema,
  REVIEW_NOTE_MAX,
  reviewActions,
  reviewBody,
  scriptLineSchema,
  scriptPackageSchema,
  scriptSceneSchema,
} from '../src/lib/productions';
import {
  approveBody,
  CONTENT_MOVES,
  CONTENT_NEW_KINDS,
  CONTENT_STATUSES,
  contentApprovalSchema,
  contentChecksSchema,
  contentDetailSchema,
  contentEventSchema,
  contentItemSchema,
  contentLinkSchema,
  contentListSchema,
  contentSummarySchema,
  contentVersionSchema,
  decideBody,
  editBody,
  newContentBody,
  publishBody,
} from '../src/lib/content';
import { configHistorySchema, configViewSchema } from '../src/lib/settings';
import { closedPromiseSchema, openPromiseListSchema, openPromiseSchema } from '../src/lib/promises';
import {
  budgetSchema,
  COST_ORIGINS,
  costOriginRowSchema,
  costSummarySchema,
  CONTENT_FILTER_ACTIONS,
  CONTENT_FILTER_LAYERS,
  runnerJobSchema,
  initiativeSchema,
  statusSchema,
  traceSchema,
} from '../src/lib/schemas';

/*
 * The viewer's zod schemas read the same keys as the copied contract documents. The viewer keeps
 * fields that newer contracts added optional, so an older core still parses.
 */

interface Node {
  anyOf?: Node[];
  type?: string | string[];
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  enum?: string[];
  minLength?: number;
  maxLength?: number;
  additionalProperties?: boolean;
  'x-contract-version'?: string;
}

function load(name: string): Node {
  return JSON.parse(
    readFileSync(new URL(`../../contracts/${name}`, import.meta.url), 'utf8'),
  ) as Node;
}

function prop(n: Node | undefined, key: string): Node {
  const p = n?.properties?.[key];
  if (p === undefined) throw new Error(`missing property ${key}`);
  return p;
}

const keysOf = (n: Node): string[] => Object.keys(n.properties ?? {}).sort();
const zodKeys = (s: z.ZodObject): string[] => Object.keys(s.shape).sort();

describe('read contract mirror', () => {
  it('copies contract 2.41.0 with the closed promise, mind export, analysis, timeline, ideas, production and mind revert documents', () => {
    for (const f of [
      'closed-promise.schema.json',
      'open-promises.schema.json',
      'cost-summary.schema.json',
      'status.schema.json',
      'person-detail.schema.json',
      'mind-export.schema.json',
      'config-view.schema.json',
      'config-history.schema.json',
      'merge-list.schema.json',
      'analysis.schema.json',
      'backup-status.schema.json',
      'mind-timeline.schema.json',
      'mind-ideas.schema.json',
      'production-list.schema.json',
      'production-detail.schema.json',
      'production-review-params.schema.json',
      'production-new-params.schema.json',
      'mind-revert-params.schema.json',
      'mind-node-detail.schema.json',
      'mind-event.schema.json',
    ])
      expect(load(f)['x-contract-version']).toBe('2.41.0');
  });

  it('knows every node type of the one mind and files mind_revert with exactly { eventId }', () => {
    const detail = load('mind-node-detail.schema.json');
    const node = prop(detail, 'node');
    expect(prop(node, 'type').enum).toEqual([...MIND_NODE_TYPES]);
    expect(keysOf(node)).toEqual(expect.arrayContaining(zodKeys(mindNodeSchema)));
    const params = load('mind-revert-params.schema.json');
    expect(keysOf(params)).toEqual(Object.keys(revertBody(7)).sort());
    expect(params.required).toEqual(['eventId']);
    expect(prop(params, 'eventId').type).toBe('integer');
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('mind_revert');
    expect(prop(load('admin-result.schema.json'), 'code').enum).toEqual(
      expect.arrayContaining(['unknown_event', 'not_revertible', 'revert_failed']),
    );
  });

  it('reads every key of the production list and detail', () => {
    const listDoc = load('production-list.schema.json');
    expect(keysOf(listDoc)).toEqual(zodKeys(productionListSchema));
    const item = prop(listDoc, 'items').items;
    expect(keysOf(item ?? {})).toEqual(zodKeys(productionSummarySchema));
    expect(prop(item, 'state').enum).toEqual([...PRODUCTION_STATES]);

    const detailDoc = load('production-detail.schema.json');
    expect(keysOf(detailDoc)).toEqual(zodKeys(productionDetailSchema));
    const production = prop(detailDoc, 'production');
    expect(keysOf(production)).toEqual(zodKeys(productionSchema));
    expect(keysOf(prop(production, 'sources').items ?? {})).toEqual(
      zodKeys(productionSourceSchema),
    );
    const rev = prop(detailDoc, 'revisions').items;
    expect(keysOf(rev ?? {})).toEqual(zodKeys(productionRevisionSchema));
    const pkg = prop(rev, 'package');
    expect(keysOf(pkg)).toEqual(zodKeys(scriptPackageSchema));
    const line = prop(pkg, 'lines').items;
    expect(keysOf(line ?? {})).toEqual(zodKeys(scriptLineSchema));
    expect(prop(line, 'mark').enum).toEqual([...LINE_MARKS]);
    expect(keysOf(prop(pkg, 'scenes').items ?? {})).toEqual(zodKeys(scriptSceneSchema));
    const event = prop(detailDoc, 'events').items;
    expect(keysOf(event ?? {})).toEqual(zodKeys(productionEventSchema));
    expect(prop(event, 'actor').enum).toEqual([...EVENT_ACTORS]);
    expect(prop(event, 'to').enum).toEqual([...PRODUCTION_STATES]);
    // check and filter are anyOf [object, null]: read their object branch.
    const anyOfObject = (n: Node): Node | undefined =>
      (n as { anyOf?: Node[] }).anyOf?.find((b) => b.type === 'object');
    const check = anyOfObject(prop(rev, 'check'));
    const checkLine = prop(check, 'lines').items;
    expect(keysOf(checkLine ?? {})).toEqual(['line', 'reason', 'verdict']);
    expect(prop(checkLine, 'verdict').enum).toEqual([...FACT_VERDICTS]);
    const filter = anyOfObject(prop(rev, 'filter'));
    expect(keysOf(filter ?? {})).toEqual(['hits', 'ok', 'unchecked']);
    expect(keysOf(prop(filter, 'hits').items ?? {})).toEqual(['category', 'layer']);
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('production_review');
    expect(prop(load('admin-result.schema.json'), 'code').enum).toEqual(
      expect.arrayContaining(['unknown_production', 'production_failed']),
    );
  });

  it('files production_review with start and production_new with exactly { title, pitch }', () => {
    const review = load('production-review-params.schema.json');
    expect(prop(review, 'decision').enum).toEqual(['start', 'approve', 'changes', 'reject']);
    expect(Object.keys(reviewActions('idea_accepted'))).toEqual(prop(review, 'decision').enum);
    expect(prop(review, 'note').maxLength).toBe(REVIEW_NOTE_MAX);
    expect(keysOf(review)).toEqual(Object.keys(reviewBody('p1', 'start', 'a note')).sort());
    const params = load('production-new-params.schema.json');
    expect(params.additionalProperties).toBe(false);
    expect(keysOf(params)).toEqual(Object.keys(newProductionBody('t', 'p')).sort());
    expect([...(params.required ?? [])].sort()).toEqual(['pitch', 'title']);
    expect(prop(params, 'title').minLength).toBe(1);
    expect(prop(params, 'title').maxLength).toBe(NEW_TITLE_MAX);
    expect(prop(params, 'pitch').minLength).toBe(1);
    expect(prop(params, 'pitch').maxLength).toBe(NEW_PITCH_MAX);
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('production_new');
  });

  it('reads every key of the content list and detail (generated with contract 2.41.0)', () => {
    const listDoc = load('content-list.schema.json');
    expect(listDoc['x-contract-version']).toBe('2.41.0');
    expect(keysOf(listDoc)).toEqual(zodKeys(contentListSchema));
    const item = prop(listDoc, 'items').items ?? {};
    expect(keysOf(item)).toEqual(zodKeys(contentSummarySchema));
    expect(prop(item, 'status').enum).toEqual([...CONTENT_STATUSES]);
    expect(keysOf(prop(listDoc, 'counts'))).toEqual([...CONTENT_STATUSES].sort());

    const detailDoc = load('content-detail.schema.json');
    expect(detailDoc['x-contract-version']).toBe('2.41.0');
    expect(keysOf(detailDoc)).toEqual(zodKeys(contentDetailSchema));
    expect(keysOf(prop(detailDoc, 'item'))).toEqual(zodKeys(contentItemSchema));
    expect(keysOf(prop(prop(detailDoc, 'item'), 'links').items ?? {})).toEqual(
      zodKeys(contentLinkSchema),
    );
    const v = prop(detailDoc, 'versions').items ?? {};
    expect(keysOf(v)).toEqual(zodKeys(contentVersionSchema));
    expect(keysOf(prop(v, 'checks').anyOf?.[0] ?? {})).toEqual(zodKeys(contentChecksSchema));
    expect(keysOf(prop(detailDoc, 'approvals').items ?? {})).toEqual(
      zodKeys(contentApprovalSchema),
    );
    expect(keysOf(prop(detailDoc, 'events').items ?? {})).toEqual(zodKeys(contentEventSchema));
    expect(prop(detailDoc, 'allowed').items?.enum).toEqual([...CONTENT_MOVES]);
  });

  it('files the content actions with exactly the keys of their params', () => {
    const request = prop(load('admin-request.schema.json'), 'action').enum ?? [];
    for (const a of [
      'content_new',
      'content_decide',
      'content_approve',
      'content_edit',
      'content_publish',
    ])
      expect(request).toContain(a);
    expect(prop(load('admin-result.schema.json'), 'code').enum).toEqual(
      expect.arrayContaining(['stale', 'unknown_content', 'not_allowed', 'content_failed']),
    );
    const add = load('content-new-params.schema.json');
    expect(keysOf(add)).toEqual(Object.keys(newContentBody('post', 't', 'p')).sort());
    expect(prop(add, 'kind').enum).toEqual([...CONTENT_NEW_KINDS]);
    const decide = load('content-decide-params.schema.json');
    expect(keysOf(decide)).toEqual(Object.keys(decideBody('c', 'changes', 'n')).sort());
    const approve = load('content-approve-params.schema.json');
    expect(keysOf(approve)).toEqual(
      Object.keys(approveBody('c', { id: 'v', hash: 'a'.repeat(64) })).sort(),
    );
    expect(approve.required?.slice().sort()).toEqual(['hash', 'id', 'versionId']);
    const edit = load('content-edit-params.schema.json');
    expect(keysOf(edit)).toEqual(
      Object.keys(editBody('c', 'v', { posts: ['a'], targetUrl: 'u', imageBrief: 'b' })).sort(),
    );
    expect(edit.required?.slice().sort()).toEqual(['baseVersionId', 'id', 'posts']);
    const publish = load('content-publish-params.schema.json');
    expect(keysOf(publish)).toEqual(Object.keys(publishBody('c', 'a', 'u')).sort());
  });

  it('reads every key of the mind timeline and the video ideas', () => {
    const timeline = load('mind-timeline.schema.json');
    expect(keysOf(timeline)).toEqual(zodKeys(mindTimelinePageSchema));
    expect(keysOf(prop(timeline, 'items').items ?? {})).toEqual(zodKeys(mindTimelineItemSchema));
    const ideas = load('mind-ideas.schema.json');
    expect(keysOf(ideas)).toEqual(zodKeys(mindIdeasSchema));
    const idea = prop(ideas, 'items').items;
    expect(keysOf(idea ?? {})).toEqual(zodKeys(mindIdeaSchema));
    expect(prop(idea, 'status').enum).toEqual([...IDEA_STATUSES]);
    expect(prop(load('admin-request.schema.json'), 'action').enum).toContain('idea_decide');
    expect(prop(load('admin-result.schema.json'), 'code').enum).toEqual(
      expect.arrayContaining(['unknown_idea', 'idea_failed']),
    );
  });

  it('reads every key of the analysis and of its days', () => {
    const doc = load('analysis.schema.json');
    expect(keysOf(doc)).toEqual(zodKeys(analysisSchema));
    const day = prop(doc, 'days').items ?? {};
    expect(keysOf(day)).toEqual(zodKeys(analysisSchema.shape.days.element));
    for (const k of ['topics', 'repetition', 'curiosities', 'promises', 'coverage'] as const)
      expect(keysOf(prop(doc, k))).toEqual(zodKeys(analysisSchema.shape[k]));
    const warning = prop(doc, 'warnings').items ?? {};
    expect(keysOf(warning)).toEqual(zodKeys(analysisSchema.shape.warnings.element));
  });

  it('reads every key of the analysis impact, optional for older cores', () => {
    const doc = load('analysis.schema.json');
    expect(doc.required).toContain('impact');
    const impact = prop(doc, 'impact');
    const zodImpact = analysisSchema.shape.impact.unwrap();
    expect(analysisSchema.shape.impact.safeParse(undefined).success).toBe(true);
    expect(keysOf(impact)).toEqual(zodKeys(zodImpact));
    expect(keysOf(prop(impact, 'thought'))).toEqual(zodKeys(zodImpact.shape.thought));
    expect(keysOf(prop(impact, 'finding'))).toEqual(zodKeys(zodImpact.shape.finding));
    const example = prop(impact, 'closest').items ?? {};
    expect(keysOf(example)).toEqual(zodKeys(zodImpact.shape.closest.element));
    expect(prop(example, 'kind').enum).toEqual(['thought', 'finding']);
    const exportDoc = load('mind-export.schema.json');
    expect(exportDoc.required).toEqual(expect.arrayContaining(['exposures', 'impact']));
    expect(keysOf(prop(exportDoc, 'impact'))).toEqual(zodKeys(zodImpact));
  });

  it('reads the last problem of a backup target, optional for older cores', () => {
    const target = prop(load('backup-status.schema.json'), 'targets').items ?? {};
    expect(keysOf(target)).toEqual(zodKeys(backupStatusSchema.shape.targets.element));
    expect(target.required ?? []).not.toContain('lastProblem');
    const problem = backupStatusSchema.shape.targets.element.shape.lastProblem.unwrap().unwrap();
    const nullable = prop(target, 'lastProblem') as Node & { anyOf?: Node[] };
    expect(keysOf(nullable.anyOf?.find((n) => n.type === 'object') ?? {})).toEqual(
      zodKeys(problem),
    );
  });

  it('reads every key of a merge proposal and the doctor checks of a result', () => {
    const list = load('merge-list.schema.json');
    expect(keysOf(list)).toEqual(zodKeys(mergeListSchema));
    const item = prop(list, 'items').items;
    expect(item).toBeDefined();
    expect(keysOf(item ?? {})).toEqual(zodKeys(mergeProposalSchema));
    expect(prop(item, 'status').enum).toEqual([...MERGE_STATUSES]);
    const result = load('admin-result.schema.json');
    const check = prop(result, 'checks').items ?? {};
    expect(keysOf(check)).toEqual(zodKeys(adminResultSchema.shape.checks.unwrap().element));
    expect(prop(load('admin-request.schema.json'), 'action').enum).toEqual(
      expect.arrayContaining(['merge_apply', 'merge_reject', 'doctor_run']),
    );
  });

  it('reads every key of the config view and the config history', () => {
    expect(keysOf(load('config-view.schema.json'))).toEqual(zodKeys(configViewSchema));
    const history = load('config-history.schema.json');
    expect(keysOf(history)).toEqual(zodKeys(configHistorySchema));
    expect(keysOf(prop(history, 'versions').items ?? {})).toEqual(
      zodKeys(configHistorySchema.shape.versions.element),
    );
    const result = load('admin-result.schema.json');
    for (const k of ['paths', 'deprecations']) {
      expect(prop(result, k)).toBeDefined();
      expect(Object.keys(adminResultSchema.shape)).toContain(k);
    }
    expect(Object.keys(adminRequestSchema.shape.summary.shape)).toEqual(
      expect.arrayContaining(['keys', 'wholeFile']),
    );
  });

  it('reads every key of an open promise, with the run that made it', () => {
    const doc = load('open-promises.schema.json');
    const item = prop(doc, 'items').items;
    expect(item).toBeDefined();
    expect(keysOf(item ?? {})).toEqual(zodKeys(openPromiseSchema));
    expect(item?.required).toContain('runId');
    expect(keysOf(doc)).toEqual(zodKeys(openPromiseListSchema));
    // An older core sends no runId and no recentlyClosed: still a valid list.
    expect(
      openPromiseListSchema.safeParse({
        items: [
          {
            id: 'p1',
            content: 'x',
            person: null,
            createdAt: '2026-12-10T10:00:00.000Z',
            status: 'open',
            dueAt: null,
            progressAt: '2026-12-10T10:00:00.000Z',
            heartbeatAt: null,
            stale: false,
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('reads every key of a closed promise, in both documents', () => {
    const own = load('closed-promise.schema.json');
    expect(keysOf(own)).toEqual(zodKeys(closedPromiseSchema));
    expect([...(own.required ?? [])].sort()).toEqual(zodKeys(closedPromiseSchema));
    expect(prop(own, 'status').enum).toEqual(['done', 'dropped']);
    const listed = prop(load('open-promises.schema.json'), 'recentlyClosed').items;
    expect(keysOf(listed ?? {})).toEqual(zodKeys(closedPromiseSchema));
  });

  it('reads the spend by origin and the inner-life budget', () => {
    const doc = load('cost-summary.schema.json');
    expect(keysOf(doc)).toEqual(zodKeys(costSummarySchema));
    const row = prop(doc, 'byOrigin').items;
    expect(keysOf(row ?? {})).toEqual(zodKeys(costOriginRowSchema));
    expect(prop(row, 'origin').enum).toEqual([...COST_ORIGINS]);
    for (const budget of [prop(doc, 'budget'), prop(load('status.schema.json'), 'budget')]) {
      expect(keysOf(budget)).toEqual(zodKeys(budgetSchema));
      expect(keysOf(prop(budget, 'innerLife'))).toEqual(['capUsd', 'spentUsd']);
      expect(budget.required).not.toContain('innerLife');
    }
    expect(zodKeys(statusSchema)).toContain('budget');
  });

  it('reads her pages about a person and the end of a time-bound thread, optional for older cores', () => {
    const doc = load('person-detail.schema.json');
    expect(keysOf(doc)).toEqual(zodKeys(personDetailSchema));
    const page = prop(doc, 'pages').items ?? {};
    expect(keysOf(page)).toEqual(zodKeys(memoryItemSchema));
    expect(keysOf(prop(doc, 'threads').items ?? {})).toEqual(zodKeys(memoryItemSchema));
    const item = load('memory-item.schema.json');
    expect(keysOf(item)).toEqual(zodKeys(memoryItemSchema));
    expect(item.required).toContain('endsAt');
    // The kinds the Memory filter offers are the kinds the contract names.
    const kinds = (prop(item, 'kind') as Node & { description?: string }).description ?? '';
    const named = kinds
      .replace(/^One of /, '')
      .replace(/\.$/, '')
      .split(', ');
    expect([...MEMORY_KINDS].sort()).toEqual([...named].sort());
    expect(named).toContain('person_page');
    // An older core sends neither pages nor endsAt: still a valid person.
    const old = {
      id: 'm1',
      kind: 'thread',
      personId: null,
      personName: null,
      title: null,
      section: null,
      content: 'x',
      status: 'open',
      visibility: { kind: 'public' },
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
      revisions: 0,
    };
    expect(memoryItemSchema.safeParse(old).success).toBe(true);
    expect(personDetailSchema.shape.pages.safeParse(undefined).success).toBe(true);
  });

  it('reads the run of a person’s promise', () => {
    const doc = load('person-detail.schema.json');
    const item = prop(doc, 'promises').items;
    expect(keysOf(item ?? {})).toContain('runId');
    expect(zodKeys(personDetailSchema)).toContain('promises');
  });
});

describe('status: the scheduler and the runner queue', () => {
  it('reads now.scheduler and now.queue with the contract keys, optional for older cores', () => {
    const now = prop(load('status.schema.json'), 'now');
    const zodNow = statusSchema.shape.now.unwrap();
    expect(keysOf(now)).toEqual(zodKeys(zodNow));
    expect(prop(now, 'scheduler').enum).toEqual(zodNow.shape.scheduler.unwrap().options);
    const job = prop(now, 'queue').items ?? {};
    expect(keysOf(job)).toEqual(zodKeys(runnerJobSchema));
    expect(job.required?.slice().sort()).toEqual(zodKeys(runnerJobSchema));
    expect(prop(job, 'class').enum).toEqual(runnerJobSchema.shape.class.options);
    expect(prop(job, 'state').enum).toEqual(runnerJobSchema.shape.state.options);
    // Required in 2.25.0, optional here so an older core still parses.
    expect(now.required).toEqual(expect.arrayContaining(['scheduler', 'queue']));
    expect(zodNow.shape.queue.safeParse(undefined).success).toBe(true);
    expect(zodNow.shape.scheduler.safeParse(undefined).success).toBe(true);
  });
});

describe('status: her initiative', () => {
  it('reads initiative with the contract keys, optional for older cores', () => {
    const doc = prop(load('status.schema.json'), 'initiative');
    expect(keysOf(doc)).toEqual(zodKeys(initiativeSchema));
    expect(statusSchema.shape.initiative.unwrap()).toBe(initiativeSchema);
    expect(statusSchema.shape.initiative.safeParse(undefined).success).toBe(true);
  });
});

describe('trace: the content filter hits', () => {
  it('reads contentFilter with the contract keys, layers and actions, optional for older cores', () => {
    for (const f of ['trace.schema.json', 'run-detail.schema.json', 'export.schema.json'])
      expect(load(f)['x-contract-version']).toBe('2.41.0');
    const doc = load('trace.schema.json');
    const field = prop(doc, 'contentFilter');
    expect(field.type).toBe('array');
    const hit = field.items ?? {};
    const zodHit = traceSchema.shape.contentFilter.unwrap().element;
    expect(keysOf(hit)).toEqual(zodKeys(zodHit));
    expect(hit.required?.slice().sort()).toEqual(zodKeys(zodHit));
    expect(prop(hit, 'layer').enum).toEqual([...CONTENT_FILTER_LAYERS]);
    expect(prop(hit, 'action').enum).toEqual([...CONTENT_FILTER_ACTIONS]);
    expect(doc.required ?? []).not.toContain('contentFilter');
    expect(traceSchema.shape.contentFilter.safeParse(undefined).success).toBe(true);
    expect(
      traceSchema.shape.contentFilter.parse([
        { layer: 'blocklist', category: 'slur', action: 'rewritten' },
      ]),
    ).toEqual([{ layer: 'blocklist', category: 'slur', action: 'rewritten' }]);
  });
});
