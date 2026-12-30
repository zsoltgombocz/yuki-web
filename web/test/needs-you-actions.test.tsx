// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttentionList } from '../src/components/needs-you';
import {
  doNowAction,
  doNowItems,
  inTheWorks,
  type ContentDetail,
  type ContentSummary,
} from '../src/lib/content';
import type { MindNodeDetail } from '../src/lib/mind';
import { dropAskBodies, endStatusFor, heldUpBy, waitsFor } from '../src/lib/monitor-actions';
import { attentionTarget, serverNeedsYouItems } from '../src/lib/needs-you';
import { nodeHref, nodePagePath } from '../src/lib/node-links';
import {
  isClosedNode,
  nodeMatches,
  RECENT_MS,
  SHOWN_MAX,
  splitOlder,
  statusOptions,
} from '../src/lib/node-list';
import { ContentPage } from '../src/pages/content';
import { MindCommitmentsPage } from '../src/pages/mind-commitments';
import { MindCuriositiesPage } from '../src/pages/mind-curiosities';
import { client, fakeServer, H, iso, MORGAN, node, NOW, PUBLIC, wrap } from './monitor-fixtures';

/*
 * The owner's quick paths: a "Needs you" card opens the item itself (its list with its drawer),
 * a question of hers or a stale promise is dropped without writing anything, long node lists
 * filter and fold their older items, and the Content page starts with what needs him now. People
 * are invented (Morgan, Taylor).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function waitFor(check: () => void): Promise<void> {
  await act(async () => {
    await vi.waitFor(check);
  });
}

/** A node's detail as `GET /mind/nodes/{id}` sends it. */
function detail(
  over: Partial<MindNodeDetail['node']> = {},
  edges: { from: string; to: string; kind: string }[] = [],
): MindNodeDetail {
  return {
    node: {
      id: 'a1',
      type: 'ask',
      title: 'Which bay did Morgan mean?',
      body: '',
      status: 'asked',
      score: null,
      data: { why: 'The tide table depends on the bay.' },
      visibility: PUBLIC,
      origin: 'own_thought',
      personId: null,
      createdAt: iso(NOW - 5 * H),
      updatedAt: iso(NOW - H),
      lastTouchedAt: iso(NOW - H),
      ...over,
    },
    events: [],
    edges: edges.map((e, i) => ({
      id: `e${String(i)}`,
      uses: 1,
      visibility: PUBLIC,
      createdAt: iso(NOW - 5 * H),
      lastUsedAt: iso(NOW - 5 * H),
      ...e,
    })),
    thoughts: [],
    runs: [],
  };
}

describe('links to one node', () => {
  it('opens a node on the page that lists its type, with its drawer', () => {
    expect(nodeHref('a1', 'ask')).toBe('/mind/curiosities?node=a1');
    expect(nodeHref('c1', 'commitment')).toBe('/mind/commitments?node=c1');
    expect(nodeHref('g 1', 'gap')).toBe('/mind/capabilities?node=g%201');
    expect(nodePagePath('opinion')).toBe('/mind/explore');
    expect(nodeHref('o1')).toBe('/mind/explore?node=o1');
  });

  it('points every Needs you card about a node at that node', () => {
    const ref = (id: string) => ({ type: 'mind_node', id });
    expect(attentionTarget({ kind: 'owner_ask', ref: ref('a1') }).to).toBe(
      '/mind/curiosities?node=a1',
    );
    expect(attentionTarget({ kind: 'capability_request', ref: ref('cap1') }).to).toBe(
      '/mind/capabilities?node=cap1',
    );
    expect(attentionTarget({ kind: 'capability_gap', ref: ref('g1') }).to).toBe(
      '/mind/capabilities?node=g1',
    );
    expect(attentionTarget({ kind: 'stale_commitment', ref: ref('c1') }).to).toBe(
      '/mind/commitments?node=c1',
    );
    expect(
      attentionTarget({ kind: 'stale_commitment', ref: { type: 'promise', id: 'p1' } }).to,
    ).toBe('/promises');
    const items = serverNeedsYouItems({
      items: [
        {
          id: 'stale_commitment:c1',
          kind: 'stale_commitment',
          severity: 'warn',
          title: 'Send Morgan the tide table',
          detail: 'overdue',
          at: null,
          ref: ref('c1'),
          visibility: PUBLIC,
        },
      ],
      counts: {},
    });
    expect(items[0]?.endNodeId).toBe('c1');
    expect(items[0]?.askId).toBeUndefined();
  });
});

describe('Not needed', () => {
  it('drops a question, and the promise it holds up or reopens it', () => {
    const ask = { id: 'a1', status: 'asked' };
    expect(dropAskBodies(ask, null)).toEqual([
      { nodeId: 'a1', to: 'dropped', from: 'asked', reason: 'Not needed' },
    ]);
    expect(dropAskBodies(ask, { id: 'c1', status: 'waiting' })).toEqual([
      { nodeId: 'a1', to: 'dropped', from: 'asked', reason: 'Not needed' },
      { nodeId: 'c1', to: 'dropped', from: 'waiting', reason: 'Not needed' },
    ]);
    expect(dropAskBodies(ask, { id: 'c1', status: 'waiting' }, true)).toEqual([
      { nodeId: 'a1', to: 'dropped', from: 'asked', reason: 'Not needed' },
      { nodeId: 'c1', to: 'open', from: 'waiting', reason: 'Its question was dropped' },
    ]);
    // A promise already finished is left alone.
    expect(dropAskBodies(ask, { id: 'c1', status: 'fulfilled' })).toHaveLength(1);
  });

  it('ends a node only by a move the core allows from its status', () => {
    expect(endStatusFor('commitment', 'open')).toBe('dropped');
    expect(endStatusFor('commitment', 'fulfilled')).toBe('closed');
    expect(endStatusFor('commitment', 'closed')).toBeNull();
    expect(endStatusFor('ask', 'pending')).toBe('dropped');
    expect(endStatusFor('ask', 'answered')).toBeNull();
    expect(endStatusFor('deliverable', 'ready')).toBe('expired');
    expect(endStatusFor('opinion', 'current')).toBeNull();
  });

  it('finds the promise a question holds up and the questions a promise waits for', () => {
    const edges = [
      { from: 'c1', to: 'a1', kind: 'blocked_by' },
      { from: 'c1', to: 'x', kind: 'concerns' },
    ];
    expect(heldUpBy('a1', edges)).toEqual(['c1']);
    expect(heldUpBy('a2', [], { blocks: 'c2' })).toEqual(['c2']);
    expect(waitsFor('c1', edges)).toEqual(['a1']);
  });
});

describe('long node lists', () => {
  it('matches the text in title, status and people, and the status exactly', () => {
    const n = node({ title: 'Send the tide table', status: 'in_progress' });
    const people = new Map([[MORGAN, 'Morgan']]);
    expect(nodeMatches(n, { text: 'TIDE table', status: '' }, people)).toBe(true);
    expect(nodeMatches(n, { text: 'morgan', status: '' }, people)).toBe(true);
    expect(nodeMatches(n, { text: 'in progress', status: '' }, people)).toBe(true);
    expect(nodeMatches(n, { text: 'sailing', status: '' }, people)).toBe(false);
    expect(nodeMatches(n, { text: '', status: 'open' }, people)).toBe(false);
    expect(statusOptions([n, node({ status: 'open' }), node({ status: 'open' })])).toEqual([
      'in_progress',
      'open',
    ]);
    expect(isClosedNode(node({ phase: 'closed', status: 'whatever' }))).toBe(true);
    expect(isClosedNode(node({ phase: null, status: 'dropped' }))).toBe(true);
    expect(isClosedNode(node())).toBe(false);
  });

  it('shows the recent items (capped) and folds the rest; pinned and selected always show', () => {
    const items = Array.from({ length: 120 }, (_, i) =>
      node({ id: `r${String(i)}`, updatedAt: iso(NOW - (i < 20 ? H : RECENT_MS + H)) }),
    );
    const { shown, older } = splitOlder(items, NOW, {
      selectedId: 'r100',
      pinned: (n) => n.id === 'r90',
    });
    expect(shown).toHaveLength(SHOWN_MAX + 2);
    expect(shown.map((n) => n.id)).toContain('r100');
    expect(shown.map((n) => n.id)).toContain('r90');
    expect(older).toHaveLength(120 - SHOWN_MAX - 2);
  });
});

describe('the pages', () => {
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

  const button = (label: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  async function click(label: string): Promise<void> {
    await act(async () => {
      button(label)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
  }

  it('Not needed on her question drops it and the promise it holds up, exactly', async () => {
    const s = fakeServer({
      '/api/v1/mind/nodes/a1': detail({}, [{ from: 'c1', to: 'a1', kind: 'blocked_by' }]),
      '/api/v1/mind/nodes/c1': detail({
        id: 'c1',
        type: 'commitment',
        title: 'Send Morgan the tide table',
        status: 'waiting',
      }),
    });
    act(() => {
      root.render(
        wrap(
          <AttentionList
            items={[
              {
                key: 'owner_ask:a1',
                tone: 'warn',
                title: 'Which bay did Morgan mean?',
                detail: '',
                to: '/mind/curiosities?node=a1',
                action: 'Open',
                askId: 'a1',
              },
            ]}
          />,
          client(),
        ),
      );
    });
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/mind/curiosities?node=a1');
    await click('Not needed');
    await waitFor(() => {
      expect(button('Drop both')).toBeDefined();
    });
    expect(container.textContent).toContain('Send Morgan the tide table');
    expect(s.posts).toHaveLength(0);
    await click('Drop both');
    await waitFor(() => {
      expect(s.posts).toHaveLength(2);
    });
    expect(s.posts).toContainEqual({
      url: '/admin/mind/transition',
      body: { nodeId: 'a1', to: 'dropped', from: 'asked', reason: 'Not needed' },
      csrf: 'csrf-1',
    });
    expect(s.posts).toContainEqual({
      url: '/admin/mind/transition',
      body: { nodeId: 'c1', to: 'dropped', from: 'waiting', reason: 'Not needed' },
      csrf: 'csrf-1',
    });
  });

  it('Not needed on a stale promise asks once, then drops it', async () => {
    const s = fakeServer({
      '/api/v1/mind/nodes/c1': detail({
        id: 'c1',
        type: 'commitment',
        title: 'Send Morgan the tide table',
        status: 'open',
      }),
    });
    act(() => {
      root.render(
        wrap(
          <AttentionList
            items={[
              {
                key: 'stale_commitment:c1',
                tone: 'warn',
                title: 'Send Morgan the tide table',
                detail: 'overdue',
                to: '/mind/commitments?node=c1',
                action: 'Open',
                endNodeId: 'c1',
              },
            ]}
          />,
          client(),
        ),
      );
    });
    await click('Not needed');
    await waitFor(() => {
      expect(container.textContent).toContain('Drop it?');
    });
    await click('Yes');
    await waitFor(() => {
      expect(s.posts[0]?.body).toEqual({
        nodeId: 'c1',
        to: 'dropped',
        from: 'open',
        reason: 'Not needed',
      });
    });
  });

  it('a deep link opens the node in a drawer beside its list and marks its card', async () => {
    fakeServer({
      '/api/v1/mind/nodes': {
        items: [
          node({ id: 'a1', type: 'ask', status: 'asked', title: 'Which bay did Morgan mean?' }),
          node({ id: 'c9', type: 'curiosity', status: 'open', title: 'Why tides turn' }),
        ],
        nextCursor: null,
      },
      '/api/v1/mind/nodes/a1': detail(),
    });
    act(() => {
      root.render(wrap(<MindCuriositiesPage />, client(), '/mind/curiosities?node=a1'));
    });
    await waitFor(() => {
      expect(container.querySelector('aside')?.textContent).toContain(
        'The tide table depends on the bay.',
      );
    });
    const drawer = container.querySelector('aside');
    expect(drawer?.querySelector('h2')?.textContent).toBe('Which bay did Morgan mean?');
    // The answer box is open in the drawer, with Not needed beside it.
    expect(drawer?.querySelector('textarea[aria-label="Your answer"]')).not.toBeNull();
    expect([...(drawer?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toContain(
      'Not needed',
    );
    // Its card is in "Needs you" and marked as the open one.
    const needs = container.querySelector('section[aria-label="Needs you"]');
    expect(needs?.querySelector('li[aria-current="true"]')?.getAttribute('aria-label')).toBe(
      'Which bay did Morgan mean?',
    );
    // The id stays behind Details.
    expect(drawer?.querySelector('details')?.hasAttribute('open')).toBe(false);
  });

  it('filters a long list by text and status and folds the older items', async () => {
    const results = Array.from({ length: 80 }, (_, i) =>
      node({
        id: `r${String(i)}`,
        type: 'result',
        status: i % 2 === 0 ? 'new' : 'offered',
        title: i === 42 ? 'Moon pulls the water' : `Result number ${String(i)}`,
        people: [],
        updatedAt: iso(NOW - (i < 5 ? H : RECENT_MS + i * H)),
      }),
    );
    fakeServer({ '/api/v1/mind/nodes': { items: results, nextCursor: null } });
    act(() => {
      root.render(wrap(<MindCuriositiesPage />, client(), '/mind/curiosities'));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('Result number 0');
    });
    const resultsSection = (): Element | null =>
      container.querySelector('section[aria-label="What research found"]');
    // Five recent ones show; 75 wait behind the toggle.
    expect(resultsSection()?.querySelectorAll('li')).toHaveLength(5);
    expect(button('Show 75 older')).toBeDefined();
    await click('Show 75 older');
    expect(resultsSection()?.querySelectorAll('li')).toHaveLength(80);

    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search this list"]',
    );
    await act(async () => {
      if (search !== null) {
        // React tracks the value it set: go through the prototype's setter so it sees a change.
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          search,
          'moon',
        );
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await Promise.resolve();
    });
    expect(container.textContent).toContain('1 of 80');
    expect(container.textContent).toContain('Moon pulls the water');
    expect(container.textContent).not.toContain('Result number 0');

    await click('Clear');
    const status = container.querySelector<HTMLSelectElement>('select[aria-label="Status"]');
    await act(async () => {
      if (status !== null) {
        status.value = 'offered';
        status.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await Promise.resolve();
    });
    expect(container.textContent).toContain('40 of 80');
  });

  it('Commitments folds what is closed and opens the fold for a deep-linked closed one', async () => {
    fakeServer({
      '/api/v1/mind/nodes': {
        items: [
          node(),
          node({ id: 'old', status: 'dropped', phase: 'closed', title: 'Old promise' }),
        ],
        nextCursor: null,
      },
      '/api/v1/mind/nodes/old': detail({
        id: 'old',
        type: 'commitment',
        status: 'dropped',
        title: 'Old promise',
      }),
    });
    act(() => {
      root.render(wrap(<MindCommitmentsPage />, client(), '/mind/commitments?node=old'));
    });
    await waitFor(() => {
      expect(container.querySelector('details[aria-label^="Closed"]')?.hasAttribute('open')).toBe(
        true,
      );
    });
    expect(
      container.querySelector('details[aria-label^="Closed"] li[aria-current="true"]'),
    ).not.toBeNull();
  });
});

/* Content: what needs the owner now. */

const HASH = 'b'.repeat(64);

const summary = (over: Partial<ContentSummary> = {}): ContentSummary => ({
  id: 'c_review',
  kind: 'post',
  platforms: ['x'],
  title: 'Tides turn twice a day',
  pitch: 'The moon and the bay.',
  status: 'review',
  origin: 'own_thought',
  source: { type: 'mind_curiosity', nodeId: 'n_tides' },
  label: 'public',
  currentVersion: 1,
  attention: true,
  costUsd: 0.01,
  productionId: null,
  publications: [],
  createdAt: iso(NOW - 5 * H),
  updatedAt: iso(NOW - H),
  ...over,
});

const contentDetail = (
  item: ContentSummary,
  rest: Partial<Omit<ContentDetail, 'item'>> = {},
): ContentDetail => ({
  item: { ...item, links: [] },
  versions: [
    {
      id: 'v_1',
      n: 1,
      author: 'yuki',
      label: 'public',
      posts: [{ text: 'Tides turn twice a day: the moon pulls, the Earth turns.' }],
      targetUrl: null,
      imageBrief: null,
      hash: HASH,
      checks: {
        filter: { ok: true, hits: [], unchecked: false },
        privateGuard: { ok: true },
        length: { ok: true, max: 280 },
      },
      createdAt: iso(NOW - 2 * H),
      runId: 'run_1',
    },
  ],
  approvals: [],
  events: [],
  allowed: ['approve', 'changes', 'reject', 'edit'],
  ...rest,
});

describe('Content: what needs you now', () => {
  it('keeps only what needs the owner, in the order to do it, and says what is in the works', () => {
    const items = [
      summary({ id: 'p', status: 'published', attention: false }),
      summary({ id: 'a', status: 'approved', attention: false }),
      summary({ id: 'r', status: 'review' }),
      summary({ id: 'd', status: 'drafting', attention: false }),
      summary({ id: 'i', status: 'idea', attention: true }),
    ];
    expect(doNowItems(items).map((i) => i.id)).toEqual(['r', 'a', 'i']);
    expect(doNowAction(summary({ status: 'checking', attention: false }))).toBeNull();
    expect(inTheWorks({ checking: 1, drafting: 2, review: 3 })).toEqual([
      { status: 'drafting', count: 2, hint: 'she is writing it, nothing to do' },
      { status: 'checking', count: 1, hint: 'the core is checking it, nothing to do' },
    ]);
  });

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

  it('approves the exact text shown, and offers "I posted it" for an approved one', async () => {
    const review = summary();
    const approved = summary({
      id: 'c_ready',
      status: 'approved',
      attention: false,
      title: 'Why the bay is special',
    });
    const s = fakeServer({
      '/api/v1/content': {
        items: [review, approved, summary({ id: 'c_chk', status: 'checking', attention: false })],
        counts: { review: 1, approved: 1, checking: 1 },
      },
      '/api/v1/content/c_review': contentDetail(review),
      '/api/v1/content/c_ready': contentDetail(approved, {
        approvals: [
          { id: 'ap_1', versionId: 'v_1', hash: HASH, at: iso(NOW - H), revokedAt: null },
        ],
        allowed: ['withdraw', 'publish'],
      }),
    });
    act(() => {
      root.render(wrap(<ContentPage />, client(), '/content'));
    });
    const strip = (): Element | null => container.querySelector('section[aria-label="Needs you"]');
    await waitFor(() => {
      expect(strip()?.textContent).toContain('Approve this text');
      expect(strip()?.textContent).toContain('I posted it, here is the link');
    });
    expect(strip()?.textContent).toContain('Tides turn twice a day: the moon pulls');
    // The checking item is not in Needs you: it is in the works.
    expect(strip()?.querySelectorAll('article')).toHaveLength(2);
    expect(container.querySelector('section[aria-label="In the works"]')?.textContent).toContain(
      'the core is checking it, nothing to do',
    );
    // No hash on the page by default.
    expect(container.textContent).not.toContain(HASH);

    const inStrip = (label: string): HTMLButtonElement | undefined =>
      [...(strip()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label);
    await act(async () => {
      inStrip('Approve this text')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/content/approve',
      body: { id: 'c_review', versionId: 'v_1', hash: HASH },
      csrf: 'csrf-1',
    });

    expect(strip()?.querySelector('form[aria-label="Record the post"]')).toBeNull();
    await act(async () => {
      inStrip('I posted it, here is the link')?.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await Promise.resolve();
    });
    expect(strip()?.querySelector('form[aria-label="Record the post"]')).not.toBeNull();
  });
});
