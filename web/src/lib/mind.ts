import { z } from 'zod';
import { ApiError } from './api';
import { formatInt } from './format';

/*
 * The Mind page: yuki-core's read-only mind API (contract 2.12.0). The owner's token sees every
 * compartment, and every node, link, event and thought carries its visibility label, so the page
 * can show which compartment each item belongs to. A core older than 2.12.0 answers 404 for all
 * of these routes, and the page says so instead of failing.
 *
 * Everything here is pure (no React, no DOM, no WebGL) so the replay and live-update logic can be
 * tested without a browser. Titles, bodies and thoughts are written by the model: they are data,
 * rendered only as React text or as canvas labels, never as HTML.
 */

/** A visibility label: public, or private to the listed person ids (`<platform>:<id>`). */
export const visibilitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('public') }),
  z.object({ kind: z.literal('private'), audience: z.array(z.string()) }),
]);
export type Visibility = z.infer<typeof visibilitySchema>;

/** The node types the core knows today. Unknown types still render (as notes). */
export const MIND_NODE_TYPES = [
  'curiosity',
  'opinion',
  'project',
  'habit',
  'spark',
  'note',
  'content',
  'commitment',
  'deliverable',
  'situation',
  'fact',
  'impression',
  'ask',
  'result',
  'capability',
  'gap',
  'episode',
  'person',
] as const;

/** The types the graph legend always lists; the newer ones only when the graph has them. */
export const LEGEND_TYPES: readonly MindNodeType[] = [
  'curiosity',
  'opinion',
  'project',
  'habit',
  'spark',
  'note',
];
export type MindNodeType = (typeof MIND_NODE_TYPES)[number];

/** One node of her mind. Unknown fields are ignored (the contract only adds them). */
export const mindNodeSchema = z.object({
  id: z.string(),
  /** curiosity | opinion | project | habit | spark | note (kept as a string for newer cores). */
  type: z.string(),
  title: z.string(),
  body: z.string(),
  /**
   * A curiosity: open | answered | dropped | archived; a habit: active | paused | ended | dropped;
   * a spark: open | answered | faded.
   */
  status: z.string(),
  /** Itch (curiosity), confidence (opinion) or strength (habit, spark), 0–1. */
  score: z.number().nullable(),
  data: z.record(z.string(), z.unknown()),
  visibility: visibilitySchema,
  origin: z.string(),
  personId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastTouchedAt: z.string(),
});
export type MindNode = z.infer<typeof mindNodeSchema>;

/** One link between two nodes. */
export const mindEdgeSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  kind: z.string(),
  /** How often the link was used (edge thickness). */
  uses: z.number(),
  visibility: visibilitySchema,
  createdAt: z.string(),
  lastUsedAt: z.string(),
});
export type MindEdge = z.infer<typeof mindEdgeSchema>;

/** A person anchor: someone the nodes are about. */
export const mindPersonSchema = z.object({ id: z.string(), name: z.string() });
export type MindPerson = z.infer<typeof mindPersonSchema>;

/** A question she asked again and again (contract 2.44.0): one node in the graph. */
export const mindLoopSchema = z.object({
  id: z.string(),
  count: z.number(),
  /** The node shown for the loop: the newest still open, else the newest. */
  representativeId: z.string(),
  /** Oldest first. */
  memberIds: z.array(z.string()),
});
export type MindLoop = z.infer<typeof mindLoopSchema>;

/** A topic of two or more nodes (contract 2.44.0): a bubble in the graph with its label. */
export const mindTopicSchema = z.object({
  id: z.string(),
  label: z.string(),
  nodeIds: z.array(z.string()),
});
export type MindTopic = z.infer<typeof mindTopicSchema>;

/** A node in a path or a loop (contract 2.44.0): what it was, when, and what she found. */
export const mindStepNodeSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  status: z.string(),
  createdAt: z.string(),
  found: z.string().nullable(),
});
export type MindStepNode = z.infer<typeof mindStepNodeSchema>;

/** `GET /api/v1/mind/graph`: the graph now, or as it was at `to`. */
export const mindGraphSchema = z.object({
  at: z.string(),
  nodes: z.array(mindNodeSchema),
  edges: z.array(mindEdgeSchema),
  people: z.array(mindPersonSchema),
  /**
   * Questions she asked again and again (contract 2.44.0; absent on an older core), each shown as
   * one node: the representative, with the count as a badge.
   */
  loops: z.array(mindLoopSchema).optional(),
  /** Topics of two or more nodes, for grouping the graph (contract 2.44.0). */
  topics: z.array(mindTopicSchema).optional(),
  /** Follow from here with the event log or the live stream. */
  lastEventId: z.number(),
});
export type MindGraph = z.infer<typeof mindGraphSchema>;

/** One thought from her stream of consciousness. */
export const thoughtSchema = z.object({
  id: z.string(),
  ts: z.string(),
  text: z.string(),
  mood: z.string().nullable(),
  nodeIds: z.array(z.string()),
  runId: z.string().nullable(),
  visibility: visibilitySchema,
});
export type Thought = z.infer<typeof thoughtSchema>;

/** One entry of the mind's event log (also every `data:` of the live stream). */
export const mindEventSchema = z.object({
  id: z.number(),
  ts: z.string(),
  nodeId: z.string().nullable(),
  /**
   * created | updated | score | status | linked | thought | research | reverted | habit_run |
   * video_decision | progress
   */
  type: z.string(),
  /** The new values and `prev` (the old ones), a `reason`, or a link's `to` and `kind`. */
  data: z.record(z.string(), z.unknown()),
  runId: z.string().nullable(),
  visibility: visibilitySchema,
  /** The thought, for a `thought` event. */
  thought: thoughtSchema.optional(),
});
export type MindEvent = z.infer<typeof mindEventSchema>;

/** `GET /api/v1/mind/events`: events after an id, oldest first. */
export const mindEventsPageSchema = z.object({
  items: z.array(mindEventSchema),
  nextAfter: z.number().nullable(),
});

/** `GET /api/v1/mind/thoughts`: thoughts before a time, newest first. */
export const thoughtsPageSchema = z.object({
  items: z.array(thoughtSchema),
  nextBefore: z.string().nullable(),
});

/** `GET /api/v1/mind/nodes/{id}`: one node with its history, links, thoughts and runs. */
export const mindNodeDetailSchema = z.object({
  node: mindNodeSchema,
  events: z.array(mindEventSchema),
  edges: z.array(mindEdgeSchema),
  thoughts: z.array(thoughtSchema),
  runs: z.array(z.object({ runId: z.string(), at: z.string(), costUsd: z.number() })),
  /** The loop this question belongs to (contract 2.44.0), when it repeats. */
  loop: z
    .object({
      id: z.string(),
      count: z.number(),
      representativeId: z.string(),
      members: z.array(mindStepNodeSchema),
    })
    .optional(),
  /** How she got here (contract 2.44.0): the questions it grew from, first one first. */
  path: z.array(mindStepNodeSchema).optional(),
});
export type MindNodeDetail = z.infer<typeof mindNodeDetailSchema>;

/** Query keys of the Mind page. */
export const mindKeys = {
  graph: ['mind', 'graph'] as const,
  thoughts: ['mind', 'thoughts'] as const,
  events: ['mind', 'events'] as const,
  node: (id: string) => ['mind', 'node', id] as const,
};

/** The release that brought the mind API, for the "needs a newer core" message. */
export const MIND_MIN_CORE = 'yuki-core 0.10.0 (contract 2.12.0)';

/**
 * Whether an error means the core has no mind API: a core older than contract 2.12.0 does not
 * know the routes (404), and a core may answer 503 when the feature is unavailable. Only for the
 * graph and list routes: a 404 for one node just means the node is gone.
 */
export function isMindUnsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 503);
}

/* ------------------------------------------------------------------------------------------ */
/* The model: the graph in memory, updated in place by live events or a replay.               */
/* ------------------------------------------------------------------------------------------ */

/**
 * The key of a link in the page's graph. The live stream's `linked` event carries no edge id,
 * so links are keyed by their ends and kind (the core keeps one edge per such triple).
 */
export function edgeKey(e: Pick<MindEdge, 'from' | 'to' | 'kind'>): string {
  return `${e.from}|${e.kind}|${e.to}`;
}

/** The graph in memory. Mutable on purpose: a replay applies thousands of events. */
export interface MindModel {
  nodes: Map<string, MindNode>;
  /** By {@link edgeKey}. */
  edges: Map<string, MindEdge>;
  /** Person id → display name. */
  people: Map<string, string>;
  lastEventId: number;
}

/** A model holding a fetched graph. */
export function modelFromGraph(g: MindGraph): MindModel {
  return {
    nodes: new Map(g.nodes.map((n) => [n.id, n])),
    edges: new Map(g.edges.map((e) => [edgeKey(e), e])),
    people: new Map(g.people.map((p) => [p.id, p.name])),
    lastEventId: g.lastEventId,
  };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A node as it was right after a `created` event. Fields the event does not carry (body, data,
 * person, origin) come from `base`, the node as the current graph knows it.
 */
export function nodeFromCreated(e: MindEvent, base: MindNode | undefined): MindNode {
  const d = e.data;
  return {
    id: base?.id ?? e.nodeId ?? '',
    type: str(d.type) ?? base?.type ?? 'note',
    title: str(d.title) ?? base?.title ?? '',
    body: base?.body ?? '',
    status: str(d.status) ?? base?.status ?? '',
    score: num(d.score) ?? null,
    data: base?.data ?? {},
    visibility: e.visibility,
    origin: base?.origin ?? '',
    personId: base?.personId ?? null,
    createdAt: base?.createdAt ?? e.ts,
    updatedAt: e.ts,
    lastTouchedAt: e.ts,
  };
}

/**
 * A node after any other event: the event's new values (title, body, status, score, data) over
 * the node, its label, and the touch time. A thought mentions a node without touching it.
 * This mirrors how yuki-core rebuilds a past graph from the event log.
 */
export function patchNode(n: MindNode, e: MindEvent): MindNode {
  const d = e.data;
  const title = str(d.title);
  const body = str(d.body);
  const status = str(d.status);
  const score = num(d.score);
  return {
    ...n,
    ...(title !== undefined ? { title } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(score !== undefined ? { score } : d.score === null ? { score: null } : {}),
    ...(isRecord(d.data) ? { data: d.data } : {}),
    visibility: e.visibility,
    updatedAt: e.ts,
    lastTouchedAt: e.type === 'thought' ? n.lastTouchedAt : e.ts,
  };
}

/** What one live event changed, for the graph's animations and the follow-up fetches. */
export interface LiveChange {
  /** The node the event is about (it pulses), or null. */
  touched: string | null;
  /** A node that appeared. */
  addedNode: string | null;
  /** A link that appeared ({@link edgeKey}). */
  addedEdge: string | null;
  /** The thought of a `thought` event. */
  thought: Thought | null;
  /**
   * Nodes the page should fetch: a node created live is known only by its title, status and
   * score, and a link may point at a node the page has not seen yet.
   */
  missing: string[];
}

/**
 * Applies one live event to the model (in place). Events at or before the model's last event id
 * are ignored, so a resumed stream cannot apply an event twice.
 */
export function applyLiveEvent(model: MindModel, e: MindEvent): LiveChange {
  const change: LiveChange = {
    touched: null,
    addedNode: null,
    addedEdge: null,
    thought: null,
    missing: [],
  };
  if (e.id <= model.lastEventId) return change;
  model.lastEventId = e.id;
  const id = e.nodeId;
  if (e.type === 'thought' && e.thought !== undefined) change.thought = e.thought;
  if (id === null) return change;
  change.touched = id;
  const current = model.nodes.get(id);

  if (e.type === 'created') {
    if (current === undefined) {
      model.nodes.set(id, nodeFromCreated(e, undefined));
      change.addedNode = id;
      change.missing.push(id);
    } else {
      model.nodes.set(id, patchNode(current, e));
    }
    return change;
  }

  if (current === undefined) {
    // An event about a node the page has never seen (it was created before a gap in the stream).
    change.missing.push(id);
    return change;
  }
  model.nodes.set(id, patchNode(current, e));

  if (e.type === 'linked') {
    const to = str(e.data.to);
    const kind = str(e.data.kind) ?? 'related_to';
    if (to !== undefined) {
      const key = edgeKey({ from: id, to, kind });
      if (!model.edges.has(key)) {
        model.edges.set(key, {
          id: key,
          from: id,
          to,
          kind,
          uses: 0,
          visibility: e.visibility,
          createdAt: e.ts,
          lastUsedAt: e.ts,
        });
        change.addedEdge = key;
      }
      if (!model.nodes.has(to)) change.missing.push(to);
    }
  }
  return change;
}

/**
 * Merges a node fetched after a live event (its detail) into the model: the node itself, its
 * links, and the person it is about.
 */
export function mergeNodeDetail(
  model: MindModel,
  detail: Pick<MindNodeDetail, 'node' | 'edges'>,
  personName?: string,
): void {
  model.nodes.set(detail.node.id, detail.node);
  for (const e of detail.edges) model.edges.set(edgeKey(e), e);
  const pid = detail.node.personId;
  if (pid !== null && !model.people.has(pid)) model.people.set(pid, personName ?? pid);
}

/**
 * The page's live model behind a subscribe/version pair (for `useSyncExternalStore`): the model
 * is changed in place by live events, and every change bumps the version.
 */
export interface MindStore {
  /** Adds a listener for changes; returns its removal. */
  subscribe: (listener: () => void) => () => void;
  /**
   * The current snapshot: a new object after every change (so it can be a hook dependency),
   * holding the model, which itself is changed in place.
   */
  snapshot: () => MindSnapshot;
  /** Starts over from a fetched graph (a new snapshot without notifying: see the page). */
  load: (g: MindGraph) => void;
  /** Applies a live event (see {@link applyLiveEvent}); a no-op before the first graph. */
  apply: (e: MindEvent) => LiveChange;
  /** Merges a fetched node (see {@link mergeNodeDetail}). */
  merge: (detail: Pick<MindNodeDetail, 'node' | 'edges'>) => void;
  /** Names people (from a later graph). */
  name: (people: readonly MindPerson[]) => void;
}

/** One state of a {@link MindStore}. */
export interface MindSnapshot {
  /** The model, or null before the first graph. */
  model: MindModel | null;
  /** Counts the changes. */
  version: number;
}

/** Creates a {@link MindStore}. */
export function createMindStore(): MindStore {
  let snap: MindSnapshot = { model: null, version: 0 };
  const listeners = new Set<() => void>();
  const changed = (notify = true): void => {
    snap = { model: snap.model, version: snap.version + 1 };
    if (notify) for (const l of listeners) l();
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => snap,
    load: (g) => {
      snap = { model: modelFromGraph(g), version: snap.version };
      // No listener call: the page loads while rendering and re-renders anyway.
      changed(false);
    },
    apply: (e) => {
      const model = snap.model;
      if (model === null)
        return { touched: null, addedNode: null, addedEdge: null, thought: null, missing: [] };
      const change = applyLiveEvent(model, e);
      changed();
      return change;
    },
    merge: (detail) => {
      if (snap.model === null) return;
      mergeNodeDetail(snap.model, detail);
      changed();
    },
    name: (people) => {
      if (snap.model === null) return;
      for (const p of people) snap.model.people.set(p.id, p.name);
      changed();
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Replay: the graph at any point of the event log, rebuilt on the client.                    */
/* ------------------------------------------------------------------------------------------ */

const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
};

/**
 * The graph as it was at `to`, from the current graph and the event log, exactly as yuki-core
 * rebuilds a past graph: nodes appear with their `created` event (title, status and score from
 * the event, the rest from the current node), later events patch them, nodes no longer in the
 * current graph are skipped, and links are the current links created by then.
 */
export function graphAt(
  current: Pick<MindGraph, 'nodes' | 'edges' | 'people'>,
  events: readonly MindEvent[],
  to: string,
): { nodes: MindNode[]; edges: MindEdge[] } {
  const replay = createReplay(current, events);
  const limit = ms(to);
  let i = 0;
  while (i < events.length && ms(events[i]?.ts ?? '') <= limit) i++;
  const model = replay.seek(i);
  const nodes = [...model.nodes.values()];
  const present = new Set(nodes.map((n) => n.id));
  const edges = current.edges.filter(
    (e) => ms(e.createdAt) <= limit && present.has(e.from) && present.has(e.to),
  );
  return { nodes, edges };
}

/** A replay of the event log over the current graph. */
export interface Replay {
  /** How many events there are. */
  readonly length: number;
  /** How many events are applied. */
  readonly index: number;
  /** The time of the last applied event, or null before the first. */
  readonly at: string | null;
  /**
   * The model after the first `index` events (clamped). Moving forward applies only the new
   * events; moving back rebuilds from the start. The returned model is the replay's own: read
   * it, do not change it.
   */
  seek(index: number): MindModel;
  /** The model at the current index (the replay's own: read it, do not change it). */
  readonly model: MindModel;
  /** Nodes that appeared and links that grew in the last forward move (for the animations). */
  readonly lastStep: { addedNodes: string[]; addedEdges: string[]; touched: string[] };
}

/** Creates a {@link Replay}. `events` must be oldest first (as the API returns them). */
export function createReplay(
  current: Pick<MindGraph, 'nodes' | 'edges' | 'people'>,
  events: readonly MindEvent[],
): Replay {
  const base = new Map(current.nodes.map((n) => [n.id, n]));
  const edgesByTime = [...current.edges].sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  const people = new Map(current.people.map((p) => [p.id, p.name]));
  const fresh = (): MindModel => ({
    nodes: new Map(),
    edges: new Map(),
    people,
    lastEventId: 0,
  });
  let model = fresh();
  let index = 0;
  let edgeIndex = 0;
  let lastStep: Replay['lastStep'] = { addedNodes: [], addedEdges: [], touched: [] };

  const apply = (e: MindEvent, step: Replay['lastStep']): void => {
    model.lastEventId = e.id;
    if (e.nodeId === null) return;
    const b = base.get(e.nodeId);
    if (b === undefined) return;
    if (e.type === 'created') {
      if (!model.nodes.has(e.nodeId)) step.addedNodes.push(e.nodeId);
      model.nodes.set(e.nodeId, nodeFromCreated(e, b));
      step.touched.push(e.nodeId);
      return;
    }
    const n = model.nodes.get(e.nodeId);
    if (n === undefined) return;
    model.nodes.set(e.nodeId, patchNode(n, e));
    step.touched.push(e.nodeId);
  };

  return {
    get length() {
      return events.length;
    },
    get index() {
      return index;
    },
    get at() {
      return index === 0 ? null : (events[index - 1]?.ts ?? null);
    },
    get lastStep() {
      return lastStep;
    },
    get model() {
      return model;
    },
    seek(target) {
      const to = Math.max(0, Math.min(events.length, Math.floor(target)));
      const step: Replay['lastStep'] = { addedNodes: [], addedEdges: [], touched: [] };
      if (to < index) {
        model = fresh();
        index = 0;
        edgeIndex = 0;
      }
      while (index < to) {
        const e = events[index];
        if (e !== undefined) apply(e, step);
        index++;
      }
      const limit = index === 0 ? -Infinity : ms(events[index - 1]?.ts ?? '');
      while (edgeIndex < edgesByTime.length) {
        const e = edgesByTime[edgeIndex];
        if (e === undefined || ms(e.createdAt) > limit) break;
        const key = edgeKey(e);
        model.edges.set(key, e);
        step.addedEdges.push(key);
        edgeIndex++;
      }
      lastStep = step;
      return model;
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Filters, compartments and the look of the graph.                                           */
/* ------------------------------------------------------------------------------------------ */

/** A compartment filter: everything, only public items, or what is private to one person. */
export type Compartment = { kind: 'all' } | { kind: 'public' } | { kind: 'person'; id: string };

/** How recently a node must have been touched to be shown. */
export type TouchedWithin = 'any' | '24h' | '7d' | '30d';

const WITHIN_MS: Record<Exclude<TouchedWithin, 'any'>, number> = {
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
};

/** The page's filters. */
export interface MindFilters {
  /** Types to show; empty shows every type. */
  types: readonly string[];
  compartment: Compartment;
  touchedWithin: TouchedWithin;
  /** Matched against titles, case-insensitively. */
  search: string;
  /** Also show what is over (finished, answered, dropped, archived); by default only what is live. */
  showFinished: boolean;
}

/** No filter at all. */
export const NO_FILTERS: MindFilters = {
  types: [],
  compartment: { kind: 'all' },
  touchedWithin: 'any',
  search: '',
  showFinished: false,
};

/**
 * Statuses of a node that is over: the core's done and closed phases of every type, the
 * finished statuses of types without a lifecycle table, and the owner's archive. The graph
 * carries no phase, so the status decides; an unknown status counts as live.
 */
const FINISHED_STATUSES = new Set([
  // done
  'answered',
  'delivered',
  'ended',
  'fulfilled',
  'recorded',
  // closed
  'acknowledged',
  'closed',
  'dropped',
  'expired',
  'merged',
  'no_audience',
  'resolved',
  'seen',
  'superseded',
  'wontfix',
  // finished without a table
  'done',
  'finished',
  'abandoned',
  'retired',
  'faded',
  'posted',
  'published',
  'rejected',
  'withdrawn',
  'failed',
  // the owner's archive
  'archived',
  'deleted',
]);

/** Whether a node is still live in her mind (not finished, answered, dropped or archived). */
export function isLiveNode(n: Pick<MindNode, 'status'>): boolean {
  return !FINISHED_STATUSES.has(n.status);
}

/** Whether a label belongs to a compartment. */
export function inCompartment(v: Visibility, c: Compartment): boolean {
  if (c.kind === 'all') return true;
  if (c.kind === 'public') return v.kind === 'public';
  return v.kind === 'private' && v.audience.includes(c.id);
}

/** Whether a node passes the filters at `now`. */
export function nodeMatches(n: MindNode, f: MindFilters, now: number): boolean {
  if (!f.showFinished && !isLiveNode(n)) return false;
  if (f.types.length > 0 && !f.types.includes(n.type)) return false;
  if (!inCompartment(n.visibility, f.compartment)) return false;
  if (f.touchedWithin !== 'any' && now - ms(n.lastTouchedAt) > WITHIN_MS[f.touchedWithin])
    return false;
  const q = f.search.trim().toLowerCase();
  if (q !== '' && !n.title.toLowerCase().includes(q)) return false;
  return true;
}

/** A person's name, or the id when the core did not name them. */
export function personName(people: ReadonlyMap<string, string>, id: string): string {
  const name = people.get(id)?.trim();
  return name === undefined || name === '' ? id : name;
}

/** A label in words: "public" or "private · Morgan, Taylor". */
export function visibilityLabel(v: Visibility, people: ReadonlyMap<string, string>): string {
  if (v.kind === 'public') return 'public';
  if (v.audience.length === 0) return 'private';
  return `private · ${v.audience.map((id) => personName(people, id)).join(', ')}`;
}

/** One choice of the compartment filter. */
export interface CompartmentOption {
  /** `all`, `public` or `person:<id>`. */
  value: string;
  label: string;
  compartment: Compartment;
}

/** The compartments present in the nodes: all, public, and one per person in any audience. */
export function compartmentOptions(
  nodes: Iterable<MindNode>,
  people: ReadonlyMap<string, string>,
): CompartmentOption[] {
  const ids = new Set<string>();
  for (const n of nodes)
    if (n.visibility.kind === 'private') for (const a of n.visibility.audience) ids.add(a);
  const persons = [...ids]
    .map((id) => ({ id, name: personName(people, id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    { value: 'all', label: 'All compartments', compartment: { kind: 'all' } },
    { value: 'public', label: 'Public', compartment: { kind: 'public' } },
    ...persons.map((p) => ({
      value: `person:${p.id}`,
      label: `Private with ${p.name}`,
      compartment: { kind: 'person', id: p.id } as const,
    })),
  ];
}

/** The value of a compartment in {@link compartmentOptions}. */
export function compartmentValue(c: Compartment): string {
  return c.kind === 'person' ? `person:${c.id}` : c.kind;
}

/** The small icon of a type in the legend, the list and the panels. */
export type TypeGlyph = 'circle' | 'diamond' | 'rounded' | 'triangle' | 'star' | 'square';

/** How a node type looks: colour, WebGL shape, legend icon, and its name in the legend. */
export interface TypeStyle {
  color: string;
  /** The shape sigma draws (a spark's star is drawn over a small diamond). */
  shape: 'circle' | 'square' | 'triangle' | 'diamond';
  glyph: TypeGlyph;
  /** Size relative to other nodes of the same score (notes are small). */
  scale: number;
  label: string;
  /** What its score means. */
  scoreLabel: string;
  /**
   * Whether the score says how strongly the node pulls at her (itch, confidence, strength): such
   * nodes are sized and brightened by it on the wide {@link PULL_SCALE}. Other types keep the
   * narrow {@link nodeSize} and fade with age only.
   */
  pull: boolean;
}

/** The look of each node type, made for the dark stage. */
export const TYPE_STYLES: Record<MindNodeType, TypeStyle> = {
  curiosity: {
    color: '#f5b83d',
    shape: 'circle',
    glyph: 'circle',
    scale: 1,
    label: 'Curiosity',
    scoreLabel: 'itch',
    pull: true,
  },
  opinion: {
    color: '#9b8cff',
    shape: 'diamond',
    glyph: 'diamond',
    scale: 1,
    label: 'Opinion',
    scoreLabel: 'confidence',
    pull: true,
  },
  project: {
    color: '#4fd1e8',
    shape: 'square',
    glyph: 'rounded',
    scale: 0.9,
    label: 'Project',
    scoreLabel: 'score',
    pull: false,
  },
  habit: {
    color: '#4ade80',
    shape: 'triangle',
    glyph: 'triangle',
    scale: 1,
    label: 'Habit',
    scoreLabel: 'strength',
    pull: true,
  },
  spark: {
    color: '#f472b6',
    shape: 'diamond',
    glyph: 'star',
    scale: 1,
    label: 'Spark',
    scoreLabel: 'strength',
    pull: false,
  },
  note: {
    color: '#94a3b8',
    shape: 'square',
    glyph: 'square',
    scale: 0.65,
    label: 'Note',
    scoreLabel: 'score',
    pull: false,
  },
  content: {
    color: '#fb923c',
    shape: 'square',
    glyph: 'rounded',
    scale: 0.9,
    label: 'Content',
    scoreLabel: 'score',
    pull: false,
  },
  commitment: {
    color: '#facc15',
    shape: 'triangle',
    glyph: 'triangle',
    scale: 1,
    label: 'Commitment',
    scoreLabel: 'score',
    pull: false,
  },
  deliverable: {
    color: '#a3e635',
    shape: 'square',
    glyph: 'rounded',
    scale: 0.9,
    label: 'Deliverable',
    scoreLabel: 'score',
    pull: false,
  },
  situation: {
    color: '#38bdf8',
    shape: 'circle',
    glyph: 'circle',
    scale: 0.85,
    label: 'Situation',
    scoreLabel: 'score',
    pull: false,
  },
  fact: {
    color: '#cbd5e1',
    shape: 'square',
    glyph: 'square',
    scale: 0.6,
    label: 'Fact',
    scoreLabel: 'confidence',
    pull: false,
  },
  impression: {
    color: '#e879f9',
    shape: 'circle',
    glyph: 'circle',
    scale: 0.8,
    label: 'Impression',
    scoreLabel: 'score',
    pull: false,
  },
  ask: {
    color: '#f87171',
    shape: 'diamond',
    glyph: 'diamond',
    scale: 0.9,
    label: 'Ask',
    scoreLabel: 'score',
    pull: false,
  },
  result: {
    color: '#34d399',
    shape: 'square',
    glyph: 'square',
    scale: 0.8,
    label: 'Result',
    scoreLabel: 'score',
    pull: false,
  },
  capability: {
    color: '#60a5fa',
    shape: 'square',
    glyph: 'rounded',
    scale: 0.8,
    label: 'Capability',
    scoreLabel: 'score',
    pull: false,
  },
  gap: {
    color: '#fca5a5',
    shape: 'triangle',
    glyph: 'triangle',
    scale: 0.8,
    label: 'Gap',
    scoreLabel: 'score',
    pull: false,
  },
  episode: {
    color: '#64748b',
    shape: 'circle',
    glyph: 'circle',
    scale: 0.55,
    label: 'Episode',
    scoreLabel: 'score',
    pull: false,
  },
  person: {
    color: '#ffffff',
    shape: 'circle',
    glyph: 'circle',
    scale: 0.9,
    label: 'Person',
    scoreLabel: 'score',
    pull: false,
  },
};

/** The look of a person anchor: a hollow white ring with their initial (drawn over the node). */
export const PERSON_STYLE = {
  color: '#0b0d14',
  ring: '#ffffff',
  shape: 'circle' as const,
  size: 9,
};

/**
 * The stage's fixed colours. The stage is always this deep dark, in the light and the dark app
 * theme alike: nothing on it may come from the theme or its accent colour.
 */
export const MIND_STAGE = {
  background: '#0b0d14',
  text: '#e6e8f0',
  muted: '#8a90a6',
  accent: '#8b7cf6',
  private: '#e879f9',
} as const;

/** The graph's background (colours fade toward it with age). */
export const MIND_BACKGROUND = MIND_STAGE.background;

/**
 * How sigma draws node labels on the stage. Labels are light text on a dark translucent plate, so
 * they stay readable where they cross links or other nodes. The hovered and the selected node sit
 * on a dark glass pill around the node and its label; sigma's own default is a white box with
 * light text, which is unreadable on this background.
 */
export const MIND_LABELS = {
  text: MIND_STAGE.text,
  size: 12,
  background: 'rgba(11, 13, 20, 0.8)',
  backgroundPadding: 3,
  focus: {
    color: 'rgba(20, 22, 32, 0.85)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    cornerRadius: 6,
    padding: 6,
    shadowColor: 'rgba(0, 0, 0, 0.45)',
    shadowBlur: 12,
  },
} as const;

/** A colour as 0–255 channels and a 0–1 alpha. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Reads `#rgb`, `#rrggbb` or `rgb()/rgba()` with comma-separated numbers; null for anything else. */
export function parseColor(color: string): Rgba | null {
  const c = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex !== null) {
    const h = hex[1] ?? '';
    const full = h.length === 3 ? h.replace(/./g, (d) => d + d) : h;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(c);
  if (fn === null) return null;
  const n = (v: string | undefined, max: number, fallback: number): number => {
    const x = v === undefined ? fallback : Number(v);
    return Number.isFinite(x) ? Math.max(0, Math.min(max, x)) : fallback;
  };
  return { r: n(fn[1], 255, 0), g: n(fn[2], 255, 0), b: n(fn[3], 255, 0), a: n(fn[4], 1, 1) };
}

/** A translucent colour painted over an opaque one: the colour the eye ends up seeing. */
export function compositeOver(top: Rgba, under: Rgba): Rgba {
  const mix = (a: number, b: number): number => a * top.a + b * (1 - top.a);
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

/** The WCAG contrast ratio of two opaque colours (1 to 21). */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const lum = (c: Rgba): number => {
    const ch = (v: number): number => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** The style of a type; unknown types look like notes. */
export function typeStyle(type: string): TypeStyle {
  return (TYPE_STYLES as Record<string, TypeStyle | undefined>)[type] ?? TYPE_STYLES.note;
}

/** How a node's freshness fades: fully bright when just touched, half after about 5 days. */
const FADE_MS = 7 * 86_400_000;

/** How fresh a node is: 1 when just touched, falling toward 0 over weeks untouched. */
export function freshness(lastTouchedAt: string, now: number): number {
  const age = Math.max(0, now - ms(lastTouchedAt));
  return Math.exp(-age / FADE_MS);
}

/** Brightness from 0.5 (long untouched) to 1 (touched now). */
export function recency(lastTouchedAt: string, now: number): number {
  return 0.5 + 0.5 * freshness(lastTouchedAt, now);
}

/** Mixes two `#rrggbb` colours: `t` = 1 gives `a`, 0 gives `b`. */
export function mixColor(a: string, b: string, t: number): string {
  const p = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) || 0;
  const k = Math.max(0, Math.min(1, t));
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const v = Math.round(p(a, i) * k + p(b, i) * (1 - k));
    out += v.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * A node's radius on screen, in pixels: larger with a higher score; a node without one sits in
 * between. Sizes are screen pixels (see {@link GRAPH_SIZING}), never graph units.
 */
export function nodeSize(score: number | null): number {
  const s = score === null ? 0.35 : Math.max(0, Math.min(1, score));
  return 5 + 9 * Math.sqrt(s);
}

/**
 * How a score that means "how strongly it pulls" (a curiosity's itch, an opinion's confidence, a
 * habit's strength) shows on the graph, so the itchiest nodes stand out at a glance.
 *
 * - Size: the radius in screen pixels grows linearly from `minSize` (score 0) to `maxSize`
 *   (score 1): itch 0.4 is about 10 px, itch 1 is 18 px.
 * - Strength: how much of the type's colour shows over the dark stage, from `minStrength` at
 *   score 0 to 1 at score 1 (itch 0.1 shows at about 35 %).
 * - Age: a node long untouched keeps `ageFloor` of that strength (a fresh one all of it), so an
 *   itchy old question stays clearly visible (75 %) while a faint fresh one stays faint.
 * - A node without a score sits at `noScore`.
 */
export const PULL_SCALE = {
  minSize: 4,
  maxSize: 18,
  minStrength: 0.28,
  ageFloor: 0.75,
  noScore: 0.35,
} as const;

/** A score clamped to 0–1; a missing score is {@link PULL_SCALE} `noScore`. */
function unitScore(score: number | null): number {
  if (score === null || !Number.isFinite(score)) return PULL_SCALE.noScore;
  return Math.max(0, Math.min(1, score));
}

/** The radius in screen pixels of a node whose score is how strongly it pulls (see {@link PULL_SCALE}). */
export function pullSize(score: number | null): number {
  return PULL_SCALE.minSize + (PULL_SCALE.maxSize - PULL_SCALE.minSize) * unitScore(score);
}

/** How strongly (0–1) a pulling node's colour shows, before its age (see {@link PULL_SCALE}). */
export function pullStrength(score: number | null): number {
  return PULL_SCALE.minStrength + (1 - PULL_SCALE.minStrength) * unitScore(score);
}

/**
 * How much of a node's type colour shows over the stage (1 = full colour, toward 0 = faded into
 * the background). A node whose score means how strongly it pulls: `pullStrength(score) ×
 * (ageFloor + (1 − ageFloor) × freshness)`, so the score decides first and age dims it at most
 * by a quarter. Any other node: {@link recency} (0.5 to 1 by age), as before.
 */
export function nodeStrength(
  n: Pick<MindNode, 'type' | 'score' | 'lastTouchedAt'>,
  now: number,
): number {
  if (!typeStyle(n.type).pull) return recency(n.lastTouchedAt, now);
  const age = PULL_SCALE.ageFloor + (1 - PULL_SCALE.ageFloor) * freshness(n.lastTouchedAt, now);
  return pullStrength(n.score) * age;
}

/** How many of the itchiest open curiosities always show their label. */
export const ITCHIEST_COUNT = 3;

/**
 * The ids of the itchiest open curiosities, itchiest first (ties: the more recently touched, then
 * the id): where to start. Their labels are always drawn, even where the label grid would hide
 * them. Curiosities without an itch are left out.
 */
export function itchiest(
  nodes: readonly Pick<MindNode, 'id' | 'type' | 'status' | 'score' | 'lastTouchedAt'>[],
  count = ITCHIEST_COUNT,
): string[] {
  return nodes
    .filter((n) => n.type === 'curiosity' && n.status === 'open' && n.score !== null)
    .sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        ms(b.lastTouchedAt) - ms(a.lastTouchedAt) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, Math.max(0, count))
    .map((n) => n.id);
}

/**
 * How sigma sizes and frames the graph. Node sizes are screen pixels and the default view frames
 * the nodes themselves (not only their centres). Sigma's own default measures sizes in graph
 * units: with a single node the graph is one unit wide, so a node of size 12 was twelve times the
 * stage and painted the whole stage in its colour, which also hid it. Once a graph has settled,
 * the graph component fixes sigma's frame on it and frames with the camera instead, so sigma's
 * rescaling only matters before that.
 */
export const GRAPH_SIZING = {
  itemSizesReference: 'screen',
  autoRescale: true,
  autoRescaleContent: 'nodes',
  stagePadding: 56,
} as const;

/**
 * Which labels sigma draws at a given zoom. Its label grid splits the screen into cells of
 * `labelGridCellSize` pixels and draws the label of the biggest node in each (more as you zoom
 * in); a node smaller on screen than `labelRenderedSizeThreshold` pixels gets no label until a
 * zoom makes it big enough. Labels are long (up to 32 characters, about 200 px), so the cells are
 * wide and small nodes wait for a zoom: at the default zoom only the biggest node of each area is
 * named. The hovered, the selected, the glowing and the itchiest nodes always show their label.
 */
export const GRAPH_LABELS = {
  labelGridCellSize: 180,
  labelRenderedSizeThreshold: 8,
  labelDensity: 1,
} as const;

/** A link's thickness: thicker the more it was used. */
export function edgeSize(uses: number): number {
  return 0.6 + 1.1 * Math.log2(1 + Math.max(0, uses));
}

/** How a node is drawn. */
export interface NodeVisual {
  color: string;
  size: number;
  shape: TypeStyle['shape'];
}

/**
 * Colour by type; size and brightness by how strongly it pulls (itch, confidence, strength) and
 * how recently it was touched (see {@link nodeStrength}); other types by size of score and age.
 */
export function nodeVisual(
  n: Pick<MindNode, 'type' | 'score' | 'lastTouchedAt'>,
  now: number,
): NodeVisual {
  const style = typeStyle(n.type);
  const size = style.pull ? pullSize(n.score) : nodeSize(n.score);
  return {
    color: mixColor(style.color, MIND_BACKGROUND, nodeStrength(n, now)),
    size: size * style.scale,
    shape: style.shape,
  };
}

/** How recently a node counts as fresh (it glows). */
export const RECENT_MS = 3_600_000;

/** What is drawn around a node besides its shape. */
export interface NodeDecor {
  /** Private to someone: a dashed ring. */
  private: boolean;
  /** Touched in the last hour: a soft glow. */
  recent: boolean;
  /** Archived or dropped: drawn hollow and faint. */
  hollow: boolean;
  /** An answered curiosity: a check mark. */
  answered: boolean;
}

/** The decorations of a node at `now`. */
export function nodeDecor(
  n: Pick<MindNode, 'type' | 'status' | 'visibility' | 'lastTouchedAt'>,
  now: number,
): NodeDecor {
  const age = now - ms(n.lastTouchedAt);
  return {
    private: n.visibility.kind === 'private',
    recent: age >= 0 && age < RECENT_MS,
    hollow: n.status === 'archived' || n.status === 'dropped',
    answered: n.type === 'curiosity' && n.status === 'answered',
  };
}

/** Shortens text for an on-canvas label, ending with "…". Panels always show the full text. */
export function labelText(text: string, max = 32): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t === '') return '(untitled)';
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** A person's initial for their anchor ring. */
export function initialOf(name: string): string {
  // The first grapheme, so an emoji or an accented letter stays whole.
  const first = new Intl.Segmenter().segment(name.trim())[Symbol.iterator]().next();
  return first.done === true ? '?' : first.value.segment.toUpperCase();
}

/**
 * The full text of a node for the details panel. The core may shorten a long question into the
 * title (ending with "…") and keep the whole text in the body; the panel then shows the body's
 * first paragraph as the heading, so nothing is cut off. Otherwise the title is the heading and
 * the body follows it.
 */
export function drawerText(n: Pick<MindNode, 'title' | 'body'>): {
  heading: string;
  body: string | null;
} {
  const title = n.title.trim();
  const body = n.body.trim();
  if (body === '') return { heading: title === '' ? '(untitled)' : title, body: null };
  const stem = title.replace(/(…|\.\.\.)$/u, '').trimEnd();
  const shortened = stem !== title || title === '';
  const split = body.search(/\n\s*\n/);
  const first = split < 0 ? body : body.slice(0, split).trim();
  const rest = split < 0 ? null : body.slice(split).trim() || null;
  // The body starts with the whole text the title shortened: its first paragraph is the heading.
  if (shortened && first.startsWith(stem)) return { heading: first, body: rest };
  // The body repeats the title as its first paragraph: show it once.
  if (first === title) return { heading: title, body: rest };
  return { heading: title === '' ? '(untitled)' : title, body };
}

/** The size of the box a hover card may use, and what it must stay clear of. */
export interface HoverBounds {
  width: number;
  height: number;
  /** Pixels at the bottom the card must not cover (the replay bar). */
  bottomReserve: number;
}

/**
 * Where a hover card goes: beside the cursor (right and below), flipped to the left or above
 * when it would leave the stage, and always clear of the reserved bottom strip.
 */
export function hoverCardPosition(
  cursor: { x: number; y: number },
  card: { width: number; height: number },
  bounds: HoverBounds,
  offset = 14,
  margin = 8,
): { left: number; top: number } {
  const maxRight = bounds.width - margin;
  const maxBottom = bounds.height - bounds.bottomReserve - margin;
  let left = cursor.x + offset;
  if (left + card.width > maxRight) left = cursor.x - offset - card.width;
  left = Math.max(margin, Math.min(left, maxRight - card.width));
  let top = cursor.y + offset;
  if (top + card.height > maxBottom) top = cursor.y - offset - card.height;
  top = Math.max(margin, Math.min(top, maxBottom - card.height));
  return { left: Math.round(left), top: Math.round(top) };
}

/** A stable starting position for a node (so the layout starts the same way every time). */
export function seedPosition(id: string): { x: number; y: number } {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = ((h >>> 0) % 3600) / 3600;
  const r = (((h >>> 12) % 1000) / 1000) * 0.9 + 0.1;
  return { x: Math.cos(a * 2 * Math.PI) * r * 100, y: Math.sin(a * 2 * Math.PI) * r * 100 };
}

/** The anchor node id of a person in the page's graph (never clashes with node ids). */
export function personNodeKey(personId: string): string {
  return `person|${personId}`;
}

/** What the graph shows: the filtered nodes, links between shown nodes, and person anchors. */
export interface MindView {
  nodes: MindNode[];
  edges: MindEdge[];
  /** People some shown node is about. */
  people: MindPerson[];
}

/** The view of a model under the filters. */
export function viewOf(model: MindModel, f: MindFilters, now: number): MindView {
  const nodes = [...model.nodes.values()].filter((n) => nodeMatches(n, f, now));
  const shown = new Set(nodes.map((n) => n.id));
  const edges = [...model.edges.values()].filter((e) => shown.has(e.from) && shown.has(e.to));
  const pids = new Set<string>();
  for (const n of nodes) if (n.personId !== null) pids.add(n.personId);
  const people = [...pids].map((id) => ({ id, name: personName(model.people, id) }));
  return { nodes, edges, people };
}

/* ------------------------------------------------------------------------------------------ */
/* The node detail: itch over time and the revision list.                                     */
/* ------------------------------------------------------------------------------------------ */

/** One point of the score sparkline. */
export interface ScorePoint {
  t: number;
  v: number;
}

/** The score over time from a node's events, ending with its score now. */
export function scoreSeries(
  node: Pick<MindNode, 'score'>,
  events: readonly MindEvent[],
  now: number,
): ScorePoint[] {
  const out: ScorePoint[] = [];
  for (const e of events) {
    const v = num(e.data.score);
    if (v !== undefined) out.push({ t: ms(e.ts), v });
  }
  if (node.score !== null && out.length > 0) out.push({ t: now, v: node.score });
  return out;
}

/** The score over time for the details panel. */
export interface ScoreHistory {
  /** The points to draw: the recorded values and the score now, or a single point. */
  points: ScorePoint[];
  /** Points where research ran on the node (dots on the line). */
  research: ScorePoint[];
  /** False while fewer than two values were recorded ("No history yet"). */
  hasHistory: boolean;
}

/**
 * The score over time: every recorded value, the score now, and dots where research ran. A node
 * with a single recorded value (or none, but a score) gets a single point and no history.
 */
export function scoreHistory(
  node: Pick<MindNode, 'score' | 'lastTouchedAt'>,
  events: readonly MindEvent[],
  now: number,
): ScoreHistory {
  const recorded: ScorePoint[] = [];
  const researchTimes: number[] = [];
  for (const e of events) {
    const v = num(e.data.score);
    if (v !== undefined) recorded.push({ t: ms(e.ts), v });
    if (e.type === 'research') researchTimes.push(ms(e.ts));
  }
  recorded.sort((a, b) => a.t - b.t);
  if (recorded.length < 2) {
    const v = node.score ?? recorded[0]?.v;
    if (v === undefined) return { points: [], research: [], hasHistory: false };
    const t = recorded[0]?.t ?? ms(node.lastTouchedAt);
    return { points: [{ t, v }], research: [], hasHistory: false };
  }
  const points = [...recorded];
  const last = recorded[recorded.length - 1];
  if (node.score !== null && last !== undefined && now > last.t)
    points.push({ t: now, v: node.score });
  const valueAt = (t: number): number => {
    let v = points[0]?.v ?? 0;
    for (const p of points) if (p.t <= t) v = p.v;
    return v;
  };
  return {
    points,
    research: researchTimes.map((t) => ({ t, v: valueAt(t) })),
    hasHistory: true,
  };
}

/** Screen coordinates of a series in a `width` × `height` box (score 0–1, time left to right). */
export function seriesCoords(
  series: readonly ScorePoint[],
  width: number,
  height: number,
  range?: { first: number; last: number },
): { x: number; y: number }[] {
  if (series.length === 0) return [];
  const first = range?.first ?? series[0]?.t ?? 0;
  const last = range?.last ?? series[series.length - 1]?.t ?? first;
  const span = last - first;
  return series.map((p) => ({
    x: span <= 0 ? width / 2 : ((p.t - first) / span) * width,
    y: height - Math.max(0, Math.min(1, p.v)) * height,
  }));
}

/** The line and the filled area under it, as SVG path data, for a series of two or more points. */
export function areaPaths(
  coords: readonly { x: number; y: number }[],
  height: number,
): { line: string; area: string } {
  if (coords.length < 2) return { line: '', area: '' };
  const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
  const line = `M${pts.join(' L')}`;
  const firstX = coords[0]?.x ?? 0;
  const lastX = coords[coords.length - 1]?.x ?? 0;
  return {
    line,
    area: `${line} L${lastX.toFixed(1)},${height} L${firstX.toFixed(1)},${height} Z`,
  };
}

/** The `points` of an SVG polyline for a series, in a `width` × `height` box (score 0–1). */
export function sparklinePoints(
  series: readonly ScorePoint[],
  width: number,
  height: number,
): string {
  if (series.length === 0) return '';
  const first = series[0]?.t ?? 0;
  const last = series[series.length - 1]?.t ?? first;
  const span = last - first;
  return series
    .map((p) => {
      const x = span <= 0 ? width : ((p.t - first) / span) * width;
      const y = height - Math.max(0, Math.min(1, p.v)) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** One changed field of a revision. */
export interface FieldChange {
  field: string;
  from: unknown;
  to: unknown;
}

/** One revision of a node: what changed, why, and in which run. */
export interface Revision {
  id: number;
  ts: string;
  type: string;
  changes: FieldChange[];
  reason: string | null;
  runId: string | null;
}

const REVISION_FIELDS = ['title', 'body', 'status', 'score', 'data'] as const;

/** The revisions in a node's events (newest first): created, changes, research and reverts. */
export function revisionsOf(events: readonly MindEvent[]): Revision[] {
  const out: Revision[] = [];
  for (const e of events) {
    if (e.type === 'thought' || e.type === 'linked') continue;
    const prev = isRecord(e.data.prev) ? e.data.prev : {};
    const changes: FieldChange[] = [];
    for (const f of REVISION_FIELDS)
      if (f in e.data) changes.push({ field: f, from: prev[f], to: e.data[f] });
    out.push({
      id: e.id,
      ts: e.ts,
      type: e.type,
      changes,
      reason: str(e.data.reason) ?? null,
      runId: e.runId,
    });
  }
  return out.reverse();
}

/** A changed value in a few words: scores as numbers, short text as is, long values summarized. */
export function changeValue(v: unknown): string {
  if (v === undefined) return '–';
  if (v === null) return 'none';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'string') return v.length > 140 ? `${v.slice(0, 140)}…` : v;
  try {
    const s = JSON.stringify(v);
    return s.length > 140 ? `${s.slice(0, 140)}…` : s;
  } catch {
    return '(a value that cannot be shown)';
  }
}

/** A score in words: "0.62", or "–" without one. */
export function formatScore(score: number | null): string {
  return score === null ? '–' : score.toFixed(2);
}

/** Merges thoughts (newest first), without duplicates, keeping at most `max`. */
export function mergeThoughts(a: readonly Thought[], b: readonly Thought[], max = 500): Thought[] {
  const seen = new Set<string>();
  const out: Thought[] = [];
  for (const t of [...a, ...b]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out.sort((x, y) => ms(y.ts) - ms(x.ts)).slice(0, max);
}

/**
 * A revision in one line for the changes timeline: "itch 0.42 → 0.50", "status open → answered",
 * or "created · itch 0.31". Body and data changes are only named (their text is shown apart).
 */
export function changeSummary(r: Revision, scoreLabel: string): string {
  const parts = r.changes.map((c) => {
    const name = c.field === 'score' ? scoreLabel : c.field;
    if (c.field === 'body' || c.field === 'data') return `${name} changed`;
    if (r.type === 'created') return `${name} ${changeValue(c.to)}`;
    return `${name} ${changeValue(c.from)} → ${changeValue(c.to)}`;
  });
  if (r.type === 'created') {
    const scored = r.changes.find((c) => c.field === 'score');
    return scored === undefined ? 'created' : `created · ${scoreLabel} ${changeValue(scored.to)}`;
  }
  if (parts.length === 0) return r.type;
  return parts.join(' · ');
}

/** A short local date and time, e.g. "Dec 12, 21:40". */
export function shortDateTime(t: string | number): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return String(t);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** A short local date, e.g. "Dec 12". */
export function shortDate(t: string | number): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return String(t);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** A time in words: "just now", "38 min ago", "5 h ago" within a day, else "Dec 12, 21:40". */
export function relativeTime(iso: string, now: number): string {
  const t = ms(iso);
  const age = now - t;
  if (age < 0 || age >= 86_400_000) return shortDateTime(iso);
  if (age < 60_000) return 'just now';
  if (age < 3_600_000) return `${Math.floor(age / 60_000)} min ago`;
  return `${Math.floor(age / 3_600_000)} h ago`;
}

/** How many thoughts fall on the local day of `now`. */
export function thoughtsOnDay(thoughts: readonly Pick<Thought, 'ts'>[], now: number): number {
  const day = new Date(now).toDateString();
  return thoughts.filter((t) => new Date(ms(t.ts)).toDateString() === day).length;
}

/** The counter of the toolbar: "26 of 43 nodes · 3 thoughts today", or the empty wording. */
export function mindCounter(shown: number, total: number, today: number): string {
  const nodes = total === 0 ? '0 nodes' : `${formatInt(shown)} of ${formatInt(total)} nodes`;
  const thoughts =
    today === 0
      ? total === 0
        ? 'no thoughts yet'
        : 'no thoughts today'
      : `${formatInt(today)} ${today === 1 ? 'thought' : 'thoughts'} today`;
  return `${nodes} · ${thoughts}`;
}

/** The ticks under the replay scrubber: event density over time, and a few date labels. */
export interface ReplayTicks {
  /** Position on the scrubber (0–1, by event index) and density (0–1). */
  ticks: { at: number; weight: number }[];
  /** Where a new day starts (0–1, by event index), with its time. */
  labels: { at: number; t: number }[];
}

/**
 * Event density for the replay scrubber. The scrubber moves by event, so a tick sits where its
 * time slice starts in the event list; its height is how many events the slice holds.
 */
export function replayTicks(times: readonly number[], buckets = 80, maxLabels = 6): ReplayTicks {
  const n = times.length;
  if (n === 0) return { ticks: [], labels: [] };
  const first = times[0] ?? 0;
  const last = times[n - 1] ?? first;
  const span = Math.max(1, last - first);
  const counts = new Array<number>(buckets).fill(0);
  const starts = new Array<number>(buckets).fill(-1);
  times.forEach((t, i) => {
    const b = Math.min(buckets - 1, Math.floor(((t - first) / span) * buckets));
    counts[b] = (counts[b] ?? 0) + 1;
    if (starts[b] === -1) starts[b] = i;
  });
  const most = Math.max(1, ...counts);
  const ticks: ReplayTicks['ticks'] = [];
  counts.forEach((c, b) => {
    const start = starts[b] ?? -1;
    if (c > 0 && start >= 0) ticks.push({ at: start / n, weight: c / most });
  });
  const days: { at: number; t: number }[] = [];
  let prevDay = '';
  times.forEach((t, i) => {
    const d = new Date(t).toDateString();
    if (d !== prevDay) {
      prevDay = d;
      days.push({ at: i / n, t });
    }
  });
  const step = Math.max(1, Math.ceil(days.length / maxLabels));
  const labels = days.filter((_, i) => i % step === 0);
  return { ticks, labels };
}

/* ------------------------------------------------------------------------------------------ */
/* The list tab.                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** The sortable columns of the list. */
export type NodeSortKey = 'type' | 'title' | 'status' | 'score' | 'visibility' | 'lastTouchedAt';

/** Nodes sorted by a column; ties keep the most recently touched first. */
export function sortNodes(
  nodes: readonly MindNode[],
  key: NodeSortKey,
  dir: 'asc' | 'desc',
): MindNode[] {
  const sign = dir === 'asc' ? 1 : -1;
  const value = (n: MindNode): string | number => {
    switch (key) {
      case 'score':
        return n.score ?? -1;
      case 'lastTouchedAt':
        return ms(n.lastTouchedAt);
      case 'visibility':
        return n.visibility.kind === 'public' ? '' : n.visibility.audience.join(',');
      default:
        return n[key].toLowerCase();
    }
  };
  return [...nodes].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const c =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb));
    return c !== 0 ? c * sign : ms(b.lastTouchedAt) - ms(a.lastTouchedAt);
  });
}

/** Most events loaded for the replay. */
export const REPLAY_EVENT_CAP = 20_000;
/** Events per page of the event log. */
export const EVENTS_PAGE = 5000;

/** The whole event log, page by page, up to {@link REPLAY_EVENT_CAP}. */
export async function loadEventLog(
  fetchPage: (after: number) => Promise<z.infer<typeof mindEventsPageSchema>>,
  cap = REPLAY_EVENT_CAP,
): Promise<{ events: MindEvent[]; capped: boolean }> {
  const events: MindEvent[] = [];
  let after = 0;
  for (;;) {
    const page = await fetchPage(after);
    for (const e of page.items) {
      if (events.length >= cap) return { events, capped: true };
      events.push(e);
    }
    if (page.nextAfter === null) return { events, capped: false };
    if (events.length >= cap) return { events, capped: true };
    after = page.nextAfter;
  }
}
