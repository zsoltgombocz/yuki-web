import type { MindGraph, MindLoop, MindNode } from './mind';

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
  /** Its label is always shown (big enough, or in focus). */
  label: boolean;
  /** How many times she asked it, for a loop's representative. */
  loop: number | null;
  cluster: string;
}

/** A topic bubble. */
export interface MapCluster {
  id: string;
  label: string;
  x: number;
  y: number;
  r: number;
}

/** A link between two nodes on the map; `far` when it crosses bubbles. */
export interface MapEdge {
  key: string;
  from: string;
  to: string;
  far: boolean;
}

/** The map, in map pixels, with its bounds. */
export interface MindMap {
  nodes: MapNode[];
  clusters: MapCluster[];
  edges: MapEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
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

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Whether a node is shown under the time filter: open ones always, finished ones by their age. */
function inTime(n: MindNode, time: MapTime, now: number): boolean {
  if (!isClosed(n.status)) return true;
  if (time === 'all') return true;
  if (time === 'now') return false;
  const days = time === '7d' ? 7 : 30;
  return now - Date.parse(n.lastTouchedAt) <= days * DAY;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Lay out the map: filter, fold loops into their representative, group into topics (the rest by
 * kind), place each group on a golden-angle spiral around its most important node, and pack the
 * bubbles around the middle, biggest first.
 */
export function layoutMindMap(
  graph: Pick<MindGraph, 'nodes' | 'edges' | 'people' | 'loops' | 'topics'>,
  filters: MapFilters,
  opts: { now: number; workingOn?: string | null; ownerId?: string | null },
): MindMap {
  const loops: readonly MindLoop[] = graph.loops ?? [];
  const shownAs = new Map<string, string>();
  const loopOf = new Map<string, MindLoop>();
  for (const l of loops) {
    loopOf.set(l.representativeId, l);
    for (const m of l.memberIds) shownAs.set(m, l.representativeId);
  }
  // What is on the map: known kinds, in the time filter, loop members folded away.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const shown: MindNode[] = [];
  for (const n of graph.nodes) {
    const kind = kindOf(n.type);
    if (kind === null || !filters.kinds.has(kind)) continue;
    if (shownAs.has(n.id) && shownAs.get(n.id) !== n.id) continue;
    if (!inTime(n, filters.time, opts.now)) continue;
    shown.push(n);
    shownAs.set(n.id, n.id);
  }
  const shownIds = new Set(shown.map((n) => n.id));

  // Degree over shown nodes, for importance.
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    const a = shownAs.get(e.from);
    const b = shownAs.get(e.to);
    if (a === undefined || b === undefined || a === b || !shownIds.has(a) || !shownIds.has(b))
      continue;
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }

  // Groups: topics first (each node in its first topic), the rest by kind.
  const clusterOf = new Map<string, string>();
  const groups = new Map<string, { label: string; ids: string[]; root: string | null }>();
  for (const t of graph.topics ?? []) {
    const ids = t.nodeIds
      .map((id) => shownAs.get(id) ?? id)
      .filter((id) => shownIds.has(id) && !clusterOf.has(id));
    if (ids.length === 0) continue;
    const key = `topic:${t.id}`;
    groups.set(key, { label: t.label, ids: [...new Set(ids)], root: shownAs.get(t.id) ?? t.id });
    for (const id of ids) clusterOf.set(id, key);
  }
  for (const n of shown) {
    if (clusterOf.has(n.id)) continue;
    const kind = kindOf(n.type) ?? 'findings';
    const key = `kind:${kind}`;
    const g = groups.get(key) ?? { label: KIND_LABEL[kind].many, ids: [], root: null };
    g.ids.push(n.id);
    groups.set(key, g);
    clusterOf.set(n.id, key);
  }

  // People: each into the bubble that holds most of the nodes about them.
  const personNodes: { id: string; name: string; cluster: string }[] = [];
  if (filters.kinds.has('people')) {
    const votes = new Map<string, Map<string, number>>();
    for (const n of shown) {
      if (n.personId === null) continue;
      const c = clusterOf.get(n.id);
      if (c === undefined) continue;
      const v = votes.get(n.personId) ?? new Map<string, number>();
      v.set(c, (v.get(c) ?? 0) + 1);
      votes.set(n.personId, v);
    }
    for (const p of graph.people) {
      const v = votes.get(p.id);
      if (v === undefined) continue;
      const best = [...v.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (best === undefined) continue;
      const id = personNodeId(p.id);
      personNodes.push({ id, name: p.id === opts.ownerId ? 'You' : p.name, cluster: best });
      groups.get(best)?.ids.push(id);
      clusterOf.set(id, best);
    }
  }

  // Importance → radius.
  const radius = new Map<string, number>();
  const importance = (id: string): number => {
    const n = byId.get(id);
    const score = n?.score ?? 0.3;
    const deg = Math.min(1, (degree.get(id) ?? 0) / 6);
    const loop = loopOf.has(id) ? 0.2 : 0;
    return clamp(0.5 * score + 0.5 * deg + loop, 0, 1);
  };
  for (const n of shown) radius.set(n.id, 9 + 15 * importance(n.id));
  for (const p of personNodes) radius.set(p.id, 17);

  // Place each group on its spiral, the most important node in the middle.
  type Placed = { id: string; dx: number; dy: number; r: number; rank: number };
  const placedGroups: { key: string; label: string; R: number; members: Placed[] }[] = [];
  for (const [key, g] of groups) {
    const ids = [...g.ids];
    ids.sort((a, b) => {
      if (a === g.root) return -1;
      if (b === g.root) return 1;
      return (radius.get(b) ?? 0) - (radius.get(a) ?? 0);
    });
    const members: Placed[] = [];
    let R = 0;
    ids.forEach((id, i) => {
      const r = (radius.get(id) ?? 10) + (i === 0 && g.root !== null ? 4 : 0);
      const dist = i === 0 ? 0 : 74 * Math.sqrt(i);
      const a = i * GOLDEN;
      members.push({ id, dx: Math.cos(a) * dist, dy: Math.sin(a) * dist, r, rank: i });
      R = Math.max(R, dist + r);
    });
    placedGroups.push({ key, label: g.label, R: R + 42, members });
  }

  // Pack the bubbles: biggest in the middle, each next one on an outward spiral where it fits.
  placedGroups.sort((a, b) => b.R - a.R);
  const centers: { x: number; y: number; R: number }[] = [];
  const clusters: MapCluster[] = [];
  const nodes: MapNode[] = [];
  for (const g of placedGroups) {
    let x = 0;
    let y = 0;
    if (centers.length > 0) {
      for (let t = 1; t < 4000; t++) {
        const a = t * 0.35;
        const d = 12 * t ** 0.9;
        const cx = Math.cos(a) * d;
        const cy = Math.sin(a) * d * 0.72;
        if (centers.every((c) => Math.hypot(c.x - cx, c.y - cy) >= c.R + g.R + 28)) {
          x = cx;
          y = cy;
          break;
        }
      }
    }
    centers.push({ x, y, R: g.R });
    clusters.push({ id: g.key, label: g.label, x, y, r: g.R });
    for (const m of g.members) {
      const n = byId.get(m.id);
      const person = personNodes.find((p) => p.id === m.id);
      const touched = n !== undefined ? opts.now - Date.parse(n.lastTouchedAt) <= DAY : false;
      nodes.push({
        id: m.id,
        kind: person !== undefined ? 'people' : (kindOf(n?.type ?? '') ?? 'findings'),
        title: person?.name ?? n?.title ?? m.id,
        x: x + m.dx,
        y: y + m.dy,
        r: m.r,
        faded: n !== undefined && isClosed(n.status),
        hot: touched,
        now: opts.workingOn !== undefined && opts.workingOn !== null && opts.workingOn === m.id,
        // The middle and the three biggest keep their names; the rest show them on hover.
        label: m.rank < 4 || person !== undefined,
        loop: loopOf.get(m.id)?.count ?? null,
        cluster: g.key,
      });
    }
  }

  // Links between shown nodes (loop members drawn to their representative), and to people.
  const edges: MapEdge[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string): void => {
    if (a === b) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(k) || edges.length >= 4000) return;
    seen.add(k);
    edges.push({ key: k, from: a, to: b, far: clusterOf.get(a) !== clusterOf.get(b) });
  };
  for (const e of graph.edges) {
    const a = shownAs.get(e.from);
    const b = shownAs.get(e.to);
    if (a !== undefined && b !== undefined && clusterOf.has(a) && clusterOf.has(b)) add(a, b);
  }
  for (const n of shown)
    if (n.personId !== null && clusterOf.has(personNodeId(n.personId)))
      add(n.id, personNodeId(n.personId));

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
  return { nodes, clusters, edges, bounds: { minX, minY, maxX, maxY }, shownAs };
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
  opts: { now: number; workingOn?: string | null; ownerId?: string | null; limit?: number },
): FindHit[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [];
  const rep = new Map<string, string>();
  for (const l of graph.loops ?? []) for (const m of l.memberIds) rep.set(m, l.representativeId);
  const scored: { hit: FindHit; rank: number; t: number }[] = [];
  const taken = new Set<string>();
  for (const n of graph.nodes) {
    const kind = kindOf(n.type);
    if (kind === null) continue;
    const title = n.title.toLowerCase();
    const rank = title.startsWith(q)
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
        title: shown.title,
        when: whenWord(shown.lastTouchedAt, opts.now, opts.workingOn === id),
      },
      rank,
      t: Date.parse(shown.lastTouchedAt),
    });
  }
  for (const p of graph.people) {
    const name = p.id === opts.ownerId ? 'You' : p.name;
    if (!name.toLowerCase().includes(q)) continue;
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

/** The kinds a `?kinds=` value names (unknown words dropped), or every kind when it names none. */
export function kindsOf(param: string | null): Set<MapKind> {
  const words = (param ?? '')
    .split(',')
    .filter((w): w is MapKind => (MAP_KINDS as readonly string[]).includes(w));
  return new Set(words.length > 0 ? words : MAP_KINDS);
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
  running: { key: string } | null | undefined,
  research: { nodeId: string } | null | undefined,
): string | null {
  if (research !== null && research !== undefined) return research.nodeId;
  const last = running?.key.split(':').pop() ?? '';
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(last) ? last : null;
}
