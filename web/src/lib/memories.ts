import { z } from 'zod';
import { memoryItemSchema, type MemoryItem } from './people';
import type { AdminRequest } from './persona';
import { visibilitySchema, type Visibility } from './schemas';
import { stepUpPhase } from './step-up';

export { isLessonsRefusal, LESSONS_REFUSAL } from './step-up';

/*
 * The Memory page: yuki-core's `GET /api/v1/memories` (full-text search with `q`, best match
 * first; newest first without) and `GET /api/v1/memories/{id}` with the revision history (contract
 * 2.13.0), and the `memory_revert` admin request. Memory text comes from people and the model:
 * the page renders it as text only.
 */

export { memoryItemSchema, type MemoryItem };

/** The memory kinds the core filters by. */
export const MEMORY_KINDS = [
  'person_fact',
  'thread',
  'curiosity',
  'promise',
  'episode',
  'segment',
  'note',
  'journal',
  'lesson',
  'today',
  'lore',
  'consent',
  'self',
  'person_page',
] as const;

/** The statuses the core filters by. */
export const MEMORY_STATUSES = ['open', 'done', 'archived'] as const;

const KIND_LABEL: Record<string, string> = {
  person_fact: 'Fact',
  thread: 'Thread',
  curiosity: 'Curiosity',
  promise: 'Promise',
  episode: 'Episode',
  segment: 'Segment',
  note: 'Note',
  journal: 'Journal',
  lesson: 'Lesson',
  today: 'Today',
  lore: 'Lore',
  consent: 'Consent',
  self: 'Self',
  person_page: 'Person page',
};

/** A readable name for a memory kind. */
export function memoryKindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind.replace(/_/g, ' ');
}

/** One revision of a memory: what it was before a change. */
export const memoryRevisionSchema = z.object({
  rev: z.number(),
  content: z.string(),
  title: z.string().nullable(),
  status: z.string(),
  visibility: visibilitySchema,
  changedByRunId: z.string().nullable(),
  reason: z.string().nullable(),
  ts: z.string(),
});
export type MemoryRevision = z.infer<typeof memoryRevisionSchema>;

/** `GET /api/v1/memories/{id}`: the memory and its revisions, newest first. */
export const memoryDetailSchema = z.object({
  memory: memoryItemSchema,
  revisions: z.array(memoryRevisionSchema),
});
export type MemoryDetail = z.infer<typeof memoryDetailSchema>;

/** Query keys of the Memory page. */
export const memoryKeys = {
  all: ['memories'] as const,
  detail: (id: string) => ['memories', 'detail', id] as const,
};

/** The API path of one memory. */
export function memoryApiPath(id: string): string {
  return `/api/v1/memories/${encodeURIComponent(id)}`;
}

/** The Memory page with a memory open in the drawer. */
export function memoryPagePath(id: string): string {
  return `/memory?memory=${encodeURIComponent(id)}`;
}

/** The yuki-web endpoint that files a `memory_revert` request. */
export const MEMORY_REVERT_PATH = '/admin/memories/revert';

/** Who may see a memory, in a few words. */
export function visibilityLabel(v: Visibility): string {
  if (v.kind === 'public') return 'public';
  const n = v.audience.length;
  return n === 1 ? 'private · 1 person' : `private · ${n} people`;
}

/** One entry of the revision timeline: a revision and what changed from it to the next version. */
export interface RevisionStep {
  rev: number;
  ts: string;
  reason: string | null;
  runId: string | null;
  /** The text of this revision. */
  before: string;
  /** The text of the version that followed it (the next revision, or the current memory). */
  after: string;
  /** The label of the version that followed (`rev 4` or `now`). */
  afterLabel: string;
  /** This revision's text is the memory's text now (reverting to it changes nothing). */
  sameAsNow: boolean;
  titleBefore: string | null;
  statusBefore: string;
}

/**
 * The revision timeline, newest first: each revision with the version that followed it, so the
 * diff reads "what this change did". The newest revision is compared with the memory as it is now.
 */
export function revisionSteps(detail: MemoryDetail): RevisionStep[] {
  const revs = [...detail.revisions].sort((a, b) => b.rev - a.rev);
  return revs.map((r, i) => {
    const next = i === 0 ? null : (revs[i - 1] ?? null);
    return {
      rev: r.rev,
      ts: r.ts,
      reason: r.reason,
      runId: r.changedByRunId,
      before: r.content,
      after: next === null ? detail.memory.content : next.content,
      afterLabel: next === null ? 'now' : `rev ${String(next.rev)}`,
      sameAsNow:
        r.content === detail.memory.content &&
        (r.title ?? null) === (detail.memory.title ?? null) &&
        r.status === detail.memory.status,
      titleBefore: r.title,
      statusBefore: r.status,
    };
  });
}

/** What the revert of one revision shows, from "Revert" to the server's answer. */
export type RevertPhase = 'idle' | 'confirming' | 'sending' | 'waiting' | 'done' | 'refused';

/** The phase of a revert: the inline confirmation first, then the filed request. */
export function revertPhase(input: {
  confirming: boolean;
  sending: boolean;
  filed: boolean;
  request: Pick<AdminRequest, 'status' | 'resultError'> | null | undefined;
}): RevertPhase {
  if (input.sending) return 'sending';
  if (!input.filed) return input.confirming ? 'confirming' : 'idle';
  const p = stepUpPhase({ dialogOpen: false, sending: false, request: input.request, filed: true });
  return p === 'done' || p === 'refused' ? p : 'waiting';
}
