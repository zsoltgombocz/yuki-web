import { z } from 'zod';
import { withQuery } from './api';
import { visibilitySchema } from './mind';

/*
 * The monitor pages of the one mind (contract 2.35.0): the State as she saw it, the steps of her
 * loop, the stimulus queue, her capabilities and gaps, her nodes by type, a person's "now", the
 * fronts, the conversations, what needs the owner, the activity per hour and the merged live
 * timeline. The schemas read the keys of the copied contract documents (a test checks them) and
 * ignore fields a newer core adds. Everything here is pure: titles, texts and thoughts are written
 * by the model or by people, rendered as React text only.
 */

/** The release the monitor pages need. */
export const MONITOR_MIN_CORE = 'yuki-core with contract 2.35.0';

// ── schemas ──

/** One node of the one-mind store as the monitor pages read it. */
export const mindNodeItemSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  status: z.string(),
  phase: z.string().nullable(),
  score: z.number().nullable(),
  activation: z.number().nullable(),
  dueAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  groundId: z.string().nullable(),
  people: z.array(z.object({ personId: z.string(), role: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
  /**
   * The statuses `mind_transition` may move it to now (2.35.0 `/mind/nodes`; absent on an older
   * core and in other reads: the board falls back to its own table).
   */
  allowed: z.array(z.string()).optional(),
  visibility: visibilitySchema,
});
export type MindNodeItem = z.infer<typeof mindNodeItemSchema>;

/** `GET /mind/nodes`. */
export const mindNodeListSchema = z.object({
  items: z.array(mindNodeItemSchema),
  nextCursor: z.string().nullable(),
});
export type MindNodeList = z.infer<typeof mindNodeListSchema>;

/**
 * A node's type and title next to its id (null when the audience may not see it or it is gone;
 * absent on an older core).
 */
const named = {
  type: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
};

/** One item the State block showed. */
export const stateItemSchema = z.object({
  id: z.string(),
  section: z.string().nullable(),
  score: z.number().nullable(),
  ...named,
});

/** One item the State block left out. */
export const stateLeftOutSchema = z.object({
  id: z.string(),
  score: z.number().nullable(),
  ...named,
});

/** One State block as it was sent with a run. */
export const stateBlockRecordSchema = z.object({
  runId: z.string(),
  at: z.string(),
  kind: z.string(),
  lane: z.string().nullable(),
  laneName: z.string().nullable(),
  personId: z.string().nullable(),
  tokens: z.number(),
  text: z.string(),
  items: z.array(stateItemSchema),
  leftOut: z.array(stateLeftOutSchema),
  visibility: visibilitySchema,
});
export type StateBlockRecord = z.infer<typeof stateBlockRecordSchema>;

/** `GET /mind/state`. */
export const mindStateSchema = z.object({
  items: z.array(stateBlockRecordSchema),
  available: z.boolean(),
});
export type MindState = z.infer<typeof mindStateSchema>;

/** One action of a step and what the code made of it. */
export const stepActionSchema = z.object({
  action: z.record(z.string(), z.unknown()),
  accepted: z.boolean(),
  reason: z.string().nullable(),
  outcome: z.string().nullable(),
  /** The nodes the action names, with their type and title (absent on an older core). */
  nodes: z
    .array(z.object({ id: z.string(), type: z.string().nullable(), title: z.string().nullable() }))
    .optional(),
});
export type StepAction = z.infer<typeof stepActionSchema>;

/** One item of a step's working set. */
export const workingSetItemSchema = z.object({ id: z.string(), score: z.number(), ...named });

/** One step of her loop. */
export const mindStepSchema = z.object({
  id: z.number(),
  at: z.string(),
  stimulus: z.object({
    key: z.string(),
    kind: z.string(),
    priority: z.number(),
    dueAt: z.string().nullable(),
    nodeId: z.string().nullable(),
    /** The stimulus node's type (absent on an older core). */
    nodeType: z.string().nullable().optional(),
    /** The stimulus node's title (absent on an older core). */
    nodeTitle: z.string().nullable().optional(),
    personId: z.string().nullable(),
  }),
  thought: z.string().nullable(),
  workingSet: z
    .object({ items: z.array(workingSetItemSchema), leftOut: z.array(workingSetItemSchema) })
    .nullable(),
  actions: z.array(stepActionSchema),
  runId: z.string().nullable(),
  costUsd: z.number().nullable(),
  durationMs: z.number().nullable(),
  visibility: visibilitySchema,
});
export type MindStep = z.infer<typeof mindStepSchema>;

/** `GET /mind/steps`. */
export const mindStepPageSchema = z.object({
  items: z.array(mindStepSchema),
  nextCursor: z.string().nullable(),
});
export type MindStepPage = z.infer<typeof mindStepPageSchema>;

/** One stimulus waiting in the queue. */
export const stimulusItemSchema = z.object({
  key: z.string(),
  kind: z.string(),
  priority: z.number(),
  dueAt: z.string(),
  nodeId: z.string().nullable(),
  personId: z.string().nullable(),
  summary: z.string().nullable(),
  visibility: visibilitySchema,
});
export type StimulusItem = z.infer<typeof stimulusItemSchema>;

/** `GET /mind/stimuli`. */
export const mindStimuliSchema = z.object({
  available: z.boolean(),
  pending: z.array(stimulusItemSchema),
  running: z
    .object({
      key: z.string(),
      kind: z.string(),
      startedAt: z.string(),
      /** Since 2.45.0: the node the running step works on, when it has one. */
      nodeId: z.string().nullable().optional(),
    })
    .nullable(),
  nextWake: z.object({ at: z.string(), why: z.string() }).nullable(),
});
export type MindStimuli = z.infer<typeof mindStimuliSchema>;

/** One capability she has. */
export const capabilityItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  purpose: z.string().nullable(),
  introduction: z.string().nullable(),
  tools: z.array(z.string()),
  version: z.string().nullable(),
  okCount: z.number(),
  failCount: z.number(),
  lastError: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  /** Waits for the owner's decision (absent on an older core: the status decides). */
  needsDecision: z.boolean().optional(),
  visibility: visibilitySchema,
});
export type CapabilityItem = z.infer<typeof capabilityItemSchema>;

/** Something she could not do. */
export const gapItemSchema = z.object({
  id: z.string(),
  capability: z.string(),
  detail: z.string(),
  status: z.string(),
  count: z.number(),
  firstAt: z.string(),
  lastAt: z.string(),
  /** Waits for the owner's decision (absent on an older core: the status decides). */
  needsDecision: z.boolean().optional(),
  visibility: visibilitySchema,
});
export type GapItem = z.infer<typeof gapItemSchema>;

/** `GET /mind/capabilities`. */
export const mindCapabilitiesSchema = z.object({
  items: z.array(capabilityItemSchema),
  gaps: z.array(gapItemSchema),
});
export type MindCapabilities = z.infer<typeof mindCapabilitiesSchema>;

/** `GET /people/{id}/now`. */
export const personNowSchema = z.object({
  personId: z.string(),
  name: z.string().nullable(),
  commitments: z.array(mindNodeItemSchema),
  deliverables: z.array(mindNodeItemSchema),
  situations: z.array(mindNodeItemSchema),
  asks: z.array(mindNodeItemSchema),
  facts: z.array(mindNodeItemSchema),
  impression: mindNodeItemSchema.nullable(),
  lastContactAt: z.string().nullable(),
});
export type PersonNow = z.infer<typeof personNowSchema>;

/** One sense (input adapter) and its health. */
export const frontItemSchema = z.object({
  source: z.string(),
  name: z.string().nullable(),
  connected: z.boolean().nullable(),
  lastEventAt: z.string().nullable(),
  backlog: z.number().nullable(),
  detail: z.string().nullable(),
});
export type FrontItem = z.infer<typeof frontItemSchema>;

/** `GET /fronts`. */
export const frontsSchema = z.object({ items: z.array(frontItemSchema), live: z.boolean() });
export type Fronts = z.infer<typeof frontsSchema>;

/** One recent message of a conversation (at most 200 characters). */
export const conversationMessageSchema = z.object({
  at: z.string(),
  role: z.string(),
  personId: z.string().nullable(),
  text: z.string(),
});
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;

/** One conversation. */
export const conversationItemSchema = z.object({
  lane: z.string(),
  laneName: z.string(),
  kind: z.string(),
  active: z.boolean(),
  lastMessageAt: z.string(),
  lastSpeaker: z.string(),
  people: z.array(z.object({ id: z.string(), name: z.string().nullable() })),
  messages24h: z.number(),
  lastRunId: z.string().nullable(),
  lastMood: z.string().nullable(),
  /**
   * The last messages, oldest first, each only when the audience may see it (absent on an older
   * core: the page stitches them from the turns).
   */
  recent: z.array(conversationMessageSchema).optional(),
  visibility: visibilitySchema,
});
export type ConversationItem = z.infer<typeof conversationItemSchema>;

/** `GET /conversations`. */
export const conversationsSchema = z.object({ items: z.array(conversationItemSchema) });
export type Conversations = z.infer<typeof conversationsSchema>;

/** One thing that needs the owner. */
export const attentionItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  severity: z.string(),
  title: z.string(),
  detail: z.string().nullable(),
  at: z.string().nullable(),
  ref: z.object({ type: z.string(), id: z.string() }).nullable(),
  visibility: visibilitySchema,
  /**
   * What to show with the item so it is decided in place (contract 2.44.0; absent on an older
   * core): her own words, a post's text, short facts (a Discord account and its age).
   */
  show: z
    .object({
      said: z.string().optional(),
      text: z.string().optional(),
      facts: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
    })
    .optional(),
});
export type ServerAttentionItem = z.infer<typeof attentionItemSchema>;

/** `GET /attention`. */
export const attentionSchema = z.object({
  items: z.array(attentionItemSchema),
  counts: z.record(z.string(), z.number()),
});
export type ServerAttention = z.infer<typeof attentionSchema>;

/** One hour of `GET /health/activity`. */
export const activityHourSchema = z.object({
  hour: z.string(),
  steps: z.number(),
  llmSteps: z.number(),
  llmCalls: z.number(),
  llmErrors: z.number(),
  costUsd: z.number(),
});
export type ActivityHour = z.infer<typeof activityHourSchema>;

/** One background job's history. */
export const jobHistorySchema = z.object({
  name: z.string(),
  runs: z.number(),
  failures: z.number(),
  lastRunAt: z.string().nullable(),
  lastOutcome: z.string().nullable(),
});
export type JobHistory = z.infer<typeof jobHistorySchema>;

/** The last doctor check the daemon knows of. */
export const doctorSummarySchema = z.object({
  at: z.string(),
  passed: z.number(),
  failed: z.array(z.string()),
  automatic: z.boolean(),
});
export type DoctorSummary = z.infer<typeof doctorSummarySchema>;

/** The loop's counts of the local day (a number to watch, not a cap). */
export const activityTodaySchema = z.object({
  day: z.string(),
  steps: z.number(),
  deferred: z.number(),
});
export type ActivityToday = z.infer<typeof activityTodaySchema>;

/** `GET /health/activity`. */
export const healthActivitySchema = z.object({
  hours: z.array(activityHourSchema),
  jobs: z.array(jobHistorySchema),
  doctor: doctorSummarySchema.nullable(),
  /** Today's loop counts; null when the loop does not run, absent on an older core. */
  today: activityTodaySchema.nullable().optional(),
});
export type HealthActivity = z.infer<typeof healthActivitySchema>;

/** One event of the merged live timeline (SSE `live`). */
export const liveEventSchema = z.object({
  source: z.string(),
  id: z.string(),
  ts: z.string(),
  title: z.string(),
  runId: z.string().nullable(),
  nodeId: z.string().nullable(),
  lane: z.string().nullable(),
  visibility: visibilitySchema,
});
export type LiveEvent = z.infer<typeof liveEventSchema>;

// ── audience ──

/** The audience pattern of the core's `audience` query. */
export const AUDIENCE_PATTERN = /^(public|[A-Za-z0-9_.-]{1,40}:[A-Za-z0-9_.:-]{1,60})$/;

/** Who the monitor reads for: the owner (everything), the public, or one person. */
export type AudienceChoice =
  { kind: 'owner' } | { kind: 'public' } | { kind: 'person'; personId: string };

/** The picker's value for a choice (`''`, `public`, `p:<id>`). */
export function audienceValue(c: AudienceChoice): string {
  return c.kind === 'owner' ? '' : c.kind === 'public' ? 'public' : `p:${c.personId}`;
}

/** The choice of a picker value; anything unknown is the owner. */
export function audienceFromValue(v: string | null): AudienceChoice {
  if (v === 'public') return { kind: 'public' };
  if (v !== null && v.startsWith('p:') && v.length > 2)
    return { kind: 'person', personId: v.slice(2) };
  return { kind: 'owner' };
}

/**
 * The query of a read for a choice: `audience=public`, or for a person `person=<id>` and, when
 * the id is one the core accepts as an audience, `audience=<id>` (what a DM with them may show).
 */
export function audienceParams(c: AudienceChoice): { audience?: string; person?: string } {
  if (c.kind === 'public') return { audience: 'public' };
  if (c.kind === 'person')
    return AUDIENCE_PATTERN.test(c.personId)
      ? { audience: c.personId, person: c.personId }
      : { person: c.personId };
  return {};
}

// ── queries ──

export const mind2Keys = {
  all: ['mind2'] as const,
  state: (q: object) => ['mind2', 'state', q] as const,
  nodes: (q: object) => ['mind2', 'nodes', q] as const,
  steps: (q: object) => ['mind2', 'steps', q] as const,
  stimuli: ['mind2', 'stimuli'] as const,
  capabilities: ['mind2', 'capabilities'] as const,
  personNow: (id: string) => ['mind2', 'person-now', id] as const,
  fronts: ['mind2', 'fronts'] as const,
  conversations: ['mind2', 'conversations', 'active'] as const,
  attention: ['mind2', 'attention'] as const,
  activity: (hours: number) => ['mind2', 'activity', hours] as const,
};

/** The API path of a person's "now". */
export function personNowPath(id: string): string {
  return `/api/v1/people/${encodeURIComponent(id)}/now`;
}

// ── time in plain words ──

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function hm(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dayStart(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A span in words: `45 min`, `2 h 53 min`, `3 days`. */
export function spanWords(ms: number): string {
  const m = Math.max(1, Math.round(Math.abs(ms) / MIN));
  if (m < 60) return `${String(m)} min`;
  if (m < 48 * 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest === 0 ? `${String(h)} h` : `${String(h)} h ${String(rest)} min`;
  }
  return `${String(Math.round(m / (24 * 60)))} days`;
}

/** A moment in words: `21:49 today`, `09:00 tomorrow`, `yesterday 18:00`, `Sun, Dec 13 09:00`. */
export function momentWords(t: number, now: number): string {
  const days = Math.round((dayStart(t) - dayStart(now)) / DAY);
  if (days === 0) return `${hm(t)} today`;
  if (days === 1) return `${hm(t)} tomorrow`;
  if (days === -1) return `yesterday ${hm(t)}`;
  const date = new Date(t).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return `${date} ${hm(t)}`;
}

/**
 * A due time as she reads it: `due in 2 h 53 min (21:49 today)`, `overdue by 3 h (yesterday
 * 18:00)`, `no due time`.
 */
export function dueWords(dueAt: string | null, now: number): string {
  if (dueAt === null) return 'no due time';
  const t = Date.parse(dueAt);
  if (!Number.isFinite(t)) return dueAt;
  return t >= now
    ? `due in ${spanWords(t - now)} (${momentWords(t, now)})`
    : `overdue by ${spanWords(now - t)} (${momentWords(t, now)})`;
}

/** A past or future time relative to now: `3 h ago (06:00 today)`, `in 20 min (18:20 today)`. */
export function whenWords(at: string, now: number): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return at;
  return t <= now
    ? `${spanWords(now - t)} ago (${momentWords(t, now)})`
    : `in ${spanWords(t - now)} (${momentWords(t, now)})`;
}

// ── commitments ──

/** How long a commitment may sit without a change before it is stale. */
export const STALE_AFTER_MS = 3 * DAY;
/** How long finished work may wait undelivered before it is stale. */
export const UNDELIVERED_AFTER_MS = DAY;
/** How long delivered work stays on the board. */
export const DELIVERED_SHOWN_MS = 7 * DAY;

/** The columns of the commitments board. */
export const COMMITMENT_COLUMNS = [
  { key: 'open', label: 'Open' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'fulfilled', label: 'Finished, not delivered' },
  { key: 'delivered', label: 'Delivered' },
] as const;
export type CommitmentColumn = (typeof COMMITMENT_COLUMNS)[number]['key'];

/** The board column of a commitment or deliverable; null when it is closed and off the board. */
export function commitmentColumn(
  n: Pick<MindNodeItem, 'type' | 'status'>,
): CommitmentColumn | null {
  if (n.type === 'deliverable') {
    if (n.status === 'ready' || n.status === 'offered') return 'fulfilled';
    if (n.status === 'delivered' || n.status === 'acknowledged') return 'delivered';
    return null;
  }
  switch (n.status) {
    case 'open':
    case 'in_progress':
    case 'waiting':
    case 'fulfilled':
    case 'delivered':
      return n.status;
    default:
      return null;
  }
}

/** Why a commitment needs a look, or null: overdue, no change for days, finished but not told. */
export function staleReason(
  n: Pick<MindNodeItem, 'type' | 'status' | 'dueAt' | 'updatedAt'>,
  now: number,
): string | null {
  const col = commitmentColumn(n);
  if (col === null || col === 'delivered') return null;
  const updated = Date.parse(n.updatedAt);
  if (col === 'fulfilled')
    return Number.isFinite(updated) && now - updated > UNDELIVERED_AFTER_MS
      ? `finished ${spanWords(now - updated)} ago and not delivered`
      : null;
  const due = n.dueAt === null ? NaN : Date.parse(n.dueAt);
  if (Number.isFinite(due) && due < now) return `overdue by ${spanWords(now - due)}`;
  if (Number.isFinite(updated) && now - updated > STALE_AFTER_MS)
    return `no change for ${spanWords(now - updated)}`;
  return null;
}

/** The board: each column's nodes, overdue and stale first, then by due time. */
export function commitmentBoard(
  nodes: readonly MindNodeItem[],
  now: number,
): Record<CommitmentColumn, MindNodeItem[]> {
  const out: Record<CommitmentColumn, MindNodeItem[]> = {
    open: [],
    in_progress: [],
    waiting: [],
    fulfilled: [],
    delivered: [],
  };
  for (const n of nodes) {
    const col = commitmentColumn(n);
    if (col === null) continue;
    if (col === 'delivered') {
      const at = Date.parse(n.deliveredAt ?? n.updatedAt);
      if (Number.isFinite(at) && now - at > DELIVERED_SHOWN_MS) continue;
    }
    out[col].push(n);
  }
  const due = (n: MindNodeItem): number =>
    n.dueAt === null ? Number.MAX_SAFE_INTEGER : Date.parse(n.dueAt);
  for (const col of Object.keys(out) as CommitmentColumn[])
    out[col].sort(
      (a, b) =>
        Number(staleReason(b, now) !== null) - Number(staleReason(a, now) !== null) ||
        due(a) - due(b) ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  return out;
}

/** One move the owner can make on a node: the label and the status it goes to. */
export interface NodeMove {
  label: string;
  to: string;
  /** Asks to confirm first (ends the node). */
  confirm?: boolean;
}

/**
 * The moves the board offers for a node: the statuses the core's `allowed` names (in the board's
 * order, with its labels), or the board's own table when the core does not send `allowed`. A move
 * the core refuses comes back as `invalid_transition` with its message.
 */
export function nodeMoves(n: Pick<MindNodeItem, 'type' | 'status' | 'allowed'>): NodeMove[] {
  const table = tableMoves(n);
  if (n.allowed === undefined) return table;
  const allowed = n.allowed;
  const known = table.filter((m) => allowed.includes(m.to));
  const extra = allowed.filter((to) => !table.some((m) => m.to === to)).map((to) => moveFor(to));
  return [...known, ...extra];
}

/** Statuses that end a node: moving there asks to confirm first. */
const ENDING = new Set(['dropped', 'expired', 'cancelled', 'abandoned']);

const MOVE_LABELS: Record<string, string> = {
  open: 'Reopen',
  in_progress: 'Start',
  waiting: 'Waiting',
  fulfilled: 'Finished',
  delivered: 'Mark delivered',
  closed: 'Close',
  dropped: 'Drop',
  expired: 'Expire',
  parked: 'Park',
  ongoing: 'It started',
  ended: 'It ended',
};

/** A move the core allows that the board's table does not name: a plain label. */
function moveFor(to: string): NodeMove {
  const label = MOVE_LABELS[to] ?? to.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
  return ENDING.has(to) ? { label, to, confirm: true } : { label, to };
}

/** The board's own move table, for a core that does not send `allowed`. */
function tableMoves(n: Pick<MindNodeItem, 'type' | 'status'>): NodeMove[] {
  const drop: NodeMove = { label: 'Drop', to: 'dropped', confirm: true };
  if (n.type === 'deliverable')
    return n.status === 'ready' || n.status === 'offered'
      ? [
          { label: 'Mark delivered', to: 'delivered' },
          { label: 'Expire', to: 'expired', confirm: true },
        ]
      : [];
  if (n.type === 'commitment')
    switch (n.status) {
      case 'open':
        return [{ label: 'Start', to: 'in_progress' }, drop];
      case 'in_progress':
        return [{ label: 'Waiting', to: 'waiting' }, { label: 'Finished', to: 'fulfilled' }, drop];
      case 'waiting':
        return [{ label: 'Resume', to: 'in_progress' }, drop];
      case 'fulfilled':
        return [
          { label: 'Mark delivered', to: 'delivered' },
          { label: 'Close', to: 'closed', confirm: true },
        ];
      case 'delivered':
        return [{ label: 'Close', to: 'closed' }];
      default:
        return [];
    }
  if (n.type === 'situation')
    switch (n.status) {
      case 'upcoming':
        return [
          { label: 'It started', to: 'ongoing' },
          { label: 'Cancel', to: 'closed', confirm: true },
        ];
      case 'ongoing':
        return [{ label: 'It ended', to: 'ended' }];
      case 'ended':
        return [{ label: 'Close', to: 'closed' }];
      default:
        return [];
    }
  if (n.type === 'curiosity')
    switch (n.status) {
      case 'parked':
        return [{ label: 'Reopen', to: 'open' }, drop];
      case 'needs_owner':
        return [{ label: 'Park', to: 'parked' }, drop];
      case 'open':
        return [{ label: 'Park', to: 'parked' }, drop];
      default:
        return [];
    }
  if (n.type === 'result') return n.status === 'closed' ? [] : [{ label: 'Close', to: 'closed' }];
  return [];
}

// ── situations ──

/** The groups of the situations list. */
export const SITUATION_GROUPS = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'ongoing', label: 'Going on now' },
  { key: 'ended', label: 'Ended: ask how it went' },
] as const;
export type SituationGroup = (typeof SITUATION_GROUPS)[number]['key'];

/** The situations by group, the soonest first (ended: the most recent first). */
export function situationGroups(
  nodes: readonly MindNodeItem[],
): Record<SituationGroup, MindNodeItem[]> {
  const out: Record<SituationGroup, MindNodeItem[]> = { upcoming: [], ongoing: [], ended: [] };
  for (const n of nodes) {
    if (n.type !== 'situation') continue;
    if (n.status === 'upcoming' || n.status === 'ongoing' || n.status === 'ended')
      out[n.status].push(n);
  }
  const t = (n: MindNodeItem): number => Date.parse(n.dueAt ?? n.endsAt ?? n.updatedAt);
  out.upcoming.sort((a, b) => t(a) - t(b));
  out.ongoing.sort((a, b) => t(a) - t(b));
  out.ended.sort(
    (a, b) => Date.parse(b.endsAt ?? b.updatedAt) - Date.parse(a.endsAt ?? a.updatedAt),
  );
  return out;
}

/** What a situation's time says: `starts in 2 h (…)`, `ends in 40 min (…)`, `ended 3 h ago (…)`. */
export function situationTime(n: MindNodeItem, now: number): string {
  if (n.status === 'upcoming' && n.dueAt !== null) return `starts ${whenWords(n.dueAt, now)}`;
  if (n.status === 'ongoing' && n.endsAt !== null) return `ends ${whenWords(n.endsAt, now)}`;
  if (n.status === 'ended' && n.endsAt !== null) return `ended ${whenWords(n.endsAt, now)}`;
  return '';
}

// ── curiosities and results ──

/** The groups of the curiosities page. */
export const CURIOSITY_GROUPS = [
  { key: 'needs_owner', label: 'Needs you' },
  { key: 'open', label: 'Open' },
  { key: 'parked', label: 'Parked' },
  { key: 'results', label: 'Results' },
] as const;
export type CuriosityGroup = (typeof CURIOSITY_GROUPS)[number]['key'];

/** The people a result is for (audience or owed_to links). */
export function audienceOf(n: Pick<MindNodeItem, 'people'>): string[] {
  return n.people
    .filter((p) => p.role === 'audience' || p.role === 'owed_to')
    .map((p) => p.personId);
}

/**
 * Curiosities, her questions and results by group: what waits for the owner (a curiosity only he
 * can answer, a question of hers still open) first; closed, dropped and answered ones are left out.
 */
export function curiosityGroups(
  nodes: readonly MindNodeItem[],
): Record<CuriosityGroup, MindNodeItem[]> {
  const out: Record<CuriosityGroup, MindNodeItem[]> = {
    needs_owner: [],
    open: [],
    parked: [],
    results: [],
  };
  for (const n of nodes) {
    if (n.type === 'result') {
      if (n.status !== 'closed' && n.status !== 'dropped' && n.status !== 'no_audience')
        out.results.push(n);
    } else if (n.type === 'ask') {
      if (n.status === 'pending' || n.status === 'asked') out.needs_owner.push(n);
    } else if (n.type === 'curiosity') {
      if (n.status === 'needs_owner' || n.status === 'parked' || n.status === 'open')
        out[n.status].push(n);
      else if (n.status === 'researching' || n.status === 'needs_person') out.open.push(n);
    }
  }
  for (const k of Object.keys(out) as CuriosityGroup[])
    out[k].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return out;
}

// ── capabilities ──

/** A capability status as a badge tone. */
export function capabilityTone(status: string): 'ok' | 'warn' | 'bad' | 'run' | 'quiet' {
  if (status === 'available') return 'ok';
  if (status === 'degraded') return 'warn';
  if (status === 'missing') return 'bad';
  if (status === 'requested') return 'run';
  return 'quiet';
}

/**
 * Whether the owner can decide a capability: the core's `needsDecision`, else she asked for it or
 * it is missing.
 */
export function capabilityDecidable(c: Pick<CapabilityItem, 'status' | 'needsDecision'>): boolean {
  if (c.needsDecision !== undefined) return c.needsDecision;
  return c.status === 'requested' || c.status === 'missing';
}

/** Whether the owner can decide a gap: the core's `needsDecision`, else not resolved or declined yet. */
export function gapDecidable(g: Pick<GapItem, 'status' | 'needsDecision'>): boolean {
  if (g.needsDecision !== undefined) return g.needsDecision;
  return g.status === 'observed' || g.status === 'raised';
}

/** Capabilities in the order the page lists them: needing a decision, degraded, missing, rest. */
export function sortCapabilities(items: readonly CapabilityItem[]): CapabilityItem[] {
  const rank: Record<string, number> = { requested: 0, degraded: 1, missing: 2, available: 3 };
  const r = (c: CapabilityItem): number => (c.needsDecision === true ? -1 : (rank[c.status] ?? 4));
  return [...items].sort((a, b) => r(a) - r(b) || a.name.localeCompare(b.name));
}

// ── steps ──

/** An action in words: `deliver (n1, n2) to discord:1`, `wake_at 30 min: why`. */
export function actionWords(
  a: Record<string, unknown>,
  titles: ReadonlyMap<string, string> = new Map(),
): string {
  const name = (id: string): string => titles.get(id) ?? id;
  const kind = typeof a.kind === 'string' ? a.kind : 'action';
  const parts: string[] = [kind.replaceAll('_', ' ')];
  const nodeIds = Array.isArray(a.nodeIds)
    ? a.nodeIds.filter((x): x is string => typeof x === 'string')
    : [];
  if (typeof a.nodeId === 'string') parts.push(name(a.nodeId));
  if (nodeIds.length > 0) parts.push(nodeIds.map(name).join(', '));
  if (typeof a.askId === 'string') parts.push(name(a.askId));
  if (typeof a.personId === 'string') parts.push(`for ${a.personId}`);
  if (typeof a.minutes === 'number') parts.push(`in ${spanWords(a.minutes * MIN)}`);
  const why =
    typeof a.why === 'string'
      ? a.why
      : typeof a.reason === 'string'
        ? a.reason
        : typeof a.brief === 'string'
          ? a.brief
          : null;
  return why !== null ? `${parts.join(' ')}: ${why}` : parts.join(' ');
}

/** The titles of the nodes an action names (`nodes`), by id; empty on an older core. */
export function actionTitles(a: Pick<StepAction, 'nodes'>): Map<string, string> {
  const m = new Map<string, string>();
  for (const n of a.nodes ?? []) if (n.title !== null && n.title !== '') m.set(n.id, n.title);
  return m;
}

/** A step's verdict: every action accepted, some refused, or no action. */
export function stepVerdict(s: Pick<MindStep, 'actions'>): 'accepted' | 'rejected' | 'none' {
  if (s.actions.length === 0) return 'none';
  return s.actions.some((a) => !a.accepted) ? 'rejected' : 'accepted';
}

// ── live timeline ──

/** The key of a live event: its source and id. */
export function liveKey(e: Pick<LiveEvent, 'source' | 'id'>): string {
  return `${e.source}:${e.id}`;
}

/** Adds events to the timeline: each once (the newer copy wins), newest first, at most `limit`. */
export function mergeLiveEvents(
  prev: readonly LiveEvent[],
  incoming: readonly LiveEvent[],
  limit = 60,
): LiveEvent[] {
  const m = new Map<string, LiveEvent>();
  for (const e of prev) m.set(liveKey(e), e);
  for (const e of incoming) m.set(liveKey(e), e);
  return [...m.values()]
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || liveKey(b).localeCompare(liveKey(a)))
    .slice(0, limit);
}

/** The label of a live event's source. */
export function liveSourceLabel(source: string): string {
  switch (source) {
    case 'mind':
      return 'Mind';
    case 'step':
      return 'Step';
    case 'activity':
      return 'Activity';
    case 'message':
      return 'Message';
    default:
      return source;
  }
}

// ── fronts ──

/** The label of a sense source. */
export function frontLabel(f: Pick<FrontItem, 'source' | 'name'>): string {
  if (f.name !== null && f.name.trim() !== '') return f.name;
  const names: Record<string, string> = {
    discord_text: 'Discord channels',
    discord_dm: 'Discord DMs',
    web_talk: 'Web talk',
    voice: 'Voice',
    twitch_chat: 'Twitch chat',
    vision: 'Vision',
    timer: 'Timers',
    tool: 'Tool results',
  };
  return names[f.source] ?? f.source.replaceAll('_', ' ');
}

/** A front's connection as a badge. */
export function frontState(f: Pick<FrontItem, 'connected'>): {
  tone: 'ok' | 'bad' | 'quiet';
  label: string;
} {
  if (f.connected === true) return { tone: 'ok', label: 'connected' };
  if (f.connected === false) return { tone: 'bad', label: 'disconnected' };
  return { tone: 'quiet', label: 'no report' };
}

// ── health activity ──

/** The totals of the activity hours. */
export function activityTotals(hours: readonly ActivityHour[]): Omit<ActivityHour, 'hour'> {
  return hours.reduce(
    (s, h) => ({
      steps: s.steps + h.steps,
      llmSteps: s.llmSteps + h.llmSteps,
      llmCalls: s.llmCalls + h.llmCalls,
      llmErrors: s.llmErrors + h.llmErrors,
      costUsd: s.costUsd + h.costUsd,
    }),
    { steps: 0, llmSteps: 0, llmCalls: 0, llmErrors: 0, costUsd: 0 },
  );
}

// ── AI-analysis export ──

/** The URL of the AI-analysis download (`anonymize=true` unless the owner turns it off). */
export function analysisExportUrl(o: { from: string; to: string; anonymize: boolean }): string {
  return withQuery('/api/v1/export/analysis', {
    from: o.from,
    to: o.to === o.from ? undefined : o.to,
    anonymize: o.anonymize ? 'true' : 'false',
  });
}

/** Why an analysis range cannot be downloaded, or null. */
export function analysisRangeProblem(from: string, to: string): string | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(from) || !day.test(to)) return 'Pick a first and a last day.';
  if (to < from) return 'The last day is before the first.';
  return null;
}
