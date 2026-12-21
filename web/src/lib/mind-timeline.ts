import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { getJson } from './api';
import { retryUnlessUnsupported } from './core-support';
import { visibilitySchema, type MindNode } from './mind';
import type { AdminRequest } from './persona';
import { stepUpPhase } from './step-up';

/*
 * The Mind page's Timeline and Ideas tabs (contract 2.22.0). `GET /api/v1/mind/timeline` lists the
 * major changes of her mind with their why, newest first: new opinions and projects, opinions that
 * changed a lot, finished or dropped projects, video ideas and the owner's decisions, and research
 * outcomes. `GET /api/v1/mind/ideas` lists her video ideas, open ones first; deciding one is an
 * admin request (`idea_decide`) that root runs. Nothing is produced automatically.
 *
 * An older core answers 404 for both routes, and the tabs say which core they need. Every text
 * here is written by the model: it is data, rendered only as React text.
 */

/** The release that brought the timeline and the video ideas. */
export const MIND_TIMELINE_MIN_CORE = 'yuki-core with contract 2.22.0';

/** The API paths. */
export const MIND_TIMELINE_API_PATH = '/api/v1/mind/timeline';
export const MIND_IDEAS_API_PATH = '/api/v1/mind/ideas';

/** The yuki-web endpoint that files an `idea_decide` request. */
export const IDEA_DECIDE_PATH = '/admin/ideas/decide';

/** How many timeline entries one page asks for. */
export const TIMELINE_PAGE = 50;

/** One major change of her mind. */
export const mindTimelineItemSchema = z.object({
  eventId: z.number(),
  ts: z.string(),
  nodeId: z.string().nullable(),
  nodeType: z.string().nullable(),
  nodeTitle: z.string().nullable(),
  /**
   * The event type: created | revised | status | video_idea | video_decision | research, and
   * on contract 2.24.0 also updated | reverted | habit_run | progress (a string for newer cores).
   */
  kind: z.string(),
  /** What happened, briefly. */
  what: z.string(),
  /** Why, when it was recorded. */
  why: z.string().nullable(),
  runId: z.string().nullable(),
  visibility: visibilitySchema,
});
export type MindTimelineItem = z.infer<typeof mindTimelineItemSchema>;

/** `GET /api/v1/mind/timeline`: newest first; pass `nextBefore` as `before` for more. */
export const mindTimelinePageSchema = z.object({
  items: z.array(mindTimelineItemSchema),
  nextBefore: z.string().nullable(),
});
export type MindTimelinePage = z.infer<typeof mindTimelinePageSchema>;

/** Statuses of a video idea. */
export const IDEA_STATUSES = ['proposed', 'accepted', 'deferred', 'declined'] as const;

/** One of her video ideas. */
export const mindIdeaSchema = z.object({
  nodeId: z.string(),
  title: z.string(),
  goal: z.string(),
  pitch: z.string(),
  /** proposed | accepted | deferred | declined (a string for newer cores). */
  status: z.string(),
  proposedAt: z.string(),
  decidedAt: z.string().nullable(),
  /** The status of the project behind the idea. */
  projectStatus: z.string(),
  /** How many progress notes the project has. */
  notes: z.number(),
  visibility: visibilitySchema,
});
export type MindIdea = z.infer<typeof mindIdeaSchema>;

/** `GET /api/v1/mind/ideas`: open ones first. */
export const mindIdeasSchema = z.object({ items: z.array(mindIdeaSchema) });
export type MindIdeas = z.infer<typeof mindIdeasSchema>;

/** What the owner decides about an idea. */
export type IdeaDecision = 'accept' | 'defer' | 'decline';

/** Query keys of the two tabs. */
export const mindTimelineKeys = {
  timeline: ['mind', 'timeline'] as const,
  ideas: ['mind', 'ideas'] as const,
};

/** One page of the timeline, before a time (null: the newest). */
export function fetchTimelinePage(
  before: string | null,
  signal?: AbortSignal,
): Promise<MindTimelinePage> {
  return getJson(
    MIND_TIMELINE_API_PATH,
    mindTimelinePageSchema,
    { before, limit: TIMELINE_PAGE },
    signal,
  );
}

/** The idea list query. An older core without the route answers 404 and is not retried. */
export function mindIdeasQuery() {
  return queryOptions({
    queryKey: mindTimelineKeys.ideas,
    queryFn: ({ signal }) => getJson(MIND_IDEAS_API_PATH, mindIdeasSchema, {}, signal),
    retry: retryUnlessUnsupported,
  });
}

/**
 * A readable name for a timeline entry's kind (the event type), with the node's type where it
 * says more: a status change of a habit is not a project's.
 */
export function timelineKindLabel(kind: string, nodeType: string | null = null): string {
  switch (kind) {
    case 'created':
      return nodeType === 'habit' ? 'new habit' : nodeType === 'spark' ? 'spark' : 'new';
    case 'revised':
      return 'changed her mind';
    case 'updated':
    case 'score':
      return nodeType === 'habit' ? 'habit' : 'changed';
    case 'status':
      return nodeType === 'project'
        ? 'project status'
        : nodeType === 'habit'
          ? 'habit status'
          : 'status';
    case 'video_idea':
      return 'video idea';
    case 'video_decision':
      return 'your decision';
    case 'research':
      return 'research';
    case 'reverted':
      return 'undone';
    case 'habit_run':
      return 'habit run';
    case 'progress':
      return 'progress';
    default:
      return kind.replaceAll('_', ' ');
  }
}

/** Whether the owner can still decide an idea (proposed or deferred). */
export function isIdeaOpen(status: string): boolean {
  return status === 'proposed' || status === 'deferred';
}

/** The badge tone of an idea status. */
export function ideaStatusTone(status: string): 'run' | 'ok' | 'quiet' | 'warn' {
  return status === 'proposed'
    ? 'run'
    : status === 'accepted'
      ? 'ok'
      : status === 'deferred'
        ? 'warn'
        : 'quiet';
}

/** The decisions an idea in this status offers. */
export function ideaDecisions(status: string): IdeaDecision[] {
  return isIdeaOpen(status) ? ['accept', 'defer', 'decline'] : [];
}

/** The button label of a decision. */
export function ideaDecisionLabel(d: IdeaDecision): string {
  return d === 'accept' ? 'Accept' : d === 'defer' ? 'Defer' : 'Decline';
}

/** Where one idea's decision is, from the buttons to the server's answer. */
export type IdeaActionPhase = 'idle' | 'sending' | 'waiting' | 'done' | 'refused';

/** The phase of an idea decision: the filed request's state once there is one. */
export function ideaActionPhase(input: {
  sending: boolean;
  filed: boolean;
  request: Pick<AdminRequest, 'status' | 'resultError'> | null | undefined;
}): IdeaActionPhase {
  if (input.sending) return 'sending';
  if (!input.filed) return 'idle';
  const p = stepUpPhase({ dialogOpen: false, sending: false, request: input.request, filed: true });
  return p === 'done' || p === 'refused' ? p : 'waiting';
}

const statementSchema = z.object({
  at: z.string(),
  statement: z.string(),
  confidence: z.number(),
  reason: z.string().nullish(),
  runId: z.string().nullish(),
});
/** One stated version of an opinion. */
export type OpinionStatement = z.infer<typeof statementSchema>;

/** An opinion's stated versions, newest first (`data.statements`; skipped when malformed). */
export function opinionStatements(node: Pick<MindNode, 'type' | 'data'>): OpinionStatement[] {
  if (node.type !== 'opinion') return [];
  const raw = node.data.statements;
  if (!Array.isArray(raw)) return [];
  const out: OpinionStatement[] = [];
  for (const s of raw) {
    const p = statementSchema.safeParse(s);
    if (p.success) out.push(p.data);
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const projectNoteSchema = z.object({ at: z.string(), text: z.string() });
/** One dated progress note of a project. */
export type ProjectNote = z.infer<typeof projectNoteSchema>;

/** A project's goal and progress notes (newest first), from `data`; null for other types. */
export function projectInfo(
  node: Pick<MindNode, 'type' | 'data'>,
): { goal: string | null; notes: ProjectNote[]; video: boolean } | null {
  if (node.type !== 'project') return null;
  const goal = typeof node.data.goal === 'string' && node.data.goal !== '' ? node.data.goal : null;
  const notes: ProjectNote[] = [];
  if (Array.isArray(node.data.notes))
    for (const n of node.data.notes) {
      const p = projectNoteSchema.safeParse(n);
      if (p.success) notes.push(p.data);
    }
  notes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const video = node.data.video !== undefined && node.data.video !== null;
  return { goal, notes, video };
}
