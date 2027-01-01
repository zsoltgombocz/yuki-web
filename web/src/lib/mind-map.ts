import type { MindGraph, MindLoop, MindNode, MindTopic } from './mind';

/*
 * Mind as a map: her nodes grouped into topic bubbles, coloured by what they are (questions,
 * findings, what she is doing, promises, opinions, people), sized by how much they matter, the
 * recent ones ringed and the finished ones faded. A question she asked again and again is one
 * node with a count. Everything here is pure and runs in one pass, so a mind of a thousand nodes
 * lays out in a few milliseconds without a worker.
 */

/** What a node is, as the owner reads the map. */
export const MAP_KINDS = [
  'questions',
  'findings',
  'doing',
  'promises',
  'opinions',
  'people',
] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** The word of each kind in the toggles and the drawer. */
export const KIND_LABEL: Record<MapKind, { many: string; one: string }> = {
  questions: { many: 'Questions', one: 'Question' },
  findings: { many: 'Findings', one: 'Finding' },
  doing: { many: 'Doing', one: 'Doing' },
  promises: { many: 'Promises', one: 'Promise' },
  opinions: { many: 'Opinions', one: 'Opinion' },
  people: { many: 'People', one: 'Person' },
};

const TYPE_KIND: Readonly<Record<string, MapKind>> = {
  curiosity: 'questions',
  ask: 'questions',
  spark: 'questions',
  result: 'findings',
  fact: 'findings',
  note: 'findings',
  project: 'doing',
  habit: 'doing',
  content: 'doing',
  commitment: 'promises',
  deliverable: 'promises',
  opinion: 'opinions',
  impression: 'opinions',
  person: 'people',
};

/** The kind of a node type, or null for what the map leaves out (episodes, situations, tools). */
export function kindOf(type: string): MapKind | null {
  return TYPE_KIND[type] ?? null;
}

/** Statuses after which a node is finished: faded, and shown only when the time filter asks. */
const CLOSED = new Set([
  'answered',
  'dropped',
  'archived',
  'ended',
  'faded',
  'fulfilled',
  'delivered',
  'closed',
  'expired',
  'done',
  'abandoned',
  'published',
  'rejected',
  'cancelled',
  'merged',
  // The core's other finished statuses: handed over and seen, replaced, settled.
  'acknowledged',
  'superseded',
  'resolved',
  'wontfix',
  'no_audience',
  'seen',
  'recorded',
  'finished',
  'retired',
  'deleted',
]);

/** Whether a status ends a node. */
export function isClosed(status: string): boolean {
  return CLOSED.has(status);
}

/** What the time select shows: what is open now, or also what finished in the last days. */
export const MAP_TIMES = [
  { value: 'now', label: 'Open now' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
] as const;
export type MapTime = (typeof MAP_TIMES)[number]['value'];

const DAY = 86_400_000;

/** One node on the map. */
export interface MapNode {
  id: string;
  kind: MapKind;
  /** The title, cut for a label (never the body). */
  title: string;
  x: number;
  y: number;
  /** Radius in map pixels. */
  r: number;
  /** Finished: faded. */
  faded: boolean;
  /** Touched in the last day: ringed. */
  hot: boolean;
  /** What she works on right now: filled. */
  now: boolean;
  /** Its label shows without hovering (the few biggest of its bubble). */
  label: boolean;
  /** How many times she asked it, for a loop's representative. */
  loop: number | null;
  cluster: string;
}

/** A bubble: a topic, or the nodes of one kind that have no topic (smaller, further out). */
export interface MapCluster {
  id: string;
  label: string;
  x: number;
  y: number;
  r: number;
  /** A kind bubble: its kind, and how many of its nodes are not shown (the "+N more" chip). */
  kind: MapKind | null;
  more: number;
}

/** A link between two nodes on the map. */
export interface MapEdge {
  key: string;
  from: string;
  to: string;
  /** Crosses bubbles, or leads to a person: drawn only while one of its ends is in focus. */
  far: boolean;
}

/** The map, in map pixels, with its bounds. */
export interface MindMap {
  nodes: MapNode[];
  clusters: MapCluster[];
  /** Every link between shown nodes; the view draws the calm ones and the focused node's. */
  edges: MapEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** What Fit frames: the topics (the kind bubbles further out are left to scroll to). */
  fitBounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** A node id (loop members too) → the id shown for it. */
  shownAs: ReadonlyMap<string, string>;
}

/** The filters of the map. */
export interface MapFilters {
  kinds: ReadonlySet<MapKind>;
  time: MapTime;
}

/** The person anchors as nodes of the map (`person:<id>` is never a node id of her mind). */
export const personNodeId = (personId: string): string => `person:${personId}`;

/** The longest label: longer titles end in an ellipsis. */
export const LABEL_MAX = 32;
/** The most nodes a kind bubble shows; the rest are behind "+N more". */
export const KIND_BUBBLE_MAX = 12;
/** How many of the biggest nodes of a bubble keep their labels. */
export const LABELS_PER_BUBBLE = 3;
/** How recent a finding or an opinion must be to show under "Open now". */
const RECENT_DAYS = 7;

/** A title cut for a label: one line's worth, an ellipsis when longer. */
export function labelOf(title: string): string {
  const one = title.replace(/\s+/g, ' ').trim();
  return one.length > LABEL_MAX ? `${one.slice(0, LABEL_MAX - 1).trimEnd()}…` : one;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Whether a node is shown under the time filter. "Open now": what is open (questions, doing,
 * promises), and findings or opinions only from the last week. Otherwise open ones always and
 * finished ones by their age.
 */
function inTime(n: MindNode, kind: MapKind, time: MapTime, now: number): boolean {
  const age = now - Date.parse(n.lastTouchedAt);
  if (time === 'now') {
    if (kind === 'findings' || kind === 'opinions') return age <= RECENT_DAYS * DAY;
    return !isClosed(n.status);
  }
  if (!isClosed(n.status) || time === 'all') return true;
  return age <= (time === '7d' ? 7 : 30) * DAY;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Lay out the map calmly: fold loops into their representative; topics are the bubbles, each
 * with its questions, doing and promises, and the findings that answer its questions as small
 * satellites; nodes without a topic go into small kind bubbles (at most a dozen each, the rest
 * behind "+N more"), packed further out. Findings are their own bubble only when switched on.
 */
export function layoutMindMap(
  graph: Pick<MindGraph, 'nodes' | 'edges' | 'people' | 'loops' | 'topics'>,
  filters: MapFilters,
  opts: {
    now: number;
    workingOn?: string | null;
    ownerId?: string | null;
    /** A node opened by a link: always on the map, whatever the toggles and the time say. */
    include?: string | null;
  },
): MindMap {
  const loops: readonly MindLoop[] = graph.loops ?? [];
  const shownAs = new Map<string, string>();
  const loopOf = new Map<string, MindLoop>();
  for (const l of loops) {
    loopOf.set(l.representativeId, l);
    for (const m of l.memberIds) shownAs.set(m, l.representativeId);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const repOf = (id: string): string => shownAs.get(id) ?? id;
  const topicOf = new Map<string, MindTopic>();
  for (const t of graph.topics ?? [])
    for (const id of t.nodeIds) if (!topicOf.has(repOf(id))) topicOf.set(repOf(id), t);

  // What passes the kind and time filters (loop members folded into their representative).
  const passes = (n: MindNode, kind: MapKind): boolean =>
    filters.kinds.has(kind) && inTime(n, kind, filters.time, opts.now);
  const shown = new Map<string, MindNode>();
  const satellites = new Set<string>();
  for (const n of graph.nodes) {
    const kind = kindOf(n.type);
    if (kind === null || repOf(n.id) !== n.id) continue;
    if (passes(n, kind)) shown.set(n.id, n);
  }
  const forced = opts.include !== undefined && opts.include !== null ? repOf(opts.include) : null;
  const forcedNode = forced !== null ? byId.get(forced) : undefined;
  if (forced !== null && forcedNode !== undefined && kindOf(forcedNode.type) !== null)
    shown.set(forced, forcedNode);
  // Findings that answer a shown question of a topic stay beside it even when Findings is off.
  if (!filters.kinds.has('findings'))
    for (const e of graph.edges) {
      for (const [q, f] of [
        [repOf(e.from), repOf(e.to)],
        [repOf(e.to), repOf(e.from)],
      ] as const) {
        const fn = byId.get(f);
        if (
          fn === undefined ||
          kindOf(fn.type) !== 'findings' ||
          !shown.has(q) ||
          kindOf(byId.get(q)?.type ?? '') !== 'questions' ||
          !topicOf.has(q) ||
          !inTime(fn, 'findings', filters.time === 'all' ? 'all' : 'now', opts.now)
        )
          continue;
        shown.set(f, fn);
        satellites.add(f);
        if (!topicOf.has(f)) {
          const t = topicOf.get(q);
          if (t !== undefined) topicOf.set(f, t);
        }
      }
    }

  // Degree over shown nodes (people links left out), for importance.
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    const a = repOf(e.from);
    const b = repOf(e.to);
    if (a === b || !shown.has(a) || !shown.has(b)) continue;
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }
  const importance = (id: string): number => {
    const n = byId.get(id);
    const deg = Math.min(1, (degree.get(id) ?? 0) / 6);
    return clamp(0.5 * (n?.score ?? 0.3) + 0.5 * deg + (loopOf.has(id) ? 0.2 : 0), 0, 1);
  };

  // Bubbles: topics, then one small bubble per kind for the rest, capped.
  type Group = {
    key: string;
    label: string;
    ids: string[];
    root: string | null;
    kind: MapKind | null;
    more: number;
  };
  const groups: Group[] = [];
  const clusterOf = new Map<string, string>();
  const topicGroups = new Map<string, Group>();
  for (const [id] of shown) {
    const t = topicOf.get(id);
    if (t === undefined) continue;
    const key = `topic:${t.id}`;
    let g = topicGroups.get(key);
    if (g === undefined) {
      g = { key, label: labelOf(t.label), ids: [], root: repOf(t.id), kind: null, more: 0 };
      topicGroups.set(key, g);
      groups.push(g);
    }
    g.ids.push(id);
    clusterOf.set(id, key);
  }
  const byKind = new Map<MapKind, MindNode[]>();
  for (const [id, n] of shown) {
    if (clusterOf.has(id)) continue;
    const kind = kindOf(n.type) ?? 'findings';
    const list = byKind.get(kind) ?? [];
    list.push(n);
    byKind.set(kind, list);
  }
  const kindGroups: Group[] = [];
  for (const kind of MAP_KINDS) {
    const list = byKind.get(kind);
    if (list === undefined) continue;
    list.sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        Date.parse(b.lastTouchedAt) - Date.parse(a.lastTouchedAt),
    );
    // The opened node always makes the cut.
    const f = list.findIndex((n) => n.id === forced);
    if (f >= KIND_BUBBLE_MAX) list.unshift(...list.splice(f, 1));
    const keep = list.slice(0, KIND_BUBBLE_MAX);
    for (const n of list.slice(KIND_BUBBLE_MAX)) shown.delete(n.id);
    const key = `kind:${kind}`;
    const g: Group = {
      key,
      label: KIND_LABEL[kind].many,
      ids: keep.map((n) => n.id),
      root: null,
      kind,
      more: list.length - keep.length,
    };
    for (const id of g.ids) clusterOf.set(id, key);
    kindGroups.push(g);
  }

  // People (when switched on): into the bubble that holds most of the nodes about them.
  const personNames = new Map<string, string>();
  if (filters.kinds.has('people')) {
    const votes = new Map<string, Map<string, number>>();
    for (const [id, n] of shown) {
      const c = clusterOf.get(id);
      if (n.personId === null || c === undefined) continue;
      const v = votes.get(n.personId) ?? new Map<string, number>();
      v.set(c, (v.get(c) ?? 0) + 1);
      votes.set(n.personId, v);
    }
    const all = [...groups, ...kindGroups];
    for (const p of graph.people) {
      const best = [...(votes.get(p.id) ?? new Map<string, number>()).entries()].sort(
        (a, b) => b[1] - a[1],
      )[0]?.[0];
      if (best === undefined) continue;
      const id = personNodeId(p.id);
      personNames.set(id, p.id === opts.ownerId ? 'You' : p.name);
      all.find((g) => g.key === best)?.ids.push(id);
      clusterOf.set(id, best);
    }
  }

  const radius = (id: string, inKindBubble: boolean): number => {
    if (personNames.has(id)) return 16;
    const base = satellites.has(id) ? 6 + 5 * importance(id) : 9 + 15 * importance(id);
    return inKindBubble ? base * 0.75 : base;
  };

  // Each bubble: its spiral around the most important node; a topic gets room to read.
  type Placed = { id: string; dx: number; dy: number; r: number; rank: number };
  const place = (g: Group, minR: number) => {
    const ids = [...g.ids].sort((a, b) => {
      if (a === g.root) return -1;
      if (b === g.root) return 1;
      if (satellites.has(a) !== satellites.has(b)) return satellites.has(a) ? 1 : -1;
      return importance(b) - importance(a);
    });
    const members: Placed[] = [];
    let R = 0;
    const step = g.kind === null ? 74 : 52;
    ids.forEach((id, i) => {
      const r = radius(id, g.kind !== null) + (i === 0 && g.root !== null ? 4 : 0);
      const dist = i === 0 ? 0 : step * Math.sqrt(i);
      const a = i * GOLDEN;
      members.push({ id, dx: Math.cos(a) * dist, dy: Math.sin(a) * dist, r, rank: i });
      R = Math.max(R, dist + r);
    });
    return { g, R: Math.max(R + 40, minR), members };
  };
  const placedTopics = groups.map((g) => place(g, 110)).sort((a, b) => b.R - a.R);
  const placedKinds = kindGroups.map((g) => place(g, 70)).sort((a, b) => b.R - a.R);

  // Pack: topics around the middle first, then the kind bubbles outside them.
  const centers: { x: number; y: number; R: number }[] = [];
  const spot = (R: number, start: number): { x: number; y: number } => {
    if (centers.length === 0) return { x: 0, y: 0 };
    for (let t = start; t < 6000; t++) {
      const a = t * 0.35;
      const d = 12 * t ** 0.9;
      const cx = Math.cos(a) * d;
      const cy = Math.sin(a) * d * 0.72;
      if (centers.every((c) => Math.hypot(c.x - cx, c.y - cy) >= c.R + R + 28))
        return { x: cx, y: cy };
    }
    return { x: 0, y: 0 };
  };
  const clusters: MapCluster[] = [];
  const nodes: MapNode[] = [];
  // Set inside `lay` (a closure): kept in a box so the type is not narrowed to null.
  const fit: { v: MindMap['fitBounds'] | null } = { v: null };
  const lay = (p: ReturnType<typeof place>, start: number): void => {
    const { x, y } = spot(p.R, start);
    centers.push({ x, y, R: p.R });
    clusters.push({ id: p.g.key, label: p.g.label, x, y, r: p.R, kind: p.g.kind, more: p.g.more });
    if (p.g.kind === null) {
      const b = { minX: x - p.R, minY: y - p.R - 20, maxX: x + p.R, maxY: y + p.R };
      const f = fit.v;
      fit.v =
        f === null
          ? b
          : {
              minX: Math.min(f.minX, b.minX),
              minY: Math.min(f.minY, b.minY),
              maxX: Math.max(f.maxX, b.maxX),
              maxY: Math.max(f.maxY, b.maxY),
            };
    }
    for (const m of p.members) {
      const n = byId.get(m.id);
      const person = personNames.get(m.id);
      nodes.push({
        id: m.id,
        kind: person !== undefined ? 'people' : (kindOf(n?.type ?? '') ?? 'findings'),
        title: labelOf(person ?? n?.title ?? m.id),
        x: x + m.dx,
        y: y + m.dy,
        r: m.r,
        faded: n !== undefined && isClosed(n.status),
        hot: n !== undefined && opts.now - Date.parse(n.lastTouchedAt) <= DAY,
        now: opts.workingOn !== undefined && opts.workingOn !== null && opts.workingOn === m.id,
        label: m.rank < LABELS_PER_BUBBLE,
        loop: loopOf.get(m.id)?.count ?? null,
        cluster: p.g.key,
      });
    }
  };
  for (const p of placedTopics) lay(p, 1);
  // Kind bubbles start further out than the topics reach.
  const reach = centers.reduce((m, c) => Math.max(m, Math.hypot(c.x, c.y) + c.R), 0);
  const startOut = reach > 0 ? Math.ceil((reach / 12) ** (1 / 0.9)) : 1;
  for (const p of placedKinds) lay(p, startOut);

  // Every link between shown nodes (loop members through their representative), and to people;
  // `far` ones (across bubbles, or to a person) are drawn only while an end is in focus.
  const edges: MapEdge[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string, person: boolean): void => {
    if (a === b || !clusterOf.has(a) || !clusterOf.has(b)) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(k) || edges.length >= 6000) return;
    seen.add(k);
    edges.push({ key: k, from: a, to: b, far: person || clusterOf.get(a) !== clusterOf.get(b) });
  };
  for (const e of graph.edges) add(repOf(e.from), repOf(e.to), false);
  for (const [id, n] of shown) if (n.personId !== null) add(id, personNodeId(n.personId), true);

  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  for (const c of clusters) {
    minX = Math.min(minX, c.x - c.r);
    minY = Math.min(minY, c.y - c.r - 20);
    maxX = Math.max(maxX, c.x + c.r);
    maxY = Math.max(maxY, c.y + c.r);
  }
  const bounds = { minX, minY, maxX, maxY };
  return { nodes, clusters, edges, bounds, fitBounds: fit.v ?? bounds, shownAs };
}

/** The ids next to a node on the map (for lighting up what it connects to). */
export function neighbours(map: Pick<MindMap, 'edges'>, id: string): Set<string> {
  const out = new Set<string>([id]);
  for (const e of map.edges) {
    if (e.from === id) out.add(e.to);
    if (e.to === id) out.add(e.from);
  }
  return out;
}

/** One hit of Find. */
export interface FindHit {
  id: string;
  kind: MapKind;
  title: string;
  /** When it last moved, in a word ("now", "today", "28 Dec"). */
  when: string;
}

/** When a node last moved, in a word. */
export function whenWord(iso: string, now: number, workingOn = false): string {
  if (workingOn) return 'now';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  if (now - t < DAY && new Date(t).getDate() === new Date(now).getDate()) return 'today';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/**
 * Find in her mind: titles first (a title that starts with the words, then one that has them),
 * then bodies, newest first within each; loop members lead to their loop; people by name.
 */
export function findInMind(
  graph: Pick<MindGraph, 'nodes' | 'people' | 'loops'>,
  query: string,
  opts: {
    now: number;
    workingOn?: string | null;
    ownerId?: string | null;
    limit?: number;
    /** Only this kind; with no words, every node of it, the most important first ("+N more"). */
    kind?: MapKind | null;
  },
): FindHit[] {
  const q = query.trim().toLowerCase();
  const only = opts.kind ?? null;
  if (q === '' && only === null) return [];
  const rep = new Map<string, string>();
  for (const l of graph.loops ?? []) for (const m of l.memberIds) rep.set(m, l.representativeId);
  const scored: { hit: FindHit; rank: number; t: number }[] = [];
  const taken = new Set<string>();
  for (const n of graph.nodes) {
    const kind = kindOf(n.type);
    if (kind === null || (only !== null && kind !== only)) continue;
    const title = n.title.toLowerCase();
    const rank =
      q === ''
        ? 1 - (n.score ?? 0)
        : title.startsWith(q)
          ? 0
          : title.includes(q)
            ? 1
            : n.body.toLowerCase().includes(q)
              ? 2
              : -1;
    if (rank < 0) continue;
    const id = rep.get(n.id) ?? n.id;
    if (taken.has(id)) continue;
    taken.add(id);
    const shown = id === n.id ? n : (graph.nodes.find((x) => x.id === id) ?? n);
    scored.push({
      hit: {
        id,
        kind,
        title: labelOf(shown.title),
        when: whenWord(shown.lastTouchedAt, opts.now, opts.workingOn === id),
      },
      rank,
      t: Date.parse(shown.lastTouchedAt),
    });
  }
  for (const p of graph.people) {
    if (only !== null && only !== 'people') break;
    const name = p.id === opts.ownerId ? 'You' : p.name;
    if (q !== '' && !name.toLowerCase().includes(q)) continue;
    scored.push({
      hit: { id: personNodeId(p.id), kind: 'people', title: name, when: '' },
      rank: 1,
      t: 0,
    });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || b.t - a.t)
    .slice(0, opts.limit ?? 8)
    .map((s) => s.hit);
}

/** What the map shows first: what is open and moving. Findings, opinions and people are a tap away. */
export const DEFAULT_KINDS: readonly MapKind[] = ['questions', 'doing', 'promises'];

/** The kinds a `?kinds=` value names (unknown words dropped), or the default kinds when it names none. */
export function kindsOf(param: string | null): Set<MapKind> {
  const words = (param ?? '')
    .split(',')
    .filter((w): w is MapKind => (MAP_KINDS as readonly string[]).includes(w));
  return new Set(words.length > 0 ? words : DEFAULT_KINDS);
}

/** A `?time=` value, or the default. */
export function timeOf(param: string | null): MapTime {
  return MAP_TIMES.find((t) => t.value === param)?.value ?? 'now';
}

/**
 * What she works on right now: the research the status names, else the node in the key of the
 * running stimulus (`research:<id>`, `job:web:<id>`: the last part when it is a node id).
 */
export function workingOnOf(
  running: { key: string; nodeId?: string | null | undefined } | null | undefined,
  research: { nodeId: string } | null | undefined,
): string | null {
  if (typeof running?.nodeId === 'string') return running.nodeId;
  if (research !== null && research !== undefined) return research.nodeId;
  const last = running?.key.split(':').pop() ?? '';
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(last) ? last : null;
}
