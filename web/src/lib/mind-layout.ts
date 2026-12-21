import type { ForceAtlas2Settings } from 'graphology-layout-forceatlas2';
import iterate from 'graphology-layout-forceatlas2/iterate.js';
import { isSettled, relativeMove } from './mind-placement';

/*
 * The force layout of the Mind graph (ForceAtlas2), run in a web worker so the page stays smooth.
 *
 * graphology-layout-forceatlas2 ships its own worker supervisor, but it starts the worker from a
 * Blob URL, which the page's Content-Security-Policy (`script-src 'self'`) refuses. So the page
 * runs its own same-origin module worker (mind-layout.worker.ts) around this message handler,
 * which runs the library's iteration function on matrices it keeps. Keeping the handler here, free of worker
 * globals, lets the tests run it directly (and the page runs it on the main thread when it
 * cannot start a worker).
 *
 * Two ways to run: `settle` lays a new graph out in one go (many iterations, until it comes to
 * rest or a time budget runs out), so the page can show it already settled; `step` runs a few
 * gentle iterations, one call per frame, for the small changes after that.
 */

/** A node handed to the layout (`fixed`: the person pinned it by dragging; the layout keeps it). */
export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  size: number;
  fixed?: boolean;
}

/** A link handed to the layout (`w`: its weight, from how often it was used). */
export interface LayoutEdge {
  s: string;
  t: string;
  w: number;
}

/** Messages to the layout worker. */
export type LayoutRequest =
  | { type: 'set'; nodes: LayoutNode[]; edges: LayoutEdge[] }
  | { type: 'step'; iterations: number }
  | { type: 'settle'; maxIterations: number; budgetMs: number }
  /** Pin a node where the person put it (`fixed`), or let it go again. */
  | { type: 'pin'; id: string; x: number; y: number; fixed: boolean };

/**
 * Messages from the layout worker: positions in the order of the last `set`, how far the last
 * iterations moved the nodes relative to the graph's size (per iteration), and whether that means
 * the layout has come to rest.
 */
export interface LayoutResponse {
  type: 'positions';
  ids: string[];
  xy: Float32Array;
  move: number;
  settled: boolean;
}

/**
 * The worker's state: the nodes and links in ForceAtlas2's own flat layout, kept between calls.
 * Keeping them matters: each node carries its speed ("convergence") and its last move, which is
 * how ForceAtlas2 slows down as it settles. Rebuilding them for every few iterations (what the
 * library's `assign` does) starts every call at full speed, so a layout run in short steps never
 * calms down and jitters on screen.
 */
export interface LayoutState {
  ids: string[];
  index: Map<string, number>;
  nodes: Float32Array;
  edges: Float32Array;
  /** The clock the settle budget is measured with. */
  now: () => number;
}

/** A fresh layout state; `now` is the clock the settle budget is measured with. */
export function createLayoutState(now: () => number): LayoutState {
  return {
    ids: [],
    index: new Map(),
    nodes: new Float32Array(0),
    edges: new Float32Array(0),
    now,
  };
}

/**
 * A node's mass before its links add theirs: 1, plus up to {@link MIND_FORCES} `sizeMass` for a
 * node drawn {@link MAX_NODE_PX} or larger, so bigger nodes keep more room around them.
 */
export function sizeMass(size: number): number {
  const s = Number.isFinite(size) && size > 0 ? Math.min(size, MAX_NODE_PX) : 0;
  return 1 + (MIND_FORCES.sizeMass * s) / MAX_NODE_PX;
}

/** Numbers per node in the matrix: x, y, dx, dy, old dx, old dy, mass, convergence, size, fixed. */
const PPN = 10;
/** Numbers per link in the matrix: source row, target row, weight. */
const PPE = 3;
const X = 0;
const Y = 1;
const OLD_DX = 4;
const OLD_DY = 5;
const MASS = 6;
const CONVERGENCE = 7;
const SIZE = 8;
const FIXED = 9;

/** Iterations per chunk while settling (the convergence check runs between chunks). */
const SETTLE_CHUNK = 25;

/**
 * How much air the layout leaves between nodes. The camera frames at least a fixed box of graph
 * units (so a lone node is not blown up), so the size of the settled graph in graph units is what
 * decides how far apart nodes end up on screen.
 *
 * - `scalingRatio`: ForceAtlas2's repulsion. With strong gravity, gravity and the links' pull both
 *   grow with distance, so the settled graph's size grows with the square root of this. At 8 a
 *   graph of about fifty nodes settled about 45 units wide, a quarter of the smallest framed box,
 *   and the nodes sat on top of each other; at 300 it settles about 270 units wide and fills the
 *   stage, with roughly four times the room between neighbours.
 * - `gravity`: holds the graph together (strong gravity, so lone nodes do not drift off).
 *   Slightly stronger than the links' pull, so linked nodes cluster less tightly and the nodes
 *   spread more evenly.
 * - `edgeWeightInfluence`: how much a much-used link pulls harder than a fresh one.
 * - `sizeMass`: extra mass for a node at {@link MAX_NODE_PX} (scaled down for smaller ones). Mass
 *   multiplies a node's repulsion, so big (itchy) nodes push their neighbours further off and get
 *   room for their size. ForceAtlas2's own `adjustSizes` was tried instead and left: it slows the
 *   nodes down so much that the layout stops with nodes still overlapping.
 */
export const MIND_FORCES = {
  scalingRatio: 300,
  gravity: 2,
  edgeWeightInfluence: 0.5,
  sizeMass: 2,
} as const;

/** The node size (screen pixels) that gets the full {@link MIND_FORCES} `sizeMass`. */
export const MAX_NODE_PX = 18;

/** The ForceAtlas2 settings; `gentle` moves nodes less per iteration (for changes on screen). */
function settingsFor(order: number, gentle: boolean): Required<ForceAtlas2Settings> {
  return {
    linLogMode: false,
    outboundAttractionDistribution: false,
    adjustSizes: false,
    edgeWeightInfluence: MIND_FORCES.edgeWeightInfluence,
    scalingRatio: MIND_FORCES.scalingRatio,
    strongGravityMode: true,
    gravity: MIND_FORCES.gravity,
    // Bigger graphs move slower per iteration (as ForceAtlas2's own suggested settings do), and
    // changes on screen slower still, so they glide instead of twitching.
    slowDown: (1 + Math.log(Math.max(1, order))) * (gentle ? 2.5 : 1),
    // Barnes-Hut keeps big graphs fast; below a few hundred nodes the exact forces are cheap.
    barnesHutOptimize: order > 200,
    barnesHutTheta: 0.5,
  };
}

/** The positions as a flat [x0, y0, x1, y1, …] array, in node order. */
function positions(state: LayoutState): Float64Array {
  const n = state.ids.length;
  const xy = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    xy[i * 2] = state.nodes[i * PPN + X] ?? 0;
    xy[i * 2 + 1] = state.nodes[i * PPN + Y] ?? 0;
  }
  return xy;
}

/** Runs `iterations` iterations; a node the forces threw to a non-number goes back to `before`. */
function run(state: LayoutState, iterations: number, gentle: boolean, before: Float64Array): void {
  const settings = settingsFor(state.ids.length, gentle);
  for (let k = 0; k < iterations; k++) iterate(settings, state.nodes, state.edges);
  for (let i = 0; i < state.ids.length; i++) {
    const x = state.nodes[i * PPN + X] ?? Number.NaN;
    const y = state.nodes[i * PPN + Y] ?? Number.NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      state.nodes[i * PPN + X] = before[i * 2] ?? 0;
      state.nodes[i * PPN + Y] = before[i * 2 + 1] ?? 0;
      state.nodes[i * PPN + OLD_DX] = 0;
      state.nodes[i * PPN + OLD_DY] = 0;
      state.nodes[i * PPN + CONVERGENCE] = 1;
    }
  }
}

/**
 * Takes a new set of nodes and links. Nodes that were already there keep their speed and last
 * move, so a small change only nudges a settled layout; newcomers start at full speed and find
 * their place.
 */
function setGraph(state: LayoutState, nodes: LayoutNode[], edges: LayoutEdge[]): void {
  const prev = state;
  const ids: string[] = [];
  const index = new Map<string, number>();
  const unique: LayoutNode[] = [];
  for (const n of nodes) {
    if (index.has(n.id)) continue;
    index.set(n.id, ids.length);
    ids.push(n.id);
    unique.push(n);
  }
  const matrix = new Float32Array(ids.length * PPN);
  unique.forEach((n, i) => {
    const id = n.id;
    const j = i * PPN;
    const finite = Number.isFinite(n.x) && Number.isFinite(n.y);
    matrix[j + X] = finite ? n.x : 0;
    matrix[j + Y] = finite ? n.y : 0;
    const size = n.size > 0 ? n.size : 1;
    matrix[j + MASS] = sizeMass(size);
    matrix[j + CONVERGENCE] = 1;
    matrix[j + SIZE] = size;
    matrix[j + FIXED] = n.fixed === true ? 1 : 0;
    const old = prev.index.get(id);
    if (old !== undefined) {
      const o = old * PPN;
      matrix[j + OLD_DX] = prev.nodes[o + OLD_DX] ?? 0;
      matrix[j + OLD_DY] = prev.nodes[o + OLD_DY] ?? 0;
      matrix[j + CONVERGENCE] = prev.nodes[o + CONVERGENCE] ?? 1;
    }
  });
  // Links: one per pair of nodes, with the weights of parallel links added up.
  const weights = new Map<string, { s: number; t: number; w: number }>();
  for (const e of edges) {
    const s = index.get(e.s);
    const t = index.get(e.t);
    if (s === undefined || t === undefined || s === t) continue;
    const key = s < t ? `${s}|${t}` : `${t}|${s}`;
    const cur = weights.get(key);
    if (cur === undefined) weights.set(key, { s: Math.min(s, t), t: Math.max(s, t), w: e.w });
    else cur.w += e.w;
  }
  const links = new Float32Array(weights.size * PPE);
  let k = 0;
  for (const { s, t, w } of weights.values()) {
    links[k] = s * PPN;
    links[k + 1] = t * PPN;
    links[k + 2] = w;
    // A node's mass grows with its weighted degree, as in ForceAtlas2.
    matrix[s * PPN + MASS] = (matrix[s * PPN + MASS] ?? 1) + w;
    matrix[t * PPN + MASS] = (matrix[t * PPN + MASS] ?? 1) + w;
    k += PPE;
  }
  state.ids = ids;
  state.index = index;
  state.nodes = matrix;
  state.edges = links;
}

/** How many links the layout knows (for the tests). */
export function layoutLinkCount(state: LayoutState): number {
  return state.edges.length / PPE;
}

/** The summed weight of the link between two nodes, or 0 (for the tests). */
export function layoutLinkWeight(state: LayoutState, a: string, b: string): number {
  const s = state.index.get(a);
  const t = state.index.get(b);
  if (s === undefined || t === undefined) return 0;
  for (let k = 0; k + 2 < state.edges.length; k += PPE) {
    const u = (state.edges[k] ?? -1) / PPN;
    const v = (state.edges[k + 1] ?? -1) / PPN;
    if ((u === s && v === t) || (u === t && v === s)) return state.edges[k + 2] ?? 0;
  }
  return 0;
}

/** Handles one message; returns the positions to send back, or null. */
export function handleLayoutMessage(state: LayoutState, msg: LayoutRequest): LayoutResponse | null {
  if (msg.type === 'set') {
    setGraph(state, msg.nodes, msg.edges);
    return null;
  }
  if (msg.type === 'pin') {
    const i = state.index.get(msg.id);
    if (i !== undefined && Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
      const j = i * PPN;
      state.nodes[j + X] = msg.x;
      state.nodes[j + Y] = msg.y;
      state.nodes[j + FIXED] = msg.fixed ? 1 : 0;
      state.nodes[j + OLD_DX] = 0;
      state.nodes[j + OLD_DY] = 0;
      // A node let go starts moving again; its neighbours wake up through the forces.
      if (!msg.fixed) state.nodes[j + CONVERGENCE] = 1;
    }
    return null;
  }

  const order = state.ids.length;
  let move = 0;
  let done = 0;
  if (order > 1) {
    if (msg.type === 'step') {
      const iterations = Math.max(1, Math.min(50, Math.floor(msg.iterations)));
      const before = positions(state);
      run(state, iterations, true, before);
      move = relativeMove(before, positions(state)) / iterations;
      done = iterations;
    } else {
      const max = Math.max(1, Math.min(2000, Math.floor(msg.maxIterations)));
      const start = state.now();
      while (done < max) {
        const chunk = Math.min(SETTLE_CHUNK, max - done);
        const before = positions(state);
        run(state, chunk, false, before);
        done += chunk;
        move = relativeMove(before, positions(state)) / chunk;
        if (isSettled(move) || state.now() - start > msg.budgetMs) break;
      }
    }
  }
  const xy = new Float32Array(order * 2);
  for (let i = 0; i < order; i++) {
    const x = state.nodes[i * PPN + X] ?? 0;
    const y = state.nodes[i * PPN + Y] ?? 0;
    xy[i * 2] = Number.isFinite(x) ? x : 0;
    xy[i * 2 + 1] = Number.isFinite(y) ? y : 0;
  }
  return {
    type: 'positions',
    ids: [...state.ids],
    xy,
    move,
    settled: done === 0 || isSettled(move),
  };
}
