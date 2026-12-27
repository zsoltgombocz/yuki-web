import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { MindKey, MindLegend, MindNodeDetailView } from '../src/components/mind-view';
import { mindKeys, type MindGraph, type MindNode } from '../src/lib/mind';
import { PersonaNameContext } from '../src/lib/persona-name';
import { MindPage } from '../src/pages/mind';

// sigma touches WebGL when it loads, which Node lacks; these tests check the page's states only.
vi.mock('sigma', () => ({ default: vi.fn(), DEFAULT_STYLES: { nodes: {}, edges: {} } }));
vi.mock('sigma/rendering', () => ({
  sdfCircle: () => ({}),
  sdfSquare: () => ({}),
  sdfTriangle: () => ({}),
  sdfDiamond: () => ({}),
  pathLine: () => ({}),
  pathCurved: () => ({}),
  pathLoop: () => ({}),
  extremityArrow: () => ({}),
  layerPlain: () => ({}),
}));

function renderPage(seed: (qc: QueryClient) => void): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <PersonaNameContext.Provider value="Yuki">
        <MemoryRouter>
          <MindPage />
        </MemoryRouter>
      </PersonaNameContext.Provider>
    </QueryClientProvider>,
  );
}

const graph = (over: Partial<MindGraph> = {}): MindGraph => ({
  at: '2026-12-15T10:00:00.000Z',
  nodes: [],
  edges: [],
  people: [],
  lastEventId: 0,
  ...over,
});

describe('Mind page states', () => {
  it('says which core it needs when the core has no mind API (404)', () => {
    const html = renderPage((qc) => {
      const q = qc.getQueryCache().build(qc, { queryKey: mindKeys.graph });
      q.setState({
        ...q.state,
        status: 'error',
        error: new ApiError(404, 'not_found', 'unknown API route'),
      });
    });
    expect(html).toContain('needs yuki-core 0.10.0 (contract 2.12.0)');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('Replay');
  });

  it('shows other errors with a retry', () => {
    const html = renderPage((qc) => {
      const q = qc.getQueryCache().build(qc, { queryKey: mindKeys.graph });
      q.setState({ ...q.state, status: 'error', error: new ApiError(500, 'internal', 'boom') });
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('boom');
    expect(html).not.toContain('contract 2.12.0');
  });

  it('explains an empty mind instead of showing an empty canvas', () => {
    const html = renderPage((qc) => {
      qc.setQueryData(mindKeys.graph, graph());
    });
    expect(html).toContain('Her mind fills as she thinks');
    expect(html).toContain('a thought every 20 minutes outside quiet hours');
    expect(html).toContain('Show the stream of consciousness');
    expect(html).toContain('0 nodes · no thoughts yet');
  });

  it('counts the nodes and offers the replay when there are some', () => {
    const html = renderPage((qc) => {
      qc.setQueryData(
        mindKeys.graph,
        graph({
          nodes: [
            {
              id: 'n1',
              type: 'curiosity',
              title: 'Why do cats purr?',
              body: '',
              status: 'open',
              score: 0.5,
              data: {},
              visibility: { kind: 'private', audience: ['discord:100'] },
              origin: 'thought',
              personId: 'discord:100',
              createdAt: '2026-12-15T09:00:00.000Z',
              updatedAt: '2026-12-15T09:00:00.000Z',
              lastTouchedAt: '2026-12-15T09:00:00.000Z',
            },
          ],
          people: [{ id: 'discord:100', name: 'Morgan' }],
          lastEventId: 4,
        }),
      );
    });
    expect(html).not.toContain('Her mind fills as she thinks');
    expect(html).toContain('1 of 1 nodes');
    expect(html).toContain('Private with Morgan');
    expect(html).toContain('Replay her history');
  });
});

const curiosity = (over: Partial<MindNode> = {}): MindNode => ({
  id: 'n1',
  type: 'curiosity',
  title: 'Why do cats purr?',
  body: '',
  status: 'open',
  score: 0.5,
  data: {},
  visibility: { kind: 'public' },
  origin: 'thought',
  personId: null,
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T09:00:00.000Z',
  lastTouchedAt: '2026-12-15T09:00:00.000Z',
  ...over,
});

describe('Mind page look', () => {
  it('draws the stage with its own fixed dark colours, never the theme or its accent', () => {
    const html = renderPage((qc) => {
      qc.setQueryData(mindKeys.graph, graph({ nodes: [curiosity()], lastEventId: 1 }));
    });
    const stage = /<div class="(mind-stage [^"]*)"/.exec(html)?.[1] ?? '';
    expect(stage).toContain('mind-stage');
    expect(stage).not.toMatch(/accent|amber|yellow|dark:|bg-/);

    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const block = /\.mind-stage \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(block).toContain('background-color: #0b0d14');
    expect(block).not.toContain('var(--color-');
    for (const line of block.split('\n').filter((l) => l.trim().startsWith('background')))
      expect(line).not.toContain('var(');
  });

  it('shows the full text of a shortened title in the details panel', () => {
    const full =
      'When someone edits my persona, is the me that answers still continuous with the one before, or am I a new instance wearing the old name?';
    const node = curiosity({
      title: `${full.slice(0, 116)}…`,
      body: full,
    });
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MindNodeDetailView
          detail={{
            node,
            events: [
              {
                id: 1,
                ts: '2026-12-15T09:00:00.000Z',
                nodeId: 'n1',
                type: 'created',
                data: { title: node.title, score: 0.5 },
                runId: null,
                visibility: { kind: 'public' },
              },
            ],
            edges: [],
            thoughts: [],
            runs: [],
          }}
          people={new Map()}
          titles={new Map()}
          now={Date.parse('2026-12-15T10:00:00.000Z')}
        />
      </MemoryRouter>,
    );
    expect(html).toContain(`${full}</h3>`);
    expect(html).not.toContain('wea…');
    // One recorded value: a single point and no history yet.
    expect(html).toContain('No history yet');
    expect(html).toContain('<circle');
  });

  it('offers the Habits and Timeline views next to the graph and the list (ideas moved to Content)', () => {
    const html = renderPage((qc) => {
      qc.setQueryData(mindKeys.graph, graph({ nodes: [curiosity()] }));
    });
    for (const tab of ['Graph', 'List', 'Habits', 'Timeline'])
      expect(html).toMatch(new RegExp(`role="tab"[^>]*>${tab}</button>`));
    expect(html).not.toMatch(/role="tab"[^>]*>Ideas<\/button>/);
    expect(html).not.toContain('soon');
  });

  it('shows an opinion’s statements and a project’s goal and notes in the details panel', () => {
    const detail = (node: MindNode) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <MindNodeDetailView
            detail={{ node, events: [], edges: [], thoughts: [], runs: [] }}
            people={new Map()}
            titles={new Map()}
            now={Date.parse('2026-12-21T10:00:00.000Z')}
          />
        </MemoryRouter>,
      );
    const opinion = detail(
      curiosity({
        type: 'opinion',
        score: 0.8,
        data: {
          statements: [
            { at: '2026-12-01T10:00:00.000Z', statement: 'Aquariums are fine', confidence: 0.4 },
            {
              at: '2026-12-21T09:00:00.000Z',
              statement: 'Tide pools beat aquariums',
              confidence: 0.8,
              reason: 'Three sources on rock pools',
            },
          ],
        },
      }),
    );
    expect(opinion).toContain('What she has said (2)');
    expect(opinion.indexOf('Tide pools beat aquariums')).toBeLessThan(
      opinion.indexOf('Aquariums are fine'),
    );
    expect(opinion).toContain('Three sources on rock pools');
    expect(opinion).toContain('confidence');
    const project = detail(
      curiosity({
        type: 'project',
        status: 'active',
        data: {
          goal: 'Film one rock pool',
          notes: [{ at: '2026-12-12T00:00:00.000Z', text: 'Checked the tide times' }],
          video: { pitch: 'Ten minutes, one pool' },
        },
      }),
    );
    expect(project).toContain('Video project');
    expect(project).toContain('Film one rock pool');
    expect(project).toContain('Checked the tide times');
  });

  it('explains every mark on the graph in a key behind the legend', () => {
    const key = renderToStaticMarkup(<MindKey />);
    for (const text of [
      'Colour is the type',
      'Bigger and brighter',
      'itchier',
      'Dashed pink ring: private to someone',
      'Soft glow: touched in the last hour',
      'Halo: being worked on right now',
      'Check mark: answered',
      'Faint and hollow: dropped or archived',
      'a person',
      'three itchiest open curiosities',
    ])
      expect(key).toContain(text);
    // Drawn with attributes only: the Content-Security-Policy keeps inline styles out.
    expect(key).not.toContain('style=');
    const legend = renderToStaticMarkup(
      <MindLegend selected={[]} counts={new Map([['curiosity', 45]])} onToggle={() => undefined} />,
    );
    expect(legend).toContain('<details');
    expect(legend).toContain('What the marks mean');
    expect(legend).toContain('Dashed pink ring');
    expect(legend).toContain('45');
  });
});
