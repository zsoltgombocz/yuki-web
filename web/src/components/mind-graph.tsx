import Graph from 'graphology';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import {
  extremityArrow,
  layerPlain,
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
  GRAPH_LABELS,
  GRAPH_SIZING,
  hoverCardPosition,
  initialOf,
  itchiest,
  labelText,
  MIND_BACKGROUND,
  MIND_LABELS,
  mixColor,
  nodeDecor,
  nodeVisual,
  PERSON_STYLE,
  personNodeKey,
  seedPosition,
  typeStyle,
  type MindView,
} from '../lib/mind';
import {
  createLayoutState,
  handleLayoutMessage,
  type LayoutEdge,
  type LayoutNode,
  type LayoutRequest,
  type LayoutResponse,
} from '../lib/mind-layout';
import {
  atLeast,
  boundingBox,
  entryPositions,
  fitCamera,
  initialPositions,
  isFinitePoint,
  settleIterations,
  shouldRefit,
  type CameraTarget,
  type Point,
  type SeedNode,
} from '../lib/mind-placement';
import { TypeDot, typeTextClass } from './mind-view';

/*
 * The WebGL view of her mind (sigma.js over a graphology graph). This component stays thin: what
 * to show (filters, replay, live updates) is decided by the page with the pure functions of
 * lib/mind.ts; here the view is synced into the graph, laid out by ForceAtlas2 in a worker, and
 * animated. Labels are drawn by sigma (light text on a dark plate, see MIND_LABELS); the
 * decorations (private rings, person initials, check marks, stars, glows), the floating thoughts
 * and the hover card are React elements over the canvas. Nothing here builds HTML from model text.
 *
 * Fluid by construction: a new graph is laid out out of sight and appears already at rest, with
 * the camera easing in; after that, changes settle a few iterations per frame and stop once
 * nothing moves. Sigma keeps one fixed frame (the camera does the framing), so nodes never jump
 * when the graph grows. The overlays are placed from sigma's own render event, in the same frame
 * as the canvas.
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

/**
 * The order sigma draws in, back to front. Labels have their own layer between the links and the
 * nodes: a label's dark plate crosses links but never covers a node (neither its own nor a
 * neighbour's). The hovered and the selected node, with their label and pill, come on top.
 */
const DEPTH_LAYERS = ['edges', 'labels', 'nodes', 'topEdges', 'topNodes'] as const;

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
  /** Pinned where the person dropped it; the layout leaves it there. */
  fixed: boolean;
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

/** Overlay pixels kept clear around the graph when the camera frames it. */
const FIT_PADDING = 64;
/** The smallest box the camera frames, in graph units (a lone node is not blown up). */
const MIN_FIT_SIDE = 160;
/** How long a new graph may take to settle before it is shown anyway. */
const SETTLE_BUDGET_MS = 1200;
/** Iterations per frame while the layout settles a change on screen. */
const STEP_ITERATIONS = 2;
/** Frames of gentle settling at most after a change (about two seconds). */
const CHANGE_ROUNDS = 120;
/** Frames of settling kept going while a node is dragged, so its neighbours follow. */
const DRAG_ROUNDS = 30;
/** How far out the camera starts before it eases in on a new graph. */
const ENTRY_ZOOM = 1.12;

/** The things the component's effects ask of sigma and the layout, set up once with sigma. */
interface Stage {
  /** The nodes or links changed: lay the graph out again (from nothing when `fresh`). */
  relayout(fresh: boolean): void;
  /** Frame every node, animated. */
  fit(): void;
  /** Move the camera so the node sits in the middle, animated. */
  centreOn(id: string): void;
  /** Place an overlay element on its node now (it is placed on every frame afterwards). */
  place(nodeId: string, div: HTMLDivElement): void;
}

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
  const stageRef = useRef<Stage | null>(null);
  const selectedRef = useRef<string | null>(selectedId);
  /** The itchiest open curiosities, whose labels are always drawn. */
  const itchiestRef = useRef<ReadonlySet<string>>(new Set());
  const hoveredRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  const clockRef = useRef(clock);
  /** Overlay elements (decorations, glows, floating thoughts) by key, with the node they sit on. */
  const anchors = useRef(new Map<string, { nodeId: string; div: HTMLDivElement }>());
  const [ready, setReady] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [cardSize, setCardSize] = useState({ width: 280, height: 90 });
  const [stageSize, setStageSize] = useState({ width: 800, height: 600 });
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    clockRef.current = clock;
  }, [clock]);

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
          depthLayers: [...DEPTH_LAYERS],
          nodes: {
            shapes: [sdfCircle(), sdfSquare({ cornerRadius: 0.25 }), sdfTriangle(), sdfDiamond()],
          },
          edges: {
            paths: [pathLine(), pathLoop()],
            extremities: [extremityArrow()],
            layers: [layerPlain()],
          },
        },
        styles: {
          nodes: [
            DEFAULT_STYLES.nodes,
            {
              shape: { attribute: 'shape', defaultValue: 'circle' },
              // Labels sit under every node (see DEPTH_LAYERS); the hovered one stays on top.
              labelDepth: { whenState: 'isHovered', then: 'topNodes', else: 'labels' },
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
          // Straight links: a curved link meets its node at an angle and looks as if it ended
          // beside it. Sigma clamps each end to the node's outline, so links meet the shapes.
          edges: [
            DEFAULT_STYLES.edges,
            { path: 'line', head: { attribute: 'head', defaultValue: 'none' } },
          ],
        },
        settings: {
          ...GRAPH_SIZING,
          // Only nodes large enough on screen (or zoomed in), thinned by the label grid, plus the
          // hovered, selected, glowing and itchiest ones (see GRAPH_LABELS).
          ...GRAPH_LABELS,
          renderEdgeLabels: false,
          enableEdgeEvents: false,
          enableNodeDrag: true,
          hideEdgesOnMove: false,
          minCameraRatio: 0.05,
          maxCameraRatio: 20,
        },
        nodeReducer: (key, data, attrs): Partial<NodeDisplayData> => {
          const a = attrs as Partial<NodeAttrs>;
          const out: Partial<NodeDisplayData> = {};
          const pulse = a.pulse ?? 0;
          // Where to start: the itchiest open questions are always named.
          if (itchiestRef.current.has(key)) out.labelVisibility = 'visible';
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
              out.depth = 'topNodes';
              out.labelDepth = 'topNodes';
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
    const camera = sigma.getCamera();
    let killed = false;

    /** A node's position in graph units, or undefined when it has none (yet). */
    const positionOf = (id: string): Point | undefined => {
      if (!graph.hasNode(id)) return undefined;
      const a = graph.getNodeAttributes(id) as Partial<NodeAttrs>;
      const p = { x: a.x, y: a.y };
      return isFinitePoint(p) ? p : undefined;
    };
    const allPositions = (): Point[] => {
      const out: Point[] = [];
      graph.forEachNode((id) => {
        const p = positionOf(id);
        if (p !== undefined) out.push(p);
      });
      return out;
    };

    // ---- Overlays: placed from sigma's own render, so they are always in the frame on screen.

    const place = (nodeId: string, div: HTMLDivElement): void => {
      const p = positionOf(nodeId);
      const v = p === undefined ? undefined : sigma.graphToViewport(p);
      if (v === undefined || !isFinitePoint(v)) {
        div.style.visibility = 'hidden';
        return;
      }
      // The size sigma draws (after the glow grew it), in the same screen pixels it uses.
      const drawn = sigma.getNodeDisplayData(nodeId)?.size;
      const size = typeof drawn === 'number' ? drawn : 0;
      div.style.transform = `translate3d(${v.x.toFixed(1)}px, ${v.y.toFixed(1)}px, 0)`;
      div.style.setProperty('--r', `${sigma.scaleSize(size).toFixed(2)}px`);
      div.style.visibility = 'visible';
    };
    sigma.on('afterRender', () => {
      for (const { nodeId, div } of anchors.current.values()) place(nodeId, div);
    });

    // ---- The camera: framing, centring, and noticing when the person moves it themselves.

    /** Camera moves of ours still running (theirs, a pan or a zoom, are the person looking). */
    let ourMoves = 0;
    let userMoved = false;
    const motion = (ms: number): number => (reducedMotion() ? 0 : ms);
    const moveCamera = (target: Partial<CameraTarget>, ms: number): void => {
      ourMoves++;
      void camera
        .animate({ ...target, angle: 0 }, { duration: motion(ms), easing: 'cubicInOut' })
        .then(() => {
          ourMoves--;
        });
    };
    camera.on('updated', () => {
      if (ourMoves === 0) userMoved = true;
    });

    /** How much of sigma's framed space the stage shows, inside the padding, at ratio 1. */
    const visibleAtOne = (): { width: number; height: number } => {
      const { width, height } = sigma.getDimensions();
      const pad = Math.min(FIT_PADDING, width / 4, height / 4);
      const one = { x: 0.5, y: 0.5, ratio: 1, angle: 0 };
      const a = sigma.viewportToFramedGraph({ x: pad, y: pad }, { cameraState: one });
      const b = sigma.viewportToFramedGraph(
        { x: width - pad, y: height - pad },
        { cameraState: one },
      );
      return { width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
    };
    /** The camera state that frames these graph points. */
    const framing = (points: readonly Point[]): CameraTarget | null => {
      const box = boundingBox(points);
      if (box === null) return null;
      const grown = atLeast(box, MIN_FIT_SIDE);
      const framed = boundingBox([
        sigma.graphToFramedGraph({ x: grown.minX, y: grown.minY }),
        sigma.graphToFramedGraph({ x: grown.maxX, y: grown.maxY }),
      ]);
      if (framed === null) return null;
      return fitCamera(framed, visibleAtOne(), { minRatio: 0.05, maxRatio: 20 });
    };
    const fit = (ms: number): void => {
      const target = framing(allPositions());
      if (target === null) return;
      userMoved = false;
      moveCamera(target, ms);
    };
    const centreOn = (id: string): void => {
      if (phase !== 'ready') return;
      const p = positionOf(id);
      if (p === undefined) return;
      const f = sigma.graphToFramedGraph(p);
      moveCamera({ x: f.x, y: f.y }, 450);
    };
    /** After a change has settled: frame again if nodes left the stage or it got small. */
    const refitIfNeeded = (): void => {
      const { width, height } = sigma.getDimensions();
      const onScreen = boundingBox(allPositions().map((p) => sigma.graphToViewport(p)));
      const pad = Math.min(FIT_PADDING / 2, width / 4, height / 4);
      const visible = { minX: pad, minY: pad, maxX: width - pad, maxY: height - pad };
      if (shouldRefit(onScreen, visible, userMoved)) fit(600);
    };
    /** A new graph has its settled positions: fix sigma's frame on it, then ease the camera in. */
    const frameNewGraph = (): void => {
      const box = boundingBox(allPositions());
      if (box === null) return;
      // A fixed frame (instead of sigma rescaling the graph to the stage on every change) keeps
      // nodes still while the layout settles and while new nodes arrive; the camera does the
      // framing from here on.
      const grown = atLeast(box, MIN_FIT_SIDE);
      sigma.setCustomBBox({ x: [grown.minX, grown.maxX], y: [grown.minY, grown.maxY] });
      sigma.refresh();
      const target = framing(allPositions());
      if (target === null) return;
      const selected = selectedRef.current === null ? undefined : positionOf(selectedRef.current);
      const focus =
        selected === undefined ? target : { ...target, ...sigma.graphToFramedGraph(selected) };
      ourMoves++;
      camera.setState({
        ...focus,
        ratio: focus.ratio * (reducedMotion() ? 1 : ENTRY_ZOOM),
        angle: 0,
      });
      ourMoves--;
      userMoved = false;
      moveCamera(focus, 650);
    };

    // ---- The layout: a worker when the browser allows one, the same code here otherwise.

    const local = createLayoutState(() => clockRef.current.now());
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
    /**
     * Requests that will answer with positions, oldest first (the worker answers in order), with
     * the graph they were asked for: an answer about a graph that has changed since is dropped.
     */
    const pending: { kind: 'step' | 'settle'; graph: number }[] = [];
    let generation = 0;
    let phase: 'empty' | 'settling' | 'ready' = 'empty';
    let roundsLeft = 0;
    let stepFrame = 0;
    let dragging: string | null = null;
    let refitAfterSettle = false;
    let cancelWatchdog = (): void => undefined;

    const layoutGraph = (): LayoutRequest => {
      const nodes: LayoutNode[] = [];
      graph.forEachNode((id, a) => {
        const attrs = a as Partial<NodeAttrs>;
        const p = positionOf(id) ?? { x: 0, y: 0 };
        nodes.push({ id, ...p, size: attrs.size ?? 5, fixed: attrs.fixed === true });
      });
      const edges: LayoutEdge[] = [];
      graph.forEachEdge((key, a, s, t) => {
        const attrs = a as Partial<EdgeAttrs>;
        edges.push({ s, t, w: key.startsWith('about|') ? 0.5 : (attrs.size ?? 1) });
      });
      return { type: 'set', nodes, edges };
    };
    const settleRequest = (): LayoutRequest => ({
      type: 'settle',
      maxIterations: settleIterations(graph.order),
      budgetMs: SETTLE_BUDGET_MS,
    });
    const post = (msg: LayoutRequest): void => {
      if (msg.type === 'set') generation++;
      if (msg.type === 'step' || msg.type === 'settle')
        pending.push({ kind: msg.type, graph: generation });
      if (worker !== null) {
        worker.postMessage(msg);
        return;
      }
      const out = handleLayoutMessage(local, msg);
      if (out !== null)
        void Promise.resolve().then(() => {
          receive(out);
        });
    };
    /** The worker failed or went quiet: carry on with the same code on this thread. */
    const withoutWorker = (): void => {
      if (worker === null) return;
      worker.terminate();
      worker = null;
      const waiting = pending.splice(0).filter((p) => p.graph === generation);
      post(layoutGraph());
      for (const p of waiting)
        post(p.kind === 'settle' ? settleRequest() : { type: 'step', iterations: STEP_ITERATIONS });
    };
    const scheduleStep = (): void => {
      if (stepFrame !== 0 || killed) return;
      stepFrame = requestAnimationFrame(() => {
        stepFrame = 0;
        if (pending.length > 0 || roundsLeft <= 0) return;
        roundsLeft--;
        post({ type: 'step', iterations: STEP_ITERATIONS });
      });
    };
    const keepSettling = (rounds: number): void => {
      roundsLeft = Math.max(roundsLeft, rounds);
      if (pending.length === 0) scheduleStep();
    };
    function receive(res: LayoutResponse): void {
      if (killed) return;
      const asked = pending.shift();
      if (asked?.graph !== generation) {
        // About a graph that has changed since: the newer request answers next.
        if (roundsLeft > 0 && pending.length === 0) scheduleStep();
        return;
      }
      const pos = new Map<string, Point>();
      res.ids.forEach((id, i) => {
        const p = { x: res.xy[i * 2], y: res.xy[i * 2 + 1] };
        if (isFinitePoint(p)) pos.set(id, p);
      });
      // One graph update for the whole step, which sigma turns into one render on the next frame.
      graph.updateEachNodeAttributes(
        (id, attrs) => {
          const a = attrs as Partial<NodeAttrs>;
          const p = pos.get(id);
          if (p === undefined || a.fixed === true || id === dragging) return attrs;
          return { ...attrs, x: p.x, y: p.y };
        },
        { attributes: ['x', 'y'] },
      );
      if (asked.kind === 'settle') {
        cancelWatchdog();
        if (phase === 'settling') {
          phase = 'ready';
          frameNewGraph();
          setReady(true);
        }
        // Out of time before it came to rest: the last bit settles on screen, gently.
        if (!res.settled) keepSettling(CHANGE_ROUNDS / 2);
        return;
      }
      if (res.settled && dragging === null) roundsLeft = 0;
      if (roundsLeft > 0) {
        if (pending.length === 0) scheduleStep();
        return;
      }
      if (refitAfterSettle && pending.length === 0) {
        refitAfterSettle = false;
        refitIfNeeded();
      }
    }
    if (worker !== null) {
      worker.onmessage = (ev: MessageEvent<LayoutResponse>) => {
        receive(ev.data);
      };
      worker.onerror = withoutWorker;
    }

    const relayout = (fresh: boolean): void => {
      if (graph.order === 0) {
        phase = 'empty';
        roundsLeft = 0;
        refitAfterSettle = false;
        cancelWatchdog();
        sigma.setCustomBBox(null);
        setReady(false);
        post({ type: 'set', nodes: [], edges: [] });
        return;
      }
      post(layoutGraph());
      if (phase === 'ready' && !fresh) {
        // Small changes settle gently on screen, a few iterations per frame.
        refitAfterSettle = true;
        keepSettling(CHANGE_ROUNDS);
        return;
      }
      // A graph laid out from nothing settles out of sight and appears already at rest.
      phase = 'settling';
      roundsLeft = 0;
      refitAfterSettle = false;
      setReady(false);
      post(settleRequest());
      // A worker that never answers must not keep the graph hidden.
      cancelWatchdog();
      cancelWatchdog = clockRef.current.setTimer(withoutWorker, SETTLE_BUDGET_MS + 2000);
    };

    stageRef.current = {
      relayout,
      fit: () => {
        fit(500);
      },
      centreOn,
      place: (nodeId, div) => {
        if (phase === 'ready') place(nodeId, div);
      },
    };

    // ---- Pointer: select, hover, drag (a dropped node stays put; a double click lets it go).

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
    const pin = (node: string, fixed: boolean): void => {
      const p = positionOf(node);
      if (p !== undefined) post({ type: 'pin', id: node, ...p, fixed });
    };
    sigma.on('nodeDragStart', ({ node }) => {
      dragging = node;
      graph.setNodeAttribute(node, 'fixed', true);
    });
    sigma.on('nodeDrag', ({ node }) => {
      pin(node, true);
      keepSettling(DRAG_ROUNDS);
    });
    sigma.on('nodeDragEnd', ({ node }) => {
      pin(node, true);
      dragging = null;
      keepSettling(DRAG_ROUNDS);
    });
    sigma.on('doubleClickNode', (e) => {
      const node = e.node;
      if (graph.getNodeAttribute(node, 'fixed') !== true) return;
      e.preventSigmaDefault();
      graph.setNodeAttribute(node, 'fixed', false);
      pin(node, false);
      keepSettling(CHANGE_ROUNDS);
    });

    // ---- Size: render right away on a resize (sigma's render resizes first). sigma.resize()
    // alone resizes the canvas, which clears it, and nothing drew it again until the next
    // interaction: the nodes vanished while their overlay rings stayed.

    const measure = (): void => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    const resize =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            // A refresh of nothing is a plain render, now (render() itself is private).
            sigma.refresh({ partialGraph: { nodes: [], edges: [] }, skipIndexation: true });
            measure();
          })
        : null;
    resize?.observe(el);

    return () => {
      killed = true;
      cancelWatchdog();
      if (stepFrame !== 0) cancelAnimationFrame(stepFrame);
      resize?.disconnect();
      worker?.terminate();
      stageRef.current = null;
      sigma.kill();
      sigmaRef.current = null;
      graphRef.current = null;
    };
  }, []);

  // Sync the view into the graph; lay it out again when nodes or links come or go.
  useEffect(() => {
    const graph = graphRef.current;
    if (graph === null) return;
    // An object, not a let: the closures below set it (and TypeScript would narrow a let to false).
    const changed = { topology: false };

    // What should be on the stage, and where the newcomers start.
    const wantedNodes = new Map<string, Omit<NodeAttrs, 'x' | 'y' | 'pulse' | 'fixed'>>();
    const seeds: SeedNode[] = [];
    for (const p of view.people) {
      const key = personNodeKey(p.id);
      wantedNodes.set(key, {
        size: PERSON_STYLE.size,
        color: PERSON_STYLE.color,
        label: labelText(p.name, 24),
        shape: PERSON_STYLE.shape,
        kind: 'person',
        type: 'person',
      });
    }
    for (const n of view.nodes) {
      const v = nodeVisual(n, now);
      const d = nodeDecor(n, now);
      wantedNodes.set(n.id, {
        size: n.type === 'spark' ? v.size * SPARK_SHAPE_SCALE : v.size,
        color: d.hollow ? mixColor(typeStyle(n.type).color, MIND_BACKGROUND, 0.15) : v.color,
        label: labelText(n.title),
        shape: v.shape,
        kind: 'node',
        type: n.type,
      });
      if (!graph.hasNode(n.id))
        seeds.push({
          id: n.id,
          type: n.type,
          anchor: n.personId === null ? null : personNodeKey(n.personId),
        });
    }
    const top = itchiest(view.nodes);
    const topChanged =
      top.length !== itchiestRef.current.size || top.some((id) => !itchiestRef.current.has(id));
    itchiestRef.current = new Set(top);
    const links = view.edges.map((e) => ({ from: e.from, to: e.to }));
    const newPeople = view.people.map((p) => personNodeKey(p.id)).filter((k) => !graph.hasNode(k));
    // The nodes that stay, where they are now. With none (a first load, or a filter that swapped
    // every node), the graph is new and is laid out from nothing.
    const placed = new Map<string, Point>();
    graph.forEachNode((id, a) => {
      const p = { x: (a as Partial<NodeAttrs>).x, y: (a as Partial<NodeAttrs>).y };
      if (wantedNodes.has(id) && isFinitePoint(p)) placed.set(id, p);
    });
    const fresh = placed.size === 0;
    let start: Map<string, Point>;
    if (fresh) start = initialPositions(newPeople, seeds, links);
    else {
      // People come first (their nodes start beside them), then the nodes.
      const arrivals: SeedNode[] = [
        ...newPeople.map((id) => ({ id, type: 'person', anchor: null })),
        ...seeds,
      ];
      const personLinks = view.nodes
        .filter((n) => n.personId !== null)
        .map((n) => ({ from: n.id, to: personNodeKey(n.personId ?? '') }));
      start = entryPositions(arrivals, [...links, ...personLinks], placed);
    }

    graph.forEachNode((id) => {
      if (!wantedNodes.has(id)) {
        graph.dropNode(id);
        changed.topology = true;
      }
    });
    for (const [id, attrs] of wantedNodes) {
      if (graph.hasNode(id)) {
        const cur = graph.getNodeAttributes(id) as Partial<NodeAttrs>;
        if (
          cur.color !== attrs.color ||
          cur.size !== attrs.size ||
          cur.label !== attrs.label ||
          cur.shape !== attrs.shape
        )
          graph.mergeNodeAttributes(id, attrs);
        continue;
      }
      const p = start.get(id) ?? seedPosition(id);
      graph.addNode(id, { ...attrs, x: p.x, y: p.y, pulse: 0, fixed: false });
      changed.topology = true;
    }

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

    if (changed.topology) stageRef.current?.relayout(fresh);
    // A new itchiest node may not have changed itself: run the reducers again for every node.
    if (topChanged) sigmaRef.current?.refresh({ skipIndexation: true });
    else sigmaRef.current?.scheduleRender();
  }, [view, now]);

  // The fit-to-screen button: frame every node, animated.
  useEffect(() => {
    if (fitSignal === 0) return;
    stageRef.current?.fit();
  }, [fitSignal]);

  // Selection changes the reducers' output, and brings the selected node to the middle.
  useEffect(() => {
    selectedRef.current = selectedId;
    sigmaRef.current?.refresh({ skipIndexation: true });
    if (selectedId !== null) stageRef.current?.centreOn(selectedId);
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

  const topIds = useMemo(() => new Set(itchiest(view.nodes)), [view.nodes]);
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
      else {
        anchors.current.set(key, { nodeId, div });
        // Placed before the first paint; sigma's next render keeps it on its node.
        stageRef.current?.place(nodeId, div);
      }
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
      <div ref={container} className="mind-layer absolute inset-0" data-ready={ready} />
      <div
        className="mind-layer pointer-events-none absolute inset-0 overflow-hidden"
        data-ready={ready}
        aria-hidden="true"
      >
        {view.people.map((p) => {
          const key = personNodeKey(p.id);
          return (
            <div key={`decor-${key}`} ref={bind(`decor-${key}`, key)} className="mind-anchor">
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
            <div key={`decor-${n.id}`} ref={bind(`decor-${n.id}`, n.id)} className="mind-anchor">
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
      <div
        className="mind-layer pointer-events-none absolute inset-0 overflow-hidden"
        data-ready={ready}
        aria-live="polite"
      >
        {glowing.map(([id, start]) => (
          <div
            key={`glow-${id}-${start}`}
            ref={bind(`glow-${id}-${start}`, id)}
            className="mind-anchor"
          >
            <div className="mind-glow" />
          </div>
        ))}
        {floating.map((f) => (
          <div key={f.key} ref={bind(f.key, f.nodeId)} className="mind-anchor">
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
                {topIds.has(hoveredNode.id) && (
                  <>
                    <span className="text-[#5d6378]">·</span>
                    <span className="text-amber-300">among the itchiest</span>
                  </>
                )}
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
