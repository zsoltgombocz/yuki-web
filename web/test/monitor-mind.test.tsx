// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activityHourSchema,
  activityTodaySchema,
  analysisExportUrl,
  analysisRangeProblem,
  attentionItemSchema,
  attentionSchema,
  audienceFromValue,
  audienceParams,
  audienceValue,
  capabilityItemSchema,
  commitmentBoard,
  commitmentColumn,
  conversationItemSchema,
  conversationMessageSchema,
  conversationsSchema,
  curiosityGroups,
  doctorSummarySchema,
  dueWords,
  frontItemSchema,
  frontsSchema,
  gapItemSchema,
  healthActivitySchema,
  jobHistorySchema,
  liveEventSchema,
  mergeLiveEvents,
  mindCapabilitiesSchema,
  mindNodeItemSchema,
  mindNodeListSchema,
  mindStateSchema,
  mindStepPageSchema,
  mindStepSchema,
  mindStimuliSchema,
  nodeMoves,
  actionTitles,
  actionWords,
  capabilityDecidable,
  gapDecidable,
  personNowSchema,
  situationGroups,
  spanWords,
  staleReason,
  stateBlockRecordSchema,
  stateItemSchema,
  stateLeftOutSchema,
  stepActionSchema,
  stimulusItemSchema,
  workingSetItemSchema,
} from '../src/lib/mind2';
import {
  askAnswerBody,
  capabilityDecideBody,
  modeSetBody,
  transitionBody,
} from '../src/lib/monitor-actions';
import { MindCapabilitiesPage } from '../src/pages/mind-capabilities';
import { MindCommitmentsPage } from '../src/pages/mind-commitments';
import { MindCuriositiesPage } from '../src/pages/mind-curiosities';
import { MindDecisionsPage } from '../src/pages/mind-decisions';
import { focusNodes, MindNowPage, stateSections } from '../src/pages/mind-now';
import {
  capability,
  client,
  fakeServer,
  gap,
  H,
  iso,
  keysOf,
  liveEvent,
  load,
  MORGAN,
  node,
  NOW,
  objectOf,
  prop,
  stateBlock,
  step,
  TAYLOR,
  wrap,
  zodKeys,
} from './monitor-fixtures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('monitor contract mirror (2.40.0)', () => {
  const item = (doc: string, key = 'items') => prop(load(doc), key).items ?? {};
  it('reads every key of the generated monitor documents', () => {
    expect(load('mind-node-list.schema.json')['x-contract-version']).toBe('2.40.0');
    expect(keysOf(load('mind-node-list.schema.json'))).toEqual(zodKeys(mindNodeListSchema));
    expect(keysOf(item('mind-node-list.schema.json'))).toEqual(zodKeys(mindNodeItemSchema));
    expect(keysOf(load('mind-state.schema.json'))).toEqual(zodKeys(mindStateSchema));
    expect(keysOf(item('mind-state.schema.json'))).toEqual(zodKeys(stateBlockRecordSchema));
    expect(keysOf(load('mind-step-page.schema.json'))).toEqual(zodKeys(mindStepPageSchema));
    const s = item('mind-step-page.schema.json');
    expect(keysOf(s)).toEqual(zodKeys(mindStepSchema));
    expect(keysOf(prop(s, 'stimulus'))).toEqual(zodKeys(mindStepSchema.shape.stimulus));
    expect(keysOf(prop(s, 'actions').items ?? {})).toEqual(zodKeys(stepActionSchema));
    expect(keysOf(load('mind-stimuli.schema.json'))).toEqual(zodKeys(mindStimuliSchema));
    expect(keysOf(item('mind-stimuli.schema.json', 'pending'))).toEqual(
      zodKeys(stimulusItemSchema),
    );
    expect(keysOf(load('mind-capabilities.schema.json'))).toEqual(zodKeys(mindCapabilitiesSchema));
    expect(keysOf(item('mind-capabilities.schema.json'))).toEqual(zodKeys(capabilityItemSchema));
    expect(keysOf(item('mind-capabilities.schema.json', 'gaps'))).toEqual(zodKeys(gapItemSchema));
    expect(keysOf(load('person-now.schema.json'))).toEqual(zodKeys(personNowSchema));
    expect(keysOf(load('fronts.schema.json'))).toEqual(zodKeys(frontsSchema));
    expect(keysOf(item('fronts.schema.json'))).toEqual(zodKeys(frontItemSchema));
    expect(keysOf(load('conversations.schema.json'))).toEqual(zodKeys(conversationsSchema));
    expect(keysOf(item('conversations.schema.json'))).toEqual(zodKeys(conversationItemSchema));
    expect(keysOf(load('attention.schema.json'))).toEqual(zodKeys(attentionSchema));
    expect(keysOf(item('attention.schema.json'))).toEqual(zodKeys(attentionItemSchema));
    const ha = load('health-activity.schema.json');
    expect(keysOf(ha)).toEqual(zodKeys(healthActivitySchema));
    expect(keysOf(prop(ha, 'hours').items ?? {})).toEqual(zodKeys(activityHourSchema));
    expect(keysOf(prop(ha, 'jobs').items ?? {})).toEqual(zodKeys(jobHistorySchema));
    expect(keysOf(objectOf(prop(ha, 'doctor')))).toEqual(zodKeys(doctorSummarySchema));
    expect(keysOf(load('live-event.schema.json'))).toEqual(zodKeys(liveEventSchema));
  });

  it('reads the nested fields 2.35.0 added (titles, allowed moves, recent messages, today)', () => {
    const block = item('mind-state.schema.json');
    expect(keysOf(prop(block, 'items').items ?? {})).toEqual(zodKeys(stateItemSchema));
    expect(keysOf(prop(block, 'leftOut').items ?? {})).toEqual(zodKeys(stateLeftOutSchema));
    const s = item('mind-step-page.schema.json');
    const ws = objectOf(prop(s, 'workingSet'));
    expect(keysOf(prop(ws, 'items').items ?? {})).toEqual(zodKeys(workingSetItemSchema));
    expect(keysOf(prop(ws, 'leftOut').items ?? {})).toEqual(zodKeys(workingSetItemSchema));
    const named = prop(prop(s, 'actions').items, 'nodes').items ?? {};
    expect(keysOf(named)).toEqual(zodKeys(stepActionSchema.shape.nodes.unwrap().element));
    const conv = item('conversations.schema.json');
    expect(keysOf(prop(conv, 'recent').items ?? {})).toEqual(zodKeys(conversationMessageSchema));
    const today = objectOf(prop(load('health-activity.schema.json'), 'today'));
    expect(keysOf(today)).toEqual(zodKeys(activityTodaySchema));
    // Optional here so an older core still parses.
    expect(mindNodeItemSchema.safeParse({ ...node(), allowed: undefined }).success).toBe(true);
    expect(capabilityItemSchema.shape.needsDecision.safeParse(undefined).success).toBe(true);
    expect(conversationItemSchema.shape.recent.safeParse(undefined).success).toBe(true);
    expect(healthActivitySchema.shape.today.safeParse(undefined).success).toBe(true);
  });

  it('parses the fixtures with the viewer schemas', () => {
    expect(mindNodeItemSchema.safeParse(node()).success).toBe(true);
    expect(stateBlockRecordSchema.safeParse(stateBlock()).success).toBe(true);
    expect(mindStepSchema.safeParse(step()).success).toBe(true);
    expect(capabilityItemSchema.safeParse(capability()).success).toBe(true);
    expect(gapItemSchema.safeParse(gap()).success).toBe(true);
    expect(liveEventSchema.safeParse(liveEvent()).success).toBe(true);
  });
});

describe('plain-word times', () => {
  it('says due times as she reads them', () => {
    expect(spanWords(45 * 60_000)).toBe('45 min');
    expect(spanWords(2 * H + 53 * 60_000)).toBe('2 h 53 min');
    expect(spanWords(72 * H)).toBe('3 days');
    expect(dueWords(null, NOW)).toBe('no due time');
    expect(dueWords(iso(NOW + 2 * H + 53 * 60_000), NOW)).toMatch(
      /^due in 2 h 53 min \(\d\d:\d\d (today|tomorrow)\)$/,
    );
    expect(dueWords(iso(NOW - 3 * H), NOW)).toMatch(/^overdue by 3 h \(/);
  });
});

describe('commitments board', () => {
  it('puts commitments and deliverables in their columns and leaves closed ones out', () => {
    expect(commitmentColumn({ type: 'commitment', status: 'in_progress' })).toBe('in_progress');
    expect(commitmentColumn({ type: 'deliverable', status: 'offered' })).toBe('fulfilled');
    expect(commitmentColumn({ type: 'deliverable', status: 'acknowledged' })).toBe('delivered');
    expect(commitmentColumn({ type: 'commitment', status: 'dropped' })).toBeNull();
    const b = commitmentBoard(
      [
        node({ id: 'a' }),
        node({ id: 'late', dueAt: iso(NOW - H) }),
        node({
          id: 'old',
          type: 'commitment',
          status: 'delivered',
          deliveredAt: iso(NOW - 8 * 24 * H),
        }),
        node({ id: 'd', type: 'deliverable', status: 'ready' }),
      ],
      NOW,
    );
    expect(b.open.map((n) => n.id)).toEqual(['late', 'a']);
    expect(b.fulfilled.map((n) => n.id)).toEqual(['d']);
    expect(b.delivered).toEqual([]);
  });

  it('flags overdue, untouched and undelivered work as stale', () => {
    expect(staleReason(node({ dueAt: iso(NOW - 3 * H) }), NOW)).toBe('overdue by 3 h');
    expect(staleReason(node({ dueAt: null, updatedAt: iso(NOW - 4 * 24 * H) }), NOW)).toBe(
      'no change for 4 days',
    );
    expect(staleReason(node({ status: 'fulfilled', updatedAt: iso(NOW - 30 * H) }), NOW)).toMatch(
      /^finished 30 h ago and not delivered$/,
    );
    expect(staleReason(node(), NOW)).toBeNull();
  });

  it('offers moves by type and status', () => {
    expect(nodeMoves({ type: 'commitment', status: 'open' }).map((m) => m.to)).toEqual([
      'in_progress',
      'dropped',
    ]);
    expect(nodeMoves({ type: 'deliverable', status: 'ready' }).map((m) => m.to)).toEqual([
      'delivered',
      'expired',
    ]);
    expect(nodeMoves({ type: 'situation', status: 'ended' }).map((m) => m.to)).toEqual(['closed']);
    expect(nodeMoves({ type: 'curiosity', status: 'parked' }).map((m) => m.to)).toEqual([
      'open',
      'dropped',
    ]);
  });

  it('follows the core’s allowed moves when it sends them', () => {
    const n = { type: 'commitment', status: 'open' };
    expect(nodeMoves({ ...n, allowed: ['dropped'] }).map((m) => m.to)).toEqual(['dropped']);
    expect(nodeMoves({ ...n, allowed: [] })).toEqual([]);
    const extra = nodeMoves({ ...n, allowed: ['in_progress', 'waiting', 'expired'] });
    expect(extra.map((m) => [m.to, m.label, m.confirm === true])).toEqual([
      ['in_progress', 'Start', false],
      ['waiting', 'Waiting', false],
      ['expired', 'Expire', true],
    ]);
    expect(nodeMoves({ type: 'habit', status: 'active', allowed: ['paused'] })).toEqual([
      { label: 'Paused', to: 'paused' },
    ]);
  });

  it('asks for a capability decision by needsDecision, else by status', () => {
    expect(capabilityDecidable({ status: 'available', needsDecision: true })).toBe(true);
    expect(capabilityDecidable({ status: 'requested', needsDecision: false })).toBe(false);
    expect(capabilityDecidable({ status: 'requested' })).toBe(true);
    expect(gapDecidable({ status: 'raised', needsDecision: false })).toBe(false);
    expect(gapDecidable({ status: 'declined', needsDecision: true })).toBe(true);
    expect(gapDecidable({ status: 'observed' })).toBe(true);
  });

  it('names the nodes of an action by title where the step sends them', () => {
    const a = {
      action: { kind: 'deliver', nodeIds: ['n1', 'n2'] },
      accepted: true,
      reason: null,
      outcome: null,
      nodes: [
        { id: 'n1', type: 'deliverable', title: 'Tide table' },
        { id: 'n2', type: null, title: null },
      ],
    };
    expect(actionWords(a.action, actionTitles(a))).toBe('deliver Tide table, n2');
    expect(actionWords(a.action)).toBe('deliver n1, n2');
  });

  it('groups situations and curiosities', () => {
    const s = situationGroups([
      node({ id: 'u', type: 'situation', status: 'upcoming' }),
      node({ id: 'e', type: 'situation', status: 'ended', endsAt: iso(NOW - H) }),
    ]);
    expect(s.upcoming.map((n) => n.id)).toEqual(['u']);
    expect(s.ended.map((n) => n.id)).toEqual(['e']);
    const c = curiosityGroups([
      node({ id: 'c1', type: 'curiosity', status: 'needs_owner' }),
      node({ id: 'c2', type: 'curiosity', status: 'parked' }),
      node({ id: 'r1', type: 'result', status: 'open' }),
      node({ id: 'r2', type: 'result', status: 'closed' }),
    ]);
    expect(c.needs_owner.map((n) => n.id)).toEqual(['c1']);
    expect(c.parked.map((n) => n.id)).toEqual(['c2']);
    expect(c.results.map((n) => n.id)).toEqual(['r1']);
  });
});

describe('audience, State and focus', () => {
  it('turns the picker into the request audience', () => {
    expect(audienceParams({ kind: 'owner' })).toEqual({});
    expect(audienceParams({ kind: 'public' })).toEqual({ audience: 'public' });
    expect(audienceParams({ kind: 'person', personId: MORGAN })).toEqual({
      audience: MORGAN,
      person: MORGAN,
    });
    // An id the core does not take as an audience still narrows to the person.
    expect(audienceParams({ kind: 'person', personId: 'web.owner' })).toEqual({
      person: 'web.owner',
    });
    expect(audienceFromValue(audienceValue({ kind: 'person', personId: TAYLOR }))).toEqual({
      kind: 'person',
      personId: TAYLOR,
    });
    expect(audienceFromValue('nonsense')).toEqual({ kind: 'owner' });
  });

  it('lays out the State by section and the focus by activation', () => {
    const b = stateBlock({
      items: [
        { id: 'a', section: 'me', score: 0.3 },
        { id: 'b', section: 'with_you', score: 0.9 },
        { id: 'c', section: null, score: null },
      ],
    });
    expect(stateSections(b).map((s) => [s.key, s.items.map((i) => i.id)])).toEqual([
      ['with_you', ['b']],
      ['me', ['a']],
      ['other', ['c']],
    ]);
    expect(
      focusNodes([
        node({ id: 'x', activation: 0.2 }),
        node({ id: 'y', activation: 0.8 }),
        node({ id: 'z', activation: null }),
      ]).map((n) => n.id),
    ).toEqual(['y', 'x']);
  });
});

describe('live timeline merge', () => {
  it('keeps each event once, the newer copy winning, newest first, capped', () => {
    const a = liveEvent({ id: '1', ts: iso(NOW - 3 * 60_000) });
    const b = liveEvent({ source: 'step', id: '1', ts: iso(NOW - 2 * 60_000), title: 'step' });
    const c = liveEvent({ source: 'message', id: '9', ts: iso(NOW - 60_000) });
    const merged = mergeLiveEvents([a, b], [c, { ...a, title: 'renamed' }]);
    expect(merged.map((e) => `${e.source}:${e.id}`)).toEqual(['message:9', 'step:1', 'mind:1']);
    expect(merged[2]?.title).toBe('renamed');
    expect(mergeLiveEvents([a, b], [c], 2)).toHaveLength(2);
  });
});

describe('monitor request bodies', () => {
  it('sends exactly the keys of each params document', () => {
    expect(transitionBody('n1', 'delivered', 'fulfilled', '  ')).toEqual({
      nodeId: 'n1',
      to: 'delivered',
      from: 'fulfilled',
    });
    expect(transitionBody('n1', 'closed', undefined, 'done')).toEqual({
      nodeId: 'n1',
      to: 'closed',
      reason: 'done',
    });
    expect(Object.keys(transitionBody('n', 't', 'f', 'r')).sort()).toEqual(
      keysOf(load('mind-transition-params.schema.json')),
    );
    expect(capabilityDecideBody('cap', 'grant', '')).toEqual({ id: 'cap', decision: 'grant' });
    expect(Object.keys(capabilityDecideBody('c', 'defer', 'n')).sort()).toEqual(
      keysOf(load('capability-decide-params.schema.json')),
    );
    expect(askAnswerBody('a1', ' yes ')).toEqual({ askId: 'a1', text: 'yes' });
    expect(modeSetBody({ paused: true, minutes: 60 })).toEqual({ paused: true, minutes: 60 });
    expect(modeSetBody({ mode: 'quiet' })).toEqual({ mode: 'quiet' });
  });

  it('builds the analysis download URL with anonymize', () => {
    expect(analysisExportUrl({ from: '2026-12-20', to: '2026-12-21', anonymize: true })).toBe(
      '/api/v1/export/analysis?from=2026-12-20&to=2026-12-21&anonymize=true',
    );
    expect(analysisExportUrl({ from: '2026-12-20', to: '2026-12-20', anonymize: false })).toBe(
      '/api/v1/export/analysis?from=2026-12-20&anonymize=false',
    );
    expect(analysisRangeProblem('2026-12-21', '2026-12-20')).toMatch(/before/);
    expect(analysisRangeProblem('2026-12-20', '2026-12-20')).toBeNull();
  });
});

describe('the Mind pages', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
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
    vi.useRealTimers();
  });

  async function waitFor(check: () => void): Promise<void> {
    await act(async () => {
      await vi.waitFor(check);
    });
  }
  const button = (label: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  async function click(label: string): Promise<void> {
    await act(async () => {
      button(label)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
  }

  const people = {
    items: [
      {
        id: MORGAN,
        name: 'Morgan',
        isOwner: false,
        outreach: 'enabled',
        lastDmAt: null,
        lastHeardAt: null,
        counts: { openThreads: 0, openPromises: 0, curiosities: 0, facts: 0 },
        mindNodes: 3,
        liveNodes: { commitment: 1 },
      },
    ],
  };

  it('Now shows the titles the State block carries, also for nodes the list lacks', async () => {
    fakeServer({
      '/api/v1/mind/state': {
        items: [
          stateBlock({
            leftOut: [{ id: 'n9', score: 0.1, type: 'fact', title: 'Morgan likes boats' }],
          }),
        ],
        available: true,
      },
      '/api/v1/mind/nodes': { items: [], nextCursor: null },
      '/api/v1/people': people,
    });
    act(() => {
      root.render(wrap(<MindNowPage />, client(), '/mind'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('Morgan likes boats');
    });
  });

  it('Now renders the State fixture as text and the picker changes the request audience', async () => {
    const s = fakeServer({
      '/api/v1/mind/state': { items: [stateBlock()], available: true },
      '/api/v1/mind/nodes': { items: [node({ activation: 0.7 })], nextCursor: null },
      '/api/v1/people': people,
    });
    act(() => {
      root.render(wrap(<MindNowPage />, client(), '/mind'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('812 tokens');
    });
    expect(container.textContent).toContain('With you: you asked for the tide table <b>today</b>.');
    expect(container.querySelector('pre b')).toBeNull();
    expect(container.textContent).toContain('Left out');
    expect(container.textContent).toContain('0.92');
    expect(s.gets).toContain('/api/v1/mind/state');
    await waitFor(() => {
      expect(
        container.querySelector('select[aria-label="Seen as"] option[value="p:discord:111"]'),
      ).not.toBeNull();
    });
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Seen as"]');
    await act(async () => {
      if (select !== null) {
        select.value = `p:${MORGAN}`;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(s.gets).toContain(
        `/api/v1/mind/state?audience=${encodeURIComponent(MORGAN)}&person=${encodeURIComponent(MORGAN)}`,
      );
    });
  });

  it('Commitments renders the board and a move sends exactly { nodeId, to, from }', async () => {
    const s = fakeServer({
      '/api/v1/mind/nodes': {
        items: [
          node(),
          node({
            id: 'late',
            title: 'Overdue sketch',
            dueAt: iso(NOW - 3 * H),
            status: 'in_progress',
          }),
          node({
            id: 's1',
            type: 'situation',
            status: 'ended',
            title: 'Exam',
            endsAt: iso(NOW - H),
          }),
        ],
        nextCursor: null,
      },
    });
    act(() => {
      root.render(wrap(<MindCommitmentsPage />, client(), '/mind/commitments'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('Send Morgan the tide table');
    });
    expect(container.textContent).toContain('Stale: overdue by 3 h');
    expect(container.textContent).toContain('Ended: ask how it went');
    await click('Start');
    await waitFor(() => {
      expect(s.posts).toHaveLength(1);
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/mind/transition',
      body: { nodeId: 'n1', to: 'in_progress', from: 'open' },
      csrf: 'csrf-1',
    });
  });

  it('a move that ends a node asks first', async () => {
    const s = fakeServer({ '/api/v1/mind/nodes': { items: [node()], nextCursor: null } });
    act(() => {
      root.render(wrap(<MindCommitmentsPage />, client(), '/mind/commitments'));
    });
    await waitFor(() => {
      expect(button('Drop')).toBeDefined();
    });
    await click('Drop');
    expect(s.posts).toHaveLength(0);
    await click('Yes, drop');
    await waitFor(() => {
      expect(s.posts[0]?.body).toEqual({ nodeId: 'n1', to: 'dropped', from: 'open' });
    });
  });

  it('Curiosities renders grounding and audience flags', async () => {
    fakeServer({
      '/api/v1/mind/nodes': {
        items: [
          node({
            id: 'c1',
            type: 'curiosity',
            status: 'open',
            title: 'Why tides turn',
            groundId: 'e1',
            people: [],
          }),
          node({
            id: 'c2',
            type: 'curiosity',
            status: 'needs_owner',
            title: 'Ask about the boat',
            people: [],
          }),
          node({ id: 'r1', type: 'result', status: 'open', title: 'Moon pulls water', people: [] }),
        ],
        nextCursor: null,
      },
    });
    act(() => {
      root.render(wrap(<MindCuriositiesPage />, client(), '/mind/curiosities'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('Why tides turn');
    });
    expect(container.textContent).toContain('grounded');
    expect(container.textContent).toContain('not grounded');
    expect(container.textContent).toContain('no audience');
    expect(container.textContent).toContain('Needs you');
  });

  it('Capabilities renders counts and errors, and grant sends exactly { id, decision, note? }', async () => {
    const s = fakeServer({
      '/api/v1/mind/capabilities': {
        items: [
          capability(),
          capability({ id: 'cap_web', name: 'Web', status: 'requested', introduction: null }),
          capability({ id: 'cap_voice', name: 'Voice', status: 'missing', needsDecision: false }),
        ],
        gaps: [gap()],
      },
    });
    act(() => {
      root.render(wrap(<MindCapabilitiesPage />, client(), '/mind/capabilities'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('rate_limited');
    });
    expect(container.textContent).toContain('7 ok');
    expect(container.textContent).toContain('1 failed');
    expect(container.textContent).toContain('video_render');
    // A missing capability the core says needs no decision has no buttons.
    expect(container.querySelectorAll('[aria-label="Voice"] button')).toHaveLength(0);
    // The requested capability is listed first: its Grant is the first one.
    await click('Grant');
    await waitFor(() => {
      expect(s.posts).toHaveLength(1);
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/capabilities/decide',
      body: { id: 'cap_web', decision: 'grant' },
      csrf: 'csrf-1',
    });
  });

  it('Decisions shows node titles where the core sends them', async () => {
    const titled = step({
      stimulus: { ...step().stimulus, nodeType: 'commitment', nodeTitle: 'Send the tide table' },
      workingSet: {
        items: [{ id: 'n1', score: 0.9, type: 'commitment', title: 'Send the tide table' }],
        leftOut: [{ id: 'n9', score: 0.1, type: null, title: null }],
      },
      actions: [
        {
          action: { kind: 'commitment_step', nodeId: 'n1' },
          accepted: true,
          reason: null,
          outcome: 'ran',
          nodes: [{ id: 'n1', type: 'commitment', title: 'Send the tide table' }],
        },
      ],
    });
    fakeServer({ '/api/v1/mind/steps': { items: [titled], nextCursor: null } });
    act(() => {
      root.render(wrap(<MindDecisionsPage />, client(), '/mind/decisions'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('commitment step Send the tide table');
    });
    expect(container.textContent).toContain('Working set: Send the tide table');
    // A node the core sent no title for is named plainly; its id stays in the tooltip.
    expect(container.textContent).toContain('Left out: untitled');
    expect(container.querySelector('a[title^="n9"]')).not.toBeNull();
  });

  it('Decisions renders the steps with accepted and refused actions and filters refused ones', async () => {
    const s = fakeServer({ '/api/v1/mind/steps': { items: [step()], nextCursor: null } });
    act(() => {
      root.render(wrap(<MindDecisionsPage />, client(), '/mind/decisions'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('The tide table is due soon.');
    });
    expect(container.textContent).toContain('accepted');
    expect(container.textContent).toContain('refused');
    expect(container.textContent).toContain('quiet_hours');
    expect(container.textContent).toContain('$0.004');
    await click('With a refused action');
    await waitFor(() => {
      expect(s.gets.some((g) => g.includes('rejected=true'))).toBe(true);
    });
  });
});
