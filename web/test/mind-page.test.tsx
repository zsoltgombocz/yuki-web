import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { mindKeys, type MindGraph } from '../src/lib/mind';
import { PersonaNameContext } from '../src/lib/persona-name';
import { MindPage } from '../src/pages/mind';

// sigma touches WebGL when it loads, which Node lacks; these tests check the page's states only.
vi.mock('sigma', () => ({ default: vi.fn(), DEFAULT_STYLES: { nodes: {}, edges: {} } }));
vi.mock('sigma/rendering', () => ({
  sdfCircle: () => ({}),
  sdfSquare: () => ({}),
  sdfTriangle: () => ({}),
  sdfDiamond: () => ({}),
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
    expect(html).toContain('Nothing here yet.');
    expect(html).toContain('thought ticks every 20 minutes outside quiet hours');
    expect(html).toContain('Stream of consciousness');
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
    expect(html).not.toContain('Nothing here yet.');
    expect(html).toContain('1 of 1 nodes');
    expect(html).toContain('Private with Morgan');
    expect(html).toContain('Replay her history');
  });
});
