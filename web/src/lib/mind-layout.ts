import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';

/*
 * The force layout of the Mind graph (ForceAtlas2), run in a web worker so the page stays smooth.
 *
 * graphology-layout-forceatlas2 ships its own worker supervisor, but it starts the worker from a
 * Blob URL, which the page's Content-Security-Policy (`script-src 'self'`) refuses. So the page
 * runs its own same-origin module worker (mind-layout.worker.ts) around this message handler,
 * which uses the library's synchronous iterations. Keeping the handler here, free of worker
 * globals, lets the tests run it directly.
 */

/** A node handed to the layout. */
export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  size: number;
}

/** A link handed to the layout (`w`: its weight, from how often it was used). */
export interface LayoutEdge {
  s: string;
  t: string;
  w: number;
}

/** Messages to the layout worker. */
export type LayoutRequest =
  { type: 'set'; nodes: LayoutNode[]; edges: LayoutEdge[] } | { type: 'step'; iterations: number };

/** Messages from the layout worker: positions in the order of the last `set`. */
export type LayoutResponse = { type: 'positions'; ids: string[]; xy: Float32Array };

/** The worker's state: the graph it lays out. */
export interface LayoutState {
  graph: Graph;
}

/** A fresh layout state. */
export function createLayoutState(): LayoutState {
  return { graph: new Graph({ type: 'undirected', multi: false, allowSelfLoops: false }) };
}

/** Handles one message; returns the positions to send back, or null. */
export function handleLayoutMessage(state: LayoutState, msg: LayoutRequest): LayoutResponse | null {
  if (msg.type === 'set') {
    const g = new Graph({ type: 'undirected', multi: false, allowSelfLoops: false });
    for (const n of msg.nodes) g.addNode(n.id, { x: n.x, y: n.y, size: n.size });
    for (const e of msg.edges) {
      if (e.s === e.t || !g.hasNode(e.s) || !g.hasNode(e.t)) continue;
      if (g.hasEdge(e.s, e.t)) {
        g.updateEdgeAttribute(e.s, e.t, 'weight', (w: unknown) =>
          typeof w === 'number' ? w + e.w : e.w,
        );
      } else g.addEdge(e.s, e.t, { weight: e.w });
    }
    state.graph = g;
    return null;
  }
  const g = state.graph;
  if (g.order > 0) {
    const inferred = forceAtlas2.inferSettings(g);
    forceAtlas2.assign(g, {
      iterations: Math.max(1, Math.min(50, Math.floor(msg.iterations))),
      getEdgeWeight: 'weight',
      settings: {
        ...inferred,
        adjustSizes: false,
        barnesHutOptimize: g.order > 400,
        gravity: 1.2,
        scalingRatio: 8,
        slowDown: 4,
        edgeWeightInfluence: 0.6,
      },
    });
  }
  const ids: string[] = [];
  const xy = new Float32Array(g.order * 2);
  let i = 0;
  g.forEachNode((id, attrs) => {
    ids.push(id);
    const x: unknown = attrs.x;
    const y: unknown = attrs.y;
    xy[i * 2] = typeof x === 'number' && Number.isFinite(x) ? x : 0;
    xy[i * 2 + 1] = typeof y === 'number' && Number.isFinite(y) ? y : 0;
    i++;
  });
  return { type: 'positions', ids, xy };
}
