import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { getJson } from './api';
import { retryUnlessUnsupported } from './core-support';
import { nodeHref } from './node-links';
import type { AdminRequest } from './persona';

/*
 * The Content page (contract 2.34.0). A content item (a post, thread or reply for X; videos are
 * reserved and keep their production) is a node of her mind. She drafts versions; the core
 * checks each one (content filters, the private guard, the length for X) before it waits for the
 * owner. The owner approves the exact version read (its id and hash), asks for changes, rejects,
 * edits (a new version against the current one), withdraws an approval, posts the approved text
 * by hand and records the URL. Nothing is published by her. Every decision is an admin request
 * that root runs; `GET /api/v1/content` and `GET /api/v1/content/{id}` are read through the proxy.
 *
 * Every text here is written by the model or the owner: it is data, rendered only as React text.
 * Enumerated words stay strings so a newer core (new statuses, kinds, sources) still parses.
 */

/** The release that brought content. */
export const CONTENT_MIN_CORE = 'yuki-core with contract 2.34.0';
/** The release that brought the planned day and the picture of an item. */
export const CONTENT_DESK_MIN_CORE = 'yuki-core with contract 2.38.0';

/** The API paths. */
export const CONTENT_API_PATH = '/api/v1/content';
export const contentApiPath = (id: string): string =>
  `${CONTENT_API_PATH}/${encodeURIComponent(id)}`;
/** The picture the owner attached to an item (contract 2.38.0; 404 without one). */
export const contentImagePath = (id: string): string => `${contentApiPath(id)}/image`;

/** How many items the board reads at once (the core caps its own list). */
export const CONTENT_LIST_LIMIT = 200;

/** The yuki-web endpoints that file the content requests. */
export const CONTENT_PATHS = {
  new: '/admin/content/new',
  decide: '/admin/content/decide',
  approve: '/admin/content/approve',
  edit: '/admin/content/edit',
  publish: '/admin/content/publish',
  plan: '/admin/content/plan',
  image: '/admin/content/image',
} as const;

/** Limits the web checks before sending (root checks them again). */
export const CONTENT_TITLE_MAX = 120;
export const CONTENT_PITCH_MAX = 600;
export const CONTENT_NOTE_MAX = 2000;
export const CONTENT_MAX_POSTS = 25;
export const CONTENT_POST_MAX = 4000;
export const CONTENT_URL_MAX = 2048;
export const CONTENT_IMAGE_BRIEF_MAX = 1000;
/** X's limit per post, when a version's check does not name one. */
export const X_POST_MAX = 280;

/** Every status of phase one, in the order an item usually moves. */
export const CONTENT_STATUSES = [
  'idea',
  'drafting',
  'checking',
  'review',
  'revising',
  'approved',
  'published',
  'deferred',
  'rejected',
  'failed',
] as const;

/** The kinds a new item can have (videos start on the Productions page). */
export const CONTENT_NEW_KINDS = ['post', 'thread', 'reply'] as const;
export type ContentNewKind = (typeof CONTENT_NEW_KINDS)[number];

/** What the owner can do, as the detail's `allowed` names it. */
export const CONTENT_MOVES = [
  'accept',
  'defer',
  'approve',
  'changes',
  'reject',
  'edit',
  'withdraw',
  'publish',
  'plan',
  'image',
] as const;

/**
 * The public numbers of a post, read back from X by the core (contract 2.36.0): audience data for
 * the owner. Absent or null while not read (or with X off).
 */
export const postMetricsSchema = z.object({
  status: z.string(),
  impressions: z.number().nullable(),
  likes: z.number(),
  reposts: z.number(),
  replies: z.number(),
  quotes: z.number(),
  bookmarks: z.number().nullable().optional(),
  fetchedAt: z.string(),
});
export type PostMetrics = z.infer<typeof postMetricsSchema>;

const publicationSchema = z.object({
  platform: z.string(),
  url: z.string(),
  at: z.string(),
  metrics: postMetricsSchema.nullable().optional(),
});
export type ContentPublication = z.infer<typeof publicationSchema>;

/** One content item as a list row. */
export const contentSummarySchema = z.object({
  id: z.string(),
  kind: z.string(),
  platforms: z.array(z.string()),
  title: z.string(),
  pitch: z.string(),
  status: z.string(),
  origin: z.string(),
  source: z.object({ type: z.string(), nodeId: z.string().nullable() }),
  label: z.string(),
  currentVersion: z.number().nullable(),
  attention: z.boolean(),
  costUsd: z.number(),
  productionId: z.string().nullable(),
  publications: z.array(publicationSchema),
  /**
   * The link the item is about (contract 2.39.0; absent from an older core): a follow candidate's
   * X profile, or the post a reply answers.
   */
  targetUrl: z.string().nullable().optional(),
  /** The local day the owner plans to post it (contract 2.38.0; absent from an older core). */
  plannedFor: z.string().nullable().optional(),
  /** The picture the owner attached (contract 2.38.0; absent from an older core). */
  image: z
    .object({ mime: z.string(), size: z.number(), sha256: z.string(), attachedAt: z.string() })
    .nullable()
    .optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContentSummary = z.infer<typeof contentSummarySchema>;

/** `GET /api/v1/content`: the items and a count per status (over every item, not only these). */
export const contentListSchema = z.object({
  items: z.array(contentSummarySchema),
  counts: z.record(z.string(), z.number()),
});
export type ContentList = z.infer<typeof contentListSchema>;

/** A mind node the item links to (the node it was spawned from, a person it is about). */
export const contentLinkSchema = z.object({
  nodeId: z.string(),
  type: z.string(),
  title: z.string(),
  edge: z.string(),
});
export type ContentLink = z.infer<typeof contentLinkSchema>;

/** The checks of one version: filter hits by category only, the private guard and the length. */
export const contentChecksSchema = z.object({
  filter: z.object({
    ok: z.boolean(),
    hits: z.array(z.object({ layer: z.string(), category: z.string() })),
    unchecked: z.boolean(),
  }),
  privateGuard: z.object({ ok: z.boolean() }),
  length: z.object({ ok: z.boolean(), max: z.number() }),
});
export type ContentChecks = z.infer<typeof contentChecksSchema>;

/** One version: her draft or the owner's edit, with its label, hash and checks. */
export const contentVersionSchema = z.object({
  id: z.string(),
  n: z.number(),
  author: z.string(),
  label: z.string(),
  posts: z.array(z.object({ text: z.string() })),
  targetUrl: z.string().nullable(),
  imageBrief: z.string().nullable(),
  hash: z.string(),
  checks: contentChecksSchema.nullable(),
  createdAt: z.string(),
  runId: z.string().nullable(),
});
export type ContentVersion = z.infer<typeof contentVersionSchema>;

/** One approval of a version (revoked when anything changed after it). */
export const contentApprovalSchema = z.object({
  id: z.string(),
  versionId: z.string(),
  hash: z.string(),
  at: z.string(),
  revokedAt: z.string().nullable(),
});
export type ContentApproval = z.infer<typeof contentApprovalSchema>;

/** One event of the item's history. */
export const contentEventSchema = z.object({
  id: z.number(),
  ts: z.string(),
  type: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  actor: z.string(),
  reason: z.string().nullable(),
});
export type ContentEvent = z.infer<typeof contentEventSchema>;

/** The item in the detail: the summary and its links into the mind. */
export const contentItemSchema = contentSummarySchema.extend({
  links: z.array(contentLinkSchema),
});
export type ContentItem = z.infer<typeof contentItemSchema>;

/** `GET /api/v1/content/{id}`. */
export const contentDetailSchema = z.object({
  item: contentItemSchema,
  versions: z.array(contentVersionSchema),
  approvals: z.array(contentApprovalSchema),
  events: z.array(contentEventSchema),
  allowed: z.array(z.string()),
});
export type ContentDetail = z.infer<typeof contentDetailSchema>;

/** Query keys. */
export const contentKeys = {
  all: ['content'] as const,
  list: ['content', 'list'] as const,
  detail: (id: string) => ['content', 'detail', id] as const,
};

/** The board's list. An older core without the route answers 404 and is not retried. */
export function contentListQuery() {
  return queryOptions({
    queryKey: contentKeys.list,
    queryFn: ({ signal }) =>
      getJson(CONTENT_API_PATH, contentListSchema, { limit: CONTENT_LIST_LIMIT }, signal),
    retry: retryUnlessUnsupported,
  });
}

/** One item's detail. */
export function contentDetailQuery(id: string) {
  return queryOptions({
    queryKey: contentKeys.detail(id),
    queryFn: ({ signal }) => getJson(contentApiPath(id), contentDetailSchema, {}, signal),
    retry: retryUnlessUnsupported,
  });
}

/**
 * A follow candidate (contract 2.39.0): an X account she suggests following. It has no text: the
 * owner opens the profile, follows it on X and marks it followed (accept), later (defer) or not
 * (reject). Followed is recorded as `published`.
 */
export function isFollow(item: { kind: string }): boolean {
  return item.kind === 'follow';
}

/** A readable name for a status; a follow candidate's own words where they differ. */
export function statusLabel(status: string, kind?: string): string {
  if (kind === 'follow') {
    if (status === 'idea') return 'follow?';
    if (status === 'published') return 'followed';
    if (status === 'deferred') return 'later';
    if (status === 'rejected') return 'not followed';
  }
  switch (status) {
    case 'review':
      return 'waiting for you';
    case 'approved':
      return 'ready to post';
    case 'published':
      return 'posted';
    case 'media_review':
      return 'media review';
    default:
      return status.replaceAll('_', ' ');
  }
}

/** The badge tone of a status. */
export function statusTone(status: string): 'ok' | 'warn' | 'bad' | 'run' | 'quiet' {
  if (status === 'review' || status === 'idea') return 'warn';
  if (status === 'approved' || status === 'published') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'rejected' || status === 'deferred') return 'quiet';
  return 'run';
}

/** A readable name for a kind. */
export function kindLabel(kind: string): string {
  if (kind === 'follow') return 'account to follow';
  return kind === 'short_video'
    ? 'short video'
    : kind === 'long_video'
      ? 'long video'
      : kind.replaceAll('_', ' ');
}

/** A readable name for where an item came from. */
export function sourceLabel(type: string): string {
  switch (type) {
    case 'mind_project':
      return 'one of her projects';
    case 'mind_curiosity':
      return 'one of her curiosities';
    case 'owner':
      return 'you';
    case 'chat':
      return 'a conversation';
    case 'migrated':
      return 'an earlier video idea';
    default:
      return type.replaceAll('_', ' ');
  }
}

/** The groups of the board: three lanes on top, three collapsed groups below. */
export type ContentGroupKey = 'review' | 'approved' | 'published' | 'ideas' | 'progress' | 'closed';

export interface ContentGroup {
  key: ContentGroupKey;
  title: string;
  /** The statuses it counts (an unknown status falls into "In progress"). */
  statuses: readonly string[];
  /** Collapsed below the lanes. */
  collapsed: boolean;
  /** What an empty group says. */
  empty: string;
}

export const CONTENT_GROUPS: readonly ContentGroup[] = [
  {
    key: 'review',
    title: 'Waiting for you',
    statuses: ['review'],
    collapsed: false,
    empty: 'Nothing waits for your review.',
  },
  {
    key: 'approved',
    title: 'Ready to post',
    statuses: ['approved'],
    collapsed: false,
    empty: 'Nothing approved waits to be posted.',
  },
  {
    key: 'published',
    title: 'Out there',
    statuses: ['published'],
    collapsed: false,
    empty: 'Nothing posted yet.',
  },
  {
    key: 'ideas',
    title: 'Ideas',
    statuses: ['idea'],
    collapsed: true,
    empty: 'No open ideas.',
  },
  {
    key: 'progress',
    title: 'In progress',
    statuses: ['drafting', 'checking', 'revising'],
    collapsed: true,
    empty: 'She is not drafting anything.',
  },
  {
    key: 'closed',
    title: 'Deferred, rejected, failed',
    statuses: ['deferred', 'rejected', 'failed'],
    collapsed: true,
    empty: 'Nothing here.',
  },
];

/** Which group a status belongs to; a status a newer core adds counts as in progress. */
export function contentGroupOf(status: string): ContentGroupKey {
  for (const g of CONTENT_GROUPS) if (g.statuses.includes(status)) return g.key;
  return 'progress';
}

/** How many items a group holds, from the list's `counts` (every item, whatever is loaded). */
export function groupCount(counts: Readonly<Record<string, number>>, group: ContentGroup): number {
  let n = 0;
  for (const [status, c] of Object.entries(counts))
    if (contentGroupOf(status) === group.key) n += c;
  return n;
}

/** The board's filters: a kind and a source type, or every one. */
export interface ContentFilters {
  kind: string;
  source: string;
}
export const NO_CONTENT_FILTERS: ContentFilters = { kind: 'all', source: 'all' };

/** Whether an item passes the filters. */
export function matchesFilters(item: ContentSummary, f: ContentFilters): boolean {
  return (
    (f.kind === 'all' || item.kind === f.kind) &&
    (f.source === 'all' || item.source.type === f.source)
  );
}

/** The kinds and source types present in a list (for the filter options), sorted. */
export function filterOptions(items: readonly ContentSummary[]): {
  kinds: string[];
  sources: string[];
} {
  return {
    kinds: [...new Set(items.map((i) => i.kind))].sort(),
    sources: [...new Set(items.map((i) => i.source.type))].sort(),
  };
}

/** Every group with its filtered items (newest-updated first, items needing you first) and its count. */
export function groupContent(
  list: ContentList,
  filters: ContentFilters,
): (ContentGroup & { items: ContentSummary[]; count: number })[] {
  const shown = list.items.filter((i) => matchesFilters(i, filters));
  return CONTENT_GROUPS.map((g) => ({
    ...g,
    count: groupCount(list.counts, g),
    items: shown
      .filter((i) => contentGroupOf(i.status) === g.key)
      .sort(
        (a, b) =>
          // Ready to post goes by the planned day: the earliest first, unplanned ones after.
          (g.key === 'approved' ? byPlannedDay(a, b) : 0) ||
          Number(b.attention) - Number(a.attention) ||
          Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
      ),
  }));
}

/** Planned items first, the earliest day first; 0 when both are unplanned or the same day. */
export function byPlannedDay(
  a: Pick<ContentSummary, 'plannedFor'>,
  b: Pick<ContentSummary, 'plannedFor'>,
): number {
  const x = a.plannedFor ?? null;
  const y = b.plannedFor ?? null;
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return x < y ? -1 : 1;
}

/** The local day (`YYYY-MM-DD`, the browser's time zone) of a time. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whether an approved item is planned for today or a day already past: post it today. */
export function postToday(
  item: Pick<ContentSummary, 'status' | 'plannedFor'>,
  now: number,
): boolean {
  const day = item.plannedFor ?? null;
  return item.status === 'approved' && day !== null && day <= localDay(now);
}

/** A planned day as people read it (`Wed 30 Dec`), in the browser's locale; the day itself if unreadable. */
export function plannedDayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m === null) return day;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Why a day cannot be planned, or null when it can (a real calendar day `YYYY-MM-DD`). */
export function planDayProblem(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (m === null) return 'Pick a day.';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== day.trim()) return 'That day does not exist.';
  return null;
}

/** The params of `content_plan`: a day, or null to clear it. */
export function planBody(id: string, day: string | null): { id: string; day: string | null } {
  return { id, day: day === null ? null : day.trim() };
}

/** The picture types an item takes. */
export const CONTENT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ContentImageType = (typeof CONTENT_IMAGE_TYPES)[number];
/** The largest picture in bytes (it goes base64 in one request). */
export const CONTENT_IMAGE_MAX_BYTES = 1_400_000;

/** Why a file cannot be attached as it is, or null (a bigger picture is made smaller first). */
export function imageTypeProblem(type: string): string | null {
  return (CONTENT_IMAGE_TYPES as readonly string[]).includes(type)
    ? null
    : 'Only a PNG, JPEG or WebP picture can be attached.';
}

/** The params of `content_image`: the picture as base64, or null to remove it. */
export function imageBody(
  id: string,
  image: { mime: ContentImageType; data: string } | null,
): { id: string; image: { mime: ContentImageType; data: string } | null } {
  return { id, image };
}

/** A size in bytes as people read it (`820 KB`, `1.3 MB`). */
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  if (bytes < 1_000_000) return `${String(Math.round(bytes / 1000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/**
 * X's page for a new post with the text filled in (the owner presses Post there); for a reply,
 * the post it answers when its link names one.
 */
export function xIntentUrl(text: string, replyTo?: string | null): string {
  const id =
    replyTo === undefined || replyTo === null ? null : /\/status\/(\d{1,25})/.exec(replyTo);
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}${id?.[1] === undefined ? '' : `&in_reply_to=${id[1]}`}`;
}

/** The newest numbers of an item's posts on X: the first publication that has them, or null. */
export function latestMetrics(item: Pick<ContentSummary, 'publications'>): PostMetrics | null {
  for (const p of item.publications)
    if (p.metrics !== undefined && p.metrics !== null) return p.metrics;
  return null;
}

/** A count as people read it (`1.2k`, `3.4M`). */
export function countText(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** What a thread's posts are joined with when copied or compared: a line the owner can see. */
export const THREAD_SEPARATOR = '\n\n---\n\n';

/** The exact text to copy: one post as it is, a thread's posts joined with the separator. */
export function copyText(posts: readonly { text: string }[]): string {
  return posts.map((p) => p.text).join(THREAD_SEPARATOR);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * The length of a post as the counter shows it: characters as people see them (graphemes, so an
 * emoji or an accented letter counts once). X weighs some characters and links differently; the
 * core's length check is the one that counts.
 */
export function postLength(text: string): number {
  let n = 0;
  for (const _ of graphemes.segment(text)) n++;
  return n;
}

/** The per-post limit of a version: its check's maximum, else X's. */
export function versionMax(v: Pick<ContentVersion, 'checks'>): number {
  return v.checks?.length.max ?? X_POST_MAX;
}

/** Whether every post fits the limit. */
export function postsFit(posts: readonly { text: string }[], max: number): boolean {
  return posts.every((p) => postLength(p.text) <= max);
}

/** Whether the length check fails: the core says so, or a post is longer than the limit. */
export function lengthFails(v: {
  checks: ContentChecks | null;
  posts: readonly { text: string }[];
}): boolean {
  return v.checks?.length.ok === false || !postsFit(v.posts, versionMax(v));
}

/**
 * How many of a version's three checks passed (the filters ran clean, nothing private, it fits),
 * or null before the checks ran.
 */
export function checksPassed(v: {
  checks: ContentChecks | null;
  posts: readonly { text: string }[];
}): { passed: number; total: number } | null {
  if (v.checks === null) return null;
  const results = [
    v.checks.filter.ok && !v.checks.filter.unchecked,
    v.checks.privateGuard.ok,
    !lengthFails(v),
  ];
  return { passed: results.filter(Boolean).length, total: results.length };
}

/** The latest version (highest number), or null when she has written none yet. */
export function latestVersion(versions: readonly ContentVersion[]): ContentVersion | null {
  let best: ContentVersion | null = null;
  for (const v of versions) if (best === null || v.n > best.n) best = v;
  return best;
}

/** The current version: the one the item names, else the latest. */
export function currentVersionOf(
  item: Pick<ContentSummary, 'currentVersion'>,
  versions: readonly ContentVersion[],
): ContentVersion | null {
  return versions.find((v) => v.n === item.currentVersion) ?? latestVersion(versions);
}

/** The version just before `n`, or null for the first one. */
export function previousVersion(
  versions: readonly ContentVersion[],
  n: number,
): ContentVersion | null {
  let best: ContentVersion | null = null;
  for (const v of versions) if (v.n < n && (best === null || v.n > best.n)) best = v;
  return best;
}

/** A version as diff text: its posts with the separator, the target and the image brief. */
export function versionDiffText(v: ContentVersion): string {
  const parts = [copyText(v.posts)];
  if (v.targetUrl !== null) parts.push(`Replying to: ${v.targetUrl}`);
  if (v.imageBrief !== null) parts.push(`Image: ${v.imageBrief}`);
  return parts.join('\n\n') + '\n';
}

/** The approval in force: the latest one that is not revoked, or null. */
export function activeApproval(approvals: readonly ContentApproval[]): ContentApproval | null {
  let best: ContentApproval | null = null;
  for (const a of approvals)
    if (a.revokedAt === null && (best === null || Date.parse(a.at) > Date.parse(best.at))) best = a;
  return best;
}

/** The params of an approval: exactly the displayed version's id and hash. */
export function approveBody(
  id: string,
  version: Pick<ContentVersion, 'id' | 'hash'>,
): { id: string; versionId: string; hash: string } {
  return { id, versionId: version.id, hash: version.hash };
}

/** What the owner decides with `content_decide`. */
export type ContentDecision = 'accept' | 'defer' | 'reject' | 'changes' | 'withdraw';

/** The params of a decision; the note trimmed, left out when empty. */
export function decideBody(
  id: string,
  decision: ContentDecision,
  note = '',
): { id: string; decision: ContentDecision; note?: string } {
  const trimmed = note.trim();
  return trimmed === '' ? { id, decision } : { id, decision, note: trimmed };
}

/** Why a change request cannot be sent yet, or null when it can. */
export function changesNoteProblem(note: string): string | null {
  if (note.trim() === '') return 'Say what she should change.';
  if (note.trim().length > CONTENT_NOTE_MAX)
    return `At most ${String(CONTENT_NOTE_MAX)} characters.`;
  return null;
}

/** The owner's edit as the editor holds it. */
export interface ContentDraft {
  posts: string[];
  targetUrl: string;
  imageBrief: string;
}

/** The editor's starting point: a version's text. */
export function draftFrom(v: ContentVersion): ContentDraft {
  return {
    posts: v.posts.length > 0 ? v.posts.map((p) => p.text) : [''],
    targetUrl: v.targetUrl ?? '',
    imageBrief: v.imageBrief ?? '',
  };
}

/** The params of an edit: the posts as written, written against `baseVersionId`. */
export function editBody(
  id: string,
  baseVersionId: string,
  d: ContentDraft,
): {
  id: string;
  baseVersionId: string;
  posts: { text: string }[];
  targetUrl?: string;
  imageBrief?: string;
} {
  const targetUrl = d.targetUrl.trim();
  const imageBrief = d.imageBrief.trim();
  return {
    id,
    baseVersionId,
    posts: d.posts.map((text) => ({ text: text.trim() })),
    ...(targetUrl === '' ? {} : { targetUrl }),
    ...(imageBrief === '' ? {} : { imageBrief }),
  };
}

/** Why an edit cannot be sent yet, or null when it can (the length for X is the core's check). */
export function editProblem(d: ContentDraft): string | null {
  if (d.posts.length === 0) return 'Write at least one post.';
  if (d.posts.length > CONTENT_MAX_POSTS)
    return `A thread has at most ${String(CONTENT_MAX_POSTS)} posts.`;
  if (d.posts.some((p) => p.trim() === '')) return 'A post is empty.';
  if (d.posts.some((p) => p.trim().length > CONTENT_POST_MAX))
    return `A post has at most ${String(CONTENT_POST_MAX)} characters.`;
  if (d.targetUrl.trim().length > CONTENT_URL_MAX) return 'The link is too long.';
  if (d.imageBrief.trim().length > CONTENT_IMAGE_BRIEF_MAX)
    return `The image brief has at most ${String(CONTENT_IMAGE_BRIEF_MAX)} characters.`;
  return null;
}

/** The hosts a recorded post may be on. */
export const X_HOSTS = ['x.com', 'twitter.com'] as const;

/** Why a URL cannot be recorded as the post on X, or null when it can. */
export function publishUrlProblem(url: string): string | null {
  const t = url.trim();
  if (t === '') return 'Paste the link of your post.';
  if (t.length > CONTENT_URL_MAX) return 'The link is too long.';
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return 'That is not a link.';
  }
  if (u.protocol !== 'https:') return 'The link must start with https://.';
  if (u.username !== '' || u.password !== '' || u.port !== '')
    return 'That is not a link to a post on X.';
  if (!(X_HOSTS as readonly string[]).includes(u.hostname))
    return 'Only a post on X (x.com or twitter.com) can be recorded.';
  if (u.pathname === '/' || /\s/.test(t)) return 'That is not a link to a post on X.';
  return null;
}

/** The params of a recorded post. */
export function publishBody(
  id: string,
  approvalId: string,
  url: string,
): { id: string; approvalId: string; platform: 'x'; url: string } {
  return { id, approvalId, platform: 'x', url: url.trim() };
}

/** The params of a new item (trimmed). */
export function newContentBody(
  kind: ContentNewKind,
  title: string,
  pitch: string,
): { kind: ContentNewKind; platforms: ['x']; title: string; pitch: string } {
  return { kind, platforms: ['x'], title: title.trim(), pitch: pitch.trim() };
}

/** Why a new item cannot be sent yet, or null when it can. */
export function newContentProblem(title: string, pitch: string): string | null {
  const t = title.trim();
  const p = pitch.trim();
  if (t === '') return 'Give it a title.';
  if (t.length > CONTENT_TITLE_MAX)
    return `A title has at most ${String(CONTENT_TITLE_MAX)} characters.`;
  if (p === '') return 'Say what it should be about.';
  if (p.length > CONTENT_PITCH_MAX)
    return `What it should be about has at most ${String(CONTENT_PITCH_MAX)} characters.`;
  return null;
}

/** Whether root refused a request because the item changed since the owner read it. */
export function isStale(r: Pick<AdminRequest, 'result'> | null | undefined): boolean {
  return r?.result?.code === 'stale';
}

/** What the owner reads after a stale refusal (the detail is read again). */
export const STALE_NOTE =
  'The item changed since you opened it (a new version, or an approval changed), so nothing was done. It has been loaded again: read the current text and decide again.';

/** The Mind page link of a node (its list with its drawer when the type is known). */
export function mindNodeHref(nodeId: string, type?: string | null): string {
  return nodeHref(nodeId, type);
}

/** The Productions page link of a production. */
export function productionHref(productionId: string): string {
  return `/productions?production=${encodeURIComponent(productionId)}`;
}

/** A URL that may be a link: only http and https; anything else is shown as text. */
export function safeLink(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** What the owner does about an item now, or null when nothing waits for him. */
export type DoNowAction = 'approve' | 'record' | 'decide' | 'follow' | 'open';

/**
 * The one thing to do about an item: approve the text in review, record the link of an approved
 * one, decide an idea that waits for him, open a failed one that asks for a look.
 */
export function doNowAction(
  item: Pick<ContentSummary, 'status' | 'attention'> & { kind?: string },
): DoNowAction | null {
  if (item.kind === 'follow') return item.status === 'idea' ? 'follow' : null;
  if (item.status === 'review') return 'approve';
  if (item.status === 'approved') return 'record';
  if (item.status === 'idea' && item.attention) return 'decide';
  if (item.attention) return 'open';
  return null;
}

const DO_NOW_ORDER: Record<DoNowAction, number> = {
  approve: 0,
  record: 1,
  decide: 2,
  follow: 3,
  open: 4,
};

/** The items that need the owner now, in the order to do them (the newest first within each). */
export function doNowItems(items: readonly ContentSummary[]): ContentSummary[] {
  return items
    .flatMap((i) => {
      const a = doNowAction(i);
      return a === null ? [] : [{ i, a }];
    })
    .sort(
      (x, y) =>
        DO_NOW_ORDER[x.a] - DO_NOW_ORDER[y.a] ||
        (x.a === 'record' ? byPlannedDay(x.i, y.i) : 0) ||
        Date.parse(y.i.updatedAt) - Date.parse(x.i.updatedAt),
    )
    .map((x) => x.i);
}

/** What a follow candidate's status means for the owner, in one short line. */
export const FOLLOW_HINTS: Readonly<Record<string, string>> = {
  idea: 'an account she thinks you would like: open it on X, then say whether you followed it',
  published: 'you followed it',
  deferred: 'set aside for later',
  rejected: 'you did not follow it',
};

/** The hint of an item's status (a follow candidate has its own). */
export function stateHint(item: { status: string; kind: string }): string {
  return (isFollow(item) ? FOLLOW_HINTS[item.status] : STATE_HINTS[item.status]) ?? '';
}

/** What a status means for the owner, in one short line. */
export const STATE_HINTS: Readonly<Record<string, string>> = {
  idea: 'her idea: accept or defer it when you like',
  drafting: 'she is writing it, nothing to do',
  checking: 'the core is checking it, nothing to do',
  revising: 'she is changing it after your note, nothing to do',
  review: 'read the text and approve it, or ask for changes',
  approved: 'post it on X, then record the link',
  published: 'posted, nothing to do',
  deferred: 'set aside',
  rejected: 'rejected',
  failed: 'it failed: open it to see why',
};

/** The statuses that are hers to move on (nothing for the owner), with their counts and hints. */
export function inTheWorks(
  counts: Readonly<Record<string, number>>,
): { status: string; count: number; hint: string }[] {
  return ['drafting', 'checking', 'revising'].flatMap((status) => {
    const count = counts[status] ?? 0;
    return count > 0 ? [{ status, count, hint: STATE_HINTS[status] ?? '' }] : [];
  });
}
