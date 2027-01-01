import { describe, expect, it } from 'vitest';
import type { MindGraph, MindNode } from '../src/lib/mind';
import {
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
    expect(kindsOf(null).size).toBe(MAP_KINDS.length);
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
