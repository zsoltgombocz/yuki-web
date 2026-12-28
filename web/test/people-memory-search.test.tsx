// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, useEffect, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette, followActive, moveIndex } from '../src/components/command-palette';
import { MemoryDetailView, RevertControls } from '../src/components/memory-view';
import { PersonDetailView } from '../src/components/person-view';
import { ApiError } from '../src/lib/api';
import { AuthProvider } from '../src/lib/auth';
import { runsTotalLine } from '../src/lib/counts';
import {
  isLessonsRefusal,
  LESSONS_REFUSAL,
  revertPhase,
  revisionSteps,
  visibilityLabel,
  type MemoryDetail,
  type MemoryItem,
} from '../src/lib/memories';
import { laneRows } from '../src/lib/overview';
import {
  filterPeople,
  groupPeople,
  outreachInfo,
  peopleKeys,
  personApiPath,
  type PersonDetail,
  type PersonSummary,
} from '../src/lib/people';
import type { AdminRequest } from '../src/lib/persona';
import { PersonaNameContext } from '../src/lib/persona-name';
import { runPersonLabel, runPersonName } from '../src/lib/runs';
import type { TurnSummary } from '../src/lib/schemas';
import {
  hitHref,
  markMatches,
  paletteModel,
  searchKeys,
  type SearchHit,
  type SearchResult,
} from '../src/lib/search';
import { requestBanner } from '../src/lib/step-up';
import { columns as memoryColumns, MemoryPage } from '../src/pages/memory';
import { PeoplePage } from '../src/pages/people';
import { SearchPage, SearchResults } from '../src/pages/search';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const XSS = '<img src=x onerror=alert(1)>';
const XSS2 = '<script>alert("x")</script>';

const hit = (over: Partial<SearchHit> = {}): SearchHit => ({
  id: 'h1',
  kind: 'chat',
  title: 'Why do tide pools have so many tiny worlds?',
  snippet: null,
  personId: 'discord:1',
  personName: 'Morgan',
  when: '2026-12-20T11:00:00.000Z',
  visibility: { kind: 'public' },
  runId: null,
  ...over,
});

const emptyResult = (): SearchResult => ({
  people: [],
  memories: [],
  messages: [],
  promises: [],
  runs: [],
  mindNodes: [],
});

const result = (): SearchResult => ({
  people: [hit({ id: 'discord:1', kind: 'person', title: 'Morgan', when: null })],
  memories: [hit({ id: 'm1', kind: 'lesson', title: 'Tide tables are slow sine waves' })],
  messages: [hit({ id: 'msg1', kind: 'user', title: 'the tide app says 6', runId: '01RUNMSG' })],
  promises: [hit({ id: 'p1', kind: 'promise', title: 'Send Morgan the tide-pool article' })],
  runs: [hit({ id: '01RUN1', kind: 'heartbeat', title: 'Heartbeat · tide pools' })],
  mindNodes: [hit({ id: 'n1', kind: 'curiosity', title: 'Why do tide pools…' })],
});

const person = (over: Partial<PersonSummary> = {}): PersonSummary => ({
  id: 'discord:1',
  name: 'Morgan',
  isOwner: false,
  outreach: 'enabled',
  lastDmAt: '2026-12-19T10:00:00.000Z',
  lastHeardAt: '2026-12-19T10:00:00.000Z',
  counts: { openThreads: 1, openPromises: 1, curiosities: 0, facts: 3 },
  mindNodes: 2,
  ...over,
});

const memory = (over: Partial<MemoryItem> = {}): MemoryItem => ({
  id: 'm1',
  kind: 'lesson',
  personId: 'discord:1',
  personName: 'Morgan',
  title: 'Tides',
  section: null,
  content: 'line one\nline two\nline three',
  status: 'open',
  visibility: { kind: 'private', audience: ['discord:1'] },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
  revisions: 2,
  ...over,
});

const memoryDetail = (over: Partial<MemoryDetail> = {}): MemoryDetail => ({
  memory: memory(),
  revisions: [
    {
      rev: 1,
      content: 'line one',
      title: 'Tides',
      status: 'open',
      visibility: { kind: 'public' },
      changedByRunId: '01RUNA',
      reason: 'learned more',
      ts: '2026-12-10T10:00:00.000Z',
    },
    {
      rev: 2,
      content: 'line one\nline two',
      title: 'Tides',
      status: 'open',
      visibility: { kind: 'public' },
      changedByRunId: null,
      reason: null,
      ts: '2026-12-15T10:00:00.000Z',
    },
  ],
  ...over,
});

const request = (over: Partial<AdminRequest> = {}): AdminRequest => ({
  id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
  action: 'memory_revert',
  createdAt: '2026-12-20T11:59:00.000Z',
  status: 'pending',
  summary: {},
  result: null,
  resultError: null,
  hint: null,
  ...over,
});

const refused = (code: string, message: string): AdminRequest =>
  request({
    status: 'refused',
    result: {
      id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
      action: 'memory_revert',
      status: 'refused',
      code,
      message,
      processedAt: '2026-12-20T12:00:00.000Z',
    },
  });

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

function renderStatic(el: ReactElement, qc = client(), at = '/'): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter initialEntries={[at]}>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function seedError(qc: QueryClient, queryKey: readonly unknown[], status: number): void {
  const q = qc.getQueryCache().build(qc, { queryKey: [...queryKey] });
  q.setState({ ...q.state, status: 'error', error: new ApiError(status, 'not_found', 'nope') });
}

describe('global search: the palette model', () => {
  it('offers only pages without text', () => {
    const m = paletteModel('', null, () => 'now');
    expect(m.sections.map((s) => s.title)).toEqual(['Go to']);
    expect(m.items.some((i) => i.label === 'Go to People')).toBe(true);
    expect(m.items.some((i) => i.label === 'Go to Memory & merges')).toBe(true);
  });

  it('groups the hits after the go-to actions, in a fixed order, and ends with all results', () => {
    const m = paletteModel('tide', result(), () => '1 h ago');
    expect(m.sections.map((s) => s.title)).toEqual([
      'Go to',
      'People',
      'Runs',
      'Messages',
      'Memories',
      'Promises',
      'Mind',
      'More',
    ]);
    expect(m.items[0]?.to).toBe('/runs?q=tide');
    expect(m.items[1]?.to).toBe('/activity?q=tide');
    expect(m.items.at(-1)).toMatchObject({ to: '/search?q=tide', hint: '6 found' });
    // The flat list is what the arrow keys walk through: every section's rows in order.
    expect(m.items).toHaveLength(m.sections.reduce((n, s) => n + s.items.length, 0));
    const memoryRow = m.items.find((i) => i.type === 'memories');
    expect(memoryRow?.hint).toBe('Morgan · lesson · 1 h ago');
  });

  it('leaves empty groups out and keeps the go-to part while the search has not answered', () => {
    const r = emptyResult();
    r.runs = [hit({ id: '01R' })];
    expect(paletteModel('tide', r, () => '').sections.map((s) => s.title)).toEqual([
      'Go to',
      'Runs',
      'More',
    ]);
    expect(paletteModel('tide', null, () => '').sections.map((s) => s.title)).toEqual(['Go to']);
  });

  it('opens every kind of hit where it lives, with encoded ids', () => {
    expect(hitHref('people', hit({ id: 'discord:1' }))).toBe('/people?person=discord%3A1');
    expect(hitHref('memories', hit({ id: 'm/1' }))).toBe('/memory?memory=m%2F1');
    expect(hitHref('runs', hit({ id: '01R' }))).toBe('/runs?run=01R');
    expect(hitHref('messages', hit({ id: '99', runId: '01R' }))).toBe('/runs?run=01R');
    expect(hitHref('messages', hit({ id: '99', runId: null }))).toBe('/messages/99');
    expect(hitHref('promises', hit({ title: 'a&b' }))).toBe('/promises?q=a%26b');
    expect(hitHref('mindNodes', hit({ id: 'n 1' }))).toBe('/mind/explore?node=n%201');
  });

  it('marks matches case-insensitively without HTML', () => {
    expect(markMatches('Tide and tide', 'tide')).toEqual([
      { text: 'Tide', hit: true },
      { text: ' and ', hit: false },
      { text: 'tide', hit: true },
    ]);
    expect(markMatches('abc', '')).toEqual([{ text: 'abc', hit: false }]);
  });

  it('wraps the arrow keys around', () => {
    expect(moveIndex(0, -1, 5)).toBe(4);
    expect(moveIndex(4, 1, 5)).toBe(0);
    expect(moveIndex(2, 1, 0)).toBe(0);
  });

  it('keeps the active row on the same item when the list changes', () => {
    expect(followActive(['a', 'b', 'c'], ['x', 'a', 'b', 'c'], 2)).toBe(3);
    expect(followActive(['a', 'b'], ['b', 'a'], 0)).toBe(1);
    expect(followActive(['a', 'b'], ['x', 'y'], 1)).toBe(0);
    expect(followActive([], ['x'], 0)).toBe(0);
    expect(followActive(['a'], [], 0)).toBe(0);
  });
});

describe('global search: the palette in the browser', () => {
  let container: HTMLDivElement;
  let root: Root;
  let where = '';
  let closed = 0;
  function Probe() {
    const loc = useLocation();
    useEffect(() => {
      where = `${loc.pathname}${loc.search}`;
    });
    return null;
  }
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    where = '';
    closed = 0;
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  function mount(qc: QueryClient): HTMLInputElement {
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <CommandPalette
              debounceMs={0}
              onClose={() => {
                closed += 1;
              }}
            />
            <Probe />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    const input = container.querySelector('input');
    if (input === null) throw new Error('no input');
    return input;
  }

  function type(input: HTMLInputElement, text: string): void {
    // React tracks the value it set: go through the prototype's setter so it sees a change.
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
      desc?.set?.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  function key(input: HTMLInputElement, k: string, times = 1): void {
    for (let i = 0; i < times; i++)
      act(() => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      });
  }

  it('shows grouped hits and opens the selected one with the keyboard', () => {
    const qc = client();
    qc.setQueryData(searchKeys.query('tide', 5), result());
    const input = mount(qc);
    type(input, 'tide');
    const groups = [...container.querySelectorAll('[role="group"]')].map((g) =>
      g.getAttribute('aria-label'),
    );
    expect(groups).toEqual([
      'Go to',
      'People',
      'Runs',
      'Messages',
      'Memories',
      'Promises',
      'Mind',
      'More',
    ]);
    expect(container.querySelectorAll('mark').length).toBeGreaterThan(0);
    // Go to: runs and activity search (no page label contains "tide"); then Morgan, then the run.
    key(input, 'ArrowDown', 3);
    expect(container.querySelector('[aria-selected="true"]')?.textContent).toContain('Heartbeat');
    key(input, 'Enter');
    expect(where).toBe('/runs?run=01RUN1');
    expect(closed).toBe(1);
  });

  it('keeps the highlighted row when a new answer arrives between two key presses', async () => {
    const qc = client();
    qc.setQueryData(searchKeys.query('tide', 5), result());
    const input = mount(qc);
    type(input, 'tide');
    // Runs search, activity search, Morgan, then the heartbeat run.
    key(input, 'ArrowDown', 3);
    expect(container.querySelector('[aria-selected="true"]')?.textContent).toContain('Heartbeat');
    // A fresher answer for the same text: one more person slides in above the run.
    await act(async () => {
      qc.setQueryData(searchKeys.query('tide', 5), {
        ...result(),
        people: [
          hit({ id: 'discord:2', kind: 'person', title: 'Taylor', when: null }),
          hit({ id: 'discord:1', kind: 'person', title: 'Morgan', when: null }),
        ],
      });
      await vi.waitFor(() => {
        expect(container.textContent).toContain('Taylor');
      });
    });
    expect(container.querySelector('[aria-selected="true"]')?.textContent).toContain('Heartbeat');
    key(input, 'Enter');
    expect(where).toBe('/runs?run=01RUN1');
  });

  it('goes back to the first row when the highlighted one is gone', async () => {
    const qc = client();
    qc.setQueryData(searchKeys.query('tide', 5), result());
    const input = mount(qc);
    type(input, 'tide');
    key(input, 'ArrowDown', 3);
    await act(async () => {
      qc.setQueryData(searchKeys.query('tide', 5), { ...result(), runs: [] });
      await vi.waitFor(() => {
        expect(container.textContent).not.toContain('Heartbeat');
      });
    });
    key(input, 'Enter');
    expect(where).toBe('/runs?q=tide');
  });

  it('moves up from the first row to the last (all results)', () => {
    const qc = client();
    qc.setQueryData(searchKeys.query('tide', 5), result());
    const input = mount(qc);
    type(input, 'tide');
    key(input, 'ArrowUp');
    key(input, 'Enter');
    expect(where).toBe('/search?q=tide');
  });

  it('says which core it needs when the search answers 404, and keeps the go-to actions', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json(
          { error: { code: 'not_found', message: 'unknown API route' } },
          { status: 404 },
        ),
      ),
    );
    const input = mount(client());
    type(input, 'tide');
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain('needs yuki-core 0.11.0 (contract 2.13.0)');
      });
    });
    vi.unstubAllGlobals();
    expect(container.textContent).toContain('Runs matching “tide”');
    key(input, 'Enter');
    expect(where).toBe('/runs?q=tide');
  });
});

describe('memory table beside the drawer', () => {
  it('folds kind and status into the memory cell so no column needs a sideways scroll', () => {
    expect(memoryColumns(NOW, false).map((c) => c.key)).toEqual([
      'kind',
      'person',
      'content',
      'status',
      'updated',
      'revisions',
      'visibility',
    ]);
    const compact = memoryColumns(NOW, true);
    expect(compact.map((c) => c.key)).toEqual(['content', 'person', 'updated']);
    const cell = compact[0];
    if (cell === undefined) throw new Error('no column');
    const html = renderToStaticMarkup(
      <MemoryRouter>{cell.cell(memory({ status: 'active', content: XSS }))}</MemoryRouter>,
    );
    expect(html).toContain('>active<');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');
  });
});

describe('people', () => {
  it('groups the owner, this week, earlier and never in a DM, latest contact first', () => {
    const groups = groupPeople(
      [
        person({ id: 'a', name: 'Old', lastDmAt: '2026-11-01T10:00:00.000Z', lastHeardAt: null }),
        person({ id: 'o', name: 'Owner', isOwner: true, lastDmAt: null }),
        person({ id: 'b', name: 'Fresh', lastDmAt: '2026-12-20T10:00:00.000Z' }),
        person({ id: 'c', name: 'Never', lastDmAt: null, lastHeardAt: '2026-12-20T09:00:00.000Z' }),
        person({
          id: 'd',
          name: 'Recent',
          lastDmAt: '2026-12-18T10:00:00.000Z',
          lastHeardAt: null,
        }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.title, g.items.map((p) => p.name)])).toEqual([
      ['You', ['Owner']],
      ['Talked this week', ['Fresh', 'Recent']],
      ['Earlier', ['Old']],
      ['Never in a DM', ['Never']],
    ]);
    expect(groupPeople([], NOW)).toEqual([]);
  });

  it('filters by name or id and reads outreach', () => {
    const all = [person(), person({ id: 'discord:2', name: 'Taylor' })];
    expect(filterPeople(all, 'tay').map((p) => p.name)).toEqual(['Taylor']);
    expect(filterPeople(all, 'discord:1').map((p) => p.name)).toEqual(['Morgan']);
    expect(outreachInfo('disabled')).toMatchObject({ label: 'outreach off', tone: 'quiet' });
    expect(outreachInfo('reduced').tone).toBe('warn');
  });

  it('keeps the colon of a person id in the API path and encodes the rest', () => {
    expect(personApiPath('discord:123')).toBe('/api/v1/people/discord:123');
    expect(personApiPath('a/b')).toBe('/api/v1/people/a%2Fb');
  });
});

describe('names on runs', () => {
  const run = (over: Partial<TurnSummary> = {}) => ({
    person: 'discord:1',
    laneName: 'discord DM with Morgan',
    personName: undefined as string | null | undefined,
    ...over,
  });
  it('prefers the name the core sends with the run, then the old guesses', () => {
    expect(runPersonLabel('discord:1', run({ personName: 'Mo' }), new Map())).toBe('Mo');
    expect(runPersonLabel('discord:1', run({ personName: null }), new Map())).toBe('Morgan');
    expect(
      runPersonLabel('discord:9', run({ laneName: '#general' }), new Map([['discord:9', 'Kai']])),
    ).toBe('Kai');
    expect(runPersonName(run({ person: null, personName: 'Mo' }), new Map())).toBe('Mo');
    expect(runPersonName(run({ person: null, laneName: '#general' }), new Map())).toBeNull();
  });
});

describe('memory revisions', () => {
  it('pairs each revision with the version that followed it, newest first', () => {
    const steps = revisionSteps(memoryDetail());
    expect(steps.map((s) => [s.rev, s.afterLabel, s.before, s.after])).toEqual([
      [2, 'now', 'line one\nline two', 'line one\nline two\nline three'],
      [1, 'rev 2', 'line one', 'line one\nline two'],
    ]);
    expect(steps.every((s) => !s.sameAsNow)).toBe(true);
    const same = revisionSteps(memoryDetail({ memory: memory({ content: 'line one\nline two' }) }));
    expect(same[0]?.sameAsNow).toBe(true);
    expect(visibilityLabel({ kind: 'private', audience: ['a:1', 'b:2'] })).toBe(
      'private · 2 people',
    );
  });

  it('walks the revert through confirm, sending, waiting, done and refused', () => {
    const base = { confirming: false, sending: false, filed: false, request: null };
    expect(revertPhase(base)).toBe('idle');
    expect(revertPhase({ ...base, confirming: true })).toBe('confirming');
    expect(revertPhase({ ...base, sending: true })).toBe('sending');
    expect(revertPhase({ ...base, filed: true })).toBe('waiting');
    expect(revertPhase({ ...base, filed: true, request: request() })).toBe('waiting');
    expect(revertPhase({ ...base, filed: true, request: request({ status: 'applied' }) })).toBe(
      'done',
    );
    expect(
      revertPhase({ ...base, filed: true, request: refused('unknown_memory', 'no revision 9') }),
    ).toBe('refused');
  });

  it('reads a lessons refusal in plain words, other refusals with their message', () => {
    const lessons = refused(
      'memory_failed',
      'rewrite_loses_lessons: reverting to rev 1 would leave out 1 distinct statement(s)',
    );
    expect(isLessonsRefusal(lessons)).toBe(true);
    expect(requestBanner(lessons)).toEqual({
      tone: 'bad',
      title: 'Refused',
      detail: LESSONS_REFUSAL,
    });
    expect(LESSONS_REFUSAL).toBe('Lessons only grow: this version would drop a statement.');
    const other = refused('memory_failed', 'tainted: the label would loosen');
    expect(isLessonsRefusal(other)).toBe(false);
    expect(requestBanner(other)).toMatchObject({
      title: 'Refused: memory failed',
      detail: 'tainted: the label would loosen',
    });
    expect(
      requestBanner(
        request({
          status: 'applied',
          result: {
            ...lessons.result!,
            status: 'applied',
            code: 'ok',
            message: 'memory m1 reverted to rev 1',
          },
        }),
      ),
    ).toMatchObject({
      tone: 'ok',
      title: 'Reverted ✓',
    });
  });

  it('shows the right controls in every phase', () => {
    const props = {
      rev: 1,
      disabled: false,
      sameAsNow: false,
      request: undefined,
      error: null,
      onRevert: () => undefined,
      onConfirm: () => undefined,
      onCancel: () => undefined,
    };
    expect(renderStatic(<RevertControls {...props} phase="idle" />)).toContain(
      'Revert to this version',
    );
    expect(renderStatic(<RevertControls {...props} phase="idle" sameAsNow />)).toContain(
      'This is what the memory says now.',
    );
    const confirm = renderStatic(<RevertControls {...props} phase="confirming" />);
    expect(confirm).toContain('Revert to rev 1?');
    expect(confirm).toContain('Cancel');
    expect(renderStatic(<RevertControls {...props} phase="sending" />)).toContain('Sending…');
    expect(
      renderStatic(<RevertControls {...props} phase="waiting" request={request()} />),
    ).toContain('Waiting for the server…');
    const lessons = renderStatic(
      <RevertControls
        {...props}
        phase="refused"
        request={refused('memory_failed', 'rewrite_loses_lessons: would leave out 2')}
      />,
    );
    expect(lessons).toContain(LESSONS_REFUSAL);
    expect(lessons).not.toContain('rewrite_loses_lessons');
    expect(
      renderStatic(
        <RevertControls
          {...props}
          phase="idle"
          error={new ApiError(409, 'busy', 'A revert of this memory is already waiting')}
        />,
      ),
    ).toContain('A revert of this memory is already waiting');
  });
});

describe('counts and right now', () => {
  it('writes the runs total with failures and cost', () => {
    expect(
      runsTotalLine({
        total: 412,
        byKind: {},
        byOutcome: { replied: 400, llm_error: 2, no_reply: 10 },
        costUsd: 3.1,
      }),
    ).toBe('412 runs · 2 failed · $3.10');
    expect(runsTotalLine({ total: 1, byKind: {}, byOutcome: {}, costUsd: 0 })).toBe('1 run · $0');
  });

  it('joins the lanes with their last message, latest first, and adds lanes only now knows', () => {
    const rows = laneRows({
      lanes: [
        { lane: 'a', laneName: '#general', state: 'idle', queued: 1 },
        { lane: 'b', laneName: 'DM with Morgan', state: 'running', queued: 0 },
      ],
      now: {
        running: [],
        lanes: [
          { lane: 'b', laneName: 'DM with Morgan', lastMessageAt: '2026-12-20T11:59:00.000Z' },
          { lane: 'c', laneName: '#art', lastMessageAt: '2026-12-20T10:00:00.000Z' },
        ],
        jobRunning: null,
        research: null,
      },
    });
    expect(rows.map((r) => [r.lane, r.state, r.lastMessageAt])).toEqual([
      ['b', 'running', '2026-12-20T11:59:00.000Z'],
      ['c', 'idle', '2026-12-20T10:00:00.000Z'],
      ['a', 'idle', null],
    ]);
    expect(laneRows({ lanes: [{ lane: 'a', laneName: 'x', state: 'idle', queued: 0 }] })).toEqual([
      { lane: 'a', laneName: 'x', state: 'idle', queued: 0, lastMessageAt: null },
    ]);
  });
});

describe('an older core (404)', () => {
  it('People says which core it needs', () => {
    const qc = client();
    seedError(qc, peopleKeys.list, 404);
    const html = renderStatic(<PeoplePage />, qc, '/people');
    expect(html).toContain('needs yuki-core 0.11.0 (contract 2.13.0)');
    expect(html).not.toContain('role="alert"');
  });

  it('Memory says which core it needs', () => {
    const qc = client();
    seedError(qc, ['/api/v1/memories', { limit: 50 }], 404);
    const html = renderStatic(<MemoryPage />, qc, '/memory');
    expect(html).toContain('needs yuki-core 0.11.0 (contract 2.13.0)');
  });

  it('Search says which core it needs', () => {
    const qc = client();
    seedError(qc, searchKeys.query('tide', 20), 404);
    const html = renderStatic(<SearchPage />, qc, '/search?q=tide');
    expect(html).toContain('needs yuki-core 0.11.0 (contract 2.13.0)');
  });

  it('other errors are errors, with a retry', () => {
    const qc = client();
    seedError(qc, peopleKeys.list, 500);
    const html = renderStatic(<PeoplePage />, qc, '/people');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('contract 2.13.0');
  });
});

describe('untrusted text in the new views', () => {
  function expectInert(html: string): void {
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  }

  it('renders search hits as text', () => {
    const r = emptyResult();
    r.memories = [hit({ id: 'm"1', title: XSS, snippet: XSS2, personName: XSS })];
    r.people = [hit({ id: 'discord:1', title: XSS, personName: XSS })];
    const html = renderStatic(<SearchResults result={r} q="img" group="" now={NOW} />);
    expectInert(html);
    expect(html).toContain('href="/memory?memory=m%221"');
  });

  it('renders a person page as text', () => {
    const detail: PersonDetail = {
      person: person({ name: XSS, id: 'discord:1' }),
      pages: [
        memory({
          id: 'pp1',
          kind: 'person_page',
          content: `Who they are to me: ${XSS}\nRunning jokes:\n- ${XSS2}\n${XSS}: ${XSS2}`,
        }),
      ],
      threads: [
        memory({
          id: 't1',
          kind: 'thread',
          title: XSS,
          content: XSS2,
          endsAt: '2026-12-20T14:00:00.000Z',
        }),
      ],
      promises: [
        {
          id: 'p1',
          content: XSS,
          person: { id: 'discord:1', name: XSS },
          createdAt: '2026-12-10T10:00:00.000Z',
          status: 'open',
          dueAt: null,
          progressAt: '2026-12-10T10:00:00.000Z',
          heartbeatAt: null,
          stale: true,
        },
      ],
      curiosities: [memory({ id: 'c1', kind: 'curiosity', content: XSS })],
      facts: [memory({ id: 'f1', kind: 'person_fact', title: null, content: XSS })],
      mindNodes: [{ id: 'n1', type: 'curiosity', title: XSS, status: 'open', score: 0.5 }],
      runs: [
        {
          runId: '01RUN',
          startedAt: '2026-12-19T10:00:00.000Z',
          endedAt: null,
          kind: 'chat',
          lane: 'discord:dm:1',
          laneName: 'DM with Morgan',
          person: 'discord:1',
          personName: XSS,
          outcome: 'replied',
          models: [],
          fallback: false,
          tools: [],
          latencyMs: 10,
          inputTokens: 1,
          outputTokens: 1,
          cachedTokens: 0,
          costUsd: 0.004,
          error: null,
          question: XSS2,
          reply: XSS,
          replyMessageId: null,
          replyPlatformMessageId: null,
          hasTrace: false,
        },
      ],
    };
    const html = renderStatic(
      <PersonDetailView
        detail={detail}
        now={NOW}
        name="Yuki"
        people={new Map()}
        runHref={(id) => `/runs?run=${id}`}
      />,
    );
    expectInert(html);
    expect(html).toContain('Close');
    // A mind chip opens the node itself: its list with its drawer.
    expect(html).toContain('href="/mind/curiosities?node=n1"');
    expect(html).toContain('href="/memory?memory=t1"');
    expect(html).toContain('href="/memory?memory=pp1"');
    expect(html).toContain('doing this now');
  });

  it('renders a memory and its history as text', () => {
    const d = memoryDetail({
      memory: memory({ title: XSS, content: `${XSS}\n${XSS2}`, personName: XSS }),
    });
    const first = d.revisions[0];
    if (first !== undefined) d.revisions[0] = { ...first, reason: XSS, content: XSS2 };
    const html = renderStatic(<MemoryDetailView detail={d} now={NOW} />);
    expectInert(html);
    expect(html).toContain('rev 2');
    expect(html).toContain('Revert to this version');
  });
});
