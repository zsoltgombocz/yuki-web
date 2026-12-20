/*
 * Where the Mind graph's nodes start, where new ones enter, when the layout has settled, and how
 * the camera frames a set of nodes. Pure functions, so the graph component only wires them to
 * sigma and the layout worker, and the tests can check them without WebGL.
 *
 * Positions are graph units, the same space the force layout works in. Camera boxes are sigma's
 * "framed" space (the normalized space the camera state lives in).
 */

/** A point in graph units. */
export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned box. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A node to place before the first layout. */
export interface SeedNode {
  id: string;
  type: string;
  /** The person anchor this node is about (its graph key), if any. */
  anchor: string | null;
}

/** The order the node types get their sector around the middle (people sit in the middle). */
const TYPE_ORDER = ['curiosity', 'opinion', 'project', 'habit', 'spark', 'note'];

/** How far from the middle the type sectors start and end, in graph units. */
const SECTOR_INNER = 70;
const SECTOR_OUTER = 220;
/** How far from the middle the people sit. */
const PEOPLE_RADIUS = 45;
/** How far a node starts from the node it enters next to. */
const ENTRY_DISTANCE = 14;

/** A stable 32-bit hash of a string (FNV-1a), for deterministic jitter. */
export function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Two stable numbers in [0, 1) for an id. */
function unitPair(id: string): [number, number] {
  const h = hashOf(id);
  return [(h % 10007) / 10007, (Math.floor(h / 10007) % 10009) / 10009];
}

/** Whether both coordinates are real numbers. */
export function isFinitePoint(p: { x: unknown; y: unknown } | undefined): p is Point {
  return (
    p !== undefined &&
    typeof p.x === 'number' &&
    typeof p.y === 'number' &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

/**
 * Starting positions for a graph laid out from nothing. People sit near the middle; each type
 * gets its own sector around them, so the layout starts from clusters instead of noise and needs
 * few iterations; a node about a person starts next to that person; a node linked to one already
 * placed starts beside it. The same input always gives the same positions, and no two nodes share
 * a point (the layout cannot separate nodes that start on top of each other).
 */
export function initialPositions(
  people: readonly string[],
  nodes: readonly SeedNode[],
  links: readonly { from: string; to: string }[],
): Map<string, Point> {
  const out = new Map<string, Point>();
  const sortedPeople = [...people].sort();
  sortedPeople.forEach((key, i) => {
    const [u] = unitPair(key);
    const a = (i / Math.max(1, sortedPeople.length)) * 2 * Math.PI + u * 0.3;
    const r = sortedPeople.length === 1 ? 6 : PEOPLE_RADIUS;
    out.set(key, { x: Math.cos(a) * r, y: Math.sin(a) * r });
  });

  const neighbours = new Map<string, string[]>();
  for (const l of links) {
    neighbours.set(l.from, [...(neighbours.get(l.from) ?? []), l.to]);
    neighbours.set(l.to, [...(neighbours.get(l.to) ?? []), l.from]);
  }
  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const pending: SeedNode[] = [];
  for (const n of sorted) {
    const anchor = n.anchor === null ? undefined : out.get(n.anchor);
    if (anchor !== undefined) out.set(n.id, beside(n.id, [anchor], ENTRY_DISTANCE * 2));
    else pending.push(n);
  }
  // Nodes linked to a placed node start beside it; the rest start in their type's sector.
  let progress = true;
  let rest = pending;
  while (progress && rest.length > 0) {
    progress = false;
    const next: SeedNode[] = [];
    for (const n of rest) {
      const placed = (neighbours.get(n.id) ?? [])
        .map((id) => out.get(id))
        .filter((p): p is Point => p !== undefined);
      if (placed.length > 0) {
        out.set(n.id, beside(n.id, placed, ENTRY_DISTANCE * 1.5));
        progress = true;
      } else next.push(n);
    }
    if (!progress && next.length > 0) {
      // Seed one node of what is left in its sector, then try the links again.
      const [first, ...others] = next;
      if (first !== undefined) {
        out.set(first.id, sectorPoint(first.id, first.type));
        progress = true;
      }
      rest = others;
    } else rest = next;
  }
  return out;
}

/** A point in a type's sector, jittered by the id. */
export function sectorPoint(id: string, type: string): Point {
  const index = TYPE_ORDER.indexOf(type);
  const slot = index < 0 ? TYPE_ORDER.length - 1 : index;
  const width = (2 * Math.PI) / TYPE_ORDER.length;
  const [u, v] = unitPair(id);
  const a = slot * width + (u - 0.5) * width * 0.8;
  const r = SECTOR_INNER + Math.sqrt(v) * (SECTOR_OUTER - SECTOR_INNER);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

/** A point at `distance` from the middle of `points`, in a direction fixed by the id. */
function beside(id: string, points: readonly Point[], distance: number): Point {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  x /= points.length;
  y /= points.length;
  const [u, v] = unitPair(id);
  const a = u * 2 * Math.PI;
  const d = distance * (0.7 + 0.6 * v);
  return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d };
}

/**
 * Where a node that arrives in a graph already on screen starts: beside the nodes it is linked
 * to (or the person it is about), so it grows out of them and only nudges the layout; with no
 * placed neighbour, at the edge of the graph in its type's direction, never on top of the rest.
 * `graphBox` is the graph as it is now, so the step fits the graph's size.
 */
export function entryPosition(
  id: string,
  type: string,
  neighbours: readonly Point[],
  graphBox: Box | null,
): Point {
  const span = graphBox === null ? 0 : boxSpan(graphBox);
  const step = Math.max(ENTRY_DISTANCE, span * 0.04);
  const placed = neighbours.filter(isFinitePoint);
  if (placed.length > 0) return beside(id, placed, step);
  if (graphBox === null) return sectorPoint(id, type);
  const centre = boxCentre(graphBox);
  const dir = sectorPoint(id, type);
  const len = Math.hypot(dir.x, dir.y) || 1;
  const reach = span / 2 + step;
  return { x: centre.x + (dir.x / len) * reach, y: centre.y + (dir.y / len) * reach };
}

/**
 * Entry positions for the nodes that just arrived in a graph already on screen. A node about a
 * person starts beside that person; a node linked to a placed node (an old one, or a new one
 * placed before it) starts beside it; the rest start at the graph's edge (see
 * {@link entryPosition}). `placed` holds the positions of the nodes already in the graph.
 */
export function entryPositions(
  arrivals: readonly SeedNode[],
  links: readonly { from: string; to: string }[],
  placed: ReadonlyMap<string, Point>,
): Map<string, Point> {
  const box = boundingBox(placed.values());
  const known = new Map(placed);
  const out = new Map<string, Point>();
  const neighbours = new Map<string, string[]>();
  for (const l of links) {
    neighbours.set(l.from, [...(neighbours.get(l.from) ?? []), l.to]);
    neighbours.set(l.to, [...(neighbours.get(l.to) ?? []), l.from]);
  }
  const near = (n: SeedNode): Point[] => {
    const ids = [...(n.anchor === null ? [] : [n.anchor]), ...(neighbours.get(n.id) ?? [])];
    return ids.map((id) => known.get(id)).filter((p): p is Point => p !== undefined);
  };
  let rest = [...arrivals];
  while (rest.length > 0) {
    const next: SeedNode[] = [];
    for (const n of rest) {
      const points = near(n);
      if (points.length === 0) {
        next.push(n);
        continue;
      }
      const p = entryPosition(n.id, n.type, points, box);
      out.set(n.id, p);
      known.set(n.id, p);
    }
    if (next.length === rest.length) {
      // Nothing left touches a placed node: start one at the edge, then try the links again.
      const [first, ...others] = next;
      if (first === undefined) break;
      const p = entryPosition(first.id, first.type, [], box);
      out.set(first.id, p);
      known.set(first.id, p);
      rest = others;
    } else rest = next;
  }
  return out;
}

/** The box around the finite points, or null when there is none. */
export function boundingBox(points: Iterable<{ x: unknown; y: unknown }>): Box | null {
  let box: Box | null = null;
  for (const p of points) {
    if (!isFinitePoint(p)) continue;
    if (box === null) box = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    else {
      box.minX = Math.min(box.minX, p.x);
      box.minY = Math.min(box.minY, p.y);
      box.maxX = Math.max(box.maxX, p.x);
      box.maxY = Math.max(box.maxY, p.y);
    }
  }
  return box;
}

/** The larger side of a box. */
export function boxSpan(box: Box): number {
  return Math.max(box.maxX - box.minX, box.maxY - box.minY);
}

/** The middle of a box. */
export function boxCentre(box: Box): Point {
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

/**
 * A box grown to at least `minSide` on each side around its middle (a lone node or a line of
 * nodes would otherwise give the camera a zero-width box to frame).
 */
export function atLeast(box: Box, minSide: number): Box {
  const c = boxCentre(box);
  const halfW = Math.max(box.maxX - box.minX, minSide) / 2;
  const halfH = Math.max(box.maxY - box.minY, minSide) / 2;
  return { minX: c.x - halfW, minY: c.y - halfH, maxX: c.x + halfW, maxY: c.y + halfH };
}

/**
 * How far the layout moved in one step, relative to the graph's size: the largest move of any
 * node divided by the graph's span. Positions are flat [x0, y0, x1, y1, …] arrays in the same
 * node order; a different length (nodes came or went) counts as a full move.
 */
export function relativeMove(before: ArrayLike<number>, after: ArrayLike<number>): number {
  if (before.length !== after.length) return 1;
  let max = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < after.length; i += 2) {
    const x = after[i] ?? 0;
    const y = after[i + 1] ?? 0;
    const d = Math.hypot(x - (before[i] ?? 0), y - (before[i + 1] ?? 0));
    if (!Number.isFinite(d)) return 1;
    if (d > max) max = d;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(maxX - minX, maxY - minY, 1);
  return max / span;
}

/** Below this relative move per iteration the layout counts as settled (nothing visibly moves). */
export const SETTLED_MOVE = 0.0015;

/** Whether a step's relative move (per iteration) means the layout has come to rest. */
export function isSettled(move: number, iterations = 1): boolean {
  return move / Math.max(1, iterations) < SETTLED_MOVE;
}

/** A camera state for sigma (framed space, no rotation). */
export interface CameraTarget {
  x: number;
  y: number;
  ratio: number;
}

/**
 * The camera state that shows `box` whole (both in sigma's framed space). `visibleAtOne` is how
 * much of the framed space the stage shows, inside its padding, at ratio 1. The ratio stays in
 * [minRatio, maxRatio]: a lone node is not blown up to fill the stage.
 */
export function fitCamera(
  box: Box,
  visibleAtOne: { width: number; height: number },
  limits: { minRatio: number; maxRatio: number },
): CameraTarget {
  const c = boxCentre(box);
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const vw = visibleAtOne.width > 0 ? visibleAtOne.width : 1;
  const vh = visibleAtOne.height > 0 ? visibleAtOne.height : 1;
  const ratio = Math.max(w / vw, h / vh);
  return {
    x: c.x,
    y: c.y,
    ratio: Math.min(limits.maxRatio, Math.max(limits.minRatio, Number.isFinite(ratio) ? ratio : 1)),
  };
}

/**
 * Whether the camera should frame the graph again after the nodes changed: some node is now off
 * the visible area (`box` and `visible` both in viewport pixels), or the graph shrank to a small
 * part of it (a filter hid most nodes). Never while the person is looking around on their own.
 */
export function shouldRefit(box: Box | null, visible: Box, userMoved: boolean): boolean {
  if (userMoved || box === null) return false;
  const outside =
    box.minX < visible.minX ||
    box.minY < visible.minY ||
    box.maxX > visible.maxX ||
    box.maxY > visible.maxY;
  if (outside) return true;
  const visibleSide = Math.min(visible.maxX - visible.minX, visible.maxY - visible.minY);
  return boxSpan(box) < visibleSide * 0.3;
}

/** Iterations to settle a new graph of `order` nodes: many for small graphs, fewer for big ones. */
export function settleIterations(order: number): number {
  return Math.max(200, Math.min(800, Math.round(60_000 / Math.max(1, order))));
}
