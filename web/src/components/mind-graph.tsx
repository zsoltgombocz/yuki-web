import Graph from 'graphology';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import {
  extremityArrow,
  layerPlain,
  pathCurved,
  pathLine,
  pathLoop,
  sdfCircle,
  sdfDiamond,
  sdfSquare,
  sdfTriangle,
} from 'sigma/rendering';
import type { NodeDisplayData, EdgeDisplayData } from 'sigma/types';
import type { Clock } from '../lib/clock';
import {
  drawerText,
  edgeKey,
  edgeSize,
  formatScore,
  GRAPH_SIZING,
  hoverCardPosition,
  initialOf,
  labelText,
  MIND_BACKGROUND,
  MIND_LABELS,
  mixColor,
  needsRefit,
  nodeDecor,
  nodeVisual,
  PERSON_STYLE,
  personNodeKey,
  seedPosition,
  typeStyle,
  type MindView,
} from '../lib/mind';
import type { LayoutEdge, LayoutNode, LayoutRequest, LayoutResponse } from '../lib/mind-layout';
import { TypeDot, typeTextClass } from './mind-view';

/*
 * The WebGL view of her mind (sigma.js over a graphology graph). This component stays thin: what
 * to show (filters, replay, live updates) is decided by the page with the pure functions of
 * lib/mind.ts; here the view is synced into the graph, laid out by ForceAtlas2 in a worker, and
 * animated. Labels are drawn by sigma (light text on a dark plate, see MIND_LABELS); the
 * decorations (private rings, person initials, check marks, stars, glows), the floating thoughts
 * and the hover card are React elements over the canvas. Nothing here builds HTML from model text.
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

/** How each kind of link is drawn: its colour and whether it ends in an arrow. */
const EDGE_STYLES: Record<string, { color: string; head: 'arrow' | 'none' }> = {
  spawned_from: { color: '#4a4f66', head: 'none' },
  related_to: { color: '#33374a', head: 'none' },
  revised_by: { color: '#4a4f66', head: 'none' },
  triggered_by: { color: '#4a4f66', head: 'none' },
  answered_by: { color: '#7d8499', head: 'arrow' },
};
const DEFAULT_EDGE = { color: '#3a3e52', head: 'none' as const };
const ABOUT_COLOR = '#2c303d';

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
  head: 'arrow' | 'none';
  glow: number;
}

/**
 * A spark is drawn by sigma as a diamond half its size (for picking) under a four-point star
 * twice that radius (the `.mind-star` class), which covers the diamond completely.
 */
const SPARK_SHAPE_SCALE = 0.5;

/** The decorations' colour per type, as a CSS variable class (literal strings for the stylesheet). */
const DECOR_COLOR: Record<string, string> = {
  curiosity: '[--c:#f5b83d]',
  opinion: '[--c:#9b8cff]',
  project: '[--c:#4fd1e8]',
  habit: '[--c:#4ade80]',
  spark: '[--c:#f472b6]',
  note: '[--c:#94a3b8]',
};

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
  /** Bumped to frame the whole graph again (the fit-to-screen button). */
  fitSignal?: number;
  /** Pixels at the bottom the hover card must stay clear of (the replay bar). */
  bottomReserve?: number;
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The force-directed graph. */
export function MindGraph(props: MindGraphProps) {
  const {
    view,
    now,
    selectedId,
    highlights,
    floating,
    onSelect,
    clock,
    fitSignal = 0,
    bottomReserve = 12,
  } = props;
  const wrapper = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const layoutRounds = useRef(0);
  const layoutBusy = useRef(false);
  const selectedRef = useRef<string | null>(selectedId);
  const hoveredRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  /** Overlay elements (decorations, glows, floating thoughts) by key, with the node they sit on. */
  const anchors = useRef(new Map<string, { nodeId: string; div: HTMLDivElement }>());
  const laidOut = useRef(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [cardSize, setCardSize] = useState({ width: 280, height: 90 });
  const [stageSize, setStageSize] = useState({ width: 800, height: 600 });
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
          nodes: {
            shapes: [sdfCircle(), sdfSquare({ cornerRadius: 0.25 }), sdfTriangle(), sdfDiamond()],
          },
          edges: {
            paths: [pathLine(), pathCurved({ curvature: 0.18 }), pathLoop()],
            extremities: [extremityArrow()],
            layers: [layerPlain()],
          },
        },
        styles: {
          nodes: [
            DEFAULT_STYLES.nodes,
            {
              shape: { attribute: 'shape', defaultValue: 'circle' },
              labelColor: MIND_LABELS.text,
              labelSize: MIND_LABELS.size,
              labelBackgroundColor: MIND_LABELS.background,
              labelBackgroundPadding: MIND_LABELS.backgroundPadding,
              // Replaces sigma's default hover look (a white box with light text): the hovered
              // node and its label sit on a dark glass pill instead. The node keeps its own glow.
              backdropColor: MIND_LABELS.focus.color,
              backdropBorderColor: MIND_LABELS.focus.borderColor,
              backdropBorderWidth: MIND_LABELS.focus.borderWidth,
              backdropCornerRadius: MIND_LABELS.focus.cornerRadius,
              backdropPadding: MIND_LABELS.focus.padding,
              backdropShadowColor: MIND_LABELS.focus.shadowColor,
              backdropShadowBlur: MIND_LABELS.focus.shadowBlur,
            },
          ],
          edges: [
            DEFAULT_STYLES.edges,
            { path: 'curved', head: { attribute: 'head', defaultValue: 'none' } },
          ],
        },
        settings: {
          ...GRAPH_SIZING,
          renderEdgeLabels: false,
          enableEdgeEvents: false,
          // Labels keep sigma's defaults: only nodes large enough on screen (or zoomed in), thinned
          // by its label grid, plus the hovered, selected and glowing ones.
          hideEdgesOnMove: false,
          minCameraRatio: 0.05,
          maxCameraRatio: 8,
        },
        nodeReducer: (key, data, attrs): Partial<NodeDisplayData> => {
          const a = attrs as Partial<NodeAttrs>;
          const out: Partial<NodeDisplayData> = {};
          const pulse = a.pulse ?? 0;
          if (pulse > 0) {
            out.size = data.size * (1 + 0.5 * pulse);
            out.color = mixColor('#ffffff', data.color, 0.45 * pulse);
            out.labelVisibility = 'visible';
            out.zIndex = 2;
          }
          const focus = selectedRef.current ?? hoveredRef.current;
          if (focus !== null && graph.hasNode(focus)) {
            const near = key === focus || graph.areNeighbors(key, focus);
            if (key === focus) {
              out.labelVisibility = 'visible';
              // The selected node keeps the same dark pill as a hovered one.
              out.backdropVisibility = 'visible';
              out.zIndex = 3;
              out.highlighted = true;
            } else if (!near && pulse === 0) {
              out.color = mixColor(data.color, MIND_BACKGROUND, 0.25);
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
              out.color = mixColor('#c4b5fd', data.color, 0.6);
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
    // Keep the decorations, glows and floating thoughts on their nodes while things move.
    sigma.on('afterRender', () => {
      for (const { nodeId: id, div } of anchors.current.values()) {
        if (!graph.hasNode(id)) continue;
        const x: unknown = graph.getNodeAttribute(id, 'x');
        const y: unknown = graph.getNodeAttribute(id, 'y');
        const size: unknown = graph.getNodeAttribute(id, 'size');
        if (typeof x !== 'number' || typeof y !== 'number') continue;
        const p = sigma.graphToViewport({ x, y });
        div.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        if (typeof size === 'number')
          div.style.setProperty('--r', `${sigma.scaleSize(size).toFixed(1)}px`);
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

    const measure = (): void => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    const resize =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            sigma.resize();
            measure();
          })
        : null;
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
    const orderBefore = graph.order;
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
        label: labelText(p.name, 24),
        shape: PERSON_STYLE.shape,
        kind: 'person',
        type: 'person',
      });
    for (const n of view.nodes) {
      const v = nodeVisual(n, now);
      const d = nodeDecor(n, now);
      upsertNode(n.id, {
        size: n.type === 'spark' ? v.size * SPARK_SHAPE_SCALE : v.size,
        color: d.hollow ? mixColor(typeStyle(n.type).color, MIND_BACKGROUND, 0.15) : v.color,
        label: labelText(n.title),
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
        if (cur.size !== attrs.size || cur.color !== attrs.color || cur.head !== attrs.head)
          graph.mergeEdgeAttributes(key, attrs);
        return;
      }
      graph.addEdgeWithKey(key, from, to, { ...attrs, glow: 0 });
      changed.topology = true;
    };
    for (const e of view.edges) {
      const style = EDGE_STYLES[e.kind] ?? DEFAULT_EDGE;
      upsertEdge(edgeKey(e), e.from, e.to, {
        size: edgeSize(e.uses),
        color: style.color,
        head: style.head,
      });
    }
    for (const n of view.nodes)
      if (n.personId !== null)
        upsertEdge(`about|${n.personId}|${n.id}`, n.id, personNodeKey(n.personId), {
          size: 0.5,
          color: ABOUT_COLOR,
          head: 'none',
        });
    graph.forEachEdge((key) => {
      if (!wantedEdges.has(key)) {
        graph.dropEdge(key);
        changed.topology = true;
      }
    });

    // A graph that just got its first nodes is framed from the default view.
    if (needsRefit(orderBefore, graph.order))
      sigmaRef.current?.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });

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
    sigmaRef.current?.scheduleRender();
  }, [view, now]);

  // The fit-to-screen button: back to the default framing, which shows every node.
  useEffect(() => {
    if (fitSignal === 0) return;
    void sigmaRef.current?.getCamera().reset({ duration: reducedMotion() ? 0 : 500 });
  }, [fitSignal]);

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
  }, [floating, highlights, view, hovered, selectedId]);

  // The hover card's real size, for placing it clear of the edges.
  useLayoutEffect(() => {
    const el = card.current;
    if (el === null) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w > 0 && h > 0 && (w !== cardSize.width || h !== cardSize.height))
      setCardSize({ width: w, height: h });
  }, [hovered, cardSize]);

  // Which nodes stay bright while one is selected or hovered: it and its neighbours.
  const focus = selectedId ?? hovered;
  const near = useMemo(() => {
    if (focus === null) return null;
    const s = new Set<string>([focus]);
    for (const e of view.edges) {
      if (e.from === focus) s.add(e.to);
      if (e.to === focus) s.add(e.from);
    }
    for (const n of view.nodes) {
      if (n.personId === null) continue;
      const pk = personNodeKey(n.personId);
      if (n.id === focus) s.add(pk);
      if (pk === focus) s.add(n.id);
    }
    return s;
  }, [focus, view]);

  const active = new Set(floating.map((f) => f.nodeId));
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
  const cardAt = hoverCardPosition(cursor, cardSize, { ...stageSize, bottomReserve });
  // Placed through the element's style object, not a style attribute (kept out of the markup).
  useLayoutEffect(() => {
    const el = card.current;
    if (el === null) return;
    el.style.left = `${cardAt.left}px`;
    el.style.top = `${cardAt.top}px`;
  }, [cardAt.left, cardAt.top, hovered]);

  return (
    <div
      ref={wrapper}
      className="absolute inset-0"
      onPointerMove={(e) => {
        if (hoveredRef.current === null) return;
        const r = wrapper.current?.getBoundingClientRect();
        if (r === undefined) return;
        setCursor({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}
    >
      <div ref={container} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {view.people.map((p) => {
          const key = personNodeKey(p.id);
          return (
            <div
              key={`decor-${key}`}
              ref={bind(`decor-${key}`, key)}
              className="absolute top-0 left-0"
            >
              <div className="mind-decor" data-dim={near !== null && !near.has(key)}>
                <div className="mind-ring-person">{initialOf(p.name)}</div>
              </div>
            </div>
          );
        })}
        {view.nodes.map((n) => {
          const d = nodeDecor(n, now);
          const spark = n.type === 'spark';
          const isActive = active.has(n.id);
          if (!d.private && !d.recent && !d.hollow && !d.answered && !spark && !isActive)
            return null;
          const color = typeStyle(n.type).color;
          return (
            <div
              key={`decor-${n.id}`}
              ref={bind(`decor-${n.id}`, n.id)}
              className="absolute top-0 left-0"
            >
              <div
                className={`mind-decor ${DECOR_COLOR[n.type] ?? DECOR_COLOR.note ?? ''}`}
                data-dim={near !== null && !near.has(n.id)}
              >
                {d.recent && !d.hollow && <div className="mind-recent" />}
                {isActive && <div className="mind-halo" />}
                {spark && (
                  <svg viewBox="0 0 24 24" className={`mind-star ${d.hollow ? 'opacity-30' : ''}`}>
                    <path
                      d="M12 0 14.6 9.4 24 12 14.6 14.6 12 24 9.4 14.6 0 12 9.4 9.4z"
                      fill={d.hollow ? 'none' : nodeVisual(n, now).color}
                      stroke={d.hollow ? color : 'none'}
                      strokeWidth={1.2}
                    />
                  </svg>
                )}
                {d.hollow && !spark && <div className="mind-ring-hollow" />}
                {d.answered && (
                  <svg viewBox="0 0 24 24" className="mind-check">
                    <path
                      d="M7 12.5l3.2 3.2L17 9"
                      fill="none"
                      stroke={MIND_BACKGROUND}
                      strokeWidth={2.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
                {d.private && <div className="mind-ring-private" />}
              </div>
            </div>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-live="polite">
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
            <div className="mind-thought">
              <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-[#8a90a6] not-italic">
                <span className="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                thinking now
              </div>
              <p className="italic">{labelText(f.text, 180)}</p>
            </div>
          </div>
        ))}
      </div>
      {failed !== null && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[#c4c8d8]">
          <p>This browser cannot draw the graph ({failed}). The List tab shows the same nodes.</p>
        </div>
      )}
      {(hoveredNode !== undefined || hoveredPerson !== undefined) && (
        <div
          ref={card}
          className="mind-glass pointer-events-none absolute z-20 w-max max-w-72 px-3 py-2 text-xs text-[#c4c8d8] shadow-xl"
        >
          {hoveredNode !== undefined ? (
            <>
              <div className="flex items-center gap-1.5">
                <TypeDot type={hoveredNode.type} />
                <span className={typeTextClass(hoveredNode.type)}>
                  {typeStyle(hoveredNode.type).label}
                </span>
                <span className="text-[#5d6378]">·</span>
                <span>{hoveredNode.status}</span>
                <span className="text-[#5d6378]">·</span>
                <span className="tabular-nums">
                  {typeStyle(hoveredNode.type).scoreLabel} {formatScore(hoveredNode.score)}
                </span>
              </div>
              <p className="mt-1 line-clamp-4 text-sm break-words text-[#e6e8f0]">
                {drawerText(hoveredNode).heading}
              </p>
            </>
          ) : (
            <>
              <div className="text-[11px] text-[#8a90a6]">person</div>
              <p className="text-sm break-words text-[#e6e8f0]">{hoveredPerson?.name}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
