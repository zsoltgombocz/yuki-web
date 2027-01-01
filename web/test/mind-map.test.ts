import { describe, expect, it } from 'vitest';
import type { MindGraph, MindNode } from '../src/lib/mind';
import {
  DEFAULT_KINDS,
  KIND_BUBBLE_MAX,
  LABEL_MAX,
  LABELS_PER_BUBBLE,
  labelOf,
  findInMind,
  kindOf,
  kindsOf,
  layoutMindMap,
  MAP_KINDS,
  neighbours,
  personNodeId,
  timeOf,
  workingOnOf,
} from '../src/lib/mind-map';

/*
 * Mind as a map: kinds, the time filter, a loop as one node with its count, topic bubbles,
 * people in the bubble of their nodes, Find, and a thousand nodes in one quick pass.
 */

const NOW = Date.parse('2027-01-01T12:00:00.000Z');
const ago = (h: number): string => new Date(NOW - h * 3_600_000).toISOString();

const node = (id: string, over: Partial<MindNode> = {}): MindNode => ({
  id,
  type: 'curiosity',
  title: `Question ${id}`,
  body: '',
  status: 'open',
  score: 0.5,
  data: {},
  visibility: { kind: 'public' },
  origin: 'own',
  personId: null,
  createdAt: ago(100),
  updatedAt: ago(1),
  lastTouchedAt: ago(48),
  ...over,
});

const edge = (from: string, to: string) => ({
  id: `${from}-${to}`,
  from,
  to,
  kind: 'about',
  uses: 1,
  visibility: { kind: 'public' as const },
  createdAt: ago(1),
  lastUsedAt: ago(1),
});

const all = { kinds: new Set(MAP_KINDS), time: 'now' as const };

const graph = (over: Partial<MindGraph> = {}): MindGraph => ({
  at: ago(0),
  nodes: [
    node('root', { title: 'Why do humans need so much sleep?', lastTouchedAt: ago(1) }),
    node('r1', { title: 'why is human sleep so long?', status: 'dropped' }),
    node('r2', { title: 'what keeps humans asleep?', status: 'dropped' }),
    node('f1', { type: 'result', title: 'Naps help memory', personId: 'discord:2' }),
    node('o1', { type: 'opinion', title: 'Being lazy is a skill' }),
    node('old', {
      type: 'project',
      title: 'An old project',
      status: 'done',
      lastTouchedAt: ago(24 * 20),
    }),
    node('ep', { type: 'episode', title: 'An episode' }),
  ],
  edges: [edge('root', 'f1'), edge('r1', 'o1'), edge('root', 'o1')],
  people: [{ id: 'discord:2', name: 'Juno' }],
  loops: [{ id: 'loop:r1', count: 3, representativeId: 'root', memberIds: ['r1', 'r2', 'root'] }],
  topics: [{ id: 'root', label: 'Sleep', nodeIds: ['root', 'f1', 'o1'] }],
  lastEventId: 1,
  ...over,
});

describe('the kinds', () => {
  it('map node types to what the owner reads, and leave episodes and tools out', () => {
    expect(kindOf('curiosity')).toBe('questions');
    expect(kindOf('result')).toBe('findings');
    expect(kindOf('habit')).toBe('doing');
    expect(kindOf('commitment')).toBe('promises');
    expect(kindOf('opinion')).toBe('opinions');
    expect(kindOf('episode')).toBeNull();
    expect(kindOf('capability')).toBeNull();
    expect([...kindsOf('promises,nope')]).toEqual(['promises']);
    // The default is calm: questions, doing and promises.
    expect([...kindsOf(null)]).toEqual(['questions', 'doing', 'promises']);
    expect(timeOf('7d')).toBe('7d');
    expect(timeOf('x')).toBe('now');
  });
});

describe('the layout', () => {
  it('shows a loop as ONE node with its count, folds its rewordings away, and links through it', () => {
    const map = layoutMindMap(graph(), all, { now: NOW });
    const ids = map.nodes.map((n) => n.id);
    expect(ids).toContain('root');
    expect(ids).not.toContain('r1');
    expect(ids).not.toContain('r2');
    expect(map.nodes.find((n) => n.id === 'root')?.loop).toBe(3);
    expect(map.shownAs.get('r1')).toBe('root');
    // r1 → o1 is drawn from the loop's node.
    expect(map.edges.some((e) => e.key === 'o1|root')).toBe(true);
  });

  it('groups a topic in its bubble with its label, and puts a person in the bubble of their nodes', () => {
    const map = layoutMindMap(graph(), all, { now: NOW });
    const sleep = map.clusters.find((c) => c.label === 'Sleep');
    expect(sleep).toBeDefined();
    for (const id of ['root', 'f1', 'o1', personNodeId('discord:2')])
      expect(map.nodes.find((n) => n.id === id)?.cluster).toBe(sleep?.id);
    expect(map.nodes.find((n) => n.id === personNodeId('discord:2'))?.title).toBe('Juno');
  });

  it('hides finished nodes unless the time select asks, then fades them; leaves episodes out', () => {
    const now = layoutMindMap(graph(), all, { now: NOW });
    expect(now.nodes.map((n) => n.id)).not.toContain('old');
    expect(now.nodes.map((n) => n.id)).not.toContain('ep');
    const week = layoutMindMap(graph(), { ...all, time: '7d' }, { now: NOW });
    expect(week.nodes.map((n) => n.id)).not.toContain('old');
    const ever = layoutMindMap(graph(), { ...all, time: 'all' }, { now: NOW });
    expect(ever.nodes.find((n) => n.id === 'old')?.faded).toBe(true);
  });

  it('rings what moved in the last day, fills what she works on now, and lights the neighbours', () => {
    const map = layoutMindMap(graph(), all, { now: NOW, workingOn: 'root' });
    const root = map.nodes.find((n) => n.id === 'root');
    expect(root?.hot).toBe(true);
    expect(root?.now).toBe(true);
    expect(map.nodes.find((n) => n.id === 'o1')?.hot).toBe(false);
    expect([...neighbours(map, 'f1')].sort()).toEqual(['f1', 'person:discord:2', 'root']);
  });

  it('keeps only the kinds switched on', () => {
    const map = layoutMindMap(
      graph(),
      { ...all, kinds: new Set(['findings'] as const) },
      { now: NOW },
    );
    expect(map.nodes.map((n) => n.id)).toEqual(['f1']);
  });

  it('lays out a thousand nodes in one quick pass, bubbles apart', () => {
    const nodes = Array.from({ length: 1000 }, (_, i) =>
      node(`n${String(i)}`, {
        type: ['curiosity', 'result', 'project', 'opinion'][i % 4] ?? 'note',
      }),
    );
    const topics = Array.from({ length: 10 }, (_, t) => ({
      id: `n${String(t * 100)}`,
      label: `Topic ${String(t)}`,
      nodeIds: nodes.slice(t * 100, t * 100 + 100).map((n) => n.id),
    }));
    const t0 = performance.now();
    const map = layoutMindMap(graph({ nodes, edges: [], loops: [], topics }), all, { now: NOW });
    expect(performance.now() - t0).toBeLessThan(500);
    expect(map.nodes).toHaveLength(1000);
    for (const a of map.clusters)
      for (const b of map.clusters)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r);
  });
});

describe('Find', () => {
  it('finds titles before bodies, leads a rewording to its loop, and finds people by name', () => {
    const hits = findInMind(graph(), 'sleep', { now: NOW, workingOn: 'root' });
    expect(hits.map((h) => h.id)).toEqual(['root']);
    expect(hits[0]?.when).toBe('now');
    expect(findInMind(graph(), 'naps', { now: NOW })[0]).toMatchObject({
      id: 'f1',
      kind: 'findings',
    });
    expect(findInMind(graph(), 'jun', { now: NOW })[0]).toMatchObject({
      id: personNodeId('discord:2'),
      kind: 'people',
    });
    expect(findInMind(graph(), '  ', { now: NOW })).toEqual([]);
  });
});

describe('what she works on now', () => {
  it('is the research the status names, else the node in the running step', () => {
    expect(workingOnOf(null, { nodeId: 'n1' })).toBe('n1');
    expect(workingOnOf({ key: 'job:web:01MB6PSNE8ZQD3VWGZY42RRMFB' }, null)).toBe(
      '01MB6PSNE8ZQD3VWGZY42RRMFB',
    );
    expect(workingOnOf({ key: 'wake' }, null)).toBeNull();
  });
});

describe('the calm default (owner feedback on real data)', () => {
  const calm = { kinds: new Set(DEFAULT_KINDS), time: 'now' as const };

  it('caps a kind bubble at a dozen, the most important first, with the rest behind "+N more"', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      node(`q${String(i)}`, { score: i / 100, title: `Question number ${String(i)}` }),
    );
    const map = layoutMindMap(graph({ nodes: many, edges: [], loops: [], topics: [] }), calm, {
      now: NOW,
    });
    const bubble = map.clusters.find((c) => c.kind === 'questions');
    expect(bubble?.more).toBe(60 - KIND_BUBBLE_MAX);
    expect(map.nodes).toHaveLength(KIND_BUBBLE_MAX);
    expect(map.nodes.map((n) => n.id)).toContain('q59');
    expect(map.nodes.map((n) => n.id)).not.toContain('q0');
  });

  it('shows findings only beside the question they answer in a topic, never as their own bubble', () => {
    const g = graph({
      nodes: [
        node('root', { lastTouchedAt: ago(1) }),
        node('f1', { type: 'result', title: 'Naps help memory', lastTouchedAt: ago(24) }),
        node('fold', { type: 'result', title: 'An old finding', lastTouchedAt: ago(24 * 20) }),
        node('loose', { type: 'result', title: 'A finding about nothing shown' }),
      ],
      edges: [edge('root', 'f1'), edge('root', 'fold')],
      loops: [],
      topics: [{ id: 'root', label: 'Sleep', nodeIds: ['root'] }],
    });
    const map = layoutMindMap(g, calm, { now: NOW });
    expect(map.nodes.map((n) => n.id).sort()).toEqual(['f1', 'root']);
    expect(map.clusters.some((c) => c.kind === 'findings')).toBe(false);
    expect(map.nodes.find((n) => n.id === 'f1')?.cluster).toBe('topic:root');
    // A satellite is small.
    const r = (id: string) => map.nodes.find((n) => n.id === id)?.r ?? 0;
    expect(r('f1')).toBeLessThan(r('root'));
  });

  it('keeps only open promises and work still to hand over; done, delivered and acknowledged go', () => {
    const g = graph({
      nodes: [
        node('stale', {
          type: 'commitment',
          title: "plot impactful post ideas to disrupt Zsolti's timeline",
          lastTouchedAt: ago(24 * 4),
        }),
        node('waiting', { type: 'commitment', status: 'waiting' }),
        node('ready', { type: 'deliverable', status: 'ready' }),
        node('done1', { type: 'commitment', status: 'fulfilled' }),
        node('done2', { type: 'deliverable', status: 'delivered' }),
        node('done3', { type: 'deliverable', status: 'acknowledged' }),
        node('done4', { type: 'deliverable', status: 'expired' }),
      ],
      edges: [],
      loops: [],
      topics: [],
    });
    const now = layoutMindMap(g, calm, { now: NOW });
    expect(now.nodes.map((n) => n.id).sort()).toEqual(['ready', 'stale', 'waiting']);
    const ever = layoutMindMap(g, { ...calm, time: 'all' }, { now: NOW });
    expect(ever.nodes.find((n) => n.id === 'done3')?.faded).toBe(true);
  });

  it('always shows a node opened by a link, whatever the toggles and the time say', () => {
    const g = graph({
      nodes: [node('q'), node('gone', { type: 'commitment', status: 'dropped' })],
      edges: [],
      loops: [],
      topics: [],
    });
    const onlyQuestions = { kinds: new Set(['questions'] as const), time: 'now' as const };
    expect(layoutMindMap(g, onlyQuestions, { now: NOW }).nodes.map((n) => n.id)).toEqual(['q']);
    const opened = layoutMindMap(g, onlyQuestions, { now: NOW, include: 'gone' });
    expect(opened.nodes.map((n) => n.id).sort()).toEqual(['gone', 'q']);
    // Also past a full kind bubble's cap.
    const many = Array.from({ length: 30 }, (_, i) => node(`x${String(i)}`, { score: 0.9 }));
    const low = node('low', { score: 0 });
    const capped = layoutMindMap(
      graph({ nodes: [...many, low], edges: [], loops: [], topics: [] }),
      calm,
      { now: NOW, include: 'low' },
    );
    expect(capped.nodes.map((n) => n.id)).toContain('low');
  });

  it('labels only the title, cut to one line, and only the few biggest of a bubble', () => {
    const long = 'Who they are to me: My owner and first human here. He runs my server.';
    expect(labelOf(long).length).toBeLessThanOrEqual(LABEL_MAX);
    expect(labelOf(long).endsWith('…')).toBe(true);
    expect(labelOf('Short')).toBe('Short');
    const nodes = Array.from({ length: 10 }, (_, i) => node(`q${String(i)}`, { body: long }));
    const map = layoutMindMap(graph({ nodes, edges: [], loops: [], topics: [] }), calm, {
      now: NOW,
    });
    expect(map.nodes.filter((n) => n.label)).toHaveLength(LABELS_PER_BUBBLE);
    expect(map.nodes.every((n) => !n.title.includes('Who they are'))).toBe(true);
  });

  it('marks links across bubbles and to people as far (drawn only in focus)', () => {
    const g = graph({
      nodes: [node('a', { personId: 'discord:2' }), node('b'), node('c', { type: 'project' })],
      edges: [edge('a', 'b'), edge('a', 'c')],
      loops: [],
      topics: [{ id: 'a', label: 'T', nodeIds: ['a', 'b'] }],
    });
    const map = layoutMindMap(g, { kinds: new Set(MAP_KINDS), time: 'now' }, { now: NOW });
    const e = (k: string) => map.edges.find((x) => x.key === k);
    expect(e('a|b')?.far).toBe(false);
    expect(e('a|c')?.far).toBe(true);
    expect(e('a|person:discord:2')?.far).toBe(true);
  });

  it('fits on the topics, with the kind bubbles further out', () => {
    const nodes = [
      node('root'),
      node('t1'),
      ...Array.from({ length: 12 }, (_, i) => node(`k${String(i)}`)),
    ];
    const map = layoutMindMap(
      graph({
        nodes,
        edges: [],
        loops: [],
        topics: [{ id: 'root', label: 'T', nodeIds: ['root', 't1'] }],
      }),
      calm,
      { now: NOW },
    );
    const topic = map.clusters.find((c) => c.kind === null);
    const kind = map.clusters.find((c) => c.kind === 'questions');
    expect(map.fitBounds.maxX - map.fitBounds.minX).toBeLessThan(map.bounds.maxX - map.bounds.minX);
    expect(Math.hypot(kind?.x ?? 0, kind?.y ?? 0)).toBeGreaterThan(
      Math.hypot(topic?.x ?? 0, topic?.y ?? 0),
    );
  });

  it('finds every node whatever the toggles, and lists a kind for "+N more"', () => {
    const g = graph();
    expect(findInMind(g, 'old project', { now: NOW })[0]?.id).toBe('old');
    const list = findInMind(g, '', { now: NOW, kind: 'findings', limit: 60 });
    expect(list.map((h) => h.kind)).toEqual(['findings']);
  });
});
