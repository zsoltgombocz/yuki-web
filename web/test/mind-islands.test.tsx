// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { AuthProvider } from '../src/lib/auth';
import {
  ABOUT_YOU,
  dotPaths,
  dotsOf,
  foundOutByDay,
  islandsOf,
  liveFlags,
  LOOSE,
  MAX_ISLANDS,
  MAX_TOPIC_NODES,
  mindMapKey,
  openStuck,
  placeIslands,
  stuckMoves,
  topicNodes,
  topicTree,
  type IslandNode,
  type MindMapData,
} from '../src/lib/mind-islands';
import { PersonaNameContext } from '../src/lib/persona-name';
import { MindPage } from '../src/pages/mind-islands';

/*
 * Mind as islands: which islands show and how, the topic's tree, Found out and Stuck, a link to a
 * node, and the earlier map for a core without the islands.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2027-01-01T15:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();
let seq = 0;

function node(over: Partial<IslandNode> = {}): IslandNode {
  seq++;
  return {
    id: `N${String(seq).padStart(4, '0')}`,
    type: 'curiosity',
    kind: 'question',
    label: `Question ${String(seq)}`,
    status: 'open',
    open: true,
    today: false,
    at: iso(NOW - seq * 60_000),
    islandId: null,
    computedTopic: false,
    loop: null,
    private: false,
    ...over,
  };
}

/** A map with `topics` islands of the given sizes, a loose group and About you. */
function map(sizes: number[], over: Partial<MindMapData> = {}): MindMapData {
  const nodes: IslandNode[] = [];
  const islands = sizes.map((n, t) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = node({ islandId: `I${String(t)}`, today: t === 1 && i < 3 });
      nodes.push(x);
      ids.push(x.id);
    }
    return {
      id: `I${String(t)}`,
      label: `Topic ${String(t)}`,
      nodeIds: ids,
      from: t === 2 ? ['I0'] : [],
      flags: { now: t === 0, rewordings: 0, stuck: false, private: false },
    };
  });
  const loose = [
    node({ kind: 'finding', type: 'result' }),
    node({ kind: 'finding', type: 'result' }),
  ];
  const you = [node({ kind: 'finding', type: 'fact', private: true })];
  nodes.push(...loose, ...you);
  return {
    islands,
    aboutYou: { nodeIds: you.map((n) => n.id) },
    loose: { nodeIds: loose.map((n) => n.id) },
    nodes,
    edges: [],
    foundOut: [],
    stuck: [],
    nowNodeId: null,
    ...over,
  };
}

describe('the islands', () => {
  it('show at most 14 topics, the one she is on first, then the busiest; then Loose findings and About you', () => {
    const data = map(Array.from({ length: 18 }, (_, i) => 3 + i));
    const islands = islandsOf(data);
    const topics = islands.filter((i) => i.role === 'topic');
    expect(topics).toHaveLength(MAX_ISLANDS);
    expect(topics[0]?.id).toBe('I0');
    // Today's activity ranks before size.
    expect(topics[1]?.id).toBe('I1');
    expect(islands.at(-2)?.id).toBe(LOOSE);
    expect(islands.at(-1)).toMatchObject({ id: ABOUT_YOU, private: true, label: 'About you' });
    // A quiet topic left out is only in Find, and arrows never point at it.
    expect(islands.some((i) => i.id === 'I2')).toBe(false);
  });

  it('draw one dot per node as one path per colour: findings square, About you quiet, today brightest', () => {
    const data = map([4]);
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    const topic = islandsOf(data)[0];
    if (topic === undefined) throw new Error('no island');
    const dots = dotsOf(topic.nodeIds, byId, 8, 'topic');
    expect(dots).toHaveLength(4);
    const paths = dotPaths(dots.map((d) => ({ ...d, cx: 100, cy: 100 })));
    expect(paths.every((p) => p.cls.startsWith('dt ty-q'))).toBe(true);
    expect(paths.map((p) => p.d.match(/h0/g)?.length ?? 0).reduce((a, b) => a + b, 0)).toBe(4);
    const you = dotsOf(data.aboutYou.nodeIds, byId, 8, 'you');
    expect(you[0]?.ty).toBe('u');
    const today = dotsOf([node({ today: true, kind: 'finding' }).id], new Map(), 8, 'topic');
    expect(today).toHaveLength(0);
  });

  it('keep their saved places and never overlap a neighbour (with the name under it)', () => {
    const islands = islandsOf(map([30, 12, 8, 5]));
    const first = placeIslands(islands, 8.4, {});
    const again = placeIslands(islands, 8.4, first.spots);
    for (const p of again.placed) {
      const was = first.placed.find((q) => q.id === p.id);
      expect([p.x, p.y]).toEqual([
        Math.round((was?.x ?? 0) * 10) / 10,
        Math.round((was?.y ?? 0) * 10) / 10,
      ]);
    }
    const ps = first.placed;
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i];
        const b = ps[j];
        if (a === undefined || b === undefined) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
      }
  });

  it('clear their stuck flag and rewording count once the owner handled every stuck item of them', () => {
    const data = map([3]);
    const island = islandsOf(data)[0];
    if (island === undefined) throw new Error('no island');
    const loopId = island.nodeIds[0] ?? '';
    const withStuck: MindMapData = {
      ...data,
      stuck: [{ nodeId: loopId, kind: 'loop', label: 'x', reason: null, moves: [] }],
    };
    const stuck = { ...island, stuck: true, rewordings: 35 };
    expect(liveFlags(stuck, withStuck, new Set())).toEqual({ stuck: true, rewordings: 35 });
    expect(liveFlags(stuck, withStuck, new Set([loopId]))).toEqual({ stuck: false, rewordings: 0 });
    expect(openStuck(withStuck, new Set())).toBe(1);
    expect(openStuck(withStuck, new Set([loopId]))).toBe(0);
  });
});

describe('inside a topic', () => {
  it('shows at most 15 nodes (today, open, newest), keeps a linked one, and counts the rest', () => {
    const nodes = Array.from({ length: 22 }, (_, i) =>
      node({ today: i === 21, open: i % 2 === 0, at: iso(NOW - i * 3_600_000) }),
    );
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const island = { nodeIds: nodes.map((n) => n.id) };
    const { nodes: shown, more } = topicNodes(island, byId);
    expect(shown).toHaveLength(MAX_TOPIC_NODES);
    expect(more).toBe(7);
    expect(shown[0]?.id).toBe(nodes[21]?.id);
    const oldest = nodes[19]?.id ?? '';
    expect(topicNodes(island, byId, oldest).nodes.some((n) => n.id === oldest)).toBe(true);
  });

  it('is a tree from its oldest question: a parent between its children, the unlinked under the root', () => {
    const root = node({ at: iso(NOW - 9e6) });
    const a = node({ at: iso(NOW - 8e6) });
    const b = node({ at: iso(NOW - 7e6), kind: 'finding' });
    const lone = node({ at: iso(NOW - 6e6) });
    const { tree, rows, depth } = topicTree(
      [lone, b, a, root],
      [
        { from: a.id, to: root.id },
        { from: b.id, to: root.id },
      ],
      false,
    );
    const at = new Map(tree.map((t) => [t.node.id, t]));
    expect(at.get(root.id)).toMatchObject({ depth: 0, parent: null });
    expect(at.get(lone.id)).toMatchObject({ depth: 1, parent: root.id });
    expect(rows).toBe(3);
    expect(depth).toBe(1);
    expect(at.get(root.id)?.row).toBe(1);
  });
});

describe('Found out and Stuck', () => {
  it('Found out groups today and yesterday, newest first', () => {
    const d = new Date(NOW);
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const f = (id: string, at: number) => ({
      nodeId: id,
      label: id,
      said: null,
      fromNodeId: null,
      at: iso(at),
    });
    const groups = foundOutByDay(
      [f('old', midnight - 3_600_000), f('a', midnight + 60_000), f('b', midnight + 120_000)],
      NOW,
    );
    expect(groups.map((g) => g.day)).toEqual(['Today', 'Yesterday']);
    expect(groups[0]?.items.map((i) => i.nodeId)).toEqual(['b', 'a']);
  });

  it('a loop is dropped or parked as a whole; a promise by its own moves', () => {
    expect(
      stuckMoves({ nodeId: 'x', kind: 'loop', label: 'x', reason: null, moves: [] }).map(
        (m) => m.label,
      ),
    ).toEqual(['Drop the loop', 'Park it']);
    expect(
      stuckMoves({
        nodeId: 'x',
        kind: 'promise',
        label: 'x',
        reason: null,
        moves: ['dropped', 'fulfilled'],
      }).map((m) => m.label),
    ).toEqual(['Drop', 'It’s done']);
  });
});

describe('the Mind page', () => {
  let host: HTMLDivElement;
  let root: Root;
  let posted: string[];

  beforeEach(() => {
    posted = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 1240,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 820,
    });
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  function mount(data: MindMapData | ApiError, at = '/mind'): QueryClient {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } },
    });
    if (data instanceof ApiError) {
      const q = qc.getQueryCache().build(qc, { queryKey: mindMapKey });
      q.setState({ ...q.state, status: 'error', error: data, fetchStatus: 'idle' });
    } else qc.setQueryData(mindMapKey, data);
    const el: ReactElement = (
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <PersonaNameContext.Provider value="Yuki">
            <MemoryRouter initialEntries={[at]}>
              <MindPage />
            </MemoryRouter>
          </PersonaNameContext.Provider>
        </AuthProvider>
      </QueryClientProvider>
    );
    act(() => {
      root.render(el);
    });
    return qc;
  }

  const stubFetch = (detail?: unknown): void => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posted.push(typeof init.body === 'string' ? init.body : '');
          return Promise.resolve(
            new Response(JSON.stringify({ id: `R${String(posted.length)}` }), { status: 201 }),
          );
        }
        if (detail !== undefined && url.startsWith('/api/v1/mind/nodes/'))
          return Promise.resolve(new Response(JSON.stringify(detail), { status: 200 }));
        // Anything else never answers: the page's other reads stay pending.
        return new Promise<Response>(() => undefined);
      }),
    );
  };

  it('shows islands with their names and flags, Found out and Stuck, and no type or time filters', () => {
    stubFetch();
    const data = map([6, 4, 3]);
    const stuckId = data.islands[1]?.nodeIds[0] ?? '';
    mount({
      ...data,
      islands: data.islands.map((i, n) =>
        n === 1 ? { ...i, flags: { ...i.flags, stuck: true, rewordings: 12 } } : i,
      ),
      stuck: [
        { nodeId: stuckId, kind: 'loop', label: 'Same again', reason: 'asked 12 times', moves: [] },
      ],
    });
    const text = host.textContent;
    expect(text).toContain('Topic 0');
    expect(text).toContain('Loose findings');
    expect(text).toContain('About you');
    expect(
      host.querySelector('[aria-label="Topic 1, asked 12 times, something is stuck"]'),
    ).not.toBeNull();
    expect(host.querySelector('.y-num2')?.textContent).toBe('1');
    expect(host.querySelector('.y-types')).toBeNull();
    expect(text).not.toContain('Open now');
    // The dots are paths, one per class, not one element per node.
    expect(host.querySelectorAll('path.y-dt').length).toBeLessThan(data.nodes.length);
  });

  it('opens the island of a linked node with the node selected', () => {
    stubFetch();
    const data = map([5, 3]);
    const target = data.islands[1]?.nodeIds[2] ?? '';
    mount(data, `/mind?node=${target}`);
    expect(host.textContent).toContain('All topics');
    expect(host.querySelector('.y-tname')?.textContent).toBe('Topic 1');
    expect(host.querySelector('.y-tn.sel')).not.toBeNull();
  });

  it('drops a stuck loop in place, one request per open asking, and the number goes down', async () => {
    const data = map([4]);
    const loopId = data.islands[0]?.nodeIds[0] ?? '';
    const step = (id: string, status: string) => ({
      id,
      type: 'curiosity',
      title: id,
      status,
      createdAt: iso(NOW),
      found: null,
    });
    const detail = {
      node: {
        id: loopId,
        type: 'curiosity',
        title: 'Same again',
        body: '',
        status: 'open',
        score: null,
        data: {},
        visibility: { kind: 'public' },
        origin: 'own',
        personId: null,
        createdAt: iso(NOW),
        updatedAt: iso(NOW),
        lastTouchedAt: iso(NOW),
      },
      events: [],
      edges: [],
      thoughts: [],
      runs: [],
      loop: {
        id: 'loop:1',
        count: 3,
        representativeId: loopId,
        members: [step('a', 'dropped'), step('b', 'open'), step(loopId, 'open')],
      },
    };
    stubFetch(detail);
    mount(
      {
        ...data,
        stuck: [
          { nodeId: loopId, kind: 'loop', label: 'Same again', reason: null, moves: [] },
          {
            nodeId: 'P1',
            kind: 'promise',
            label: 'A promise',
            reason: 'no progress for 3 days',
            moves: ['dropped', 'fulfilled'],
          },
        ],
      },
      '/mind?list=stuck',
    );
    expect(host.querySelector('.y-num2')?.textContent).toBe('2');
    const drop = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Drop the loop',
    );
    await act(async () => {
      drop?.click();
      // The node read, then one request per open asking, each a few microtasks.
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
    expect(posted).toHaveLength(2);
    expect(posted.every((b) => b.includes('"to":"dropped"'))).toBe(true);
    expect(host.querySelector('.y-num2')?.textContent).toBe('1');
    expect(host.textContent).toContain('Dropped');
  });

  it('falls back to the earlier map when the core has no islands', () => {
    stubFetch();
    mount(new ApiError(404, 'not_found', 'unknown API route'));
    expect(host.querySelector('.y-types')).not.toBeNull();
    expect(host.textContent).not.toContain('Found out');
  });
});
