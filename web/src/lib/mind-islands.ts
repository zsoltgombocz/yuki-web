import { z } from 'zod';
import type { MapKind } from './mind-map';

/*
 * Mind as islands (yuki-core contract 2.45.0, `GET /mind/map`): her topics as islands of dots,
 * one dot per node, brightest for today, then what is still open, then older; "About you" (facts
 * about the owner, locked) and "Loose findings" (findings no topic fits) apart; arrows where a
 * topic grew out of another. Inside a topic, a left-to-right tree of at most 15 nodes. Found out
 * and Stuck as lists. Everything here is pure: the page draws it, the tests check it.
 */

const iso = z.string();

/** A node on the map, with the short label the core keeps for it (at most 32 characters). */
export const islandNodeSchema = z.object({
  id: z.string(),
  type: z.string(),
  kind: z.enum(['question', 'finding', 'doing', 'promise', 'opinion']),
  label: z.string(),
  status: z.string(),
  open: z.boolean(),
  today: z.boolean(),
  at: iso,
  islandId: z.string().nullable(),
  computedTopic: z.boolean().optional(),
  loop: z
    .object({ id: z.string(), count: z.number().int(), memberIds: z.array(z.string()) })
    .nullable()
    .optional(),
  private: z.boolean().optional(),
});
export type IslandNode = z.infer<typeof islandNodeSchema>;

/** `GET /api/v1/mind/map`. */
export const mindMapSchema = z.object({
  islands: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      nodeIds: z.array(z.string()),
      from: z.array(z.string()).default([]),
      flags: z.object({
        now: z.boolean().default(false),
        rewordings: z.number().int().default(0),
        stuck: z.boolean().default(false),
        private: z.boolean().default(false),
      }),
    }),
  ),
  aboutYou: z.object({ nodeIds: z.array(z.string()) }),
  loose: z.object({ nodeIds: z.array(z.string()) }),
  nodes: z.array(islandNodeSchema),
  edges: z.array(z.object({ from: z.string(), to: z.string(), kind: z.string() })),
  foundOut: z.array(
    z.object({
      nodeId: z.string(),
      label: z.string(),
      said: z.string().nullable(),
      fromNodeId: z.string().nullable(),
      at: iso,
    }),
  ),
  stuck: z.array(
    z.object({
      nodeId: z.string(),
      kind: z.enum(['promise', 'loop']),
      label: z.string(),
      reason: z.string().nullable(),
      moves: z.array(z.string()).default([]),
    }),
  ),
  nowNodeId: z.string().nullable(),
});
export type MindMapData = z.infer<typeof mindMapSchema>;

export const mindMapKey = ['mind', 'map'] as const;

/** The key of the two islands that are not topics. */
export const ABOUT_YOU = 'you';
export const LOOSE = 'loose';

/** How many topic islands the map shows; the quietest ones are only in Find. */
export const MAX_ISLANDS = 14;
/** How many nodes a topic shows inside; the rest are in Find. */
export const MAX_TOPIC_NODES = 15;

/** The map kind (for the icons) of a node kind. */
export const MAP_KIND: Record<IslandNode['kind'], MapKind> = {
  question: 'questions',
  finding: 'findings',
  doing: 'doing',
  promise: 'promises',
  opinion: 'opinions',
};

/** The one-letter class of a dot or a tree node (colour, and square for findings). */
const TY: Record<IslandNode['kind'], string> = {
  question: 'q',
  finding: 'f',
  doing: 'd',
  promise: 'p',
  opinion: 'o',
};

/** The word of a node kind, for the drawer's and the list's screen-reader text. */
export const KIND_WORD: Record<IslandNode['kind'], string> = {
  question: 'Question',
  finding: 'Finding',
  doing: 'Habit or project',
  promise: 'Promise',
  opinion: 'Opinion',
};

/** An island as the page lays it out. */
export interface Island {
  id: string;
  label: string;
  role: 'topic' | 'you' | 'loose';
  nodeIds: string[];
  from: string[];
  now: boolean;
  rewordings: number;
  stuck: boolean;
  private: boolean;
  /** How much happened today (share of its nodes), for the "calm" look. */
  todayShare: number;
  /** How busy: what sorts the islands (now first, then today, then open, then size). */
  weight: number;
}

const round = (v: number): number => Math.round(v * 10) / 10;

/** The islands to show: at most {@link MAX_ISLANDS} topics (the busiest), then Loose, then About you. */
export function islandsOf(data: MindMapData): Island[] {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const share = (ids: readonly string[]): { today: number; open: number } => {
    let today = 0;
    let open = 0;
    for (const id of ids) {
      const n = byId.get(id);
      if (n?.today === true) today++;
      if (n?.open === true) open++;
    }
    return { today, open };
  };
  const topics = data.islands.map((i): Island => {
    const s = share(i.nodeIds);
    return {
      id: i.id,
      label: i.label,
      role: 'topic',
      nodeIds: i.nodeIds,
      from: i.from,
      now: i.flags.now,
      rewordings: i.flags.rewordings,
      stuck: i.flags.stuck,
      private: i.flags.private,
      todayShare: i.nodeIds.length > 0 ? s.today / i.nodeIds.length : 0,
      weight: (i.flags.now ? 1e6 : 0) + s.today * 1000 + s.open * 10 + i.nodeIds.length,
    };
  });
  topics.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  const out = topics.slice(0, MAX_ISLANDS);
  const shown = new Set(out.map((i) => i.id));
  for (const i of out) i.from = i.from.filter((f) => shown.has(f));
  const extra = (
    role: 'you' | 'loose',
    id: string,
    label: string,
    ids: readonly string[],
  ): Island | null => {
    if (ids.length === 0) return null;
    const s = share(ids);
    return {
      id,
      label,
      role,
      nodeIds: [...ids],
      from: [],
      now: false,
      rewordings: 0,
      stuck: false,
      private: role === 'you',
      todayShare: s.today / ids.length,
      weight: s.today * 1000 + s.open * 10 + ids.length,
    };
  };
  const loose = extra('loose', LOOSE, 'Loose findings', data.loose.nodeIds);
  const you = extra('you', ABOUT_YOU, 'About you', data.aboutYou.nodeIds);
  if (loose !== null) out.push(loose);
  if (you !== null) out.push(you);
  return out;
}

/** The age class of a dot: today, still open, or older. */
export function ageOf(n: Pick<IslandNode, 'today' | 'open'>): 'new' | 'open' | 'old' {
  return n.today ? 'new' : n.open ? 'open' : 'old';
}

/** Today first, then open, then newest: the order of dots (from the middle out) and tree nodes. */
export function byInterest(a: IslandNode, b: IslandNode): number {
  return (
    Number(b.today) - Number(a.today) ||
    Number(b.open) - Number(a.open) ||
    b.at.localeCompare(a.at) ||
    a.id.localeCompare(b.id)
  );
}

/** A dot of an island, relative to its centre. */
export interface Dot {
  x: number;
  y: number;
  ty: string;
  age: 'new' | 'open' | 'old';
}

/** One dot per node in a sunflower, the most interesting in the middle, `k` apart. */
export function dotsOf(
  ids: readonly string[],
  byId: ReadonlyMap<string, IslandNode>,
  k: number,
  role: Island['role'],
): Dot[] {
  const nodes = ids.flatMap((id) => {
    const n = byId.get(id);
    return n !== undefined ? [n] : [];
  });
  nodes.sort(byInterest);
  return nodes.map((n, i) => {
    const a = i * 2.39996;
    const d = k * Math.sqrt(i + 0.6);
    return {
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      ty: role === 'you' ? 'u' : TY[n.kind],
      age: ageOf(n),
    };
  });
}

/** An island's radius for `n` dots `k` apart. */
export const radiusOf = (n: number, k: number, pad: number): number =>
  k * Math.sqrt(Math.max(1, n)) + pad;

/** The dots of many islands as one path per class (`M x yh0` points with round or square caps). */
export function dotPaths(
  dots: readonly (Dot & { cx: number; cy: number; faded?: boolean })[],
): { cls: string; d: string }[] {
  const m = new Map<string, string[]>();
  for (const p of dots) {
    const cls = `dt ty-${p.ty} ${p.age}${p.faded === true ? ' fd' : ''}`;
    const list = m.get(cls) ?? [];
    list.push(`M${String(round(p.cx + p.x))} ${String(round(p.cy + p.y))}h0`);
    m.set(cls, list);
  }
  return [...m.entries()].map(([cls, d]) => ({ cls, d: d.join('') }));
}

/** Where islands sit, in the map's own units, kept between visits. */
export type SavedSpots = Record<string, { x: number; y: number }>;

/** Room under an island for its name (two lines) and its flags, in map units. */
const LABEL_ROOM = 64;

/** A laid-out island. */
export interface PlacedIsland extends Island {
  x: number;
  y: number;
  r: number;
}

/**
 * Places the islands: saved ones where they were (never jumping), new ones on a spiral around
 * the middle in the first free spot. An island that grew into a neighbour is pushed outward just
 * enough. Returns the spots to save.
 */
export function placeIslands(
  islands: readonly Island[],
  k: number,
  saved: SavedSpots,
  aspect = 1.6,
): { placed: PlacedIsland[]; spots: SavedSpots } {
  const gap = 18;
  const placed: PlacedIsland[] = [];
  // An island takes its circle plus the name and flags under it: a circle grown downward.
  const room = (y: number, r: number): { cy: number; cr: number } => ({
    cy: y + LABEL_ROOM / 2,
    cr: r + LABEL_ROOM / 2 + 14,
  });
  const clear = (x: number, y: number, r: number): boolean => {
    const a = room(y, r);
    return placed.every((p) => {
      const b = room(p.y, p.r);
      return Math.hypot(p.x - x, b.cy - a.cy) >= a.cr + b.cr + gap;
    });
  };
  const withR = islands.map((i) => ({ ...i, r: radiusOf(i.nodeIds.length, k, 11) }));
  // Saved first, in the order given; then the rest, the biggest first.
  const known = withR.filter((i) => saved[i.id] !== undefined);
  const fresh = withR.filter((i) => saved[i.id] === undefined).sort((a, b) => b.r - a.r);
  for (const i of known) {
    const s = saved[i.id];
    if (s === undefined) continue;
    let { x, y } = s;
    // Grown into a neighbour: step outward from the middle until clear.
    for (let t = 0; t < 200 && !clear(x, y, i.r); t++) {
      const L = Math.hypot(x, y) || 1;
      x += (x / L) * 8;
      y += (y / L) * 8;
      if (L < 1) x += 8;
    }
    placed.push({ ...i, x, y });
  }
  for (const i of fresh) {
    let spot = { x: 0, y: 0 };
    if (placed.length > 0) {
      // Archimedean spiral, stretched to the screen's shape.
      for (let t = 0; t < 4000; t++) {
        const a = t * 0.25;
        const d = 6 * a;
        const x = Math.cos(a) * d * aspect;
        const y = Math.sin(a) * d;
        if (clear(x, y, i.r)) {
          spot = { x, y };
          break;
        }
      }
    }
    placed.push({ ...i, ...spot });
  }
  const spots: SavedSpots = { ...saved };
  for (const p of placed) spots[p.id] = { x: round(p.x), y: round(p.y) };
  return { placed, spots };
}

/**
 * Islands on a phone: two columns, the busiest first, scrolling down. Positions are in screen
 * pixels for a `width` wide page; returns the height the column needs.
 */
export function phoneIslands(
  islands: readonly Island[],
  k: number,
  width: number,
  top: number,
): { placed: PlacedIsland[]; height: number } {
  const order = [...islands].sort(
    (a, b) =>
      Number(a.role !== 'topic') - Number(b.role !== 'topic') ||
      b.weight - a.weight ||
      a.id.localeCompare(b.id),
  );
  const col = [width * 0.27, width * 0.73];
  const maxR = width * 0.22;
  const placed: PlacedIsland[] = [];
  let y = top;
  for (let i = 0; i < order.length; i += 2) {
    const row = order.slice(i, i + 2).map((isl) => ({
      ...isl,
      r: Math.min(maxR, radiusOf(isl.nodeIds.length, k, 7)),
    }));
    const h = Math.max(...row.map((r) => r.r));
    row.forEach((r, j) => {
      placed.push({ ...r, x: col[j] ?? width / 2, y: y + h });
    });
    // Room for the circle, the name and its flags.
    y += h * 2 + 76;
  }
  return { placed, height: y + 24 };
}

/** The transform that fits the placed islands into a `w`×`h` area (never enlarging). */
export function fitIslands(
  placed: readonly PlacedIsland[],
  w: number,
  h: number,
  pad = 24,
  labelRoom = 52,
): { s: number; tx: number; ty: number } {
  if (placed.length === 0) return { s: 1, tx: w / 2, ty: h / 2 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of placed) {
    x0 = Math.min(x0, p.x - p.r - 80);
    x1 = Math.max(x1, p.x + p.r + 80);
    y0 = Math.min(y0, p.y - p.r);
    y1 = Math.max(y1, p.y + p.r + labelRoom);
  }
  const s = Math.min(1, (w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0));
  return { s, tx: w / 2 - ((x0 + x1) / 2) * s, ty: h / 2 - ((y0 + y1) / 2) * s };
}

/** An arrow between two islands: a curve from the rim of one to the rim of the other, with a head. */
export function arcPath(p: PlacedIsland, q: PlacedIsland): string {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L;
  const uy = dy / L;
  const x1 = p.x + ux * (p.r + 3);
  const y1 = p.y + uy * (p.r + 3);
  const x2 = q.x - ux * (q.r + 6);
  const y2 = q.y - uy * (q.r + 6);
  const mx = (x1 + x2) / 2 - uy * L * 0.09;
  const my = (y1 + y2) / 2 + ux * L * 0.09;
  const an = Math.atan2(y2 - my, x2 - mx);
  const head = (o: number): string =>
    `${String(round(x2 - 8 * Math.cos(an + o)))} ${String(round(y2 - 8 * Math.sin(an + o)))}`;
  return `M${String(round(x1))} ${String(round(y1))}Q${String(round(mx))} ${String(round(my))} ${String(round(x2))} ${String(round(y2))}M${head(0.5)}L${String(round(x2))} ${String(round(y2))}L${head(-0.5)}`;
}

/** What shows inside a topic: at most {@link MAX_TOPIC_NODES} (today, open, newest), and how many more. */
export function topicNodes(
  island: Pick<Island, 'nodeIds'>,
  byId: ReadonlyMap<string, IslandNode>,
  keep: string | null = null,
): { nodes: IslandNode[]; more: number } {
  const all = island.nodeIds.flatMap((id) => {
    const n = byId.get(id);
    return n !== undefined ? [n] : [];
  });
  all.sort(byInterest);
  const nodes = all.slice(0, MAX_TOPIC_NODES);
  // A node asked for by a link is always among them.
  if (keep !== null && !nodes.some((n) => n.id === keep)) {
    const k = all.find((n) => n.id === keep);
    if (k !== undefined) nodes[nodes.length - 1] = k;
  }
  return { nodes, more: Math.max(0, all.length - nodes.length) };
}

/** A node of the topic tree, with its place. */
export interface TreeNode {
  node: IslandNode;
  depth: number;
  row: number;
  parent: string | null;
}

/**
 * The topic's nodes as a tree: from the oldest question (or the oldest node), along the links
 * between shown nodes; a node no link reaches hangs under the root. Leaves take rows, a parent
 * sits between its children (on a phone: one row per node, in reading order).
 */
export function topicTree(
  nodes: readonly IslandNode[],
  edges: readonly { from: string; to: string }[],
  phone: boolean,
): { tree: TreeNode[]; rows: number; depth: number } {
  if (nodes.length === 0) return { tree: [], rows: 0, depth: 0 };
  const ids = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to) || e.from === e.to) continue;
    adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
    adj.set(e.to, [...(adj.get(e.to) ?? []), e.from]);
  }
  const byAge = [...nodes].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const root = byAge.find((n) => n.kind === 'question') ?? byAge[0];
  if (root === undefined) return { tree: [], rows: 0, depth: 0 };
  const parent = new Map<string, string | null>([[root.id, null]]);
  const kids = new Map<string, string[]>();
  const queue = [root.id];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) break;
    for (const m of adj.get(id) ?? []) {
      if (parent.has(m)) continue;
      parent.set(m, id);
      kids.set(id, [...(kids.get(id) ?? []), m]);
      queue.push(m);
    }
  }
  for (const n of byAge) {
    if (parent.has(n.id)) continue;
    parent.set(n.id, root.id);
    kids.set(root.id, [...(kids.get(root.id) ?? []), n.id]);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const at = (id: string): string => byId.get(id)?.at ?? '';
  for (const [k, list] of kids)
    kids.set(
      k,
      [...list].sort((a, b) => at(a).localeCompare(at(b))),
    );
  const out = new Map<string, TreeNode>();
  let rows = 0;
  let depth = 0;
  const walk = (id: string, d: number): number => {
    const node = byId.get(id);
    if (node === undefined) return rows;
    depth = Math.max(depth, d);
    const ks = kids.get(id) ?? [];
    if (phone) {
      out.set(id, { node, depth: d, row: rows++, parent: parent.get(id) ?? null });
      for (const k of ks) walk(k, d + 1);
      return out.get(id)?.row ?? 0;
    }
    if (ks.length === 0) {
      const row = rows++;
      out.set(id, { node, depth: d, row, parent: parent.get(id) ?? null });
      return row;
    }
    const r = ks.map((k) => walk(k, d + 1));
    const row = ((r[0] ?? 0) + (r[r.length - 1] ?? 0)) / 2;
    out.set(id, { node, depth: d, row, parent: parent.get(id) ?? null });
    return row;
  };
  walk(root.id, 0);
  return { tree: [...out.values()], rows, depth };
}

/** The flag under a tree node's label. */
export function treeFlag(
  n: IslandNode,
  stuck: ReadonlySet<string>,
  nowId: string | null,
): 'stuck' | 'now' | 'open' | '' {
  if (stuck.has(n.id)) return 'stuck';
  if (n.id === nowId) return 'now';
  if (n.open && n.kind === 'question') return 'open';
  return '';
}

/** Found out, by day: today and yesterday, newest first. */
export function foundOutByDay(
  items: MindMapData['foundOut'],
  now: number,
): { day: string; items: MindMapData['foundOut'] }[] {
  const d = new Date(now);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const sorted = [...items].sort((a, b) => b.at.localeCompare(a.at));
  const today = sorted.filter((f) => Date.parse(f.at) >= start);
  const before = sorted.filter((f) => Date.parse(f.at) < start);
  return [
    { day: 'Today', items: today },
    { day: 'Yesterday', items: before },
  ].filter((g) => g.items.length > 0);
}

/** The two buttons of a stuck item, and the word each one ends with. */
export interface StuckMove {
  label: string;
  to: string;
  done: string;
  /** For a loop: one request per open asking. */
  loop: boolean;
}

const PROMISE_MOVE: Record<string, { label: string; done: string }> = {
  dropped: { label: 'Drop', done: 'Dropped' },
  fulfilled: { label: 'It’s done', done: 'Closed' },
  done: { label: 'It’s done', done: 'Closed' },
  closed: { label: 'It’s done', done: 'Closed' },
  delivered: { label: 'It’s done', done: 'Closed' },
  parked: { label: 'Park it', done: 'Parked' },
  expired: { label: 'Let it go', done: 'Let go' },
};

/** The moves of a stuck item: a loop is dropped or parked as a whole; a promise by its moves. */
export function stuckMoves(item: MindMapData['stuck'][number]): StuckMove[] {
  if (item.kind === 'loop')
    return [
      { label: 'Drop the loop', to: 'dropped', done: 'Dropped', loop: true },
      { label: 'Park it', to: 'parked', done: 'Parked', loop: true },
    ];
  const moves = item.moves.length > 0 ? item.moves : ['dropped', 'fulfilled'];
  const out: StuckMove[] = [];
  for (const to of moves) {
    const m = PROMISE_MOVE[to];
    if (m === undefined || out.some((o) => o.label === m.label)) continue;
    out.push({ ...m, to, loop: false });
    if (out.length === 2) break;
  }
  return out;
}

/**
 * The islands a list lights (the rest dim): Stuck lights the islands of the items still open,
 * Found out those of today's findings.
 */
export function litIslands(
  data: MindMapData,
  list: 'found' | 'stuck',
  done: ReadonlySet<string>,
  now: number,
): Set<string> {
  const island = islandOfNode(data);
  const ids =
    list === 'stuck'
      ? data.stuck.filter((s) => !done.has(s.nodeId)).map((s) => s.nodeId)
      : (foundOutByDay(data.foundOut, now)[0]?.items ?? data.foundOut).map((f) => f.nodeId);
  const out = new Set<string>();
  for (const id of ids) {
    const i = island.get(id);
    if (i !== undefined) out.add(i);
  }
  return out;
}

/** Which island each node is on (topic, About you, or Loose findings). */
export function islandOfNode(data: MindMapData): Map<string, string> {
  const m = new Map<string, string>();
  for (const i of data.islands) for (const id of i.nodeIds) m.set(id, i.id);
  for (const id of data.loose.nodeIds) m.set(id, LOOSE);
  for (const id of data.aboutYou.nodeIds) m.set(id, ABOUT_YOU);
  // A loop's rewordings belong where their loop is.
  for (const n of data.nodes)
    for (const id of n.loop?.memberIds ?? []) {
      const at = m.get(n.id);
      if (at !== undefined && !m.has(id)) m.set(id, at);
    }
  return m;
}

/**
 * The flags of an island after the owner's moves on this page: stuck clears once every stuck
 * item of the island is done, the rewording count once its loop is.
 */
export function liveFlags(
  island: Island,
  data: MindMapData,
  done: ReadonlySet<string>,
): { stuck: boolean; rewordings: number } {
  const on = new Set(island.nodeIds);
  const mine = data.stuck.filter((s) => on.has(s.nodeId));
  const stuck = island.stuck && !(mine.length > 0 && mine.every((s) => done.has(s.nodeId)));
  const loopDone = mine.some((s) => s.kind === 'loop' && done.has(s.nodeId));
  return { stuck, rewordings: loopDone ? 0 : island.rewordings };
}

/** The open stuck items, for the Stuck button's number. */
export const openStuck = (data: MindMapData, done: ReadonlySet<string>): number =>
  data.stuck.filter((s) => !done.has(s.nodeId)).length;
