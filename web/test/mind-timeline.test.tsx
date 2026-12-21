// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestOutcome } from '../src/components/admin-requests';
import {
  IdeaCard,
  MindIdeasPanel,
  MindTimelinePanel,
  TimelineEntry,
} from '../src/components/mind-timeline';
import { ApiError } from '../src/lib/api';
import { AuthProvider } from '../src/lib/auth';
import type { MindNode } from '../src/lib/mind';
import {
  ideaActionPhase,
  ideaDecisions,
  ideaStatusTone,
  isIdeaOpen,
  mindIdeasSchema,
  mindTimelineKeys,
  mindTimelinePageSchema,
  opinionStatements,
  projectInfo,
  timelineKindLabel,
  type MindIdea,
  type MindTimelineItem,
  type MindTimelinePage,
} from '../src/lib/mind-timeline';
import type { AdminRequest } from '../src/lib/persona';
import { PersonaNameContext } from '../src/lib/persona-name';
import { requestBanner } from '../src/lib/step-up';

const XSS = '<img src=x onerror=alert(1)>';
const PEOPLE = new Map([['discord:1001', 'Morgan']]);

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

function renderStatic(el: ReactElement, qc = client()): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const entry = (over: Partial<MindTimelineItem> = {}): MindTimelineItem => ({
  eventId: 41,
  ts: '2026-12-21T09:30:00.000Z',
  nodeId: 'n_tide',
  nodeType: 'opinion',
  nodeTitle: 'Tide pools beat aquariums',
  kind: 'revised',
  what: 'Now thinks tide pools beat aquariums',
  why: 'Three sources on rock pool ecology',
  runId: 'run_01',
  visibility: { kind: 'public' },
  ...over,
});

const idea = (over: Partial<MindIdea> = {}): MindIdea => ({
  nodeId: 'n_video',
  title: 'A day at the tide pools',
  goal: 'Show what lives in a rock pool',
  pitch: 'Ten minutes, one pool, low tide to high tide',
  status: 'proposed',
  proposedAt: '2026-12-20T18:00:00.000Z',
  decidedAt: null,
  projectStatus: 'active',
  notes: 2,
  visibility: { kind: 'private', audience: ['discord:1001'] },
  ...over,
});

const timelineData = (
  pages: MindTimelinePage[],
): InfiniteData<MindTimelinePage, string | null> => ({
  pages,
  pageParams: pages.map((_, i) => (i === 0 ? null : 'x')),
});

describe('timeline and ideas data', () => {
  it('reads the contract documents', () => {
    const page = mindTimelinePageSchema.parse({
      items: [entry(), entry({ eventId: 40, nodeId: null, nodeTitle: null, why: null })],
      nextBefore: '2026-12-20T00:00:00.000Z',
    });
    expect(page.items).toHaveLength(2);
    const ideas = mindIdeasSchema.parse({ items: [idea(), idea({ status: 'accepted' })] });
    expect(ideas.items.map((i) => i.status)).toEqual(['proposed', 'accepted']);
  });

  it('names kinds, tones statuses and offers decisions only while an idea is open', () => {
    expect(timelineKindLabel('revised')).toBe('changed her mind');
    expect(timelineKindLabel('video_decision')).toBe('your decision');
    expect(timelineKindLabel('something_new')).toBe('something new');
    expect(isIdeaOpen('proposed')).toBe(true);
    expect(isIdeaOpen('deferred')).toBe(true);
    expect(isIdeaOpen('accepted')).toBe(false);
    expect(ideaDecisions('proposed')).toEqual(['accept', 'defer', 'decline']);
    expect(ideaDecisions('deferred')).toEqual(['accept', 'defer', 'decline']);
    expect(ideaDecisions('declined')).toEqual([]);
    expect(ideaStatusTone('accepted')).toBe('ok');
    expect(ideaStatusTone('deferred')).toBe('warn');
  });

  it('follows a decision from sending to the server’s answer', () => {
    const r = (status: AdminRequest['status']) => ({ status, resultError: null });
    expect(ideaActionPhase({ sending: true, filed: false, request: null })).toBe('sending');
    expect(ideaActionPhase({ sending: false, filed: false, request: null })).toBe('idle');
    expect(ideaActionPhase({ sending: false, filed: true, request: r('pending') })).toBe('waiting');
    expect(ideaActionPhase({ sending: false, filed: true, request: r('applied') })).toBe('done');
    expect(ideaActionPhase({ sending: false, filed: true, request: r('refused') })).toBe('refused');
  });

  it('reads opinion statements and project notes from node data, newest first, skipping junk', () => {
    const opinion: Pick<MindNode, 'type' | 'data'> = {
      type: 'opinion',
      data: {
        statements: [
          { at: '2026-12-01T10:00:00.000Z', statement: 'Aquariums are fine', confidence: 0.4 },
          {
            at: '2026-12-21T09:30:00.000Z',
            statement: 'Tide pools beat aquariums',
            confidence: 0.8,
            reason: 'Three sources',
            runId: 'run_01',
          },
          { statement: 'no date' },
        ],
      },
    };
    expect(opinionStatements(opinion).map((s) => s.statement)).toEqual([
      'Tide pools beat aquariums',
      'Aquariums are fine',
    ]);
    expect(opinionStatements({ type: 'curiosity', data: { statements: [] } })).toEqual([]);
    const project = projectInfo({
      type: 'project',
      data: {
        goal: 'Film one pool',
        notes: [
          { at: '2026-12-10T00:00:00.000Z', text: 'Found a pool' },
          { at: '2026-12-12T00:00:00.000Z', text: 'Checked tide times' },
          'junk',
        ],
        video: { pitch: 'x' },
      },
    });
    expect(project).toEqual({
      goal: 'Film one pool',
      notes: [
        { at: '2026-12-12T00:00:00.000Z', text: 'Checked tide times' },
        { at: '2026-12-10T00:00:00.000Z', text: 'Found a pool' },
      ],
      video: true,
    });
    expect(projectInfo({ type: 'opinion', data: {} })).toBeNull();
  });
});

describe('timeline rendering', () => {
  it('shows what, why, the node and the visibility as text', () => {
    const html = renderStatic(
      <ol>
        <TimelineEntry
          item={entry({
            what: XSS,
            why: XSS,
            nodeTitle: XSS,
            visibility: { kind: 'private', audience: ['discord:1001'] },
          })}
          people={PEOPLE}
          onSelectNode={() => undefined}
        />
      </ol>,
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('changed her mind');
    expect(html).toContain('private · Morgan');
    expect(html).toContain('dateTime="2026-12-21T09:30:00.000Z"');
  });

  it('lists the entries newest first with Load more while the core has older ones', () => {
    const qc = client();
    qc.setQueryData(
      mindTimelineKeys.timeline,
      timelineData([
        {
          items: [entry({ eventId: 2, what: 'Started a project' }), entry({ eventId: 1 })],
          nextBefore: '2026-12-20T00:00:00.000Z',
        },
      ]),
    );
    const html = renderStatic(
      <MindTimelinePanel people={PEOPLE} onSelectNode={() => undefined} />,
      qc,
    );
    expect(html.indexOf('Started a project')).toBeLessThan(
      html.indexOf('Now thinks tide pools beat aquariums'),
    );
    expect(html).toContain('Load more');
    expect(html).toContain('Three sources on rock pool ecology');
  });

  it('says when every entry is shown, and explains an empty timeline', () => {
    const qc = client();
    qc.setQueryData(
      mindTimelineKeys.timeline,
      timelineData([{ items: [entry()], nextBefore: null }]),
    );
    const all = renderStatic(
      <MindTimelinePanel people={PEOPLE} onSelectNode={() => undefined} />,
      qc,
    );
    expect(all).not.toContain('Load more');
    expect(all).toContain('All 1 entries shown');
    const empty = client();
    empty.setQueryData(mindTimelineKeys.timeline, timelineData([{ items: [], nextBefore: null }]));
    expect(
      renderStatic(<MindTimelinePanel people={PEOPLE} onSelectNode={() => undefined} />, empty),
    ).toContain('No major changes yet');
  });

  it('says which core it needs when the timeline answers 404', () => {
    const qc = client();
    const q = qc.getQueryCache().build(qc, { queryKey: mindTimelineKeys.timeline });
    q.setState({
      ...q.state,
      status: 'error',
      error: new ApiError(404, 'not_found', 'unknown API route'),
    });
    const html = renderStatic(
      <MindTimelinePanel people={PEOPLE} onSelectNode={() => undefined} />,
      qc,
    );
    expect(html).toContain('needs yuki-core with contract 2.22.0');
    expect(html).not.toContain('role="alert"');
  });
});

describe('ideas rendering', () => {
  it('shows title, pitch, goal, status, times and project status as text, with the decisions', () => {
    const html = renderStatic(
      <ul>
        <IdeaCard
          idea={idea({ title: XSS, pitch: XSS, goal: XSS })}
          people={PEOPLE}
          busy={false}
          sending={null}
          onDecide={() => undefined}
          onSelectNode={() => undefined}
        />
      </ul>,
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('proposed');
    expect(html).toContain('Proposed');
    expect(html).toContain('active · 2 progress notes');
    for (const b of ['Accept', 'Defer', 'Decline']) expect(html).toContain(`>${b}</button>`);
  });

  it('offers no decisions on a decided idea and shows when it was decided', () => {
    const html = renderStatic(
      <ul>
        <IdeaCard
          idea={idea({ status: 'declined', decidedAt: '2026-12-21T08:00:00.000Z', notes: 0 })}
          people={PEOPLE}
          busy={false}
          sending={null}
          onDecide={() => undefined}
          onSelectNode={() => undefined}
        />
      </ul>,
    );
    expect(html).toContain('Decided');
    expect(html).not.toContain('>Accept</button>');
    expect(html).not.toContain('progress note');
  });

  it('notes that nothing is published automatically, and explains an empty list', () => {
    const qc = client();
    qc.setQueryData(mindTimelineKeys.ideas, { items: [] });
    const html = renderStatic(
      <MindIdeasPanel people={PEOPLE} onSelectNode={() => undefined} />,
      qc,
    );
    expect(html).toContain('nothing is published automatically');
    expect(html).toContain('No video ideas yet');
  });

  it('says which core it needs when the ideas answer 404', () => {
    const qc = client();
    const q = qc.getQueryCache().build(qc, { queryKey: mindTimelineKeys.ideas });
    q.setState({
      ...q.state,
      status: 'error',
      error: new ApiError(404, 'not_found', 'unknown API route'),
    });
    const html = renderStatic(
      <MindIdeasPanel people={PEOPLE} onSelectNode={() => undefined} />,
      qc,
    );
    expect(html).toContain('needs yuki-core with contract 2.22.0');
    expect(html).not.toContain('Accept');
  });

  it('names an idea decision in the request list and its banner', () => {
    const r: AdminRequest = {
      id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
      action: 'idea_decide',
      createdAt: '2026-12-21T11:59:00.000Z',
      status: 'refused',
      summary: {},
      result: {
        id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
        action: 'idea_decide',
        status: 'refused',
        code: 'unknown_idea',
        message: XSS,
        processedAt: '2026-12-21T11:59:20.000Z',
      },
      resultError: null,
      hint: null,
    };
    const html = renderStatic(<RequestOutcome request={r} />);
    expect(html).not.toContain('<img');
    expect(requestBanner({ ...r, status: 'pending', result: null }).detail).toBe(
      'recording the decision',
    );
    expect(
      requestBanner({
        ...r,
        status: 'applied',
        result: r.result === null ? null : { ...r.result, status: 'applied', code: 'ok' },
      }).title,
    ).toBe('Decided ✓');
  });
});

describe('filing an idea decision', () => {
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

  it('posts { id, decision } with the CSRF token to the idea endpoint', async () => {
    const posts: { url: string; body: unknown; csrf: string | null }[] = [];
    let ideasRead = false;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (input === '/auth/session')
        return Promise.resolve(
          Response.json({ state: 'authenticated', csrfToken: 'csrf-1', sessionId: 's1' }),
        );
      if (init?.method === 'POST') {
        posts.push({
          url: input,
          body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
          csrf: new Headers(init.headers).get('x-csrf-token'),
        });
        return Promise.resolve(
          Response.json({ id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e' }, { status: 202 }),
        );
      }
      if (input.startsWith('/admin/requests/'))
        return Promise.resolve(
          Response.json({
            id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
            action: 'idea_decide',
            createdAt: '2026-12-21T11:59:00.000Z',
            status: 'pending',
            summary: {},
            result: null,
            resultError: null,
            hint: null,
          }),
        );
      if (input === '/api/v1/mind/ideas') {
        ideasRead = true;
        return Promise.resolve(
          Response.json({ items: [idea({ nodeId: 'n_video', status: 'deferred' })] }),
        );
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const qc = client();
    qc.setQueryData(mindTimelineKeys.ideas, {
      items: [idea({ nodeId: 'n_video', status: 'deferred' })],
    });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <MemoryRouter>
              <MindIdeasPanel people={PEOPLE} onSelectNode={() => undefined} />
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>,
      );
    });
    // Wait for the session (the CSRF token, asked for first) and the idea list before clicking.
    await act(async () => {
      await vi.waitFor(() => {
        expect(ideasRead).toBe(true);
        expect(container.textContent).toContain('Accept');
      });
    });
    const accept = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Accept',
    );
    expect(accept).toBeDefined();
    await act(async () => {
      accept?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(posts).toHaveLength(1);
      });
    });
    expect(posts[0]).toEqual({
      url: '/admin/ideas/decide',
      body: { id: 'n_video', decision: 'accept' },
      csrf: 'csrf-1',
    });
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain('recording the decision');
      });
    });
  });
});
