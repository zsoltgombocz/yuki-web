import Graph from 'graphology';
import { useEffect, useRef, useState } from 'react';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import { sdfCircle, sdfDiamond, sdfSquare, sdfTriangle } from 'sigma/rendering';
import type { NodeDisplayData, EdgeDisplayData } from 'sigma/types';
import type { Clock } from '../lib/clock';
import {
  edgeKey,
  edgeSize,
  formatScore,
  MIND_BACKGROUND,
  mixColor,
  nodeVisual,
  PERSON_STYLE,
  personNodeKey,
  seedPosition,
  typeStyle,
  type MindView,
} from '../lib/mind';
import type { LayoutEdge, LayoutNode, LayoutRequest, LayoutResponse } from '../lib/mind-layout';
import { TypeDot } from './mind-view';

/*
 * The WebGL view of her mind (sigma.js over a graphology graph). This component stays thin: what
 * to show (filters, replay, live updates) is decided by the page with the pure functions of
 * lib/mind.ts; here the view is synced into the graph, laid out by ForceAtlas2 in a worker, and
 * animated. Labels are canvas text drawn by sigma; the floating thoughts and the hover card are
 * React text. Nothing here builds HTML from model text.
 */

/** A thought floating near its node for a few seconds. */
export interface FloatingThought {
  key: string;
  nodeId: string;
  text: string;
}

/** Nodes and links to make glow, with the time their glow started. */
export interface Highlights {
  nodes: ReadonlyMap<string, number>;
  edges: ReadonlyMap<string, number>;
}

/** How long a touched node glows. */
export const PULSE_MS = 4000;
/** How long a new link glows. */
const EDGE_GLOW_MS = 3000;

const EDGE_COLORS: Record<string, string> = {
  spawned_from: '#52525b',
  related_to: '#3f3f46',
  revised_by: '#6b7280',
  triggered_by: '#78716c',
  answered_by: '#4d7c0f',
  about_person: '#334155',
};
const ABOUT_COLOR = '#27303f';

interface NodeAttrs {
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
  shape: string;
  kind: 'node' | 'person';
  type: string;
  /** 0–1 while glowing. */
  pulse: number;
}
interface EdgeAttrs {
  size: number;
  color: string;
  glow: number;
}

const truncate = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Props of {@link MindGraph}. */
export interface MindGraphProps {
  view: MindView;
  /** The time recency is measured against (the replay's time during a replay). */
  now: number;
  selectedId: string | null;
  highlights: Highlights;
  floating: readonly FloatingThought[];
  onSelect: (id: string | null) => void;
  clock: Clock;
}

/** The force-directed graph. */
export function MindGraph(props: MindGraphProps) {
  const { view, now, selectedId, highlights, floating, onSelect, clock } = props;
  const container = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const layoutRounds = useRef(0);
  const layoutBusy = useRef(false);
  const selectedRef = useRef<string | null>(selectedId);
  const hoveredRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  /** Overlay elements (glows, floating thoughts) by their key, with the node they sit on. */
  const anchors = useRef(new Map<string, { nodeId: string; div: HTMLDivElement }>());
  const laidOut = useRef(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Sigma, the graph and the layout worker live as long as the component.
  useEffect(() => {
    const el = container.current;
    if (el === null) return;
    const graph = new Graph({ type: 'directed', multi: true, allowSelfLoops: false });
    graphRef.current = graph;
    let sigma: Sigma;
    try {
      sigma = new Sigma(graph, el, {
        primitives: {
          nodes: { shapes: [sdfCircle(), sdfSquare(), sdfTriangle(), sdfDiamond()] },
        },
        styles: {
          nodes: [
            DEFAULT_STYLES.nodes,
            {
              shape: { attribute: 'shape', defaultValue: 'circle' },
              labelColor: '#e4e4e7',
              labelSize: 12,
              backdropColor: '#18181b',
              backdropShadowColor: 'rgba(0, 0, 0, 0.6)',
              backdropBorderColor: '#3f3f46',
              backdropBorderWidth: 1,
              backdropCornerRadius: 6,
            },
          ],
          edges: DEFAULT_STYLES.edges,
        },
        settings: {
          renderEdgeLabels: false,
          enableEdgeEvents: false,
          // Labels keep sigma's defaults: only nodes large enough on screen (or zoomed in), thinned
          // by its label grid, plus the hovered, selected and glowing ones.
          hideEdgesOnMove: false,
          minCameraRatio: 0.05,
          maxCameraRatio: 8,
          stagePadding: 40,
        },
        nodeReducer: (key, data, attrs): Partial<NodeDisplayData> => {
          const a = attrs as Partial<NodeAttrs>;
          const out: Partial<NodeDisplayData> = {};
          const pulse = a.pulse ?? 0;
          if (pulse > 0) {
            out.size = data.size * (1 + 0.7 * pulse);
            out.color = mixColor('#ffffff', data.color, 0.55 * pulse);
            out.labelVisibility = 'visible';
            out.zIndex = 2;
          }
          const focus = selectedRef.current ?? hoveredRef.current;
          if (focus !== null && graph.hasNode(focus)) {
            const near = key === focus || graph.areNeighbors(key, focus);
            if (key === focus) {
              out.labelVisibility = 'visible';
              out.zIndex = 3;
              out.highlighted = true;
            } else if (!near && pulse === 0) {
              out.color = mixColor(data.color, MIND_BACKGROUND, 0.22);
              out.labelVisibility = 'hidden';
            }
          }
          if (a.kind === 'person') out.labelVisibility = out.labelVisibility ?? 'visible';
          return out;
        },
        edgeReducer: (key, data, attrs): Partial<EdgeDisplayData> => {
          const a = attrs as Partial<EdgeAttrs>;
          const out: Partial<EdgeDisplayData> = {};
          const glow = a.glow ?? 0;
          if (glow > 0) {
            out.color = mixColor('#e0e7ff', data.color, glow);
            out.size = data.size * (1 + 1.5 * glow);
          }
          const focus = selectedRef.current ?? hoveredRef.current;
          if (focus !== null && graph.hasNode(focus)) {
            const touches = graph.hasExtremity(key, focus);
            if (touches) {
              out.color = mixColor('#c4b5fd', data.color, 0.7);
              out.zIndex = 1;
            } else if (glow === 0) out.color = mixColor(data.color, MIND_BACKGROUND, 0.35);
          }
          return out;
        },
      });
    } catch (e) {
      // No WebGL (or it is switched off): the List tab still shows everything.
      const message = e instanceof Error ? e.message : 'WebGL is not available';
      void Promise.resolve().then(() => {
        setFailed(message);
      });
      return;
    }
    sigmaRef.current = sigma;

    sigma.on('clickNode', ({ node }) => {
      const kind: unknown = graph.getNodeAttribute(node, 'kind');
      onSelectRef.current(kind === 'node' ? node : null);
    });
    sigma.on('clickStage', () => {
      onSelectRef.current(null);
    });
    sigma.on('enterNode', ({ node }) => {
      hoveredRef.current = node;
      setHovered(node);
      sigma.refresh({ skipIndexation: true });
    });
    sigma.on('leaveNode', () => {
      hoveredRef.current = null;
      setHovered(null);
      sigma.refresh({ skipIndexation: true });
    });
    // Keep the floating thoughts and glows on their nodes while the camera or layout moves.
    sigma.on('afterRender', () => {
      for (const { nodeId: id, div } of anchors.current.values()) {
        if (!graph.hasNode(id)) continue;
        const x: unknown = graph.getNodeAttribute(id, 'x');
        const y: unknown = graph.getNodeAttribute(id, 'y');
        if (typeof x !== 'number' || typeof y !== 'number') continue;
        const p = sigma.graphToViewport({ x, y });
        div.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    });

    let worker: Worker | null = null;
    if (typeof Worker !== 'undefined') {
      try {
        worker = new Worker(new URL('../lib/mind-layout.worker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        worker = null;
      }
    }
    workerRef.current = worker;
    // A new worker starts idle (a previous one may have been stopped in the middle of a step).
    layoutBusy.current = false;
    layoutRounds.current = 0;
    laidOut.current = false;
    if (worker !== null) {
      worker.onmessage = (ev: MessageEvent<LayoutResponse>) => {
        layoutBusy.current = false;
        const { ids, xy } = ev.data;
        const pos = new Map<string, [number, number]>();
        ids.forEach((id, i) => {
          pos.set(id, [xy[i * 2] ?? 0, xy[i * 2 + 1] ?? 0]);
        });
        graph.updateEachNodeAttributes(
          (id, attrs) => {
            const p = pos.get(id);
            return p === undefined ? attrs : { ...attrs, x: p[0], y: p[1] };
          },
          { attributes: ['x', 'y'] },
        );
        if (layoutRounds.current > 0) {
          layoutRounds.current--;
          layoutBusy.current = true;
          worker.postMessage({ type: 'step', iterations: 4 } satisfies LayoutRequest);
        }
      };
    }

    const resize =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => sigma.resize()) : null;
    resize?.observe(el);

    return () => {
      resize?.disconnect();
      worker?.terminate();
      workerRef.current = null;
      sigma.kill();
      sigmaRef.current = null;
      graphRef.current = null;
    };
  }, []);

  // Sync the view into the graph; restart the layout when nodes or links come or go.
  useEffect(() => {
    const graph = graphRef.current;
    if (graph === null) return;
    // An object, not a let: the closures below set it (and TypeScript would narrow a let to false).
    const changed = { topology: false };
    const wanted = new Set<string>();

    const place = (id: string, near: string[]): { x: number; y: number } => {
      for (const other of near) {
        if (!graph.hasNode(other)) continue;
        const a = graph.getNodeAttributes(other) as Partial<NodeAttrs>;
        const j = seedPosition(id);
        if (typeof a.x === 'number' && typeof a.y === 'number')
          return { x: a.x + j.x / 25, y: a.y + j.y / 25 };
      }
      return seedPosition(id);
    };
    const neighbours = new Map<string, string[]>();
    const link = (a: string, b: string): void => {
      neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
      neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
    };
    for (const e of view.edges) link(e.from, e.to);
    for (const n of view.nodes) if (n.personId !== null) link(n.id, personNodeKey(n.personId));

    const upsertNode = (id: string, attrs: Omit<NodeAttrs, 'x' | 'y' | 'pulse'>): void => {
      wanted.add(id);
      if (graph.hasNode(id)) {
        const cur = graph.getNodeAttributes(id) as Partial<NodeAttrs>;
        if (
          cur.color !== attrs.color ||
          cur.size !== attrs.size ||
          cur.label !== attrs.label ||
          cur.shape !== attrs.shape
        )
          graph.mergeNodeAttributes(id, attrs);
        return;
      }
      const p = place(id, neighbours.get(id) ?? []);
      graph.addNode(id, { ...attrs, ...p, pulse: 0 });
      changed.topology = true;
    };

    for (const p of view.people)
      upsertNode(personNodeKey(p.id), {
        size: PERSON_STYLE.size,
        color: PERSON_STYLE.color,
        label: truncate(p.name, 40),
        shape: PERSON_STYLE.shape,
        kind: 'person',
        type: 'person',
      });
    for (const n of view.nodes) {
      const v = nodeVisual(n, now);
      upsertNode(n.id, {
        size: v.size,
        color: v.color,
        label: truncate(n.title === '' ? '(untitled)' : n.title, 60),
        shape: v.shape,
        kind: 'node',
        type: n.type,
      });
    }
    graph.forEachNode((id) => {
      if (!wanted.has(id)) {
        graph.dropNode(id);
        changed.topology = true;
      }
    });

    const wantedEdges = new Set<string>();
    const upsertEdge = (
      key: string,
      from: string,
      to: string,
      attrs: Omit<EdgeAttrs, 'glow'>,
    ): void => {
      if (!graph.hasNode(from) || !graph.hasNode(to) || from === to) return;
      wantedEdges.add(key);
      if (graph.hasEdge(key)) {
        const cur = graph.getEdgeAttributes(key) as Partial<EdgeAttrs>;
        if (cur.size !== attrs.size || cur.color !== attrs.color)
          graph.mergeEdgeAttributes(key, attrs);
        return;
      }
      graph.addEdgeWithKey(key, from, to, { ...attrs, glow: 0 });
      changed.topology = true;
    };
    for (const e of view.edges)
      upsertEdge(edgeKey(e), e.from, e.to, {
        size: edgeSize(e.uses),
        color: EDGE_COLORS[e.kind] ?? '#3f3f46',
      });
    for (const n of view.nodes)
      if (n.personId !== null)
        upsertEdge(`about|${n.personId}|${n.id}`, n.id, personNodeKey(n.personId), {
          size: 0.5,
          color: ABOUT_COLOR,
        });
    graph.forEachEdge((key) => {
      if (!wantedEdges.has(key)) {
        graph.dropEdge(key);
        changed.topology = true;
      }
    });

    const worker = workerRef.current;
    if (changed.topology && worker !== null) {
      const nodes: LayoutNode[] = [];
      graph.forEachNode((id, a) => {
        const attrs = a as Partial<NodeAttrs>;
        nodes.push({ id, x: attrs.x ?? 0, y: attrs.y ?? 0, size: attrs.size ?? 5 });
      });
      const edges: LayoutEdge[] = [];
      graph.forEachEdge((key, a, s, t) => {
        const attrs = a as Partial<EdgeAttrs>;
        edges.push({ s, t, w: key.startsWith('about|') ? 0.5 : (attrs.size ?? 1) });
      });
      worker.postMessage({ type: 'set', nodes, edges } satisfies LayoutRequest);
      // A first layout settles over more rounds than a small change.
      layoutRounds.current = Math.max(layoutRounds.current, laidOut.current ? 50 : 150);
      if (nodes.length > 0) laidOut.current = true;
      if (!layoutBusy.current) {
        layoutBusy.current = true;
        worker.postMessage({ type: 'step', iterations: 4 } satisfies LayoutRequest);
      }
    }
  }, [view, now]);

  // Selection changes only the reducers' output.
  useEffect(() => {
    selectedRef.current = selectedId;
    sigmaRef.current?.refresh({ skipIndexation: true });
  }, [selectedId]);

  // Glows: animate the `pulse` and `glow` attributes while any highlight is young.
  useEffect(() => {
    const graph = graphRef.current;
    if (graph === null) return;
    let frame = 0;
    const tick = (): void => {
      const t = clock.now();
      let active = false;
      for (const [id, start] of highlights.nodes) {
        if (!graph.hasNode(id)) continue;
        const age = t - start;
        const f =
          age >= PULSE_MS || age < 0 ? 0 : (1 - age / PULSE_MS) * (0.6 + 0.4 * Math.cos(age / 160));
        if (f > 0) active = true;
        graph.setNodeAttribute(id, 'pulse', Math.max(0, f));
      }
      for (const [key, start] of highlights.edges) {
        if (!graph.hasEdge(key)) continue;
        const age = t - start;
        const f = age >= EDGE_GLOW_MS || age < 0 ? 0 : 1 - age / EDGE_GLOW_MS;
        if (f > 0) active = true;
        graph.setEdgeAttribute(key, 'glow', f);
      }
      if (active) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [highlights, clock]);

  // Re-place the overlays after they mount (afterRender keeps them in place afterwards).
  useEffect(() => {
    sigmaRef.current?.scheduleRender();
  }, [floating, highlights]);

  const glowing = [...highlights.nodes.entries()].filter(
    ([, start]) => clock.now() - start < PULSE_MS,
  );
  const hoveredNode = hovered === null ? undefined : view.nodes.find((n) => n.id === hovered);
  const hoveredPerson =
    hovered === null ? undefined : view.people.find((p) => personNodeKey(p.id) === hovered);
  const bind =
    (key: string, nodeId: string) =>
    (div: HTMLDivElement | null): void => {
      if (div === null) anchors.current.delete(key);
      else anchors.current.set(key, { nodeId, div });
    };

  return (
    <div className="absolute inset-0">
      <div ref={container} className="absolute inset-0" />
      <div
        ref={overlay}
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-live="polite"
      >
        {glowing.map(([id, start]) => (
          <div
            key={`glow-${id}-${start}`}
            ref={bind(`glow-${id}-${start}`, id)}
            className="absolute top-0 left-0"
          >
            <div className="mind-glow" />
          </div>
        ))}
        {floating.map((f) => (
          <div key={f.key} ref={bind(f.key, f.nodeId)} className="absolute top-0 left-0">
            <div className="mind-thought">{truncate(f.text, 180)}</div>
          </div>
        ))}
      </div>
      {failed !== null && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-zinc-300">
          <p>This browser cannot draw the graph ({failed}). The List tab shows the same nodes.</p>
        </div>
      )}
      {(hoveredNode !== undefined || hoveredPerson !== undefined) && (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-sm rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs text-zinc-300 shadow-lg backdrop-blur">
          {hoveredNode !== undefined ? (
            <>
              <div className="flex items-center gap-1.5">
                <TypeDot type={hoveredNode.type} />
                <span>{typeStyle(hoveredNode.type).label}</span>
                <span className="text-zinc-500">·</span>
                <span>{hoveredNode.status}</span>
                <span className="text-zinc-500">·</span>
                <span className="tabular-nums">
                  {typeStyle(hoveredNode.type).scoreLabel} {formatScore(hoveredNode.score)}
                </span>
              </div>
              <p className="mt-1 text-sm break-words text-zinc-100">{hoveredNode.title}</p>
            </>
          ) : (
            <p className="text-sm text-zinc-100">{hoveredPerson?.name}</p>
          )}
        </div>
      )}
    </div>
  );
}
