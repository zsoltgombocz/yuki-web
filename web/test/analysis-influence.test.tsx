// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindInfluence, ReliabilityTable } from '../src/components/analysis-influence';
import { AnalysisView } from '../src/components/analysis-view';
import {
  analysisSchema,
  INFLUENCE_LABEL_PATH,
  measuringCost,
  NEEDS_INFLUENCE_CORE,
  ofText,
  type Analysis,
  type Influence,
} from '../src/lib/analysis';
import { AuthProvider } from '../src/lib/auth';

const pub = { kind: 'public' };
const candidate = (over: Partial<Influence['candidates']['finding'][number]> = {}) => ({
  runId: 'R1',
  ts: '2026-12-22T10:00:00.000Z',
  lane: 'DM with Morgan',
  itemId: 'N1',
  nodeId: 'N1',
  excerpt: 'Silence borrows its meaning from the relationship',
  similarity: 0.42,
  visibility: pub,
  label: null,
  ...over,
});
const zero = { uses: 0, no: 0, unsure: 0 };
const influence = (over: Partial<Influence> = {}): Influence => ({
  thoughtMeasuredSince: '2026-12-22T09:00:00.000Z',
  nodesMeasuredSince: null,
  notesOpened: {
    chatRuns: 10,
    runs: 1,
    items: [
      {
        runId: 'R2',
        ts: '2026-12-22T11:00:00.000Z',
        lane: 'DM with Morgan',
        note: 'silence.md',
        visibility: pub,
      },
    ],
  },
  contextNodes: null,
  vectorsSince: null,
  candidates: {
    finding: [candidate()],
    thought: [
      candidate({
        runId: 'R3',
        itemId: 'T1',
        nodeId: null,
        excerpt: 'Tide pools again',
        label: 'uses',
      }),
    ],
    opinion: [],
  },
  labels: { finding: zero, thought: { uses: 1, no: 0, unsure: 0 }, opinion: zero },
  reliability: [
    { kind: 'thought', band: 'under50', uses: 1, no: 0, unsure: 0, precision: 1 },
    { kind: 'finding', band: 'under30', uses: 0, no: 0, unsure: 0, precision: null },
  ],
  vectorCost: [{ day: '2026-12-22', mindVectorsUsd: 0.0003, mindImpactUsd: 0.0001, calls: 4 }],
  ...over,
});

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
const wrap = (el: ReactElement): ReactElement => (
  <QueryClientProvider client={client()}>
    <AuthProvider>
      <MemoryRouter>{el}</MemoryRouter>
    </AuthProvider>
  </QueryClientProvider>
);

describe('influence helpers', () => {
  it('says "not available" instead of a zero share, and sums the measuring cost', () => {
    expect(ofText(0, 0)).toBe('not available');
    expect(ofText(1, 4)).toBe('1 of 4 (25%)');
    expect(measuringCost(influence())).toBeCloseTo(0.0004, 6);
    expect(NEEDS_INFLUENCE_CORE).toBe('needs yuki-core 0.22.0');
  });
});

describe('the mind influence section', () => {
  it('keeps context inclusion apart from candidates, groups candidates by kind, and links runs and nodes', () => {
    const html = renderToStaticMarkup(
      wrap(<MindInfluence influence={influence()} impact={undefined} />),
    );
    expect(html).toContain('Context inclusion (fact, not influence)');
    expect(html).toContain('Candidates for review');
    expect(html).toContain('heuristic');
    expect(html.indexOf('Research findings candidates')).toBeLessThan(
      html.indexOf('Thoughts candidates'),
    );
    expect(html.indexOf('Thoughts candidates')).toBeLessThan(html.indexOf('Opinions candidates'));
    expect(html).toContain('confirmed (uses) 1');
    expect(html).toContain('href="/runs/R1"');
    expect(html).toContain('href="/mind/explore?node=N1"');
    expect(html).toContain('labelled: uses');
    // Not measured: never a zero.
    expect(html).toContain('Carried mind nodes');
    expect(html).toContain('not available');
    expect(html).toContain('Not available: opinion vectors are not stored yet.');
    expect(html).toContain('1 of 10 (10%)');
    expect(html).toContain('silence.md');
    expect(html).toContain('Uses it');
  });

  it('shows only labelled bands with their precision, or says it is not available', () => {
    const html = renderToStaticMarkup(<ReliabilityTable rows={influence().reliability} />);
    expect(html).toContain('.40–.50');
    expect(html).toContain('100%');
    expect(html).not.toContain('&lt;.30');
    expect(renderToStaticMarkup(<ReliabilityTable rows={[]} />)).toContain(
      'Not available: no candidate is labelled yet.',
    );
  });
});

describe('the analysis page sections', () => {
  const base = analysisSchema.parse({
    contractVersion: '2.20.0',
    timezone: 'Europe/Budapest',
    from: '2026-12-22',
    to: '2026-12-22',
    generatedAt: '2026-12-22T12:00:00.000Z',
    coverage: { heartbeatsFrom: null, webSlotsFrom: null, thoughtsKeptDays: null },
    warnings: [],
    days: [],
    topics: { researchRuns: 0, selfRuns: 0, selfShare: null, maxTopicShare: 0.4, top: [] },
    repetition: {
      thoughts: 0,
      repeating: 0,
      share: null,
      longestRun: 0,
      longestRunAt: null,
      window: 6,
      clusters: [],
    },
    curiosities: {
      openAtStart: 0,
      openAtEnd: 0,
      created: 0,
      answered: 0,
      dropped: { bored: 0, crowdedOut: 0, other: 0 },
      merged: 0,
      selfShareAtEnd: null,
      selfShareCap: 0.2,
      relatedLinksCreated: 0,
      nodesCreated: 0,
    },
    promises: {
      created: 0,
      closed: 0,
      dropped: 0,
      openAtEnd: 0,
      waitingOnOther: 0,
      heartbeats: 0,
      heartbeatShare: null,
    },
  });
  const render = (a: Analysis): string => renderToStaticMarkup(wrap(<AnalysisView analysis={a} />));

  it('lays out the sections in order with a definition each', () => {
    const html = render({
      ...base,
      influence: influence(),
      opinions: [
        {
          nodeId: 'O1',
          statement: 'Silence carries weight',
          status: 'active',
          confidence: 0.6,
          createdAt: '2026-12-22T06:00:00.000Z',
          changedInRange: true,
          visibility: pub,
          history: [
            {
              at: '2026-12-22T06:00:00.000Z',
              statement: 'Silence carries weight',
              confidence: 0.6,
              reason: 'read about pauses',
              runId: 'RR1',
            },
          ],
          majorChanges: [],
        },
      ],
    });
    const order = [
      'Overview',
      'Mind influence',
      'Thought quality',
      'Curiosity lifecycle',
      'Personality development',
      'Research &amp; topics',
      'System health',
    ].map((t) => html.indexOf(`>${t}</h2>`));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(html).toContain('not the persona you wrote');
    expect(html).toContain('read about pauses');
    expect(html).toContain('href="/mind/explore?node=O1"');
    expect(html).toContain('href="/runs/RR1"');
  });

  it('an older core without the new sections gets "needs yuki-core 0.22.0", not zeroes', () => {
    const html = render(base);
    expect(html).toContain(`Not available: ${NEEDS_INFLUENCE_CORE}.`);
    expect(html).not.toContain('Candidates for review');
  });
});

describe('labelling a candidate', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('files an influence_label request with the kind, run, item and label, and shows its state', async () => {
    const posted: { path: string; body: unknown; csrf: string | null }[] = [];
    let session = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        await Promise.resolve();
        if (path === '/auth/session') {
          session = true;
          return new Response(
            JSON.stringify({ state: 'authenticated', csrfToken: 'tok', sessionId: 's' }),
            { status: 200 },
          );
        }
        if (path === INFLUENCE_LABEL_PATH) {
          posted.push({
            path,
            body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}'),
            csrf: new Headers(init?.headers).get('x-csrf-token'),
          });
          return new Response(JSON.stringify({ id: 'req-1' }), { status: 202 });
        }
        if (path.startsWith('/admin/requests/'))
          return new Response(
            JSON.stringify({
              id: 'req-1',
              action: 'influence_label',
              createdAt: '2026-12-22T12:00:00.000Z',
              status: 'pending',
              summary: {},
              result: null,
              resultError: null,
              hint: null,
            }),
            { status: 200 },
          );
        return new Response('{}', { status: 404 });
      }),
    );
    act(() => {
      root.render(wrap(<MindInfluence influence={influence()} impact={undefined} />));
    });
    // The session (and its CSRF token) is in place before a label is sent.
    await vi.waitFor(() => {
      expect(session).toBe(true);
    });
    await act(async () => {
      await Promise.resolve();
    });
    const group = container.querySelector('[aria-label="Research findings candidates"]');
    const button = [...(group?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Uses it',
    );
    expect(button).toBeDefined();
    act(() => {
      button?.click();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toMatch(/Waiting for the server…|Sending the label/);
    });
    expect(posted).toEqual([
      {
        path: INFLUENCE_LABEL_PATH,
        body: { kind: 'finding', runId: 'R1', itemId: 'N1', label: 'uses' },
        csrf: 'tok',
      },
    ]);
    expect(container.textContent).toMatch(/Waiting for the server…|Sending the label/);
  });
});
