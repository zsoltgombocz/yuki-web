import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import {
  applyLiveEvent,
  areaPaths,
  changeSummary,
  compartmentOptions,
  compositeOver,
  contrastRatio,
  createMindStore,
  createReplay,
  drawerText,
  edgeKey,
  edgeSize,
  graphAt,
  GRAPH_LABELS,
  GRAPH_SIZING,
  hoverCardPosition,
  itchiest,
  ITCHIEST_COUNT,
  inCompartment,
  initialOf,
  isMindUnsupported,
  labelText,
  loadEventLog,
  MIND_BACKGROUND,
  MIND_LABELS,
  MIND_STAGE,
  mindCounter,
  mergeNodeDetail,
  mergeThoughts,
  mindEventSchema,
  mindGraphSchema,
  mindNodeDetailSchema,
  mixColor,
  modelFromGraph,
  NO_FILTERS,
  isLiveNode,
  parseColor,
  nodeDecor,
  nodeMatches,
  nodeSize,
  nodeStrength,
  nodeVisual,
  PULL_SCALE,
  pullSize,
  pullStrength,
  recency,
  relativeTime,
  replayTicks,
  revisionsOf,
  scoreHistory,
  scoreSeries,
  seedPosition,
  seriesCoords,
  sortNodes,
  sparklinePoints,
  thoughtsOnDay,
  typeStyle,
  viewOf,
  visibilityLabel,
  type MindEdge,
  type MindEvent,
  type MindGraph,
  type MindNode,
  type Thought,
} from '../src/lib/mind';
import {
  createLayoutState,
  handleLayoutMessage,
  layoutLinkCount,
  layoutLinkWeight,
  MAX_NODE_PX,
  MIND_FORCES,
  sizeMass,
} from '../src/lib/mind-layout';
import { parseMindSse } from '../src/lib/mind-stream';

const MORGAN = 'discord:100';
const TAYLOR = 'discord:200';
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const iso = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString();

const node = (over: Partial<MindNode> = {}): MindNode => ({
  id: 'n1',
  type: 'curiosity',
  title: 'Why do cats purr?',
  body: 'Is it only contentment?',
  status: 'open',
  score: 0.6,
  data: { question: 'Why do cats purr?' },
  visibility: { kind: 'public' },
  origin: 'thought',
  personId: null,
  createdAt: iso(0),
  updatedAt: iso(30),
  lastTouchedAt: iso(30),
  ...over,
});

const edge = (over: Partial<MindEdge> = {}): MindEdge => ({
  id: 'e1',
  from: 'n2',
  to: 'n1',
  kind: 'spawned_from',
  uses: 3,
  visibility: { kind: 'public' },
  createdAt: iso(20),
  lastUsedAt: iso(25),
  ...over,
});

let nextId = 1;
const event = (over: Partial<MindEvent> = {}): MindEvent => ({
  id: nextId++,
  ts: iso(0),
  nodeId: 'n1',
  type: 'created',
  data: {},
  runId: null,
  visibility: { kind: 'public' },
  ...over,
});

const thought = (over: Partial<Thought> = {}): Thought => ({
  id: 't1',
  ts: iso(40),
  text: 'Purring might heal bones.',
  mood: 'curious',
  nodeIds: ['n1'],
  runId: null,
  visibility: { kind: 'public' },
  ...over,
});

/** A small history: n1 created, its itch rises, n2 spawned from it, a thought, n1 answered. */
function history(): { current: MindGraph; events: MindEvent[] } {
  nextId = 1;
  const events = [
    event({
      ts: iso(0),
      data: { type: 'curiosity', title: 'Why do cats purr', status: 'open', score: 0.3 },
    }),
    event({
      ts: iso(10),
      type: 'score',
      data: { score: 0.8, prev: { score: 0.3 }, reason: 'itch' },
    }),
    event({
      ts: iso(20),
      nodeId: 'n2',
      data: { type: 'spark', title: 'Purring frequencies', status: 'open', score: null },
      visibility: { kind: 'private', audience: [MORGAN] },
    }),
    event({
      ts: iso(20),
      nodeId: 'n2',
      type: 'linked',
      data: { to: 'n1', kind: 'spawned_from' },
      visibility: { kind: 'private', audience: [MORGAN] },
    }),
    event({
      ts: iso(25),
      nodeId: 'gone',
      data: { type: 'note', title: 'deleted later', status: 'open', score: null },
    }),
    event({
      ts: iso(40),
      type: 'thought',
      data: { thought: 't1', nodes: ['n1'] },
      thought: thought(),
    }),
    event({
      ts: iso(50),
      type: 'updated',
      data: {
        title: 'Why do cats purr?',
        status: 'answered',
        prev: { title: 'Why do cats purr', status: 'open' },
        reason: 'research found it',
      },
      runId: 'run-1',
    }),
  ];
  const current: MindGraph = {
    at: iso(60),
    nodes: [
      node({ status: 'answered', score: 0.8, updatedAt: iso(50), lastTouchedAt: iso(50) }),
      node({
        id: 'n2',
        type: 'spark',
        title: 'Purring frequencies',
        body: '25 to 150 Hz',
        score: null,
        personId: MORGAN,
        visibility: { kind: 'private', audience: [MORGAN] },
        createdAt: iso(20),
        updatedAt: iso(20),
        lastTouchedAt: iso(20),
      }),
    ],
    edges: [edge()],
    people: [{ id: MORGAN, name: 'Morgan' }],
    lastEventId: events.length,
  };
  return { current, events };
}

describe('mind contract mirror', () => {
  it('parses a graph, an event and a node detail, ignoring unknown fields', () => {
    const { current, events } = history();
    expect(mindGraphSchema.parse({ ...current, extra: 1 }).nodes).toHaveLength(2);
    expect(mindEventSchema.parse({ ...events[5], newField: true }).thought?.text).toBe(
      'Purring might heal bones.',
    );
    const detail = mindNodeDetailSchema.parse({
      node: current.nodes[0],
      events,
      edges: current.edges,
      thoughts: [thought()],
      runs: [{ runId: 'run-1', at: iso(50), costUsd: 0.0042 }],
    });
    expect(detail.runs[0]?.costUsd).toBe(0.0042);
    expect(
      mindGraphSchema.safeParse({
        ...current,
        nodes: [{ ...current.nodes[0], visibility: { kind: 'secret' } }],
      }).success,
    ).toBe(false);
  });

  it('treats 404 and 503 from the graph as a core without the mind API', () => {
    expect(isMindUnsupported(new ApiError(404, 'not_found', 'not found'))).toBe(true);
    expect(isMindUnsupported(new ApiError(503, 'unavailable', 'off'))).toBe(true);
    expect(isMindUnsupported(new ApiError(500, 'internal', 'boom'))).toBe(false);
    expect(isMindUnsupported(new Error('network'))).toBe(false);
  });

  it('parses only `mind` events of the stream', () => {
    const e = event({ id: 9, type: 'score', data: { score: 0.5 } });
    expect(parseMindSse({ id: '9', event: 'mind', data: JSON.stringify(e) })?.id).toBe(9);
    expect(parseMindSse({ id: '9', event: 'log', data: JSON.stringify(e) })).toBeNull();
    expect(parseMindSse({ id: null, event: 'mind', data: '{not json' })).toBeNull();
    expect(parseMindSse({ id: null, event: 'mind', data: '{"id":"x"}' })).toBeNull();
  });
});

describe('live events', () => {
  const base = (): MindGraph => ({
    at: iso(0),
    nodes: [node()],
    edges: [],
    people: [],
    lastEventId: 10,
  });

  it('adds a created node and asks for its full detail', () => {
    const model = modelFromGraph(base());
    const change = applyLiveEvent(
      model,
      event({
        id: 11,
        nodeId: 'n9',
        ts: iso(5),
        data: { type: 'opinion', title: 'Rain is cozy', status: 'held', score: 0.7 },
        visibility: { kind: 'private', audience: [TAYLOR] },
      }),
    );
    expect(change).toMatchObject({ touched: 'n9', addedNode: 'n9', missing: ['n9'] });
    expect(model.nodes.get('n9')).toMatchObject({
      type: 'opinion',
      title: 'Rain is cozy',
      status: 'held',
      score: 0.7,
      visibility: { kind: 'private', audience: [TAYLOR] },
      createdAt: iso(5),
      lastTouchedAt: iso(5),
    });
    expect(model.lastEventId).toBe(11);
  });

  it('updates score, status and fields in place, and keeps the rest', () => {
    const model = modelFromGraph(base());
    applyLiveEvent(
      model,
      event({ id: 11, type: 'score', ts: iso(7), data: { score: 0.9, prev: { score: 0.6 } } }),
    );
    expect(model.nodes.get('n1')).toMatchObject({
      score: 0.9,
      lastTouchedAt: iso(7),
      body: 'Is it only contentment?',
    });
    applyLiveEvent(
      model,
      event({ id: 12, type: 'status', ts: iso(8), data: { status: 'dropped' } }),
    );
    expect(model.nodes.get('n1')?.status).toBe('dropped');
    applyLiveEvent(
      model,
      event({
        id: 13,
        type: 'updated',
        ts: iso(9),
        data: { body: 'new body', score: null, data: { topic: 'cats' } },
      }),
    );
    expect(model.nodes.get('n1')).toMatchObject({
      body: 'new body',
      score: null,
      data: { topic: 'cats' },
    });
  });

  it('ignores events it already applied (a resumed stream)', () => {
    const model = modelFromGraph(base());
    const change = applyLiveEvent(model, event({ id: 10, type: 'score', data: { score: 0.1 } }));
    expect(change.touched).toBeNull();
    expect(model.nodes.get('n1')?.score).toBe(0.6);
  });

  it('adds a link once and asks for a target it does not know', () => {
    const model = modelFromGraph(base());
    const e = event({ id: 11, type: 'linked', ts: iso(3), data: { to: 'n7', kind: 'related_to' } });
    const change = applyLiveEvent(model, e);
    const key = edgeKey({ from: 'n1', to: 'n7', kind: 'related_to' });
    expect(change.addedEdge).toBe(key);
    expect(change.missing).toEqual(['n7']);
    expect(model.edges.get(key)).toMatchObject({
      from: 'n1',
      to: 'n7',
      uses: 0,
      createdAt: iso(3),
    });
    expect(applyLiveEvent(model, { ...e, id: 12 }).addedEdge).toBeNull();
  });

  it('passes a thought through without touching its node', () => {
    const model = modelFromGraph(base());
    const change = applyLiveEvent(
      model,
      event({ id: 11, type: 'thought', ts: iso(99), data: { thought: 't1' }, thought: thought() }),
    );
    expect(change.thought?.text).toBe('Purring might heal bones.');
    expect(model.nodes.get('n1')?.lastTouchedAt).toBe(iso(30));
    expect(model.nodes.get('n1')?.updatedAt).toBe(iso(99));
  });

  it('asks for a node it has never seen instead of inventing it', () => {
    const model = modelFromGraph(base());
    const change = applyLiveEvent(
      model,
      event({ id: 11, nodeId: 'n5', type: 'score', data: { score: 1 } }),
    );
    expect(change.missing).toEqual(['n5']);
    expect(model.nodes.has('n5')).toBe(false);
  });

  it('merges a fetched node with its links and person', () => {
    const model = modelFromGraph(base());
    mergeNodeDetail(model, { node: node({ id: 'n2', personId: MORGAN }), edges: [edge()] });
    expect(model.nodes.get('n2')?.personId).toBe(MORGAN);
    expect(model.edges.has(edgeKey(edge()))).toBe(true);
    expect(model.people.get(MORGAN)).toBe(MORGAN);
  });

  it('the store hands out a new snapshot per change', () => {
    const store = createMindStore();
    const empty = store.snapshot();
    expect(store.apply(event()).touched).toBeNull();
    store.load(base());
    const loaded = store.snapshot();
    expect(loaded).not.toBe(empty);
    expect(loaded.model?.nodes.size).toBe(1);
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.apply(event({ id: 11, type: 'score', data: { score: 0.2 } }));
    expect(calls).toBe(1);
    expect(store.snapshot()).not.toBe(loaded);
    expect(store.snapshot().model).toBe(loaded.model);
    off();
    store.name([{ id: MORGAN, name: 'Morgan' }]);
    expect(calls).toBe(1);
    expect(store.snapshot().model?.people.get(MORGAN)).toBe('Morgan');
  });
});

describe('replay', () => {
  it('rebuilds the past exactly like the core: event values over the current node', () => {
    const { current, events } = history();
    const at15 = graphAt(current, events, iso(15));
    expect(at15.nodes).toHaveLength(1);
    expect(at15.nodes[0]).toMatchObject({
      title: 'Why do cats purr',
      status: 'open',
      score: 0.8,
      body: 'Is it only contentment?',
      lastTouchedAt: iso(10),
    });
    expect(at15.edges).toEqual([]);

    const at45 = graphAt(current, events, iso(45));
    expect(at45.nodes.map((n) => n.id).sort()).toEqual(['n1', 'n2']);
    // A node no longer in the current graph is skipped; a thought does not touch its node.
    expect(at45.nodes.find((n) => n.id === 'n1')?.lastTouchedAt).toBe(iso(10));
    expect(at45.edges.map((e) => e.id)).toEqual(['e1']);
    expect(at45.nodes.find((n) => n.id === 'n2')).toMatchObject({
      score: null,
      body: '25 to 150 Hz',
      personId: MORGAN,
      visibility: { kind: 'private', audience: [MORGAN] },
    });

    const end = graphAt(current, events, iso(60));
    expect(end.nodes.find((n) => n.id === 'n1')).toMatchObject({
      title: 'Why do cats purr?',
      status: 'answered',
      lastTouchedAt: iso(50),
    });
  });

  it('steps forward incrementally, reports what appeared, and rebuilds when moving back', () => {
    const { current, events } = history();
    const r = createReplay(current, events);
    expect(r.at).toBeNull();
    expect(r.seek(1).nodes.get('n1')?.score).toBe(0.3);
    expect(r.lastStep.addedNodes).toEqual(['n1']);
    r.seek(4);
    expect(r.lastStep.addedNodes).toEqual(['n2']);
    expect(r.lastStep.addedEdges).toEqual([edgeKey(edge())]);
    expect(r.at).toBe(iso(20));
    expect(r.model.edges.size).toBe(1);

    const end = r.seek(999);
    expect(r.index).toBe(events.length);
    expect(end.nodes.get('n1')?.status).toBe('answered');

    const back = r.seek(2);
    expect(r.index).toBe(2);
    expect(back.nodes.size).toBe(1);
    expect(back.edges.size).toBe(0);
    expect(back.nodes.get('n1')?.score).toBe(0.8);
    expect(r.seek(-5).nodes.size).toBe(0);
  });

  it('loads the event log page by page and stops at the cap', async () => {
    const pages: number[] = [];
    const page = (after: number) => {
      pages.push(after);
      const items = Array.from({ length: 3 }, (_, i) => event({ id: after + i + 1 }));
      return Promise.resolve({ items, nextAfter: after + 3 < 9 ? after + 3 : null });
    };
    const all = await loadEventLog(page, 100);
    expect(all.capped).toBe(false);
    expect(all.events.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(pages).toEqual([0, 3, 6]);
    const capped = await loadEventLog(page, 5);
    expect(capped.capped).toBe(true);
    expect(capped.events).toHaveLength(5);
    const exact = await loadEventLog(page, 9);
    expect(exact).toMatchObject({ capped: false });
  });
});

describe('filters, compartments and looks', () => {
  const now = Date.parse(iso(60));
  const pub = node();
  const priv = node({
    id: 'n2',
    type: 'spark',
    title: 'Purring frequencies',
    visibility: { kind: 'private', audience: [MORGAN, TAYLOR] },
  });
  const people = new Map([[MORGAN, 'Morgan']]);

  it('shows only what is live unless finished nodes are asked for', () => {
    const dropped = node({ id: 'n3', status: 'dropped' });
    const answered = node({ id: 'n4', status: 'answered' });
    const unknown = node({ id: 'n5', status: 'something_new' });
    expect(nodeMatches(pub, NO_FILTERS, now)).toBe(true);
    expect(nodeMatches(dropped, NO_FILTERS, now)).toBe(false);
    expect(nodeMatches(answered, NO_FILTERS, now)).toBe(false);
    expect(nodeMatches(unknown, NO_FILTERS, now)).toBe(true);
    expect(nodeMatches(dropped, { ...NO_FILTERS, showFinished: true }, now)).toBe(true);
    expect(isLiveNode({ status: 'needs_person' })).toBe(true);
    expect(isLiveNode({ status: 'fulfilled' })).toBe(false);
  });

  it('filters by type, compartment, touch time and title', () => {
    expect(nodeMatches(pub, NO_FILTERS, now)).toBe(true);
    expect(nodeMatches(pub, { ...NO_FILTERS, types: ['spark'] }, now)).toBe(false);
    expect(nodeMatches(priv, { ...NO_FILTERS, compartment: { kind: 'public' } }, now)).toBe(false);
    expect(
      nodeMatches(priv, { ...NO_FILTERS, compartment: { kind: 'person', id: TAYLOR } }, now),
    ).toBe(true);
    expect(
      nodeMatches(pub, { ...NO_FILTERS, compartment: { kind: 'person', id: TAYLOR } }, now),
    ).toBe(false);
    expect(nodeMatches(pub, { ...NO_FILTERS, search: '  CATS ' }, now)).toBe(true);
    expect(nodeMatches(pub, { ...NO_FILTERS, search: 'dogs' }, now)).toBe(false);
    const later = now + 2 * 86_400_000;
    expect(nodeMatches(pub, { ...NO_FILTERS, touchedWithin: '24h' }, later)).toBe(false);
    expect(nodeMatches(pub, { ...NO_FILTERS, touchedWithin: '7d' }, later)).toBe(true);
    expect(inCompartment({ kind: 'public' }, { kind: 'all' })).toBe(true);
  });

  it('names compartments by person, falling back to the id', () => {
    expect(visibilityLabel({ kind: 'public' }, people)).toBe('public');
    expect(visibilityLabel(priv.visibility, people)).toBe(`private · Morgan, ${TAYLOR}`);
    const options = compartmentOptions([pub, priv], people);
    expect(options.map((o) => o.label)).toEqual([
      'All compartments',
      'Public',
      `Private with ${TAYLOR}`,
      'Private with Morgan',
    ]);
    expect(options[3]?.value).toBe(`person:${MORGAN}`);
  });

  it('shows only links between shown nodes, and the people shown nodes are about', () => {
    const model = modelFromGraph({
      at: iso(60),
      nodes: [pub, { ...priv, personId: MORGAN }],
      edges: [edge()],
      people: [{ id: MORGAN, name: 'Morgan' }],
      lastEventId: 1,
    });
    const all = viewOf(model, NO_FILTERS, now);
    expect(all.edges).toHaveLength(1);
    expect(all.people).toEqual([{ id: MORGAN, name: 'Morgan' }]);
    const onlyPublic = viewOf(model, { ...NO_FILTERS, compartment: { kind: 'public' } }, now);
    expect(onlyPublic.nodes.map((n) => n.id)).toEqual(['n1']);
    expect(onlyPublic.edges).toEqual([]);
    expect(onlyPublic.people).toEqual([]);
  });

  it('colours by type, sizes by score and fades with age', () => {
    expect(typeStyle('curiosity').color).toBe('#f5b83d');
    expect(typeStyle('something new')).toBe(typeStyle('note'));
    expect(mixColor('#ffffff', '#000000', 1)).toBe('#ffffff');
    expect(mixColor('#ffffff', '#000000', 0)).toBe('#000000');
    expect(mixColor('#ff0000', '#000000', 0.5)).toBe('#800000');
    expect(recency(iso(60), now)).toBeCloseTo(1);
    expect(recency(iso(60), now + 365 * 86_400_000)).toBeCloseTo(0.5);
    expect(nodeSize(1)).toBeGreaterThan(nodeSize(0.5));
    expect(nodeSize(null)).toBeGreaterThan(nodeSize(0));
    expect(edgeSize(10)).toBeGreaterThan(edgeSize(1));
    // A fresh curiosity at full itch shows its full colour; age and a lower itch fade it.
    const fresh = nodeVisual({ type: 'curiosity', score: 1, lastTouchedAt: iso(60) }, now);
    const old = nodeVisual({ type: 'curiosity', score: 1, lastTouchedAt: iso(-60 * 24 * 30) }, now);
    expect(fresh.color).toBe('#f5b83d');
    expect(old.color).not.toBe(fresh.color);
    expect(fresh.shape).toBe('circle');
    expect(seedPosition('n1')).toEqual(seedPosition('n1'));
    expect(seedPosition('n1')).not.toEqual(seedPosition('n2'));
  });

  it('shows the itch at a glance: size and brightness by score, dimmed a little by age', () => {
    const now = Date.parse(iso(60));
    const longAgo = iso(-60 * 24 * 365);
    // Size grows linearly from 4 px to 18 px over the whole score range.
    expect(pullSize(0)).toBe(PULL_SCALE.minSize);
    expect(pullSize(1)).toBe(PULL_SCALE.maxSize);
    expect(pullSize(0.4)).toBeCloseTo(9.6);
    expect(pullSize(1) / pullSize(0.1)).toBeGreaterThan(3);
    expect(pullSize(2)).toBe(pullSize(1));
    expect(pullSize(-1)).toBe(pullSize(0));
    expect(pullSize(null)).toBe(pullSize(PULL_SCALE.noScore));
    // Brightness: itch 0.1 shows at about a third, itch 1 in full.
    expect(pullStrength(0.1)).toBeCloseTo(0.35, 2);
    expect(pullStrength(1)).toBe(1);
    expect(pullStrength(Number.NaN)).toBe(pullStrength(null));
    const c = (score: number | null, touched: string) =>
      nodeStrength({ type: 'curiosity', score, lastTouchedAt: touched }, now);
    expect(c(1, iso(60))).toBeCloseTo(1);
    expect(c(1, longAgo)).toBeCloseTo(PULL_SCALE.ageFloor);
    expect(c(0.1, iso(60))).toBeCloseTo(0.35, 2);
    // An itchy old question stays far brighter than a faint fresh one.
    expect(c(1, longAgo)).toBeGreaterThan(2 * c(0.1, iso(60)));
    expect(c(0.1, longAgo)).toBeLessThan(c(0.1, iso(60)));
    // Opinions (confidence) and habits (strength) use the same scale.
    const opinion = nodeVisual({ type: 'opinion', score: 0.2, lastTouchedAt: iso(60) }, now);
    expect(opinion.size).toBeCloseTo(pullSize(0.2));
    expect(nodeVisual({ type: 'habit', score: 1, lastTouchedAt: iso(60) }, now).size).toBe(18);
    // Notes, projects and sparks keep their own small size and fade by age only.
    const note = nodeVisual({ type: 'note', score: null, lastTouchedAt: iso(60) }, now);
    expect(note.size).toBeCloseTo(nodeSize(null) * typeStyle('note').scale);
    expect(note.color).toBe(typeStyle('note').color);
    expect(nodeStrength({ type: 'project', score: 0, lastTouchedAt: longAgo }, now)).toBeCloseTo(
      0.5,
    );
    // The faded colour sits between the stage and the type colour.
    const faint = nodeVisual({ type: 'curiosity', score: 0.1, lastTouchedAt: iso(60) }, now);
    expect(faint.color).toBe(mixColor('#f5b83d', MIND_BACKGROUND, pullStrength(0.1)));
  });

  it('names the three itchiest open curiosities: where to start', () => {
    const c = (id: string, score: number | null, over: Partial<MindNode> = {}) =>
      node({ id, score, ...over });
    const nodes = [
      c('low', 0.2),
      c('top', 0.95),
      c('answered', 0.99, { status: 'answered' }),
      c('dropped', 0.98, { status: 'dropped' }),
      c('opinion', 1, { type: 'opinion' }),
      c('none', null),
      c('mid-old', 0.7, { lastTouchedAt: iso(1) }),
      c('mid-new', 0.7, { lastTouchedAt: iso(2) }),
      c('next', 0.6),
    ];
    expect(ITCHIEST_COUNT).toBe(3);
    expect(itchiest(nodes)).toEqual(['top', 'mid-new', 'mid-old']);
    expect(itchiest(nodes, 1)).toEqual(['top']);
    expect(itchiest(nodes, 0)).toEqual([]);
    expect(itchiest([c('only', 0.1)])).toEqual(['only']);
    expect(itchiest([])).toEqual([]);
  });

  it('sorts the list by any column', () => {
    const a = node({ id: 'a', title: 'beta', score: 0.2, lastTouchedAt: iso(1) });
    const b = node({ id: 'b', title: 'Alpha', score: null, lastTouchedAt: iso(2) });
    const c = node({ id: 'c', title: 'gamma', score: 0.9, lastTouchedAt: iso(3) });
    expect(sortNodes([a, b, c], 'title', 'asc').map((n) => n.id)).toEqual(['b', 'a', 'c']);
    expect(sortNodes([a, b, c], 'score', 'desc').map((n) => n.id)).toEqual(['c', 'a', 'b']);
    expect(sortNodes([a, b, c], 'lastTouchedAt', 'desc').map((n) => n.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('node detail', () => {
  it('draws the score over time and lists revisions newest first with reasons', () => {
    const { events, current } = history();
    const n1 = events.filter((e) => e.nodeId === 'n1');
    const series = scoreSeries(current.nodes[0] ?? node(), n1, Date.parse(iso(60)));
    expect(series.map((p) => p.v)).toEqual([0.3, 0.8, 0.8]);
    const points = sparklinePoints(series, 100, 20);
    expect(points.split(' ')).toHaveLength(3);
    expect(points.startsWith('0.0,14.0')).toBe(true);
    expect(sparklinePoints([], 100, 20)).toBe('');

    const revisions = revisionsOf(n1);
    expect(revisions.map((r) => r.type)).toEqual(['updated', 'score', 'created']);
    expect(revisions[0]).toMatchObject({
      reason: 'research found it',
      runId: 'run-1',
      changes: [
        { field: 'title', from: 'Why do cats purr', to: 'Why do cats purr?' },
        { field: 'status', from: 'open', to: 'answered' },
      ],
    });
    expect(revisions[1]?.changes).toEqual([{ field: 'score', from: 0.3, to: 0.8 }]);
  });

  it('merges thoughts newest first without duplicates', () => {
    const merged = mergeThoughts(
      [thought({ id: 'b', ts: iso(2) })],
      [
        thought({ id: 'a', ts: iso(1) }),
        thought({ id: 'b', ts: iso(2) }),
        thought({ id: 'c', ts: iso(3) }),
      ],
    );
    expect(merged.map((t) => t.id)).toEqual(['c', 'b', 'a']);
    expect(mergeThoughts(merged, [], 2)).toHaveLength(2);
  });
});

describe('layout worker', () => {
  it('lays out the graph with ForceAtlas2 and returns finite positions in order', () => {
    const state = createLayoutState(() => 0);
    expect(
      handleLayoutMessage(state, {
        type: 'set',
        nodes: [
          { id: 'a', x: 0, y: 0, size: 5 },
          { id: 'b', x: 1, y: 0, size: 5 },
          { id: 'c', x: 0, y: 1, size: 5 },
        ],
        edges: [
          { s: 'a', t: 'b', w: 1 },
          { s: 'b', t: 'a', w: 2 },
          { s: 'a', t: 'missing', w: 1 },
          { s: 'c', t: 'c', w: 1 },
        ],
      }),
    ).toBeNull();
    expect(layoutLinkCount(state)).toBe(1);
    expect(layoutLinkWeight(state, 'a', 'b')).toBe(3);
    const out = handleLayoutMessage(state, { type: 'step', iterations: 20 });
    expect(out?.ids).toEqual(['a', 'b', 'c']);
    expect(out?.xy).toHaveLength(6);
    expect([...(out?.xy ?? [])].every(Number.isFinite)).toBe(true);
    expect([...(out?.xy ?? [])]).not.toEqual([0, 0, 1, 0, 0, 1]);
    expect(
      handleLayoutMessage(
        createLayoutState(() => 0),
        { type: 'step', iterations: 5 },
      )?.ids,
    ).toEqual([]);
  });
});

describe('the stage and the camera', () => {
  it('sizes nodes in screen pixels, so a lone node stays a small dot and not the whole stage', () => {
    // Sigma measures sizes in graph units by default: one node makes the graph one unit wide,
    // and a size of 12 then covered the stage in the node's colour.
    expect(GRAPH_SIZING.itemSizesReference).toBe('screen');
    expect(GRAPH_SIZING.autoRescaleContent).toBe('nodes');
    expect(GRAPH_SIZING.autoRescale).toBe(true);
    for (const s of [0, 0.5, 1, null]) {
      expect(nodeSize(s)).toBeGreaterThan(3);
      expect(nodeSize(s)).toBeLessThanOrEqual(16);
    }
  });

  it('names only the biggest node of each wide area at the default zoom', () => {
    // Labels are up to about 200 px wide: the grid cells are wide and small nodes wait for a zoom.
    expect(GRAPH_LABELS.labelGridCellSize).toBeGreaterThanOrEqual(150);
    expect(GRAPH_LABELS.labelRenderedSizeThreshold).toBeGreaterThan(pullSize(0.1));
    expect(GRAPH_LABELS.labelRenderedSizeThreshold).toBeLessThan(pullSize(0.5));
  });

  it('gives the layout room: strong repulsion, and more mass for bigger nodes', () => {
    expect(MIND_FORCES.scalingRatio).toBeGreaterThanOrEqual(100);
    expect(sizeMass(MAX_NODE_PX)).toBe(1 + MIND_FORCES.sizeMass);
    expect(sizeMass(MAX_NODE_PX * 3)).toBe(sizeMass(MAX_NODE_PX));
    expect(sizeMass(4)).toBeLessThan(sizeMass(12));
    expect(sizeMass(0)).toBe(1);
    expect(sizeMass(Number.NaN)).toBe(1);
  });

  it('keeps the stage colour fixed, apart from any theme', () => {
    expect(MIND_STAGE.background).toBe('#0b0d14');
    expect(MIND_BACKGROUND).toBe(MIND_STAGE.background);
  });

  it('decorates private, fresh, archived and answered nodes', () => {
    const now = Date.parse(iso(120));
    expect(nodeDecor(node({ lastTouchedAt: iso(100) }), now)).toEqual({
      private: false,
      recent: true,
      hollow: false,
      answered: false,
    });
    const d = nodeDecor(
      node({
        status: 'answered',
        visibility: { kind: 'private', audience: [MORGAN] },
        lastTouchedAt: iso(-100),
      }),
      now,
    );
    expect(d).toEqual({ private: true, recent: false, hollow: false, answered: true });
    expect(nodeDecor(node({ status: 'dropped' }), now).hollow).toBe(true);
    expect(nodeDecor(node({ type: 'opinion', status: 'answered' }), now).answered).toBe(false);
  });

  it('shortens only canvas labels, with an ellipsis', () => {
    expect(labelText('When someone edits my persona, is the me that answers still the same?')).toBe(
      'When someone edits my persona,…',
    );
    expect(labelText('Short')).toBe('Short');
    expect(labelText('  ')).toBe('(untitled)');
    expect(labelText('x'.repeat(32))).toHaveLength(32);
    expect(initialOf(' zsolt')).toBe('Z');
    expect(initialOf('')).toBe('?');
  });
});

describe('node labels on the stage', () => {
  const rgba = (c: string) => {
    const p = parseColor(c);
    if (p === null) throw new Error(`unreadable colour ${c}`);
    return p;
  };
  const stage = rgba(MIND_STAGE.background);
  const text = rgba(MIND_LABELS.text);

  it('reads the colours sigma is given', () => {
    expect(parseColor('#0b0d14')).toEqual({ r: 11, g: 13, b: 20, a: 1 });
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('rgba(20, 22, 32, 0.85)')).toEqual({ r: 20, g: 22, b: 32, a: 0.85 });
    expect(parseColor('rgb(1,2,3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    expect(parseColor('white')).toBeNull();
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 0.5 }, { r: 0, g: 0, b: 255, a: 1 })).toEqual({
      r: 127.5,
      g: 0,
      b: 127.5,
      a: 1,
    });
    expect(contrastRatio(rgba('#000'), rgba('#fff'))).toBeCloseTo(21);
    expect(contrastRatio(rgba('#777'), rgba('#777'))).toBeCloseTo(1);
  });

  it('draws the hovered and selected label on a dark pill, never a white box', () => {
    const pill = compositeOver(rgba(MIND_LABELS.focus.color), stage);
    // Dark: the pill stays close to the stage colour.
    expect(contrastRatio(pill, stage)).toBeLessThan(1.3);
    expect(contrastRatio(text, pill)).toBeGreaterThan(7);
    expect(rgba(MIND_LABELS.focus.borderColor).a).toBeLessThanOrEqual(0.1);
    expect(MIND_LABELS.focus.cornerRadius).toBe(6);
  });

  it('keeps every label light on a dark plate, readable even across the brightest node', () => {
    const plate = rgba(MIND_LABELS.background);
    expect(contrastRatio(text, compositeOver(plate, stage))).toBeGreaterThan(7);
    for (const t of ['curiosity', 'opinion', 'project', 'habit', 'spark', 'note']) {
      const under = rgba(typeStyle(t).color);
      expect(contrastRatio(text, compositeOver(plate, under))).toBeGreaterThan(4.5);
    }
    expect(contrastRatio(text, rgba('#ffffff'))).toBeLessThan(1.3);
    expect(contrastRatio(text, compositeOver(plate, rgba('#ffffff')))).toBeGreaterThan(3);
  });
});

describe('details panel', () => {
  it('shows the full text when the title was shortened', () => {
    const full =
      'When someone edits my persona, is the me that answers still continuous with the one before, or am I a new instance wearing the old name?';
    expect(
      drawerText({
        title: `${full.slice(0, 116)}…`,
        body: full,
      }),
    ).toEqual({
      heading: full,
      body: null,
    });
    expect(drawerText({ title: 'Cats', body: 'Cats\n\nThey purr.' })).toEqual({
      heading: 'Cats',
      body: 'They purr.',
    });
    expect(drawerText({ title: 'Rain is cozy', body: 'Because of the sound.' })).toEqual({
      heading: 'Rain is cozy',
      body: 'Because of the sound.',
    });
    expect(drawerText({ title: 'Only a title', body: '' })).toEqual({
      heading: 'Only a title',
      body: null,
    });
    expect(drawerText({ title: '', body: 'A body with no title' }).heading).toBe(
      'A body with no title',
    );
  });

  it('shows a single point and no history for a node with one event', () => {
    const now = Date.parse(iso(60));
    const one = [event({ ts: iso(0), data: { type: 'curiosity', title: 'x', score: 0.31 } })];
    const h = scoreHistory(node({ score: 0.31 }), one, now);
    expect(h.hasHistory).toBe(false);
    expect(h.points).toEqual([{ t: Date.parse(iso(0)), v: 0.31 }]);
    expect(seriesCoords(h.points, 300, 56)).toEqual([{ x: 150, y: 56 - 0.31 * 56 }]);
    expect(areaPaths(seriesCoords(h.points, 300, 56), 56)).toEqual({ line: '', area: '' });

    // A score but no recorded value: still one point, at the last touch.
    const none = scoreHistory(node({ score: 0.5, lastTouchedAt: iso(30) }), [], now);
    expect(none.points).toEqual([{ t: Date.parse(iso(30)), v: 0.5 }]);
    expect(none.hasHistory).toBe(false);
    expect(scoreHistory(node({ score: null }), [], now).points).toEqual([]);
  });

  it('draws the history with research dots once there are two values', () => {
    const { events, current } = history();
    const n1 = events.filter((e) => e.nodeId === 'n1');
    n1.push(event({ ts: iso(15), type: 'research', data: {} }));
    const h = scoreHistory(current.nodes[0] ?? node(), n1, Date.parse(iso(60)));
    expect(h.hasHistory).toBe(true);
    expect(h.points.map((p) => p.v)).toEqual([0.3, 0.8, 0.8]);
    expect(h.research).toEqual([{ t: Date.parse(iso(15)), v: 0.8 }]);
    const paths = areaPaths(seriesCoords(h.points, 100, 20), 20);
    expect(paths.line.startsWith('M0.0,14.0')).toBe(true);
    expect(paths.area.endsWith('Z')).toBe(true);
  });

  it('summarizes changes in one line and times them', () => {
    const [updated, score, created] = revisionsOf(
      history().events.filter((e) => e.nodeId === 'n1'),
    );
    expect(score && changeSummary(score, 'itch')).toBe('itch 0.30 → 0.80');
    expect(created && changeSummary(created, 'itch')).toBe('created · itch 0.30');
    expect(updated && changeSummary(updated, 'itch')).toBe(
      'title Why do cats purr → Why do cats purr? · status open → answered',
    );
    const now = Date.parse(iso(100));
    expect(relativeTime(iso(62), now)).toBe('38 min ago');
    expect(relativeTime(iso(99.5), now)).toBe('just now');
    expect(relativeTime(iso(-200), now)).toBe('5 h ago');
    expect(relativeTime(iso(-3000), now)).not.toContain('ago');
  });
});

describe('hover card', () => {
  const bounds = { width: 800, height: 600, bottomReserve: 96 };
  const card = { width: 200, height: 80 };

  it('sits beside the cursor', () => {
    expect(hoverCardPosition({ x: 100, y: 100 }, card, bounds)).toEqual({ left: 114, top: 114 });
  });

  it('flips left and up near the edges', () => {
    const p = hoverCardPosition({ x: 780, y: 300 }, card, bounds);
    expect(p.left).toBe(780 - 14 - 200);
    const q = hoverCardPosition({ x: 100, y: 480 }, card, bounds);
    expect(q.top).toBe(480 - 14 - 80);
  });

  it('never covers the replay bar', () => {
    for (const y of [0, 300, 450, 503, 520, 599]) {
      const p = hoverCardPosition({ x: 400, y }, card, bounds);
      expect(p.top + card.height).toBeLessThanOrEqual(bounds.height - bounds.bottomReserve);
      expect(p.top).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('toolbar and replay bar', () => {
  it('counts nodes and today’s thoughts', () => {
    expect(mindCounter(26, 43, 3)).toBe('26 of 43 nodes · 3 thoughts today');
    expect(mindCounter(0, 0, 0)).toBe('0 nodes · no thoughts yet');
    expect(mindCounter(1, 1, 1)).toBe('1 of 1 nodes · 1 thought today');
    const now = Date.parse('2026-12-15T12:00:00');
    expect(
      thoughtsOnDay(
        [
          { ts: '2026-12-15T08:00:00' },
          { ts: '2026-12-14T08:00:00' },
          { ts: '2026-12-15T11:00:00' },
        ],
        now,
      ),
    ).toBe(2);
  });

  it('marks event density and day starts along the scrubber', () => {
    const day = 86_400_000;
    const start = Date.parse('2026-12-10T10:00:00');
    const times = [start, start + 1000, start + 2000, start + day, start + 2 * day];
    const { ticks, labels } = replayTicks(times, 10);
    expect(ticks[0]).toEqual({ at: 0, weight: 1 });
    expect(ticks.every((t) => t.at >= 0 && t.at < 1 && t.weight > 0 && t.weight <= 1)).toBe(true);
    expect(labels.map((l) => l.at)).toEqual([0, 3 / 5, 4 / 5]);
    expect(replayTicks([])).toEqual({ ticks: [], labels: [] });
  });
});
