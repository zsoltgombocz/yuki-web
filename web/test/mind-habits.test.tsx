// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestOutcome } from '../src/components/admin-requests';
import { TimelineEntry } from '../src/components/mind-timeline';
import { MindNodeDetailWithUndo } from '../src/components/mind-undo';
import { MindHabitsList, MindKey, MindNodeDetailView } from '../src/components/mind-view';
import { AuthProvider, useAuth } from '../src/lib/auth';
import {
  mindKeys,
  mindNodeDetailSchema,
  type MindEdge,
  type MindEvent,
  type MindNode,
  type MindNodeDetail,
} from '../src/lib/mind';
import {
  builtinLabel,
  canUndoEvent,
  habitGroups,
  habitInfo,
  habitRhythm,
  MIND_REVERT_PATH,
  revertBody,
  sparkInfo,
  sparkKindLabel,
  sparkOutcomeLabel,
  undoneEvents,
} from '../src/lib/mind-habits';
import { mindTimelineKeys, timelineKindLabel } from '../src/lib/mind-timeline';
import type { AdminRequest } from '../src/lib/persona';
import { requestBanner } from '../src/lib/step-up';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const REQ_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

const node = (over: Partial<MindNode> = {}): MindNode => ({
  id: 'n_habit',
  type: 'habit',
  title: 'Sketch the sea',
  body: '',
  status: 'active',
  score: 0.62,
  data: {},
  visibility: { kind: 'public' },
  origin: 'habit',
  personId: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-21T10:00:00.000Z',
  lastTouchedAt: '2026-12-21T10:00:00.000Z',
  ...over,
});

const event = (over: Partial<MindEvent> = {}): MindEvent => ({
  id: 1,
  ts: '2026-12-21T10:00:00.000Z',
  nodeId: 'n_habit',
  type: 'updated',
  data: {},
  runId: null,
  visibility: { kind: 'public' },
  ...over,
});

const edge = (over: Partial<MindEdge> = {}): MindEdge => ({
  id: 'e1',
  from: 'n_curiosity',
  to: 'n_spark',
  kind: 'triggered_by',
  uses: 1,
  visibility: { kind: 'public' },
  createdAt: '2026-12-21T10:00:00.000Z',
  lastUsedAt: '2026-12-21T10:00:00.000Z',
  ...over,
});

const detailOf = (n: MindNode, over: Partial<MindNodeDetail> = {}): MindNodeDetail => ({
  node: n,
  events: [],
  edges: [],
  thoughts: [],
  runs: [],
  ...over,
});

const HABIT_DATA = {
  task: 'Draw one wave in words.',
  every_hours: 6,
  window: [9, 17],
  tools: ['note_write', 'web_search'],
  why: 'It slows me down.',
  runs: [
    { at: '2026-12-20T09:00:00.000Z', rating: 'dull' },
    { at: '2026-12-21T09:00:00.000Z', rating: 'enjoyed' },
    { at: '2026-12-21T11:00:00.000Z' },
  ],
};

/** Shows the CSRF token the session gave, so a test can wait until it is there. */
function CsrfProbe() {
  return <span data-testid="csrf">{useAuth().csrfToken ?? ''}</span>;
}

function renderStatic(el: ReactElement): string {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

describe('habit details', () => {
  it('reads a habit of her own leniently, newest run first', () => {
    const info = habitInfo(node({ data: HABIT_DATA }));
    expect(info).toEqual({
      builtin: null,
      task: 'Draw one wave in words.',
      everyHours: 6,
      window: [9, 17],
      tools: ['note_write', 'web_search'],
      why: 'It slows me down.',
      runs: [
        { at: '2026-12-21T11:00:00.000Z', rating: null },
        { at: '2026-12-21T09:00:00.000Z', rating: 'enjoyed' },
        { at: '2026-12-20T09:00:00.000Z', rating: 'dull' },
      ],
    });
    expect(habitInfo(node({ type: 'curiosity', data: HABIT_DATA }))).toBeNull();
  });

  it('skips malformed fields instead of failing', () => {
    const info = habitInfo(
      node({
        data: {
          builtin: 'reflect',
          task: 7,
          every_hours: -2,
          window: [9],
          tools: ['ok', 3, ''],
          why: null,
          runs: [{ at: '2026-12-21T09:00:00.000Z', rating: 'thrilled' }, 'x', { rating: 'dull' }],
        },
      }),
    );
    expect(info).toEqual({
      builtin: 'reflect',
      task: '',
      everyHours: null,
      window: null,
      tools: ['ok'],
      why: '',
      runs: [{ at: '2026-12-21T09:00:00.000Z', rating: null }],
    });
  });

  it('says how often a habit runs', () => {
    expect(habitRhythm({ everyHours: 6, window: [9, 17] })).toBe('every 6 hours · 09:00–17:00');
    expect(habitRhythm({ everyHours: 1, window: null })).toBe('every hour');
    expect(habitRhythm({ everyHours: 24, window: null })).toBe('once a day');
    expect(habitRhythm({ everyHours: 48, window: null })).toBe('every 2 days');
    expect(habitRhythm({ everyHours: null, window: null })).toBe('any time');
    expect(builtinLabel('people_threads')).toBe('People threads');
    expect(builtinLabel('something_else')).toBe('Something else');
  });

  it('lists active habits by strength and folds the others, paused first', () => {
    const { active, other } = habitGroups([
      node({ id: 'a', score: 0.3 }),
      node({ id: 'b', score: 0.9 }),
      node({ id: 'c', status: 'dropped', score: 0.9 }),
      node({ id: 'd', status: 'paused', score: 0.1 }),
      node({ id: 'e', status: 'ended', score: 0.5 }),
      node({ id: 'f', type: 'curiosity' }),
    ]);
    expect(active.map((n) => n.id)).toEqual(['b', 'a']);
    expect(other.map((n) => n.id)).toEqual(['d', 'e', 'c']);
  });

  it('shows built-in or own, task, rhythm, tools, why, strength, runs and status', () => {
    const html = renderStatic(
      <MindNodeDetailView
        detail={detailOf(node({ data: HABIT_DATA }))}
        people={new Map()}
        titles={new Map()}
        now={NOW}
      />,
    );
    expect(html).toContain('Her own');
    expect(html).toContain('Draw one wave in words.');
    expect(html).toContain('every 6 hours · 09:00–17:00');
    expect(html).toContain('note_write');
    expect(html).toContain('web_search');
    expect(html).toContain('It slows me down.');
    expect(html).toContain('strength</span> now');
    expect(html).toContain('0.62');
    expect(html).toContain('>enjoyed<');
    expect(html).toContain('>dull<');
    expect(html).toContain('>not rated<');
    expect(html).toContain('>active<');
    const builtin = renderStatic(
      <MindNodeDetailView
        detail={detailOf(node({ data: { builtin: 'voice_check', every_hours: 12 } }))}
        people={new Map()}
        titles={new Map()}
        now={NOW}
      />,
    );
    expect(builtin).toContain('Built in');
    expect(builtin).toContain('Voice check');
    expect(builtin).toContain('Not run yet');
  });

  it('shows the Habits list with active ones first and the rest folded', () => {
    const html = renderStatic(
      <MindHabitsList
        nodes={[
          node({ id: 'h1', title: 'Weak one', score: 0.2, data: HABIT_DATA }),
          node({ id: 'h2', title: 'Strong one', score: 0.8, data: { builtin: 'reflect' } }),
          node({ id: 'h3', title: 'Old one', status: 'dropped' }),
          node({ id: 'c1', type: 'curiosity', title: 'Not a habit' }),
        ]}
        people={new Map()}
        now={NOW}
        onSelect={() => undefined}
      />,
    );
    expect(html).toContain('Active (2)');
    expect(html.indexOf('Strong one')).toBeLessThan(html.indexOf('Weak one'));
    expect(html).toContain('built in · Reflect');
    expect(html).toContain('her own');
    expect(html).toMatch(/<details[^>]*><summary[^>]*>Paused, ended and dropped \(1\)/);
    expect(html).toContain('Old one');
    expect(html).not.toContain('Not a habit');
    expect(
      renderStatic(<MindHabitsList nodes={[]} people={new Map()} onSelect={() => 0} />),
    ).toContain('No habits yet');
  });

  it('has habits and sparks in the key', () => {
    const html = renderStatic(<MindKey />);
    expect(html).toContain('a habit');
    expect(html).toContain('a spark');
  });
});

describe('spark details', () => {
  const spark = (over: Partial<MindNode> = {}): MindNode =>
    node({
      id: 'n_spark',
      type: 'spark',
      title: 'Someone asked about tides',
      status: 'answered',
      score: 0.82,
      data: { kind: 'new_person', outcome: 'curiosity' },
      ...over,
    });

  it('reads kind, outcome, strength and what it led to', () => {
    expect(sparkInfo(spark(), [edge(), edge({ id: 'e2', kind: 'related_to', from: 'x' })])).toEqual(
      { kind: 'new_person', outcome: 'curiosity', strong: true, ledTo: ['n_curiosity'] },
    );
    expect(sparkInfo(spark({ score: 0.69, data: {} }), [])).toEqual({
      kind: null,
      outcome: null,
      strong: false,
      ledTo: [],
    });
    expect(sparkInfo(spark({ score: 0.7 }), [])?.strong).toBe(true);
    expect(sparkInfo(node(), [])).toBeNull();
    expect(sparkKindLabel('surprise')).toBe('A surprising conversation');
    expect(sparkKindLabel('contradiction')).toBe('Turned one of her opinions');
    expect(sparkKindLabel('reaction')).toBe('An unexpected reaction');
    expect(sparkKindLabel('new_kind')).toBe('new kind');
    expect(sparkOutcomeLabel('nothing')).toBe('Nothing for now');
    expect(sparkOutcomeLabel('opinion')).toBe('An opinion change');
  });

  it('shows the kind, strength, strong mark, status, outcome and a link to what it led to', () => {
    const selected: string[] = [];
    const html = renderStatic(
      <MindNodeDetailView
        detail={detailOf(spark(), { edges: [edge()] })}
        people={new Map()}
        titles={new Map([['n_curiosity', 'Why do tides lag the moon?']])}
        now={NOW}
        onSelectNode={(id) => selected.push(id)}
      />,
    );
    expect(html).toContain('Someone new wrote');
    expect(html).toContain('0.82');
    expect(html).toContain('>strong<');
    expect(html).toContain('>answered<');
    expect(html).toContain('A new curiosity');
    expect(html).toContain('Led to');
    expect(html).toContain('Why do tides lag the moon?');
    const faded = renderStatic(
      <MindNodeDetailView
        detail={detailOf(spark({ status: 'faded', score: 0.3, data: { kind: 'reaction' } }))}
        people={new Map()}
        titles={new Map()}
        now={NOW}
      />,
    );
    expect(faded).toContain('not strong');
    expect(faded).toContain('Faded unanswered');
    expect(faded).not.toContain('Led to');
  });
});

describe('which events can be undone', () => {
  it('follows root: not an undo, a link or a thought, and only with previous values', () => {
    expect(canUndoEvent(event({ type: 'created', data: { title: 'x' } }))).toBe(true);
    expect(canUndoEvent(event({ type: 'updated', data: { prev: { title: 'a' } } }))).toBe(true);
    expect(canUndoEvent(event({ type: 'score', data: { score: 1, prev: { score: 0 } } }))).toBe(
      true,
    );
    expect(canUndoEvent(event({ type: 'habit_run', data: { prev: { data: {} } } }))).toBe(true);
    expect(canUndoEvent(event({ type: 'research', data: { prev: { score: 0.2 } } }))).toBe(true);
    expect(canUndoEvent(event({ type: 'reverted', data: { prev: { title: 'a' } } }))).toBe(false);
    expect(canUndoEvent(event({ type: 'linked', data: { to: 'x', kind: 'y' } }))).toBe(false);
    expect(canUndoEvent(event({ type: 'thought', data: {} }))).toBe(false);
    expect(canUndoEvent(event({ type: 'updated', data: {} }))).toBe(false);
    expect(canUndoEvent(event({ type: 'updated', data: { prev: {} } }))).toBe(false);
    expect(canUndoEvent(event({ type: 'updated', data: { prev: 'x' } }))).toBe(false);
    expect(canUndoEvent(event({ type: 'created', nodeId: null }))).toBe(false);
  });

  it('knows which events an undo already undid', () => {
    expect(
      undoneEvents([
        event({ id: 9, type: 'reverted', data: { reason: 'the owner undid event 4 (updated)' } }),
        event({ id: 10, type: 'reverted', data: { reason: 'no number here' } }),
        event({ id: 11, type: 'updated', data: { reason: 'the owner undid event 5 (updated)' } }),
      ]),
    ).toEqual(new Map([[4, 9]]));
    expect(revertBody(42)).toEqual({ eventId: 42 });
  });

  it('shows event ids on every change and Undo only where root can undo it', () => {
    const detail = detailOf(node(), {
      events: [
        event({ id: 3, type: 'created', data: { title: 'Sketch the sea', score: 0.5 } }),
        event({ id: 4, type: 'score', data: { score: 0.6, prev: { score: 0.5 } } }),
        event({ id: 5, type: 'linked', data: { to: 'x', kind: 'related_to' } }),
        event({ id: 6, type: 'updated', data: { title: 'New' } }),
        event({ id: 7, type: 'status', data: { status: 'paused', prev: { status: 'active' } } }),
        event({ id: 8, type: 'reverted', data: { reason: 'the owner undid event 7 (status)' } }),
      ],
    });
    const html = renderStatic(
      <MindNodeDetailView
        detail={detail}
        people={new Map()}
        titles={new Map()}
        now={NOW}
        undo={{ onUndo: () => undefined, busy: false }}
      />,
    );
    for (const id of [3, 4, 6, 7, 8]) expect(html).toContain(`event ${String(id)}`);
    expect(html).toContain('aria-label="Undo event 3"');
    expect(html).toContain('aria-label="Undo event 4"');
    // A link is not a change in the list; a change without previous values, an undo and an event
    // already undone get no button.
    expect(html).not.toContain('Undo event 5');
    expect(html).not.toContain('Undo event 6');
    expect(html).not.toContain('Undo event 7');
    expect(html).not.toContain('Undo event 8');
    expect(html).toContain('undone by event 8');
    // Without the undo prop there is no button at all.
    const plain = renderStatic(
      <MindNodeDetailView detail={detail} people={new Map()} titles={new Map()} now={NOW} />,
    );
    expect(plain).not.toContain('Undo event');
    expect(plain).toContain('event 4');
  });
});

describe('timeline kinds', () => {
  it('labels the new kinds and status by node type', () => {
    expect(timelineKindLabel('video_decision')).toBe('your decision');
    expect(timelineKindLabel('reverted')).toBe('undone');
    expect(timelineKindLabel('habit_run')).toBe('habit run');
    expect(timelineKindLabel('progress')).toBe('progress');
    expect(timelineKindLabel('created', 'habit')).toBe('new habit');
    expect(timelineKindLabel('created', 'spark')).toBe('spark');
    expect(timelineKindLabel('created', 'opinion')).toBe('new');
    expect(timelineKindLabel('status', 'project')).toBe('project status');
    expect(timelineKindLabel('status', 'habit')).toBe('habit status');
    expect(timelineKindLabel('updated', 'habit')).toBe('habit');
  });

  it('renders a habit entry with its label and text', () => {
    const html = renderStatic(
      <ol>
        <TimelineEntry
          item={{
            eventId: 12,
            ts: '2026-12-21T10:00:00.000Z',
            nodeId: 'n_habit',
            nodeType: 'habit',
            nodeTitle: 'Sketch the sea',
            kind: 'status',
            what: 'dropped a habit: Sketch the sea',
            why: 'it stopped helping',
            runId: null,
            visibility: { kind: 'public' },
          }}
          people={new Map()}
          onSelectNode={() => undefined}
        />
      </ol>,
    );
    expect(html).toContain('habit status');
    expect(html).toContain('dropped a habit: Sketch the sea');
    expect(html).toContain('it stopped helping');
  });
});

describe('the undo request status', () => {
  const request = (over: Partial<AdminRequest> = {}): AdminRequest => ({
    id: REQ_ID,
    action: 'mind_revert',
    createdAt: '2026-12-21T11:59:00.000Z',
    status: 'pending',
    summary: {},
    result: null,
    resultError: null,
    hint: null,
    ...over,
  });

  it('names the action, its waiting text and its outcome', () => {
    expect(requestBanner(request()).detail).toBe('undoing the change');
    const done = request({
      status: 'applied',
      result: {
        id: REQ_ID,
        action: 'mind_revert',
        status: 'applied',
        code: 'ok',
        message: 'event 4 undone (updated of n_habit)',
        processedAt: '2026-12-21T11:59:10.000Z',
      },
    });
    expect(requestBanner(done)).toEqual({
      tone: 'ok',
      title: 'Undone ✓',
      detail: 'event 4 undone (updated of n_habit)',
    });
    const refused = request({
      status: 'refused',
      result: {
        id: REQ_ID,
        action: 'mind_revert',
        status: 'refused',
        code: 'not_revertible',
        message: 'event 5 (linked) cannot be undone',
        processedAt: '2026-12-21T11:59:10.000Z',
      },
    });
    expect(requestBanner(refused).tone).toBe('bad');
    expect(requestBanner(refused).detail).toBe('event 5 (linked) cannot be undone');
    const html = renderStatic(<RequestOutcome request={request()} />);
    expect(html).toContain('Change of her mind undone');
    expect(html).toContain('Waiting for the server to undo the change');
  });
});

describe('undoing a change from the node details', () => {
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

  it('asks to confirm, files { eventId } with the CSRF token, then reads node, graph and timeline again', async () => {
    const posts: { url: string; body: unknown; csrf: string | null }[] = [];
    let requestStatus: 'pending' | 'applied' = 'pending';
    let sessionRead = false;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (input === '/auth/session') {
        sessionRead = true;
        return Promise.resolve(
          Response.json({ state: 'authenticated', csrfToken: 'csrf-1', sessionId: 's1' }),
        );
      }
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
            action: 'mind_revert',
            createdAt: '2026-12-21T11:59:00.000Z',
            status: requestStatus,
            summary: {},
            result:
              requestStatus === 'applied'
                ? {
                    id: REQ_ID,
                    action: 'mind_revert',
                    status: 'applied',
                    code: 'ok',
                    message: 'event 4 undone (score of n_habit)',
                    processedAt: '2026-12-21T11:59:20.000Z',
                  }
                : null,
            resultError: null,
            hint: null,
          }),
        );
      return Promise.resolve(Response.json({ items: [] }));
    });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false } },
    });
    const invalidated: unknown[] = [];
    const original = qc.invalidateQueries.bind(qc);
    vi.spyOn(qc, 'invalidateQueries').mockImplementation((filters, options) => {
      invalidated.push(filters?.queryKey);
      return original(filters, options);
    });
    const detail = mindNodeDetailSchema.parse(
      detailOf(node(), {
        events: [
          event({ id: 3, type: 'created', data: { title: 'Sketch the sea' } }),
          event({ id: 4, type: 'score', data: { score: 0.6, prev: { score: 0.5 } } }),
        ],
      }),
    );
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <MemoryRouter>
              <CsrfProbe />
              <MindNodeDetailWithUndo
                detail={detail}
                people={new Map()}
                titles={new Map()}
                now={NOW}
              />
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>,
      );
    });
    // Wait for the session, which brings the CSRF token.
    const token = (): string | null | undefined =>
      container.querySelector('[data-testid="csrf"]')?.textContent;
    // Each act flushes what the session answer set; a few rounds are enough.
    for (let i = 0; i < 50 && token() !== 'csrf-1'; i++)
      await act(async () => {
        await Promise.resolve();
      });
    expect(sessionRead).toBe(true);
    expect(token()).toBe('csrf-1');
    const byLabel = (label: string): HTMLButtonElement | null =>
      container.querySelector(`button[aria-label="${label}"]`);
    const byText = (text: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === text);

    // The first click only asks; Cancel leaves everything as it was.
    act(() => {
      byLabel('Undo event 4')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('Undo this change?');
    act(() => {
      byText('Cancel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).not.toContain('Undo this change?');
    expect(posts).toHaveLength(0);

    // A creation says what its undo does.
    act(() => {
      byLabel('Undo event 3')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('It archives the node.');
    act(() => {
      byText('Cancel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    act(() => {
      byLabel('Undo event 4')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      byText('Yes, undo')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(posts).toHaveLength(1);
      });
    });
    expect(posts[0]).toEqual({ url: MIND_REVERT_PATH, body: { eventId: 4 }, csrf: 'csrf-1' });
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain('undoing the change');
      });
    });
    // While it waits, every Undo is disabled.
    expect(byLabel('Undo event 3')?.disabled).toBe(true);

    requestStatus = 'applied';
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['admin', 'request', REQ_ID] });
      await vi.waitFor(() => {
        expect(container.textContent).toContain('Undone ✓');
        expect(container.textContent).toContain('event 4 undone (score of n_habit)');
      });
    });
    expect(invalidated).toEqual(
      expect.arrayContaining([mindKeys.node('n_habit'), mindKeys.graph, mindTimelineKeys.timeline]),
    );
    expect(byLabel('Undo event 3')?.disabled).toBe(false);
  });
});
