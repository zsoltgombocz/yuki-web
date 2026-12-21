// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestOutcome } from '../src/components/admin-requests';
import { IdeaCard } from '../src/components/mind-timeline';
import {
  FormatMix,
  ProductionDetailView,
  ProductionEvents,
  ProductionQueue,
  ReviewActions,
  ScriptReview,
  SourceUrl,
} from '../src/components/productions-view';
import { ApiError } from '../src/lib/api';
import { AuthProvider } from '../src/lib/auth';
import type { MindIdea } from '../src/lib/mind-timeline';
import { NAV_GROUPS } from '../src/lib/nav';
import type { AdminRequest } from '../src/lib/persona';
import { PersonaNameContext } from '../src/lib/persona-name';
import {
  changeNoteProblem,
  flaggedCount,
  groupProductions,
  latestRevision,
  markTone,
  mixRows,
  percent,
  previousRevision,
  productionDetailSchema,
  productionIdFromMessage,
  productionKeys,
  productionListSchema,
  reviewActions,
  reviewBody,
  reviewLines,
  reviewPhase,
  safeHref,
  scriptLineDiff,
  stateLabel,
  stateTone,
  verdictTone,
  waitsForOwner,
  type ProductionDetail,
  type ProductionList,
  type ProductionRevision,
  type ProductionSummary,
} from '../src/lib/productions';
import { ProductionsPage } from '../src/pages/productions';
import { requestBanner } from '../src/lib/step-up';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const XSS = '<img src=x onerror=alert(1)>';
const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const REQ_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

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

const summary = (over: Partial<ProductionSummary> = {}): ProductionSummary => ({
  id: 'p_tide',
  projectId: 'n_video',
  title: 'A day at the tide pools',
  pitch: 'One pool from low tide to high tide',
  format: 'Field notes',
  state: 'script_review',
  revision: 2,
  approvedRevision: null,
  failure: null,
  costUsd: 0.0421,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-21T11:00:00.000Z',
  ...over,
});

const revision = (n: number, over: Partial<ProductionRevision> = {}): ProductionRevision => ({
  revision: n,
  createdAt: `2026-12-2${String(n)}T10:00:00.000Z`,
  runId: `run_${String(n)}`,
  package: {
    workingTitle: 'Tide pools',
    format: 'Field notes',
    coreIdea: 'A rock pool is a small city',
    takeaway: 'Look closer at low tide',
    lines: [
      { text: 'Rock pools refill twice a day.', mark: 'fact', sources: ['s1'] },
      { text: 'Crabs are the landlords here.', mark: 'joke', sources: [] },
      { text: 'Anemones can live for decades.', mark: 'fact', sources: ['s2'] },
      { text: 'Maybe they remember the tides.', mark: 'speculation', sources: [] },
    ],
    scenes: [
      {
        lines: [0, 1],
        performance: 'Curious, leaning in',
        visual: 'An image of a rock pool',
        assets: ['rock pool photo'],
        seconds: 8,
      },
    ],
    targetSeconds: 45,
    onScreenText: ['Twice a day'],
    captions: 'Rock pools refill twice a day.',
    sources: [
      {
        id: 's1',
        url: 'https://example.org/tides',
        title: 'Tides explained',
        accessedAt: null,
        note: 'Two tides a day',
      },
    ],
    reviewNotes: 'Not sure about the anemone age.',
  },
  check: {
    lines: [
      { line: 0, verdict: 'supported', reason: 'Matches the source' },
      { line: 2, verdict: 'unsupported', reason: 'No source with this id' },
    ],
  },
  filter: { ok: true, hits: [], unchecked: false },
  ...over,
});

const detail = (over: Partial<ProductionDetail['production']> = {}): ProductionDetail => ({
  production: {
    ...summary(),
    note: 'Shorter intro, please.',
    research: 'Rock pools are refilled by tides.',
    sources: [],
    origin: { ideaId: 'n_video' },
    ...over,
  },
  revisions: [revision(1), revision(2)],
  events: [
    {
      id: 1,
      ts: '2026-12-20T10:00:00.000Z',
      actor: 'owner',
      from: null,
      to: 'idea_accepted',
      reason: 'accepted the idea',
      runId: null,
    },
    {
      id: 2,
      ts: '2026-12-21T11:00:00.000Z',
      actor: 'system',
      from: 'fact_check',
      to: 'script_review',
      reason: 'clean revision',
      runId: 'run_2',
    },
  ],
});

const list = (over: Partial<ProductionList> = {}): ProductionList => ({
  items: [
    summary({ id: 'p_new', state: 'researching', updatedAt: '2026-12-21T11:30:00.000Z' }),
    summary(),
    summary({ id: 'p_fail', state: 'failed', failure: 'three revisions without a clean check' }),
    summary({ id: 'p_done', state: 'producing', approvedRevision: 2 }),
    summary({ id: 'p_rej', state: 'rejected' }),
  ],
  formatMix: { 'Field notes': 0.5, 'Deep dive': 0.5 },
  targetMix: { 'Field notes': 0.4, 'Deep dive': 0.35, 'Question for you': 0.25 },
  ...over,
});

describe('production data', () => {
  it('reads the contract documents', () => {
    expect(productionListSchema.parse(list()).items).toHaveLength(5);
    expect(productionListSchema.parse(list({ targetMix: null })).targetMix).toBeNull();
    expect(productionDetailSchema.parse(detail()).revisions).toHaveLength(2);
    // A newer core may add states, marks and verdicts: they still parse.
    expect(
      productionDetailSchema.safeParse({
        ...detail(),
        production: { ...detail().production, state: 'storyboarding' },
      }).success,
    ).toBe(true);
  });

  it('names and tones states and groups the queue with what waits for the owner first', () => {
    expect(stateLabel('script_review')).toBe('script review');
    expect(stateLabel('producing')).toBe('waiting for video');
    expect(stateTone('script_review')).toBe('warn');
    expect(stateTone('researching')).toBe('run');
    expect(stateTone('failed')).toBe('bad');
    expect(stateTone('approved')).toBe('ok');
    expect(stateTone('rejected')).toBe('quiet');
    expect(waitsForOwner('script_review')).toBe(true);
    expect(waitsForOwner('researching')).toBe(false);
    const groups = groupProductions(list().items);
    expect(groups.map((g) => g.key)).toEqual(['review', 'working', 'failed', 'closed']);
    expect(groups[0]?.items.map((p) => p.id)).toEqual(['p_tide']);
    expect(groups[1]?.items.map((p) => p.id)).toEqual(['p_new', 'p_done']);
  });

  it('offers Approve only in script review, changes in review or failed, reject until it ends', () => {
    const cases: [string, boolean, boolean, boolean][] = [
      ['script_review', true, true, true],
      ['video_review', false, true, true],
      ['failed', false, true, true],
      ['researching', false, false, true],
      ['producing', false, false, true],
      ['deferred', false, false, true],
      ['approved', false, false, false],
      ['published', false, false, false],
      ['rejected', false, false, false],
    ];
    for (const [state, approve, changes, reject] of cases)
      expect(reviewActions(state), state).toEqual({ approve, changes, reject });
  });

  it('needs a note for changes, at most 2000 characters, and sends it trimmed', () => {
    expect(changeNoteProblem('')).not.toBeNull();
    expect(changeNoteProblem('  \n')).not.toBeNull();
    expect(changeNoteProblem('x'.repeat(2001))).not.toBeNull();
    expect(changeNoteProblem('x'.repeat(2000))).toBeNull();
    expect(reviewBody('p1', 'changes', '  shorter \n')).toEqual({
      id: 'p1',
      decision: 'changes',
      note: 'shorter',
    });
    expect(reviewBody('p1', 'approve', '')).toEqual({ id: 'p1', decision: 'approve' });
  });

  it('follows a review from sending to the server’s answer', () => {
    expect(reviewPhase({ sending: true, filed: false, request: null })).toBe('sending');
    expect(reviewPhase({ sending: false, filed: false, request: null })).toBe('idle');
    expect(
      reviewPhase({
        sending: false,
        filed: true,
        request: { status: 'pending', resultError: null },
      }),
    ).toBe('waiting');
    expect(
      reviewPhase({
        sending: false,
        filed: true,
        request: { status: 'applied', resultError: null },
      }),
    ).toBe('done');
    expect(
      reviewPhase({
        sending: false,
        filed: true,
        request: { status: 'refused', resultError: null },
      }),
    ).toBe('refused');
  });

  it('joins lines with their fact check and sources, and counts weak and unsupported ones', () => {
    const lines = reviewLines(revision(2));
    expect(lines[0]?.check?.verdict).toBe('supported');
    expect(lines[1]?.check).toBeNull();
    expect(lines[2]?.check?.verdict).toBe('unsupported');
    expect(lines[0]?.sources).toEqual([{ id: 's1', known: true }]);
    expect(lines[2]?.sources).toEqual([{ id: 's2', known: false }]);
    expect(flaggedCount(revision(2))).toEqual({ weak: 0, unsupported: 1 });
    expect(markTone('fact')).toBe('ok');
    expect(markTone('speculation')).toBe('warn');
    expect(verdictTone('weak')).toBe('warn');
    expect(verdictTone('unsupported')).toBe('bad');
  });

  it('picks the latest and previous revisions and diffs their lines', () => {
    const r1 = revision(1);
    const r3 = revision(3);
    r3.package.lines = [
      { text: 'Rock pools refill twice a day.', mark: 'fact', sources: ['s1'] },
      { text: 'Crabs run the place.', mark: 'joke', sources: [] },
      { text: 'Anemones can live for decades.', mark: 'fact', sources: ['s2'] },
      { text: 'Maybe they remember the tides.', mark: 'speculation', sources: [] },
    ];
    const revs = [r3, r1, revision(2)];
    expect(latestRevision(revs)?.revision).toBe(3);
    expect(latestRevision([])).toBeNull();
    expect(previousRevision(revs, 3)?.revision).toBe(2);
    expect(previousRevision(revs, 1)).toBeNull();
    const d = scriptLineDiff(r1, r3);
    expect(d.added).toBe(1);
    expect(d.removed).toBe(1);
    const changed = d.hunks.flatMap((h) => h.lines).filter((l) => l.kind !== 'context');
    expect(changed.map((l) => l.text)).toEqual([
      '(joke) Crabs are the landlords here.',
      '(joke) Crabs run the place.',
    ]);
    expect(scriptLineDiff(r1, revision(2)).hunks).toHaveLength(0);
  });

  it('links only http(s) URLs', () => {
    expect(safeHref('https://example.org/a?b=1')).toBe('https://example.org/a?b=1');
    expect(safeHref('http://example.org')).toBe('http://example.org/');
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'x', ''])
      expect(safeHref(bad), bad).toBeNull();
  });

  it('puts the format mix against the target, the target’s formats first', () => {
    expect(mixRows({ a: 0.5 }, null)).toEqual([]);
    expect(mixRows({ a: 0.5, c: 0.5 }, { a: 0.4, b: 0.6 })).toEqual([
      { format: 'a', actual: 0.5, target: 0.4 },
      { format: 'b', actual: 0, target: 0.6 },
      { format: 'c', actual: 0.5, target: null },
    ]);
    expect(percent(0.355)).toBe('36%');
  });

  it('reads the production an accepted idea created from root’s message', () => {
    expect(productionIdFromMessage('video idea n_video: accepted, production 01JPROD1')).toBe(
      '01JPROD1',
    );
    expect(productionIdFromMessage('video idea n_video: accepted')).toBeNull();
    expect(productionIdFromMessage('video idea n_video: deferred')).toBeNull();
  });

  it('lists Productions in the navigation right after Mind', () => {
    const live = NAV_GROUPS.find((g) => g.label === 'Live')?.items.map((i) => i.to) ?? [];
    expect(live.indexOf('/productions')).toBe(live.indexOf('/mind') + 1);
  });
});

describe('production rendering', () => {
  it('shows each line with its mark, verdict, reason and source links; flags weak and unsupported', () => {
    const rev = revision(2, {
      check: {
        lines: [
          { line: 0, verdict: 'weak', reason: 'The source is vague' },
          { line: 2, verdict: 'unsupported', reason: 'No source with this id' },
        ],
      },
    });
    const html = renderStatic(<ScriptReview productionId="p_tide" revision={rev} />);
    expect(html).toContain('>fact</span>');
    expect(html).toContain('>joke</span>');
    expect(html).toContain('>speculation</span>');
    expect(html).toContain('data-verdict="weak"');
    expect(html).toContain('data-verdict="unsupported"');
    expect(html).toContain('The source is vague');
    expect(html).toContain('1 unsupported · 1 weak fact lines');
    expect(html).toContain('href="#src-p_tide-s1"');
    expect(html).toContain('id="src-p_tide-s1"');
    // A source id the package does not have is marked, not linked.
    expect(html).toContain('[s2?]');
    expect(html).not.toContain('href="#src-p_tide-s2"');
    expect(html).toContain('Curious, leaning in');
    expect(html).toContain('rock pool photo');
    expect(html).toContain('Twice a day');
    expect(html).toContain('Not sure about the anemone age.');
    expect(html).toContain('No filter hits.');
  });

  it('shows filter hits by category, the unchecked warning, and checks that did not run', () => {
    const hit = renderStatic(
      <ScriptReview
        productionId="p"
        revision={revision(1, {
          filter: {
            ok: false,
            hits: [
              { layer: 'blocklist', category: 'slur' },
              { layer: 'private', category: 'private_text' },
            ],
            unchecked: true,
          },
        })}
      />,
    );
    expect(hit).toContain('blocklist: slur');
    expect(hit).toContain('private: private_text');
    expect(hit).toContain('Unchecked');
    const none = renderStatic(
      <ScriptReview productionId="p" revision={revision(1, { check: null, filter: null })} />,
    );
    expect(none).toContain('The fact check has not run yet.');
    expect(none).toContain('The filters have not run yet.');
    expect(none).not.toContain('data-verdict="');
  });

  it('opens http(s) sources as external links and shows anything else as text', () => {
    const ok = renderStatic(<SourceUrl url="https://example.org/tides" />);
    expect(ok).toContain('href="https://example.org/tides"');
    expect(ok).toContain('rel="noopener noreferrer"');
    expect(ok).toContain('target="_blank"');
    const bad = renderStatic(<SourceUrl url="javascript:alert(1)" />);
    expect(bad).not.toContain('href=');
    expect(bad).toContain('javascript:alert(1)');
  });

  it('lists state changes newest first with who, from → to and why', () => {
    const html = renderStatic(<ProductionEvents events={detail().events} />);
    expect(html.indexOf('fact check → script review')).toBeLessThan(html.indexOf('idea accepted'));
    expect(html).toContain('>you</span>');
    expect(html).toContain('clean revision');
    expect(html).toContain('href="/runs/run_2"');
  });

  it('counts what waits for the owner, groups the queue and shows the mix only with a target', () => {
    const html = renderStatic(
      <ProductionQueue list={list()} now={NOW} selectedId={null} onOpen={() => undefined} />,
    );
    expect(html).toContain('1 production waits for your review');
    expect(html.indexOf('Waiting for you')).toBeLessThan(html.indexOf('In progress'));
    expect(html).toContain('Field notes');
    expect(html).toContain('rev 2');
    expect(html).toContain('$0.042');
    expect(html).toContain('three revisions without a clean check');
    const mix = renderStatic(
      <FormatMix formatMix={list().formatMix} targetMix={list().targetMix} />,
    );
    expect(mix).toContain('Question for you');
    expect(mix).toContain('40%');
    expect(mix).toContain('50%');
    expect(renderStatic(<FormatMix formatMix={{ a: 1 }} targetMix={null} />)).toBe('');
    const empty = renderStatic(
      <ProductionQueue
        list={list({ items: [] })}
        now={NOW}
        selectedId={null}
        onOpen={() => undefined}
      />,
    );
    expect(empty).toContain('No productions yet');
  });

  it('shows the header with state, failure and the owner’s last note', () => {
    const d = detail({ state: 'failed', failure: 'filters kept failing' });
    const html = renderStatic(
      <ProductionDetailView production={d.production} revisions={d.revisions} events={d.events} />,
    );
    expect(html).toContain('A day at the tide pools');
    expect(html).toContain('One pool from low tide to high tide');
    expect(html).toContain('filters kept failing');
    expect(html).toContain('Shorter intro, please.');
    expect(html).toContain('rev 2 (latest)');
    expect(html).toContain('Changes since rev 1');
  });

  it.each([
    ['script_review', ['Approve', 'Ask for changes', 'Reject']],
    ['video_review', ['Ask for changes', 'Reject']],
    ['failed', ['Ask for changes', 'Reject']],
    ['researching', ['Reject']],
    ['approved', []],
    ['published', []],
    ['rejected', []],
  ])('in %s offers %j', (state, buttons) => {
    const html = renderStatic(<ReviewActions production={{ id: 'p1', state }} />);
    for (const b of ['Approve', 'Ask for changes', 'Reject'])
      expect(html.includes(`>${b}</button>`), b).toBe(buttons.includes(b));
    if (buttons.length === 0) expect(html).toContain('Nothing to review in this state.');
  });

  it('notes that nothing is published by her', () => {
    const qc = client();
    qc.setQueryData(productionKeys.list, list());
    const html = renderStatic(<ProductionsPage />, qc);
    expect(html).toContain('Nothing is published by her.');
  });

  it.each([404, 503])('says which core it needs when the list answers %i', (status) => {
    const qc = client();
    const q = qc.getQueryCache().build(qc, { queryKey: productionKeys.list });
    q.setState({
      ...q.state,
      status: 'error',
      error: new ApiError(status, 'not_found', 'unknown API route'),
    });
    const html = renderStatic(<ProductionsPage />, qc);
    expect(html).toContain('needs yuki-core with contract 2.23.0');
    expect(html).not.toContain('role="alert"');
  });

  it('names a production review in the request list and its banner', () => {
    const r: AdminRequest = {
      id: REQ_ID,
      action: 'production_review',
      createdAt: '2026-12-21T11:59:00.000Z',
      status: 'refused',
      summary: { note: XSS },
      result: {
        id: REQ_ID,
        action: 'production_review',
        status: 'refused',
        code: 'unknown_production',
        message: XSS,
        processedAt: '2026-12-21T11:59:20.000Z',
      },
      resultError: null,
      hint: null,
    };
    const html = renderStatic(<RequestOutcome request={r} />);
    expect(html).not.toContain('<img');
    expect(requestBanner({ ...r, status: 'pending', result: null }).detail).toBe(
      'recording the review',
    );
    expect(
      requestBanner({
        ...r,
        status: 'applied',
        result: r.result === null ? null : { ...r.result, status: 'applied', code: 'ok' },
      }).title,
    ).toBe('Review recorded ✓');
  });

  it('links an accepted idea to its production', () => {
    const idea: MindIdea = {
      nodeId: 'n_video',
      title: 'A day at the tide pools',
      goal: '',
      pitch: '',
      status: 'accepted',
      proposedAt: '2026-12-20T18:00:00.000Z',
      decidedAt: '2026-12-20T19:00:00.000Z',
      projectStatus: 'active',
      notes: 0,
      visibility: { kind: 'public' },
    };
    const html = renderStatic(
      <ul>
        <IdeaCard
          idea={idea}
          people={new Map()}
          busy={false}
          sending={null}
          onDecide={() => undefined}
          onSelectNode={() => undefined}
          productionId="p_tide"
        />
      </ul>,
    );
    expect(html).toContain('href="/productions?production=p_tide"');
    expect(html).toContain('Open the production');
  });
});

/** Types into a React-controlled textarea the way a user would. */
function typeInto(el: HTMLTextAreaElement, value: string): void {
  // React tracks the value it set: go through the prototype's setter so it sees a change.
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  desc?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('filing a production review', () => {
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

  it('asks for changes with the note and the CSRF token, then reads the detail and list again', async () => {
    const posts: { url: string; body: unknown; csrf: string | null }[] = [];
    let detailReads = 0;
    let listReads = 0;
    let requestStatus: 'pending' | 'applied' = 'pending';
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
        return Promise.resolve(Response.json({ id: REQ_ID }, { status: 202 }));
      }
      if (input.startsWith('/admin/requests/'))
        return Promise.resolve(
          Response.json({
            id: REQ_ID,
            action: 'production_review',
            createdAt: '2026-12-21T11:59:00.000Z',
            status: requestStatus,
            summary: {},
            result:
              requestStatus === 'applied'
                ? {
                    id: REQ_ID,
                    action: 'production_review',
                    status: 'applied',
                    code: 'ok',
                    message: 'production p_tide: revising',
                    processedAt: '2026-12-21T11:59:20.000Z',
                  }
                : null,
            resultError: null,
            hint: null,
          }),
        );
      if (input === '/api/v1/productions/p_tide') {
        detailReads++;
        return Promise.resolve(Response.json(detail()));
      }
      if (input === '/api/v1/productions') {
        listReads++;
        return Promise.resolve(Response.json(list()));
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const qc = client();
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <PersonaNameContext.Provider value="Yuki">
              <MemoryRouter initialEntries={['/productions?production=p_tide']}>
                <ProductionsPage />
              </MemoryRouter>
            </PersonaNameContext.Provider>
          </AuthProvider>
        </QueryClientProvider>,
      );
    });
    // Wait for the session (the CSRF token, asked for first), the list and the detail.
    await act(async () => {
      await vi.waitFor(() => {
        expect(detailReads).toBe(1);
        expect(listReads).toBe(1);
        expect(container.textContent).toContain('Ask for changes');
      });
    });
    const button = (label: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === label);
    act(() => {
      button('Ask for changes')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const send = button('Send the changes');
    expect(send?.disabled).toBe(true);
    const area = container.querySelector('textarea');
    expect(area).not.toBeNull();
    expect(area?.maxLength).toBe(2000);
    act(() => {
      if (area !== null) typeInto(area, '  Make the intro shorter.\nCite the tide table. ');
    });
    expect(button('Send the changes')?.disabled).toBe(false);
    await act(async () => {
      button('Send the changes')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(posts).toHaveLength(1);
      });
    });
    expect(posts[0]).toEqual({
      url: '/admin/productions/review',
      body: {
        id: 'p_tide',
        decision: 'changes',
        note: 'Make the intro shorter.\nCite the tide table.',
      },
      csrf: 'csrf-1',
    });
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain('recording the review');
      });
    });
    requestStatus = 'applied';
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['admin', 'request', REQ_ID] });
      await vi.waitFor(() => {
        expect(container.textContent).toContain('Review recorded ✓');
        expect(detailReads).toBeGreaterThanOrEqual(2);
        expect(listReads).toBeGreaterThanOrEqual(2);
      });
    });
  });
});
