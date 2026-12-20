import { z } from 'zod';
import { ApiError } from './api';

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
] as const;
export type MindNodeType = (typeof MIND_NODE_TYPES)[number];

/** One node of her mind. Unknown fields are ignored (the contract only adds them). */
export const mindNodeSchema = z.object({
  id: z.string(),
  /** curiosity | opinion | project | habit | spark | note (kept as a string for newer cores). */
  type: z.string(),
  title: z.string(),
  body: z.string(),
  /** For a curiosity: open | answered | dropped | archived. */
  status: z.string(),
  /** Itch (curiosity), confidence (opinion) or strength (habit), 0–1. */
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

/** `GET /api/v1/mind/graph`: the graph now, or as it was at `to`. */
export const mindGraphSchema = z.object({
  at: z.string(),
  nodes: z.array(mindNodeSchema),
  edges: z.array(mindEdgeSchema),
  people: z.array(mindPersonSchema),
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
  /** created | updated | score | status | linked | thought | research | reverted */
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
}

/** No filter at all. */
export const NO_FILTERS: MindFilters = {
  types: [],
  compartment: { kind: 'all' },
  touchedWithin: 'any',
  search: '',
};

/** Whether a label belongs to a compartment. */
export function inCompartment(v: Visibility, c: Compartment): boolean {
  if (c.kind === 'all') return true;
  if (c.kind === 'public') return v.kind === 'public';
  return v.kind === 'private' && v.audience.includes(c.id);
}

/** Whether a node passes the filters at `now`. */
export function nodeMatches(n: MindNode, f: MindFilters, now: number): boolean {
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

/** How a node type looks: colour, WebGL shape, and its name in the legend. */
export interface TypeStyle {
  color: string;
  shape: 'circle' | 'square' | 'triangle' | 'diamond';
  label: string;
  /** What its score means. */
  scoreLabel: string;
}

/** The look of each node type, made for a dark background. */
export const TYPE_STYLES: Record<MindNodeType, TypeStyle> = {
  curiosity: { color: '#fbbf24', shape: 'circle', label: 'Curiosity', scoreLabel: 'itch' },
  opinion: { color: '#a78bfa', shape: 'diamond', label: 'Opinion', scoreLabel: 'confidence' },
  project: { color: '#22d3ee', shape: 'square', label: 'Project', scoreLabel: 'score' },
  habit: { color: '#34d399', shape: 'triangle', label: 'Habit', scoreLabel: 'strength' },
  spark: { color: '#f472b6', shape: 'circle', label: 'Spark', scoreLabel: 'score' },
  note: { color: '#94a3b8', shape: 'square', label: 'Note', scoreLabel: 'score' },
};

/** The look of a person anchor. */
export const PERSON_STYLE = { color: '#f8fafc', shape: 'circle' as const, size: 13 };

/** The graph's background (colours fade toward it with age). */
export const MIND_BACKGROUND = '#09090b';

/** The style of a type; unknown types look like notes. */
export function typeStyle(type: string): TypeStyle {
  return (TYPE_STYLES as Record<string, TypeStyle | undefined>)[type] ?? TYPE_STYLES.note;
}

/** How a node's freshness fades: fully bright when just touched, half after about 5 days. */
const FADE_MS = 7 * 86_400_000;

/** Brightness from 0.25 (long untouched) to 1 (touched now). */
export function recency(lastTouchedAt: string, now: number): number {
  const age = Math.max(0, now - ms(lastTouchedAt));
  return 0.25 + 0.75 * Math.exp(-age / FADE_MS);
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

/** A node's size in the graph: larger with a higher score; a node without one sits in between. */
export function nodeSize(score: number | null): number {
  const s = score === null ? 0.35 : Math.max(0, Math.min(1, score));
  return 3.5 + 12 * Math.sqrt(s);
}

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

/** Colour by type, size by score, brightness by how recently it was touched. */
export function nodeVisual(
  n: Pick<MindNode, 'type' | 'score' | 'lastTouchedAt'>,
  now: number,
): NodeVisual {
  const style = typeStyle(n.type);
  return {
    color: mixColor(style.color, MIND_BACKGROUND, recency(n.lastTouchedAt, now)),
    size: nodeSize(n.score),
    shape: style.shape,
  };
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
