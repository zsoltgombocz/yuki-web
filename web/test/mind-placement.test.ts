import { describe, expect, it } from 'vitest';
import { createLayoutState, handleLayoutMessage } from '../src/lib/mind-layout';
import {
  atLeast,
  boundingBox,
  boxCentre,
  boxSpan,
  entryPosition,
  entryPositions,
  fitCamera,
  initialPositions,
  isFinitePoint,
  isSettled,
  relativeMove,
  sectorPoint,
  settleIterations,
  shouldRefit,
  type Point,
} from '../src/lib/mind-placement';

const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const get = (m: ReadonlyMap<string, Point>, id: string): Point => {
  const p = m.get(id);
  if (p === undefined) throw new Error(`no position for ${id}`);
  return p;
};

describe('starting positions of a new graph', () => {
  const people = ['person|morgan', 'person|taylor'];
  const nodes = [
    { id: 'c1', type: 'curiosity', anchor: null },
    { id: 'c2', type: 'curiosity', anchor: null },
    { id: 'o1', type: 'opinion', anchor: null },
    { id: 'p1', type: 'project', anchor: 'person|morgan' },
    { id: 'h1', type: 'habit', anchor: null },
  ];
  const links = [{ from: 'h1', to: 'p1' }];

  it('places every node and person, the same way every time, never two on one point', () => {
    const a = initialPositions(people, nodes, links);
    const b = initialPositions([...people].reverse(), [...nodes].reverse(), links);
    expect(a.size).toBe(people.length + nodes.length);
    for (const [id, p] of a) {
      expect(isFinitePoint(p)).toBe(true);
      expect(b.get(id)).toEqual(p);
    }
    const points = [...a.values()];
    for (let i = 0; i < points.length; i++)
      for (let j = i + 1; j < points.length; j++) {
        const p = points[i];
        const q = points[j];
        if (p !== undefined && q !== undefined) expect(dist(p, q)).toBeGreaterThan(1);
      }
  });

  it('starts a node beside the person it is about, and a linked node beside its link', () => {
    const a = initialPositions(people, nodes, links);
    expect(dist(get(a, 'p1'), get(a, 'person|morgan'))).toBeLessThan(45);
    expect(dist(get(a, 'h1'), get(a, 'p1'))).toBeLessThan(35);
  });

  it('groups the types in their own sectors', () => {
    const c = sectorPoint('c1', 'curiosity');
    const c2 = sectorPoint('c2', 'curiosity');
    const o = sectorPoint('o1', 'opinion');
    const angle = (p: Point) => Math.atan2(p.y, p.x);
    const gap = (x: number, y: number) => {
      const d = Math.abs(x - y) % (2 * Math.PI);
      return Math.min(d, 2 * Math.PI - d);
    };
    expect(gap(angle(c), angle(c2))).toBeLessThan(gap(angle(c), angle(o)) + 0.6);
    expect(Math.hypot(c.x, c.y)).toBeGreaterThan(60);
    // An unknown type still gets a place.
    expect(isFinitePoint(sectorPoint('x', 'mystery'))).toBe(true);
  });
});

describe('where a new node enters a graph on screen', () => {
  const box = { minX: -100, minY: -100, maxX: 100, maxY: 100 };

  it('enters beside its neighbours, not at a random far spot', () => {
    const p = entryPosition('new', 'curiosity', [{ x: 50, y: 50 }], box);
    expect(dist(p, { x: 50, y: 50 })).toBeLessThan(20);
    expect(dist(p, { x: 50, y: 50 })).toBeGreaterThan(1);
    const between = entryPosition(
      'new',
      'curiosity',
      [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
      ],
      box,
    );
    expect(dist(between, { x: 20, y: 0 })).toBeLessThan(20);
  });

  it('with no neighbour, enters at the edge of the graph instead of on top of it', () => {
    const p = entryPosition('new', 'opinion', [], box);
    expect(dist(p, boxCentre(box))).toBeGreaterThan(boxSpan(box) / 2);
    expect(dist(p, boxCentre(box))).toBeLessThan(boxSpan(box));
    expect(entryPosition('new', 'opinion', [], box)).toEqual(p);
  });

  it('places a chain of newcomers next to what is already there, people first', () => {
    const placed = new Map<string, Point>([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 100, y: 0 }],
    ]);
    const out = entryPositions(
      [
        { id: 'n2', type: 'note', anchor: null },
        { id: 'n1', type: 'note', anchor: null },
        { id: 'person|morgan', type: 'person', anchor: null },
        { id: 'n3', type: 'spark', anchor: 'person|morgan' },
      ],
      [
        { from: 'n1', to: 'a' },
        { from: 'n2', to: 'n1' },
      ],
      placed,
    );
    expect(out.size).toBe(4);
    expect(dist(get(out, 'n1'), { x: 0, y: 0 })).toBeLessThan(20);
    expect(dist(get(out, 'n2'), get(out, 'n1'))).toBeLessThan(20);
    expect(dist(get(out, 'n3'), get(out, 'person|morgan'))).toBeLessThan(20);
    // The lone person starts at the graph's edge.
    expect(dist(get(out, 'person|morgan'), { x: 50, y: 0 })).toBeGreaterThan(50);
  });

  it('places the first node of an empty graph in its sector', () => {
    const out = entryPositions([{ id: 'n', type: 'habit', anchor: null }], [], new Map());
    expect(get(out, 'n')).toEqual(sectorPoint('n', 'habit'));
  });
});

describe('when the layout is at rest', () => {
  it('measures the largest move against the size of the graph', () => {
    expect(relativeMove([0, 0, 100, 0], [0, 0, 100, 0])).toBe(0);
    expect(relativeMove([0, 0, 100, 0], [0, 0, 110, 0])).toBeCloseTo(10 / 110);
    expect(relativeMove([0, 0], [0, 0, 1, 1])).toBe(1);
    expect(relativeMove([0, 0], [Number.NaN, 0])).toBe(1);
  });

  it('calls a step settled only when nothing visibly moves', () => {
    expect(isSettled(0)).toBe(true);
    expect(isSettled(0.001)).toBe(true);
    expect(isSettled(0.01)).toBe(false);
    expect(isSettled(0.02, 20)).toBe(true);
  });

  it('settles many iterations for a small graph and fewer for a big one', () => {
    expect(settleIterations(0)).toBe(800);
    expect(settleIterations(40)).toBe(800);
    expect(settleIterations(150)).toBe(400);
    expect(settleIterations(5000)).toBe(200);
  });
});

describe('framing with the camera', () => {
  it('boxes only real points', () => {
    expect(boundingBox([])).toBeNull();
    expect(
      boundingBox([
        { x: 1, y: 2 },
        { x: Number.NaN, y: 0 },
        { x: -3, y: 5 },
        { x: undefined, y: 1 },
      ]),
    ).toEqual({ minX: -3, minY: 2, maxX: 1, maxY: 5 });
  });

  it('never frames a zero-width box (a lone node)', () => {
    const b = atLeast({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 100);
    expect(b).toEqual({ minX: -45, minY: -45, maxX: 55, maxY: 55 });
    const wide = atLeast({ minX: 0, minY: 0, maxX: 300, maxY: 10 }, 100);
    expect(wide.maxX - wide.minX).toBe(300);
    expect(wide.maxY - wide.minY).toBe(100);
  });

  it('centres the box and zooms so its larger side fits, within the limits', () => {
    const limits = { minRatio: 0.05, maxRatio: 20 };
    const visible = { width: 1, height: 0.5 };
    expect(fitCamera({ minX: 0, minY: 0, maxX: 1, maxY: 0.5 }, visible, limits)).toEqual({
      x: 0.5,
      y: 0.25,
      ratio: 1,
    });
    const tall = fitCamera({ minX: 0.4, minY: 0, maxX: 0.6, maxY: 1 }, visible, limits);
    expect(tall.ratio).toBeCloseTo(2);
    expect(tall.x).toBeCloseTo(0.5);
    expect(fitCamera({ minX: 0, minY: 0, maxX: 0, maxY: 0 }, visible, limits).ratio).toBe(0.05);
    expect(fitCamera({ minX: 0, minY: 0, maxX: 1000, maxY: 1 }, visible, limits).ratio).toBe(20);
  });

  it('frames again when nodes leave the stage or the graph got small, unless the person moved', () => {
    const visible = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
    const fits = { minX: 100, minY: 100, maxX: 700, maxY: 500 };
    const leaves = { minX: -20, minY: 100, maxX: 700, maxY: 500 };
    const small = { minX: 390, minY: 290, maxX: 410, maxY: 310 };
    expect(shouldRefit(fits, visible, false)).toBe(false);
    expect(shouldRefit(leaves, visible, false)).toBe(true);
    expect(shouldRefit(small, visible, false)).toBe(true);
    expect(shouldRefit(leaves, visible, true)).toBe(false);
    expect(shouldRefit(null, visible, false)).toBe(false);
  });
});

describe('the layout worker', () => {
  const nodes = [
    { id: 'a', x: 0, y: 0, size: 5 },
    { id: 'b', x: 3, y: 1, size: 5 },
    { id: 'c', x: 1, y: 4, size: 5 },
    { id: 'd', x: -2, y: 2, size: 5 },
  ];
  const edges = [
    { s: 'a', t: 'b', w: 1 },
    { s: 'b', t: 'c', w: 1 },
    { s: 'c', t: 'd', w: 1 },
  ];

  it('settles a new graph in one go and says when it came to rest', () => {
    const state = createLayoutState(() => 0);
    handleLayoutMessage(state, { type: 'set', nodes, edges });
    const out = handleLayoutMessage(state, { type: 'settle', maxIterations: 800, budgetMs: 1000 });
    expect(out?.ids).toEqual(['a', 'b', 'c', 'd']);
    expect([...(out?.xy ?? [])].every(Number.isFinite)).toBe(true);
    expect(out?.settled).toBe(true);
    // At rest, a further gentle step barely moves anything.
    const step = handleLayoutMessage(state, { type: 'step', iterations: 2 });
    expect(step?.move ?? 1).toBeLessThan(0.01);
  });

  it('stops settling when its time budget runs out', () => {
    let t = 0;
    const state = createLayoutState(() => (t += 1000));
    handleLayoutMessage(state, { type: 'set', nodes, edges });
    const out = handleLayoutMessage(state, { type: 'settle', maxIterations: 2000, budgetMs: 500 });
    expect(out?.ids).toHaveLength(4);
  });

  it('keeps a pinned node where it was put, and lets it go again', () => {
    const state = createLayoutState(() => 0);
    handleLayoutMessage(state, {
      type: 'set',
      nodes: nodes.map((n) => (n.id === 'a' ? { ...n, fixed: true } : n)),
      edges,
    });
    const at = (out: ReturnType<typeof handleLayoutMessage>, i: number): Point => ({
      x: out?.xy[i * 2] ?? Number.NaN,
      y: out?.xy[i * 2 + 1] ?? Number.NaN,
    });
    let out = handleLayoutMessage(state, { type: 'step', iterations: 20 });
    expect(at(out, 0)).toEqual({ x: 0, y: 0 });
    expect(handleLayoutMessage(state, { type: 'pin', id: 'b', x: 50, y: 60, fixed: true })).toBe(
      null,
    );
    out = handleLayoutMessage(state, { type: 'step', iterations: 20 });
    expect(at(out, 1)).toEqual({ x: 50, y: 60 });
    handleLayoutMessage(state, { type: 'pin', id: 'b', x: 50, y: 60, fixed: false });
    out = handleLayoutMessage(state, { type: 'step', iterations: 20 });
    expect(at(out, 1)).not.toEqual({ x: 50, y: 60 });
    // Unknown nodes and non-numbers are ignored.
    expect(
      handleLayoutMessage(state, { type: 'pin', id: 'zz', x: Number.NaN, y: 0, fixed: true }),
    ).toBe(null);
  });

  it('spreads a graph of about fifty nodes wider than the smallest framed box, with room around each', () => {
    // The camera never frames less than 160 graph units (so a lone node is not blown up). A graph
    // that settles smaller than that sits in the middle of the stage with its nodes on top of
    // each other, which is how the graph looked crowded.
    const seeds = Array.from({ length: 48 }, (_, i) => ({
      id: `c${String(i).padStart(2, '0')}`,
      type: i < 44 ? 'curiosity' : 'note',
      anchor: i < 8 ? 'person|morgan' : null,
    }));
    const chain = seeds.slice(1, 30).map((n, i) => ({ from: n.id, to: seeds[i]?.id ?? 'c00' }));
    const start = initialPositions(['person|morgan'], seeds, chain);
    const state = createLayoutState(() => 0);
    handleLayoutMessage(state, {
      type: 'set',
      nodes: [...start].map(([id, p], i) => ({ id, ...p, size: 4 + (i % 8) * 2 })),
      edges: [
        ...chain.map((l) => ({ s: l.from, t: l.to, w: 0.6 })),
        ...seeds
          .filter((n) => n.anchor !== null)
          .map((n) => ({ s: n.id, t: 'person|morgan', w: 0.5 })),
      ],
    });
    const out = handleLayoutMessage(state, {
      type: 'settle',
      maxIterations: settleIterations(49),
      budgetMs: 1e9,
    });
    const points: Point[] = [];
    for (let i = 0; i < (out?.ids.length ?? 0); i++)
      points.push({ x: out?.xy[i * 2] ?? Number.NaN, y: out?.xy[i * 2 + 1] ?? Number.NaN });
    const box = boundingBox(points);
    if (box === null) throw new Error('no positions');
    const span = boxSpan(box);
    expect(span).toBeGreaterThan(160);
    expect(span).toBeLessThan(1000);
    // Every node keeps a neighbour-free circle of at least 4 % of the graph's width.
    for (const [i, p] of points.entries()) {
      const nearest = Math.min(...points.filter((_, j) => j !== i).map((q) => dist(p, q)));
      expect(nearest / span).toBeGreaterThan(0.04);
    }
  });

  it('reports a lone node as settled without moving it', () => {
    const state = createLayoutState(() => 0);
    handleLayoutMessage(state, {
      type: 'set',
      nodes: [{ id: 'a', x: 7, y: 8, size: 5 }],
      edges: [],
    });
    const out = handleLayoutMessage(state, { type: 'step', iterations: 2 });
    expect([...(out?.xy ?? [])]).toEqual([7, 8]);
    expect(out?.settled).toBe(true);
  });
});
