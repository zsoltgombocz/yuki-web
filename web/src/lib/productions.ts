import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { getJson } from './api';
import { retryUnlessUnsupported } from './core-support';
import { unifiedDiff, type FileDiff } from './diff';
import type { AdminRequest } from './persona';
import { stepUpPhase } from './step-up';

/*
 * The Productions page (contract 2.23.0). Accepting one of her video ideas creates a production:
 * she researches it, writes a script package (narration lines marked fact, interpretation,
 * speculation or joke with their sources, scenes, on-screen text, captions), and the core fact
 * checks and filters it before it waits for the owner's review. `GET /api/v1/productions` lists
 * them with the format mix; `GET /api/v1/productions/{id}` has every revision with its check and
 * filters, and every state change. An accepted idea waits until the owner starts it (`start`);
 * the owner can also start a video on a topic of their own (`production_new`). The owner
 * approves, asks for changes (with a note) or rejects through a `production_review` admin request
 * that root runs. Nothing is published by her.
 *
 * An older core answers 404 for both routes, and the page says which core it needs. Every text
 * here is written by the model or fetched from the web: it is data, rendered only as React text.
 */

/** The release that brought productions. */
export const PRODUCTIONS_MIN_CORE = 'yuki-core with contract 2.23.0';

/** The API paths. */
export const PRODUCTIONS_API_PATH = '/api/v1/productions';
export const productionApiPath = (id: string): string =>
  `${PRODUCTIONS_API_PATH}/${encodeURIComponent(id)}`;

/** The yuki-web endpoint that files a `production_review` request. */
export const PRODUCTION_REVIEW_PATH = '/admin/productions/review';

/** The yuki-web endpoint that files a `production_new` request. */
export const PRODUCTION_NEW_PATH = '/admin/productions/new';

/** The longest note the owner can send with a review. */
export const REVIEW_NOTE_MAX = 2000;
/** The longest title of a new video. */
export const NEW_TITLE_MAX = 120;
/** The longest "what it should be about" of a new video. */
export const NEW_PITCH_MAX = 600;

/** Every state of a production, in the order they usually come. */
export const PRODUCTION_STATES = [
  'idea_accepted',
  'researching',
  'scripting',
  'fact_check',
  'script_review',
  'producing',
  'video_review',
  'approved',
  'published',
  'revising',
  'deferred',
  'rejected',
  'failed',
] as const;

/** How a script line is meant. */
export const LINE_MARKS = ['fact', 'interpretation', 'speculation', 'joke'] as const;
/** What the fact check says about a fact line. */
export const FACT_VERDICTS = ['supported', 'weak', 'unsupported'] as const;
/** Who moved a production. */
export const EVENT_ACTORS = ['owner', 'yuki', 'system'] as const;

/** One production as a list row. Enumerated words stay strings so a newer core still parses. */
export const productionSummarySchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  pitch: z.string(),
  format: z.string().nullable(),
  state: z.string(),
  revision: z.number(),
  approvedRevision: z.number().nullable(),
  failure: z.string().nullable(),
  costUsd: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProductionSummary = z.infer<typeof productionSummarySchema>;

/** `GET /api/v1/productions`: newest first, with the format mix and the owner's target mix. */
export const productionListSchema = z.object({
  items: z.array(productionSummarySchema),
  formatMix: z.record(z.string(), z.number()),
  targetMix: z.record(z.string(), z.number()).nullable(),
});
export type ProductionList = z.infer<typeof productionListSchema>;

/** A source she kept while researching. */
export const productionSourceSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  accessedAt: z.string().nullable(),
  note: z.string(),
});
export type ProductionSource = z.infer<typeof productionSourceSchema>;

/** One narration line of a script. */
export const scriptLineSchema = z.object({
  text: z.string(),
  /** fact | interpretation | speculation | joke (a string for newer cores). */
  mark: z.string(),
  /** Ids of the sources it rests on. */
  sources: z.array(z.string()),
});
export type ScriptLine = z.infer<typeof scriptLineSchema>;

/** One scene: which lines (0-based), how she performs them and what is shown. */
export const scriptSceneSchema = z.object({
  lines: z.array(z.number()),
  performance: z.string(),
  visual: z.string(),
  assets: z.array(z.string()),
  seconds: z.number().nullable(),
});
export type ScriptScene = z.infer<typeof scriptSceneSchema>;

/** The script package of one revision. */
export const scriptPackageSchema = z.object({
  workingTitle: z.string(),
  format: z.string(),
  coreIdea: z.string(),
  takeaway: z.string(),
  lines: z.array(scriptLineSchema),
  scenes: z.array(scriptSceneSchema),
  targetSeconds: z.number().nullable(),
  onScreenText: z.array(z.string()),
  captions: z.string(),
  sources: z.array(productionSourceSchema),
  reviewNotes: z.string(),
});
export type ScriptPackage = z.infer<typeof scriptPackageSchema>;

/** The fact check of one fact line (`line` is 0-based). */
export const lineCheckSchema = z.object({
  line: z.number(),
  verdict: z.string(),
  reason: z.string(),
});
export type LineCheck = z.infer<typeof lineCheckSchema>;

/** The content filters' outcome: categories only, never the matched text. */
export const filterHitSchema = z.object({ layer: z.string(), category: z.string() });
export const packageFilterSchema = z.object({
  ok: z.boolean(),
  hits: z.array(filterHitSchema),
  /** Some check could not run (e.g. the model check failed). */
  unchecked: z.boolean(),
});
export type PackageFilter = z.infer<typeof packageFilterSchema>;

/** One script revision with its fact check and filters (null before they ran). */
export const productionRevisionSchema = z.object({
  revision: z.number(),
  createdAt: z.string(),
  runId: z.string().nullable(),
  package: scriptPackageSchema,
  check: z.object({ lines: z.array(lineCheckSchema) }).nullable(),
  filter: packageFilterSchema.nullable(),
});
export type ProductionRevision = z.infer<typeof productionRevisionSchema>;

/** One state change. */
export const productionEventSchema = z.object({
  id: z.number(),
  ts: z.string(),
  actor: z.string(),
  from: z.string().nullable(),
  to: z.string(),
  reason: z.string().nullable(),
  runId: z.string().nullable(),
});
export type ProductionEvent = z.infer<typeof productionEventSchema>;

/** The production itself in the detail. */
export const productionSchema = productionSummarySchema.extend({
  /** The owner's latest change request. */
  note: z.string().nullable(),
  research: z.string().nullable(),
  sources: z.array(productionSourceSchema),
  origin: z.record(z.string(), z.unknown()),
});
export type Production = z.infer<typeof productionSchema>;

/** `GET /api/v1/productions/{id}`. */
export const productionDetailSchema = z.object({
  production: productionSchema,
  revisions: z.array(productionRevisionSchema),
  events: z.array(productionEventSchema),
});
export type ProductionDetail = z.infer<typeof productionDetailSchema>;

/** Query keys. */
export const productionKeys = {
  all: ['productions'] as const,
  list: ['productions', 'list'] as const,
  detail: (id: string) => ['productions', 'detail', id] as const,
};

/** The production list. An older core without the route answers 404 and is not retried. */
export function productionListQuery() {
  return queryOptions({
    queryKey: productionKeys.list,
    queryFn: ({ signal }) => getJson(PRODUCTIONS_API_PATH, productionListSchema, {}, signal),
    retry: retryUnlessUnsupported,
  });
}

/** One production's detail. */
export function productionDetailQuery(id: string) {
  return queryOptions({
    queryKey: productionKeys.detail(id),
    queryFn: ({ signal }) => getJson(productionApiPath(id), productionDetailSchema, {}, signal),
    retry: retryUnlessUnsupported,
  });
}

/** A readable name for a state. */
export function stateLabel(state: string): string {
  switch (state) {
    case 'idea_accepted':
      return 'idea accepted';
    case 'fact_check':
      return 'fact check';
    case 'script_review':
      return 'script review';
    case 'producing':
      return 'waiting for video';
    case 'video_review':
      return 'video review';
    default:
      return state.replaceAll('_', ' ');
  }
}

/** States in which the production waits for the owner's review. */
const OWNER_STATES = new Set(['script_review', 'video_review']);
/** States of an accepted idea that waits for the owner to start it. */
const START_STATES = new Set(['idea_accepted', 'deferred']);
/** States in which she (or the core) is working on it. */
const WORKING_STATES = new Set(['researching', 'scripting', 'fact_check', 'revising', 'producing']);

/** Whether a production waits for the owner's review. */
export function waitsForOwner(state: string): boolean {
  return OWNER_STATES.has(state);
}

/** Whether a production is an accepted idea that waits for the owner to start it. */
export function waitsForStart(state: string): boolean {
  return START_STATES.has(state);
}

/** The badge tone of a state. */
export function stateTone(state: string): 'ok' | 'warn' | 'bad' | 'run' | 'quiet' {
  if (OWNER_STATES.has(state) || state === 'idea_accepted') return 'warn';
  if (WORKING_STATES.has(state)) return 'run';
  if (state === 'failed') return 'bad';
  if (state === 'approved' || state === 'published') return 'ok';
  return 'quiet';
}

/** The groups of the queue, in the order the page shows them. */
export type ProductionGroupKey = 'review' | 'start' | 'working' | 'failed' | 'done' | 'closed';
export const PRODUCTION_GROUPS: readonly { key: ProductionGroupKey; title: string }[] = [
  { key: 'review', title: 'Waiting for you' },
  { key: 'start', title: 'Accepted ideas, waiting for you to start' },
  { key: 'working', title: 'In progress' },
  { key: 'failed', title: 'Failed' },
  { key: 'done', title: 'Approved' },
  { key: 'closed', title: 'Rejected' },
];

/** Which queue group a state belongs to. */
export function productionGroup(state: string): ProductionGroupKey {
  if (OWNER_STATES.has(state)) return 'review';
  if (START_STATES.has(state)) return 'start';
  if (state === 'failed') return 'failed';
  if (state === 'approved' || state === 'published') return 'done';
  if (state === 'rejected') return 'closed';
  // Working states, and any state a newer core adds.
  return 'working';
}

/** The non-empty groups of the queue, each newest-updated first; "Waiting for you" leads. */
export function groupProductions(
  items: readonly ProductionSummary[],
): { key: ProductionGroupKey; title: string; items: ProductionSummary[] }[] {
  return PRODUCTION_GROUPS.map((g) => ({
    ...g,
    items: items
      .filter((p) => productionGroup(p.state) === g.key)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  })).filter((g) => g.items.length > 0);
}

/** What the owner decides about a production: start an accepted idea, or review its script. */
export type ReviewDecision = 'start' | 'approve' | 'changes' | 'reject';

/** Which buttons a production in this state offers. */
export function reviewActions(state: string): Record<ReviewDecision, boolean> {
  return {
    start: START_STATES.has(state),
    approve: state === 'script_review',
    changes: state === 'script_review' || state === 'video_review' || state === 'failed',
    reject: state !== 'rejected' && state !== 'published' && state !== 'approved',
  };
}

/** The params of a review as `POST /admin/productions/review` takes them. */
export function reviewBody(
  id: string,
  decision: ReviewDecision,
  note: string,
): { id: string; decision: ReviewDecision; note?: string } {
  const trimmed = note.trim();
  return trimmed === '' ? { id, decision } : { id, decision, note: trimmed };
}

/** Why a start note cannot be sent (it is optional), or null when it can. */
export function startNoteProblem(note: string): string | null {
  if (note.trim().length > REVIEW_NOTE_MAX) return `At most ${String(REVIEW_NOTE_MAX)} characters.`;
  return null;
}

/** The params of a new video as `POST /admin/productions/new` takes them (trimmed). */
export function newProductionBody(title: string, pitch: string): { title: string; pitch: string } {
  return { title: title.trim(), pitch: pitch.trim() };
}

/** Why a new video cannot be sent yet, or null when it can. */
export function newProductionProblem(title: string, pitch: string): string | null {
  const b = newProductionBody(title, pitch);
  if (b.title === '') return 'Give it a title.';
  if (b.title.length > NEW_TITLE_MAX)
    return `A title has at most ${String(NEW_TITLE_MAX)} characters.`;
  if (b.pitch === '') return 'Say what it should be about.';
  if (b.pitch.length > NEW_PITCH_MAX)
    return `What it should be about has at most ${String(NEW_PITCH_MAX)} characters.`;
  return null;
}

/** The production a new video started, from root's message ("production <id>: researching"). */
export function productionIdFromNewMessage(message: string): string | null {
  const m = /^production\s+([A-Za-z0-9_-]{1,64}):/.exec(message);
  return m?.[1] ?? null;
}

/** Why a change request cannot be sent yet, or null when it can. */
export function changeNoteProblem(note: string): string | null {
  if (note.trim() === '') return 'Say what she should change.';
  if (note.trim().length > REVIEW_NOTE_MAX) return `At most ${String(REVIEW_NOTE_MAX)} characters.`;
  return null;
}

/** Where a review is, from the buttons to the server's answer. */
export type ReviewPhase = 'idle' | 'sending' | 'waiting' | 'done' | 'refused';

/** The phase of a review: the filed request's state once there is one. */
export function reviewPhase(input: {
  sending: boolean;
  filed: boolean;
  request: Pick<AdminRequest, 'status' | 'resultError'> | null | undefined;
}): ReviewPhase {
  if (input.sending) return 'sending';
  if (!input.filed) return 'idle';
  const p = stepUpPhase({ dialogOpen: false, sending: false, request: input.request, filed: true });
  return p === 'done' || p === 'refused' ? p : 'waiting';
}

/** The badge tone of a line mark. */
export function markTone(mark: string): 'ok' | 'warn' | 'run' | 'quiet' {
  return mark === 'fact'
    ? 'ok'
    : mark === 'speculation'
      ? 'warn'
      : mark === 'interpretation'
        ? 'run'
        : 'quiet';
}

/** The badge tone of a fact check verdict: weak and unsupported stand out. */
export function verdictTone(verdict: string): 'ok' | 'warn' | 'bad' | 'quiet' {
  return verdict === 'supported'
    ? 'ok'
    : verdict === 'weak'
      ? 'warn'
      : verdict === 'unsupported'
        ? 'bad'
        : 'quiet';
}

/** Whether a verdict needs the owner's eye. */
export function verdictFlagged(verdict: string): boolean {
  return verdict !== 'supported';
}

/** A script line with its index, fact check and the sources it names. */
export interface ReviewLine {
  index: number;
  line: ScriptLine;
  check: LineCheck | null;
  /** The ids it names with whether the package has such a source. */
  sources: { id: string; known: boolean }[];
}

/** Every line of a revision with its check and sources. */
export function reviewLines(rev: ProductionRevision): ReviewLine[] {
  const checks = new Map((rev.check?.lines ?? []).map((c) => [c.line, c]));
  const known = new Set(rev.package.sources.map((s) => s.id));
  return rev.package.lines.map((line, index) => ({
    index,
    line,
    check: checks.get(index) ?? null,
    sources: line.sources.map((id) => ({ id, known: known.has(id) })),
  }));
}

/** How many fact lines are weak or unsupported. */
export function flaggedCount(rev: ProductionRevision): { weak: number; unsupported: number } {
  let weak = 0;
  let unsupported = 0;
  for (const c of rev.check?.lines ?? []) {
    if (c.verdict === 'weak') weak++;
    else if (c.verdict === 'unsupported') unsupported++;
  }
  return { weak, unsupported };
}

/** The latest revision (highest number), or null when she has written none yet. */
export function latestRevision(revs: readonly ProductionRevision[]): ProductionRevision | null {
  let best: ProductionRevision | null = null;
  for (const r of revs) if (best === null || r.revision > best.revision) best = r;
  return best;
}

/** The revision just before `n`, or null for the first one. */
export function previousRevision(
  revs: readonly ProductionRevision[],
  n: number,
): ProductionRevision | null {
  let best: ProductionRevision | null = null;
  for (const r of revs)
    if (r.revision < n && (best === null || r.revision > best.revision)) best = r;
  return best;
}

/** One line of a script as the diff compares it: its mark, text and sources. */
export function lineDiffText(l: ScriptLine): string {
  const src = l.sources.length > 0 ? ` [${l.sources.join(', ')}]` : '';
  // A line break inside a line would split it in the diff: keep one script line per diff line.
  return `(${l.mark}) ${l.text.replace(/\s*\n\s*/g, ' ')}${src}`;
}

/** A revision's lines as diff text, one script line per line. */
export function scriptLinesText(r: ProductionRevision): string {
  return r.package.lines.map(lineDiffText).join('\n') + '\n';
}

/** The line-level diff of a revision's lines against an earlier one. */
export function scriptLineDiff(prev: ProductionRevision, cur: ProductionRevision): FileDiff {
  return unifiedDiff(scriptLinesText(prev), scriptLinesText(cur));
}

/** A URL that may be a link: only http and https; anything else is shown as text. */
export function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** The DOM id of a source in the sources list (for the line's links to it). */
export function sourceAnchor(productionId: string, sourceId: string): string {
  return `src-${productionId}-${sourceId}`.replace(/[^A-Za-z0-9_-]/g, '_');
}

/** One format's share now and its target (null when the target mix does not name it). */
export interface MixRow {
  format: string;
  actual: number;
  target: number | null;
}

/** The format mix against the target mix, the target's formats first; empty without a target. */
export function mixRows(
  formatMix: Readonly<Record<string, number>>,
  targetMix: Readonly<Record<string, number>> | null,
): MixRow[] {
  if (targetMix === null) return [];
  const rows: MixRow[] = Object.entries(targetMix).map(([format, target]) => ({
    format,
    actual: formatMix[format] ?? 0,
    target,
  }));
  for (const [format, actual] of Object.entries(formatMix))
    if (!(format in targetMix)) rows.push({ format, actual, target: null });
  return rows;
}

/** A share as a whole percent ("40%"); the mix values are fractions of 1. */
export function percent(share: number): string {
  return `${String(Math.round(share * 100))}%`;
}

/** The production an accepted idea created, from root's message ("…, production <id>"). */
export function productionIdFromMessage(message: string): string | null {
  const m = /,\s*production\s+([A-Za-z0-9_-]{1,64})\b/.exec(message);
  return m?.[1] ?? null;
}
