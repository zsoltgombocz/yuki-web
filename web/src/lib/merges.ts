import { queryOptions } from '@tanstack/react-query';
import { diffWords } from 'diff';
import { z } from 'zod';
import { getJson } from './api';
import { retryUnlessUnsupported } from './core-support';
import type { AdminRequest } from './persona';
import { visibilitySchema } from './schemas';
import { stepUpPhase } from './step-up';

/*
 * Merge proposals on the Memory page: yuki-core's weekly near-duplicate pass proposes merging one
 * memory (the source) into another (the target, which is kept). `GET /api/v1/merges` lists them
 * (contract 2.19.0); applying or rejecting one is an admin request (`merge_apply` /
 * `merge_reject`) that root runs. Memory text is people's and the model's words: rendered as text.
 */

/** The release that brought merge proposals to the web. */
export const MERGES_MIN_CORE = 'yuki-core with contract 2.19.0';

/** The yuki-web endpoints that file a merge request. */
export const MERGE_APPLY_PATH = '/admin/merges/apply';
export const MERGE_REJECT_PATH = '/admin/merges/reject';

/** The API path of the proposal list. */
export const MERGES_API_PATH = '/api/v1/merges';

/** One side of a proposal: the memory as it is now. */
export const mergeSideSchema = z.object({
  id: z.string(),
  content: z.string(),
  status: z.string(),
});
export type MergeSide = z.infer<typeof mergeSideSchema>;

/** Statuses of a proposal. */
export const MERGE_STATUSES = ['open', 'applied', 'rejected', 'stale'] as const;

/** One merge proposal; a side is null when that memory is gone. */
export const mergeProposalSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  kind: z.string(),
  similarity: z.number(),
  status: z.string(),
  decidedAt: z.string().nullable(),
  visibility: visibilitySchema,
  /** The memory that is kept (merged into). */
  target: mergeSideSchema.nullable(),
  /** The memory merged into it and archived. */
  source: mergeSideSchema.nullable(),
});
export type MergeProposal = z.infer<typeof mergeProposalSchema>;

/** `GET /api/v1/merges`, newest first. */
export const mergeListSchema = z.object({ items: z.array(mergeProposalSchema) });
export type MergeList = z.infer<typeof mergeListSchema>;

/** Which proposals the Merges tab shows. */
export type MergeFilter = 'open' | 'decided';

/** Most proposals one list read asks for. */
export const MERGES_LIMIT = 200;

/** Query keys of the merge proposals (the open list is shared with the sidebar badge). */
export const mergeKeys = {
  all: ['merges'] as const,
  list: (status: 'open' | 'all') => ['merges', status] as const,
};

/**
 * The proposal list query: `open` (also the sidebar badge's) or `all`. An older core without the
 * route answers 404 and is not retried.
 */
export function mergeListQuery(status: 'open' | 'all') {
  return queryOptions({
    queryKey: mergeKeys.list(status),
    queryFn: ({ signal }) =>
      getJson(MERGES_API_PATH, mergeListSchema, { status, limit: MERGES_LIMIT }, signal),
    retry: retryUnlessUnsupported,
  });
}

/** The `status` query parameter for a filter: open ones, or every one to pick the decided. */
export function mergeQueryStatus(filter: MergeFilter): 'open' | 'all' {
  return filter === 'open' ? 'open' : 'all';
}

/** The proposals a filter shows, from the list the API answered. */
export function filterMerges(
  items: readonly MergeProposal[],
  filter: MergeFilter,
): MergeProposal[] {
  return filter === 'open'
    ? items.filter((m) => m.status === 'open')
    : items.filter((m) => m.status !== 'open');
}

/** `92%` for a similarity between 0 and 1. */
export function similarityLabel(similarity: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, similarity)) * 100);
  return `${String(pct)}% similar`;
}

/** A readable status of a proposal. */
export function mergeStatusLabel(status: string): string {
  switch (status) {
    case 'open':
      return 'open';
    case 'applied':
      return 'merged';
    case 'rejected':
      return 'kept both';
    case 'stale':
      return 'stale';
    default:
      return status;
  }
}

/** The badge tone of a proposal status. */
export function mergeStatusTone(status: string): 'run' | 'ok' | 'quiet' | 'warn' {
  return status === 'open'
    ? 'run'
    : status === 'applied'
      ? 'ok'
      : status === 'stale'
        ? 'warn'
        : 'quiet';
}

/** One piece of a word diff: text shared by both, or only in one side. */
export interface WordPart {
  text: string;
  kind: 'same' | 'only';
}

/**
 * The two texts as word-level parts: for the kept side, its words with those not in the other
 * marked; the same for the merged side. Data for rendering as text only.
 */
export function wordDiff(kept: string, merged: string): { kept: WordPart[]; merged: WordPart[] } {
  const keptParts: WordPart[] = [];
  const mergedParts: WordPart[] = [];
  for (const c of diffWords(kept, merged)) {
    if (c.added) mergedParts.push({ text: c.value, kind: 'only' });
    else if (c.removed) keptParts.push({ text: c.value, kind: 'only' });
    else {
      keptParts.push({ text: c.value, kind: 'same' });
      mergedParts.push({ text: c.value, kind: 'same' });
    }
  }
  return { kept: keptParts, merged: mergedParts };
}

/** Where one proposal's action is, from the buttons to the server's answer. */
export type MergeActionPhase = 'idle' | 'sending' | 'waiting' | 'done' | 'refused';

/** The phase of a merge action: the filed request's state once there is one. */
export function mergeActionPhase(input: {
  sending: boolean;
  filed: boolean;
  request: Pick<AdminRequest, 'status' | 'resultError'> | null | undefined;
}): MergeActionPhase {
  if (input.sending) return 'sending';
  if (!input.filed) return 'idle';
  const p = stepUpPhase({ dialogOpen: false, sending: false, request: input.request, filed: true });
  return p === 'done' || p === 'refused' ? p : 'waiting';
}
