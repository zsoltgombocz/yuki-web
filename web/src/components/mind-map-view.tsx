import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { neighbours, type MapKind, type MindMap } from '../lib/mind-map';
import { IconBubble, IconCheck, IconRefresh, IconSparkle, IconUsers } from './icons';

/*
 * The map itself: topic bubbles and links in one SVG, the nodes as buttons over it, all in one
 * layer that pans (drag) and zooms (wheel, pinch-free buttons). Only transforms change while
 * moving, so a thousand nodes stay smooth. Titles are her words: rendered as React text only.
 */

/** The mark inside a node of a kind. */
export function KindIcon({ kind, className }: { kind: MapKind; className?: string }): ReactNode {
  const c = className ?? 'size-[56%]';
  switch (kind) {
    case 'questions':
      return (
        <span className="y-nd-q" aria-hidden="true">
          ?
        </span>
      );
    case 'findings':
      return <IconSparkle className={c} />;
    case 'doing':
      return <IconRefresh className={c} />;
    case 'promises':
      return <IconCheck className={c} />;
    case 'opinions':
      return <IconBubble className={c} />;
    case 'people':
      return <IconUsers className={c} />;
  }
}

/** The view: where the map's origin is on screen, and how big. */
interface View {
  x: number;
  y: number;
  k: number;
}

const MIN_K = 0.2;
const MAX_K = 2.5;

/** The bubbles, links and nodes: drawn again only when the map or the light changes. */
const MapLayer = memo(function MapLayer({
  map,
  selected,
  lit,
  onSelect,
  onMore,
  moved,
}: {
  map: MindMap;
  selected: string | null;
  lit: ReadonlySet<string> | null;
  onSelect: (id: string) => void;
  /** "+N more" of a kind bubble: Find, filtered to that kind. */
  onMore: (kind: MapKind) => void;
  /** Whether the last press was a drag (then a click on a node is not a selection). */
  moved: () => boolean;
}) {
  const { minX, minY, maxX, maxY } = map.bounds;
  const w = maxX - minX;
  const h = maxY - minY;
  const pos = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map.nodes]);
  const [hovered, setHovered] = useState<string | null>(null);
  // The node in focus (hovered, else selected) shows all its links and its neighbours' names.
  const focus = hovered ?? selected;
  const near = useMemo(() => (focus !== null ? neighbours(map, focus) : null), [map, focus]);
  const faded = (id: string): boolean => lit !== null && !lit.has(id);
  return (
    <>
      <svg
        className="y-map-svg"
        width={w}
        height={h}
        viewBox={`${String(minX)} ${String(minY)} ${String(w)} ${String(h)}`}
        style={{ left: minX, top: minY }}
        aria-hidden="true"
      >
        {map.clusters.map((c) => (
          <circle key={c.id} className="y-map-blob" cx={c.x} cy={c.y} r={c.r} />
        ))}
        {map.edges.map((e) => {
          const on = focus !== null && (e.from === focus || e.to === focus);
          // Calm by default: only links inside a bubble; the rest while an end is in focus.
          if (e.far && !on) return null;
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (a === undefined || b === undefined) return null;
          return (
            <line
              key={e.key}
              className={`y-map-e${e.far ? ' far' : ''}${on ? ' on' : ''}${faded(e.from) || faded(e.to) ? ' dim' : ''}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
            />
          );
        })}
      </svg>
      {map.clusters.map((c) => (
        <span key={c.id} className="y-map-cl" style={{ left: c.x, top: c.y - c.r }}>
          {c.label}
          {c.kind !== null && c.more > 0 && (
            <button
              type="button"
              className="y-map-more"
              onClick={() => {
                if (c.kind !== null) onMore(c.kind);
              }}
            >
              +{c.more} more
            </button>
          )}
        </span>
      ))}
      {map.nodes.map((n) => (
        <button
          key={n.id}
          type="button"
          className={`y-nd${n.faded ? ' fade' : ''}${n.hot ? ' hot' : ''}${n.now || n.id === selected ? ' sel' : ''}${faded(n.id) ? ' dim' : ''}`}
          data-kind={n.kind}
          style={{ left: n.x, top: n.y, width: n.r * 2, height: n.r * 2 }}
          aria-label={`${n.title}${n.loop !== null ? `, asked ${String(n.loop)} times` : ''}`}
          aria-pressed={n.id === selected}
          onClick={() => {
            if (!moved()) onSelect(n.id);
          }}
          onPointerEnter={() => {
            setHovered(n.id);
          }}
          onPointerLeave={() => {
            setHovered((h) => (h === n.id ? null : h));
          }}
        >
          <KindIcon kind={n.kind} />
          {n.loop !== null && (
            <span className="y-nd-loop" aria-hidden="true">
              ↻ {n.loop}
            </span>
          )}
          <b className={n.label || near?.has(n.id) === true ? '' : 'q'}>{n.title}</b>
        </button>
      ))}
    </>
  );
});

/**
 * The map, fit to its box at first; the selected node and what it connects to stay lit. Panning
 * and zooming only move one layer (its transform is set directly, not re-rendered).
 */
export function MindMapView({
  map,
  selected,
  lit,
  focusId,
  rightInset = 0,
  onSelect,
  onMore,
}: {
  map: MindMap;
  selected: string | null;
  /** Nodes to keep lit (the selection and its neighbours); the rest fade. Null: all lit. */
  lit: ReadonlySet<string> | null;
  /** A node to bring into view (a Find hit, the node opened from a link). */
  focusId: string | null;
  /** The width the drawer covers on the right, to centre a node in what is left. */
  rightInset?: number;
  onSelect: (id: string) => void;
  onMore: (kind: MapKind) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const view = useRef<View | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(
    null,
  );
  const lastMoved = useRef(false);
  // Fit frames the topics; the kind bubbles further out are there to scroll to.
  const { minX, minY, maxX, maxY } = map.fitBounds;
  const w = maxX - minX;
  const h = maxY - minY;

  const apply = useCallback((v: View) => {
    view.current = v;
    if (layer.current !== null)
      layer.current.style.transform = `translate(${String(v.x)}px, ${String(v.y)}px) scale(${String(v.k)})`;
  }, []);

  const fit = useCallback(() => {
    const el = box.current;
    if (el === null) return;
    const bw = el.clientWidth;
    const bh = el.clientHeight;
    const k = Math.min(
      Math.max(Math.min((bw - 48) / Math.max(w, 1), (bh - 120) / Math.max(h, 1)), MIN_K),
      1.15,
    );
    apply({ k, x: (bw - w * k) / 2 - minX * k, y: (bh - h * k) / 2 + 40 - minY * k });
  }, [w, h, minX, minY, apply]);

  useLayoutEffect(() => {
    if (view.current === null) fit();
  }, [fit]);

  // A Find hit: centre it.
  useEffect(() => {
    if (focusId === null) return;
    const n = map.nodes.find((m) => m.id === focusId);
    const el = box.current;
    if (n === undefined || el === null) return;
    const k = Math.max(view.current?.k ?? 1, 0.9);
    const inset = el.clientWidth > 767 ? rightInset : 0;
    // On a phone the sheet covers the lower half: centre in the upper part.
    const h = el.clientWidth > 767 ? el.clientHeight : el.clientHeight * 0.45;
    apply({ k, x: (el.clientWidth - inset) / 2 - n.x * k, y: h / 2 - n.y * k });
  }, [focusId, map.nodes, apply, rightInset]);

  const zoomBy = useCallback(
    (f: number, cx?: number, cy?: number): void => {
      const el = box.current;
      const v = view.current;
      if (el === null || v === null) return;
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * f));
      const px = cx ?? el.clientWidth / 2;
      const py = cy ?? el.clientHeight / 2;
      apply({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k });
    },
    [apply],
  );

  // Wheel zoom around the pointer (passive: false so the page does not scroll).
  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [zoomBy]);

  const moved = useCallback(() => lastMoved.current, []);
  return (
    <div
      ref={box}
      className="y-map"
      onPointerDown={(e) => {
        if (e.button !== 0 || view.current === null) return;
        lastMoved.current = false;
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          vx: view.current.x,
          vy: view.current.y,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        const v = view.current;
        if (d === null || v === null) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        if (!d.moved) box.current?.setPointerCapture(e.pointerId);
        d.moved = true;
        lastMoved.current = true;
        apply({ k: v.k, x: d.vx + dx, y: d.vy + dy });
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <div ref={layer} className="y-map-layer">
        <MapLayer
          map={map}
          selected={selected}
          lit={lit}
          onSelect={onSelect}
          onMore={onMore}
          moved={moved}
        />
      </div>
      <div className="y-map-zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => {
            zoomBy(1.25);
          }}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => {
            zoomBy(0.8);
          }}
        >
          −
        </button>
        <button type="button" aria-label="Fit everything" onClick={fit}>
          ⤢
        </button>
      </div>
    </div>
  );
}
