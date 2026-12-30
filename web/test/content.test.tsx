// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actionLabel } from '../src/components/admin-requests';
import { ContentBoard } from '../src/components/content-board';
import { ContentItemView } from '../src/components/content-item';
import { AuthProvider } from '../src/lib/auth';
import {
  activeApproval,
  approveBody,
  byPlannedDay,
  CONTENT_GROUPS,
  countText,
  doNowAction,
  doNowItems,
  imageBody,
  imageTypeProblem,
  latestMetrics,
  localDay,
  planBody,
  planDayProblem,
  postToday,
  xIntentUrl,
  contentDetailSchema,
  contentGroupOf,
  contentListSchema,
  copyText,
  currentVersionOf,
  decideBody,
  editBody,
  editProblem,
  groupContent,
  lengthFails,
  newContentBody,
  newContentProblem,
  postLength,
  previousVersion,
  publishBody,
  publishUrlProblem,
  STALE_NOTE,
  THREAD_SEPARATOR,
  type ContentDetail,
  type ContentList,
  type ContentSummary,
  type ContentVersion,
} from '../src/lib/content';
import { NAV_GROUPS } from '../src/lib/nav';
import { PersonaNameContext } from '../src/lib/persona-name';
import { requestBanner } from '../src/lib/step-up';
import { ContentPage } from '../src/pages/content';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const XSS = '<img src=x onerror=alert(1)>';
const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const REQ_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const HASH1 = '1'.repeat(64);
const HASH2 = '2'.repeat(64);

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

function wrap(el: ReactElement, qc: QueryClient, entry = '/content'): ReactElement {
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter initialEntries={[entry]}>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

const renderStatic = (el: ReactElement): string => renderToStaticMarkup(wrap(el, client()));

/* Fixtures: the shapes of the content contract (content-list and content-detail, 2.34.0). */

const summary = (over: Partial<ContentSummary> = {}): ContentSummary => ({
  id: 'c_tides',
  kind: 'thread',
  platforms: ['x'],
  title: 'Why tides turn twice a day',
  pitch: 'The moon, the sun and a bay that is shaped just so.',
  status: 'review',
  origin: 'own_thought',
  source: { type: 'mind_curiosity', nodeId: 'n_tides' },
  label: 'public',
  currentVersion: 2,
  attention: true,
  costUsd: 0.04,
  productionId: null,
  publications: [],
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-27T11:00:00.000Z',
  ...over,
});

const checksOk = {
  filter: { ok: true, hits: [], unchecked: false },
  privateGuard: { ok: true },
  length: { ok: true, max: 280 },
};

const version = (n: number, over: Partial<ContentVersion> = {}): ContentVersion => ({
  id: `v_${String(n)}`,
  n,
  author: 'yuki',
  label: 'public',
  posts: [
    { text: `Tides turn twice a day (v${String(n)}).` },
    { text: 'The moon pulls the water, and the Earth turns under it.' },
  ],
  targetUrl: null,
  imageBrief: 'chibi Yuki at the shore, pointing at the moon',
  hash: n === 1 ? HASH1 : HASH2,
  checks: checksOk,
  createdAt: `2026-12-2${String(5 + n)}T10:00:00.000Z`,
  runId: `run_${String(n)}`,
  ...over,
});

const detail = (
  over: Partial<ContentDetail['item']> = {},
  rest: Partial<Omit<ContentDetail, 'item'>> = {},
): ContentDetail => ({
  item: {
    ...summary(),
    links: [{ nodeId: 'n_tides', type: 'curiosity', title: 'Tides', edge: 'spawned_from' }],
    ...over,
  },
  versions: [version(1), version(2)],
  approvals: [],
  events: [
    {
      id: 1,
      ts: '2026-12-26T10:00:00.000Z',
      type: 'status',
      from: null,
      to: 'idea',
      actor: 'yuki',
      reason: 'a thought about the bay',
    },
    {
      id: 2,
      ts: '2026-12-27T11:00:00.000Z',
      type: 'status',
      from: 'checking',
      to: 'review',
      actor: 'system',
      reason: null,
    },
  ],
  allowed: ['approve', 'changes', 'reject', 'edit'],
  ...rest,
});

const counts = (over: Record<string, number> = {}): Record<string, number> => ({
  idea: 0,
  drafting: 0,
  checking: 0,
  review: 0,
  revising: 0,
  approved: 0,
  published: 0,
  deferred: 0,
  rejected: 0,
  failed: 0,
  ...over,
});

const list = (): ContentList => ({
  items: [
    summary(),
    summary({
      id: 'c_old',
      kind: 'post',
      status: 'review',
      attention: false,
      source: { type: 'owner', nodeId: null },
      updatedAt: '2026-12-27T11:30:00.000Z',
    }),
    summary({ id: 'c_ready', kind: 'post', status: 'approved', attention: false }),
    summary({
      id: 'c_out',
      kind: 'post',
      status: 'published',
      attention: false,
      publications: [
        { platform: 'x', url: 'https://x.com/yuki/status/1', at: '2026-12-27T09:00:00.000Z' },
      ],
    }),
    summary({ id: 'c_idea', kind: 'post', status: 'idea' }),
    summary({ id: 'c_draft', status: 'drafting', attention: false }),
    summary({ id: 'c_check', status: 'checking', attention: false }),
    summary({ id: 'c_failed', status: 'failed', attention: false }),
    summary({
      id: 'c_video',
      kind: 'short_video',
      status: 'idea',
      productionId: 'p_tide',
      source: { type: 'migrated', nodeId: null },
    }),
  ],
  counts: counts({
    review: 2,
    approved: 1,
    published: 7,
    idea: 4,
    drafting: 1,
    checking: 1,
    revising: 1,
    failed: 1,
    rejected: 3,
  }),
});

describe('content data', () => {
  it('parses the fixtures and keeps unknown words a newer core may send', () => {
    expect(contentListSchema.parse(list()).items).toHaveLength(9);
    expect(contentDetailSchema.parse(detail()).versions).toHaveLength(2);
    expect(
      contentDetailSchema.parse(
        detail({ status: 'scheduled', kind: 'image_post' }, { allowed: ['schedule'] }),
      ).item.status,
    ).toBe('scheduled');
  });

  it('groups statuses into three lanes and three collapsed groups; a new status is in progress', () => {
    expect(CONTENT_GROUPS.filter((g) => !g.collapsed).map((g) => g.title)).toEqual([
      'Waiting for you',
      'Ready to post',
      'Out there',
    ]);
    expect(contentGroupOf('review')).toBe('review');
    expect(contentGroupOf('approved')).toBe('approved');
    expect(contentGroupOf('published')).toBe('published');
    expect(contentGroupOf('idea')).toBe('ideas');
    for (const s of ['drafting', 'checking', 'revising', 'producing', 'scheduled'])
      expect(contentGroupOf(s)).toBe('progress');
    for (const s of ['deferred', 'rejected', 'failed']) expect(contentGroupOf(s)).toBe('closed');
  });

  it('counts each group from `counts` and puts what needs you first', () => {
    const groups = groupContent(list(), { kind: 'all', source: 'all' });
    const by = Object.fromEntries(groups.map((g) => [g.key, g]));
    expect(by.review?.count).toBe(2);
    expect(by.approved?.count).toBe(1);
    expect(by.published?.count).toBe(7);
    expect(by.ideas?.count).toBe(4);
    expect(by.progress?.count).toBe(3);
    expect(by.closed?.count).toBe(4);
    // Attention first, then newest updated.
    expect(by.review?.items.map((i) => i.id)).toEqual(['c_tides', 'c_old']);
    const threads = groupContent(list(), { kind: 'thread', source: 'all' });
    expect(threads.find((g) => g.key === 'review')?.items.map((i) => i.id)).toEqual(['c_tides']);
    const owner = groupContent(list(), { kind: 'all', source: 'owner' });
    expect(owner.find((g) => g.key === 'review')?.items.map((i) => i.id)).toEqual(['c_old']);
    // Counts stay the totals.
    expect(owner.find((g) => g.key === 'review')?.count).toBe(2);
  });

  it('copies one post exactly and a thread joined with a visible separator', () => {
    expect(copyText([{ text: '  Exactly this,\nwith a break 🌊 ' }])).toBe(
      '  Exactly this,\nwith a break 🌊 ',
    );
    expect(copyText([{ text: 'one' }, { text: 'two' }, { text: 'three' }])).toBe(
      'one\n\n---\n\ntwo\n\n---\n\nthree',
    );
    expect(THREAD_SEPARATOR).toContain('---');
  });

  it('counts characters as people see them and fails the length past the limit', () => {
    expect(postLength('abc')).toBe(3);
    expect(postLength('🌊')).toBe(1);
    expect(postLength('👩‍👩‍👧')).toBe(1);
    expect(postLength('é')).toBe(1);
    const ok = version(1);
    expect(lengthFails(ok)).toBe(false);
    expect(lengthFails({ ...ok, posts: [{ text: 'x'.repeat(281) }] })).toBe(true);
    expect(lengthFails({ ...ok, checks: { ...checksOk, length: { ok: false, max: 280 } } })).toBe(
      true,
    );
    // Before the checks ran, X's limit applies.
    expect(lengthFails({ ...ok, checks: null, posts: [{ text: 'x'.repeat(280) }] })).toBe(false);
    expect(lengthFails({ ...ok, checks: null, posts: [{ text: 'x'.repeat(281) }] })).toBe(true);
  });

  it('builds the request bodies exactly', () => {
    expect(approveBody('c1', version(2))).toEqual({ id: 'c1', versionId: 'v_2', hash: HASH2 });
    expect(decideBody('c1', 'changes', '  Shorter. ')).toEqual({
      id: 'c1',
      decision: 'changes',
      note: 'Shorter.',
    });
    expect(decideBody('c1', 'withdraw')).toEqual({ id: 'c1', decision: 'withdraw' });
    expect(editBody('c1', 'v_2', { posts: [' a ', 'b'], targetUrl: ' ', imageBrief: '' })).toEqual({
      id: 'c1',
      baseVersionId: 'v_2',
      posts: [{ text: 'a' }, { text: 'b' }],
    });
    expect(
      editBody('c1', 'v_2', {
        posts: ['a'],
        targetUrl: 'https://x.com/a/status/1',
        imageBrief: 'chibi',
      }),
    ).toEqual({
      id: 'c1',
      baseVersionId: 'v_2',
      posts: [{ text: 'a' }],
      targetUrl: 'https://x.com/a/status/1',
      imageBrief: 'chibi',
    });
    expect(editProblem({ posts: ['a', ' '], targetUrl: '', imageBrief: '' })).toBe(
      'A post is empty.',
    );
    expect(publishBody('c1', 'a1', ' https://x.com/y/status/1 ')).toEqual({
      id: 'c1',
      approvalId: 'a1',
      platform: 'x',
      url: 'https://x.com/y/status/1',
    });
    expect(newContentBody('thread', ' Tides ', ' why ')).toEqual({
      kind: 'thread',
      platforms: ['x'],
      title: 'Tides',
      pitch: 'why',
    });
    expect(newContentProblem('', 'p')).toBe('Give it a title.');
    expect(newContentProblem('t'.repeat(121), 'p')).toContain('120');
    expect(newContentProblem('t', 'p'.repeat(601))).toContain('600');
  });

  it('accepts only a post on X as a recorded URL', () => {
    expect(publishUrlProblem('https://x.com/yuki/status/1874000000000000000')).toBeNull();
    expect(publishUrlProblem('https://twitter.com/yuki/status/1?s=20')).toBeNull();
    for (const bad of [
      '',
      'not a link',
      'http://x.com/yuki/status/1',
      'https://evil.example/x.com/status/1',
      'https://x.com.evil.example/status/1',
      'https://x.com@evil.example/status/1',
      'https://www.youtube.com/watch?v=1',
      'https://x.com/',
      'https://x.com:8443/yuki/status/1',
      'javascript:alert(1)',
    ])
      expect(publishUrlProblem(bad)).not.toBeNull();
  });

  it('picks the current, previous and approved versions', () => {
    const versions = [version(1), version(3), version(2)];
    expect(currentVersionOf({ currentVersion: 2 }, versions)?.id).toBe('v_2');
    expect(currentVersionOf({ currentVersion: null }, versions)?.id).toBe('v_3');
    expect(previousVersion(versions, 3)?.id).toBe('v_2');
    expect(previousVersion(versions, 1)).toBeNull();
    expect(
      activeApproval([
        {
          id: 'a1',
          versionId: 'v_1',
          hash: HASH1,
          at: '2026-12-26T10:00:00.000Z',
          revokedAt: null,
        },
        {
          id: 'a2',
          versionId: 'v_2',
          hash: HASH2,
          at: '2026-12-27T10:00:00.000Z',
          revokedAt: '2026-12-27T10:30:00.000Z',
        },
      ])?.id,
    ).toBe('a1');
  });

  it('puts Content among the monitors and names its requests', () => {
    const monitors = NAV_GROUPS.find((g) => g.label === 'Monitor')?.items ?? [];
    expect(monitors).toContainEqual(expect.objectContaining({ to: '/content', label: 'Content' }));
    expect(actionLabel('content_approve')).toBe('Content approved');
    expect(actionLabel('content_publish')).toBe('Post recorded');
    expect(
      requestBanner({
        action: 'content_edit',
        status: 'pending',
        result: null,
        resultError: null,
        hint: null,
      }).detail,
    ).toBe('saving your version');
  });
});

describe('content rendering', () => {
  it('groups the board into Needs you, In the works, Out there and Closed, counted from `counts`, flags items that need you and keeps text as text', () => {
    const l = list();
    const html = renderStatic(
      <ContentBoard
        list={{
          ...l,
          items: [{ ...l.items[0], title: XSS } as ContentSummary, ...l.items.slice(1)],
        }}
        filters={{ kind: 'all', source: 'all' }}
        now={NOW}
        selectedId={null}
        onOpen={() => undefined}
      />,
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    // Needs you: the texts to review, the ones ready to post and her ideas.
    expect(html).toMatch(/Needs you <span[^>]*>7<\/span>/);
    expect(html).toContain('>Texts to approve</h3>');
    expect(html).toContain('>Ready to post</h3>');
    expect(html).toContain('>Her new ideas</h3>');
    expect(html).not.toContain('>Accounts she wants to follow</h3>');
    expect(html).toMatch(/In the works <span[^>]*>3<\/span>/);
    expect(html).toMatch(/Out there <span[^>]*>7<\/span>/);
    expect(html).toMatch(/Closed <span[^>]*>4<\/span>/);
    // What is closed is folded.
    expect(html).toMatch(/<details[^>]*aria-label="Closed"/);
    expect(html).not.toMatch(/<details[^>]*open=""[^>]*aria-label="Closed"/);
    expect(html).not.toMatch(/<details[^>]*aria-label="Closed"[^>]*open=""/);
    // A post out there is a table row; its numbers are a dash until X has been read.
    expect(html).toMatch(/<th scope="row"><button[^>]*>Why tides turn twice a day<\/button><\/th>/);
    expect(html).toContain('data-l="Likes">–</td>');
    expect((html.match(/data-attention="true"/g) ?? []).length).toBe(
      l.items.filter((i) => i.attention).length,
    );
  });

  it('says how many show when a filter hides some', () => {
    const html = renderStatic(
      <ContentBoard
        list={list()}
        filters={{ kind: 'thread', source: 'all' }}
        now={NOW}
        selectedId={null}
        onOpen={() => undefined}
      />,
    );
    expect(html).toMatch(/Needs you <span[^>]*>1 of 7<\/span>/);
  });

  it('lists an account to follow under Needs you with Open on X and three answers', () => {
    const follow = summary({
      id: 'f_tides',
      kind: 'follow',
      title: '@tidewatcher',
      pitch: 'Tide charts with jokes',
      status: 'idea',
      currentVersion: 0,
      targetUrl: 'https://x.com/tidewatcher',
    });
    const followed = summary({
      id: 'f_moon',
      kind: 'follow',
      title: '@moonwatch',
      status: 'published',
      attention: false,
      targetUrl: 'https://x.com/moonwatch',
    });
    const html = renderStatic(
      <ContentBoard
        list={{ items: [follow, followed], counts: counts({ idea: 1, published: 1 }) }}
        filters={{ kind: 'all', source: 'all' }}
        now={NOW}
        selectedId="f_tides"
        onOpen={() => undefined}
      />,
    );
    expect(html).toContain('>Accounts she wants to follow</h3>');
    expect(html).toContain('“Tide charts with jokes”');
    expect(html).toContain('href="https://x.com/tidewatcher"');
    for (const label of ['I followed it', 'Open on X', 'Later', 'Not for me'])
      expect(html).toContain(label);
    // The open one is marked; a followed account is out there, without a table of numbers.
    expect(html).toMatch(/<article[^>]*aria-current="true"/);
    expect(html).toContain('you followed it');
    expect(html).not.toContain('<table');
  });

  it('says what each section waits for when there is no content yet', () => {
    const html = renderStatic(
      <ContentBoard
        list={{ items: [], counts: counts() }}
        filters={{ kind: 'all', source: 'all' }}
        now={NOW}
        selectedId={null}
        onOpen={() => undefined}
      />,
    );
    expect(html).toContain('Nothing needs you');
    expect(html).toContain('She is not writing anything');
    expect(html).toContain('Nothing is posted yet');
    expect(html).not.toContain('aria-label="Closed"');
  });

  it('shows the pitch, a link into the Mind page, checks, cost, history and the moves allowed', () => {
    const html = renderStatic(<ContentItemView detail={detail({ pitch: XSS })} />);
    expect(html).not.toContain('<img');
    expect(html).toContain('href="/mind/explore?node=n_tides"');
    expect(html).toContain('filters passed');
    expect(html).toContain('nothing private');
    expect(html).toContain('length ok');
    expect(html).toContain('$0.040');
    expect(html).toContain('a thought about the bay');
    expect(html).toContain('Approve v2');
    expect(html).toContain('Ask for changes');
    expect(html).toContain('Reject');
    expect(html).toContain('Edit');
    expect(html).not.toContain('Withdraw');
    expect(html).not.toContain('Accept');
    // The thread's posts with a visible separator and a counter each.
    expect(html).toContain('---');
    expect(html).toMatch(/\d+ \/ 280/);
  });

  it('shows filter hits by category and the length failure, and disables Approve then', () => {
    const v2 = version(2, {
      posts: [{ text: 'x'.repeat(300) }],
      checks: {
        filter: { ok: false, hits: [{ layer: 'blocklist', category: 'slur' }], unchecked: true },
        privateGuard: { ok: false },
        length: { ok: false, max: 280 },
      },
    });
    const html = renderStatic(
      <ContentItemView detail={detail({}, { versions: [version(1), v2] })} />,
    );
    expect(html).toContain('filter: slur');
    expect(html).toContain('some filters could not run');
    expect(html).toContain('private details found');
    expect(html).toContain('too long for X (max 280)');
    expect(html).toContain('300 / 280');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Approve v2<\/button>/);
  });

  it('warns that approving a private version makes it public', () => {
    const priv = renderStatic(
      <ContentItemView
        detail={detail({}, { versions: [version(1), version(2, { label: 'private' })] })}
      />,
    );
    expect(priv).toContain('approving makes this text public');
    const pub = renderStatic(<ContentItemView detail={detail()} />);
    expect(pub).not.toContain('approving makes this text public');
    // Not offered when approving is not allowed.
    const notAllowed = renderStatic(
      <ContentItemView
        detail={detail(
          { status: 'checking' },
          { versions: [version(2, { label: 'private' })], allowed: [] },
        )}
      />,
    );
    expect(notAllowed).not.toContain('approving makes this text public');
  });

  it('shows a follow candidate as a profile to open and three answers, without text or approval', () => {
    const follow = detail(
      {
        kind: 'follow',
        title: '@tidewatcher',
        pitch: 'Tide charts with jokes',
        status: 'idea',
        currentVersion: 0,
        targetUrl: 'https://x.com/tidewatcher',
      },
      { versions: [], allowed: ['accept', 'defer', 'reject'] },
    );
    const html = renderStatic(<ContentItemView detail={follow} />);
    expect(html).toContain('href="https://x.com/tidewatcher"');
    expect(html).toContain('Open on X');
    expect(html).toContain('I followed it');
    expect(html).toContain('Later');
    expect(html).toContain('Not for me');
    expect(html).toContain('account to follow');
    expect(html).toContain('follow?');
    expect(html).not.toContain('Accept: draft it');
    expect(html).not.toContain('She has not written a version yet');
    const followed = renderStatic(
      <ContentItemView
        detail={{ ...follow, item: { ...follow.item, status: 'published' }, allowed: [] }}
      />,
    );
    expect(followed).toContain('followed');
    expect(followed).not.toContain('I followed it');
    // A link that is not http(s) is never a link.
    const odd = renderStatic(
      <ContentItemView
        detail={{ ...follow, item: { ...follow.item, targetUrl: 'javascript:alert(1)' } }}
      />,
    );
    expect(odd).not.toContain('javascript:');
    expect(doNowAction({ kind: 'follow', status: 'idea', attention: true })).toBe('follow');
    expect(doNowAction({ kind: 'follow', status: 'published', attention: false })).toBeNull();
    expect(
      contentListSchema.parse({ items: [follow.item], counts: { idea: 1 } }).items[0]?.targetUrl,
    ).toBe('https://x.com/tidewatcher');
  });

  it('links a video item to its production', () => {
    const html = renderStatic(
      <ContentItemView
        detail={detail(
          { kind: 'short_video', productionId: 'p_tide', status: 'idea' },
          { versions: [], allowed: ['accept', 'defer', 'reject'] },
        )}
      />,
    );
    expect(html).toContain('href="/productions?production=p_tide"');
    expect(html).toContain('Open the production');
    expect(html).toContain('Accept: draft it');
    expect(html).toContain('Defer');
    expect(renderStatic(<ContentItemView detail={detail()} />)).not.toContain('/productions');
  });

  it('shows the approved text ready to post with the image brief, and where it is out there', () => {
    const d = detail(
      {
        status: 'approved',
        publications: [
          { platform: 'x', url: 'https://x.com/yuki/status/9', at: '2026-12-27T09:00:00.000Z' },
        ],
      },
      {
        approvals: [
          {
            id: 'a_1',
            versionId: 'v_2',
            hash: HASH2,
            at: '2026-12-27T11:10:00.000Z',
            revokedAt: null,
          },
        ],
        allowed: ['withdraw', 'publish'],
      },
    );
    const html = renderStatic(<ContentItemView detail={d} />);
    expect(html).toContain('Ready to post');
    expect(html).toContain('Copy the thread');
    expect(html).toContain('Copy post 2');
    expect(html).toContain('chibi Yuki at the shore, pointing at the moon');
    expect(html).toContain('Posted it? The link of your post on X');
    expect(html).toContain('href="https://x.com/yuki/status/9"');
    expect(html).toContain('Withdraw approval');
  });
});

describe('posting: planned day, picture, Post on X and numbers', () => {
  const today = localDay(NOW);
  const past = '2026-01-02';
  const later = '2099-12-31';

  it('sorts Ready to post by the planned day (unplanned last) and marks what is due today', () => {
    const l = list();
    const ready = [
      summary({ id: 'r_none', status: 'approved', attention: false }),
      summary({ id: 'r_later', status: 'approved', attention: false, plannedFor: later }),
      summary({ id: 'r_today', status: 'approved', attention: false, plannedFor: today }),
      summary({ id: 'r_past', status: 'approved', attention: false, plannedFor: past }),
    ];
    const groups = groupContent({ ...l, items: ready }, { kind: 'all', source: 'all' });
    expect(groups.find((g) => g.key === 'approved')?.items.map((i) => i.id)).toEqual([
      'r_past',
      'r_today',
      'r_later',
      'r_none',
    ]);
    expect(doNowItems(ready).map((i) => i.id)).toEqual(['r_past', 'r_today', 'r_later', 'r_none']);
    expect(byPlannedDay({ plannedFor: undefined }, { plannedFor: null })).toBe(0);
    expect(postToday({ status: 'approved', plannedFor: today }, NOW)).toBe(true);
    expect(postToday({ status: 'approved', plannedFor: past }, NOW)).toBe(true);
    expect(postToday({ status: 'approved', plannedFor: later }, NOW)).toBe(false);
    expect(postToday({ status: 'review', plannedFor: past }, NOW)).toBe(false);
    expect(postToday({ status: 'approved' }, NOW)).toBe(false);
    const html = renderStatic(
      <ContentBoard
        list={{ ...l, items: ready }}
        filters={{ kind: 'all', source: 'all' }}
        now={NOW}
        selectedId={null}
        onOpen={() => undefined}
      />,
    );
    expect((html.match(/post today/g) ?? []).length).toBe(2);
    expect(html).toContain('planned ');
  });

  it('builds the plan and picture bodies and checks them', () => {
    expect(planBody('c_1', ' 2026-12-30 ')).toEqual({ id: 'c_1', day: '2026-12-30' });
    expect(planBody('c_1', null)).toEqual({ id: 'c_1', day: null });
    expect(planDayProblem('2026-12-30')).toBeNull();
    expect(planDayProblem('2026-02-30')).toBe('That day does not exist.');
    expect(planDayProblem('')).toBe('Pick a day.');
    expect(imageBody('c_1', { mime: 'image/png', data: 'AAAA' })).toEqual({
      id: 'c_1',
      image: { mime: 'image/png', data: 'AAAA' },
    });
    expect(imageBody('c_1', null)).toEqual({ id: 'c_1', image: null });
    expect(imageTypeProblem('image/webp')).toBeNull();
    expect(imageTypeProblem('image/gif')).toContain('PNG, JPEG or WebP');
  });

  it("opens X's compose page with the first post, encoded, answering the target of a reply", () => {
    expect(xIntentUrl('hi', 'https://x.com/morgan/status/1874000000000000000')).toBe(
      'https://x.com/intent/post?text=hi&in_reply_to=1874000000000000000',
    );
    expect(xIntentUrl('hi', 'https://example.com/no')).toBe('https://x.com/intent/post?text=hi');
    expect(xIntentUrl('Tides & moons: 100% #fun\nnext')).toBe(
      'https://x.com/intent/post?text=Tides%20%26%20moons%3A%20100%25%20%23fun%0Anext',
    );
  });

  it('reads the numbers of the first publication that has them', () => {
    const m = {
      status: 'ok',
      impressions: 12_400,
      likes: 40,
      reposts: 2,
      replies: 3,
      quotes: 0,
      bookmarks: null,
      fetchedAt: '2026-12-27T10:00:00.000Z',
    };
    expect(latestMetrics({ publications: [] })).toBeNull();
    expect(
      latestMetrics({
        publications: [
          { platform: 'x', url: 'https://x.com/y/status/1', at: '2026-12-27T09:00:00.000Z' },
          { platform: 'x', url: 'https://x.com/y/status/2', at: 'x', metrics: m },
        ],
      }),
    ).toEqual(m);
    expect(countText(999)).toBe('999');
    expect(countText(12_400)).toBe('12k');
    expect(countText(1_250)).toBe('1.3k');
  });

  it('shows Post on X, the rest of a thread, the planned day, the picture and the numbers', () => {
    const d = detail(
      {
        status: 'approved',
        plannedFor: past,
        image: {
          mime: 'image/png',
          size: 820_000,
          sha256: 'f'.repeat(64),
          attachedAt: '2026-12-27T10:00:00.000Z',
        },
        publications: [
          {
            platform: 'x',
            url: 'https://x.com/yuki/status/9',
            at: '2026-12-27T09:00:00.000Z',
            metrics: {
              status: 'ok',
              impressions: 1200,
              likes: 40,
              reposts: 5,
              replies: 3,
              quotes: 1,
              bookmarks: null,
              fetchedAt: '2026-12-27T10:00:00.000Z',
            },
          },
        ],
      },
      {
        approvals: [
          {
            id: 'a_1',
            versionId: 'v_2',
            hash: HASH2,
            at: '2026-12-27T11:10:00.000Z',
            revokedAt: null,
          },
        ],
        allowed: ['withdraw', 'publish', 'edit', 'plan', 'image'],
      },
    );
    const html = renderStatic(<ContentItemView detail={d} />);
    expect(html).toContain(
      `href="${xIntentUrl('Tides turn twice a day (v2).').replaceAll('&', '&amp;')}"`,
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('reply to it with posts 2 to 2');
    expect(html).toContain('post today');
    expect(html).toContain('src="/api/v1/content/c_tides/image"');
    expect(html).toContain('Download the picture');
    expect(html).toContain('Replace the picture');
    expect(html).toContain('820 KB');
    expect(html).toContain('type="date"');
    expect(html).toContain(`value="${past}"`);
    expect(html).toMatch(/40<\/span> likes/);
    expect(html).toMatch(/1200<\/span> views|1\.2k<\/span> views/);
    expect(html).toMatch(/3<\/span> replies/);
  });

  it('shows none of it for an older core (no fields, nothing allowed)', () => {
    const d = detail(
      { status: 'approved' },
      {
        approvals: [
          {
            id: 'a_1',
            versionId: 'v_2',
            hash: HASH2,
            at: '2026-12-27T11:10:00.000Z',
            revokedAt: null,
          },
        ],
        allowed: ['withdraw', 'publish'],
      },
    );
    const html = renderStatic(<ContentItemView detail={d} />);
    expect(html).not.toContain('aria-label="Posting"');
    expect(html).not.toContain('/image');
    expect(html).not.toContain('post today');
    // Post on X needs only the approved text.
    expect(html).toContain('Post on X');
  });
});

/** Types into a React-controlled field the way a user would. */
function typeInto(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('content requests from the page', () => {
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

  /** A fake yuki-web: the session, the content routes and one admin request. */
  function server(opts: { detail: () => ContentDetail; code?: string; status?: string }) {
    const posts: { url: string; body: unknown; csrf: string | null }[] = [];
    const reads = { detail: 0, list: 0 };
    let status = 'pending';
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
            action: 'content_approve',
            createdAt: '2026-12-27T11:59:00.000Z',
            status,
            summary: {},
            result:
              status === 'pending'
                ? null
                : {
                    id: REQ_ID,
                    action: 'content_approve',
                    status,
                    code: opts.code ?? 'ok',
                    message:
                      opts.code === 'stale' ? 'the version changed' : 'content c_tides: approved',
                    processedAt: '2026-12-27T11:59:20.000Z',
                  },
            resultError: null,
            hint: null,
          }),
        );
      if (input === '/api/v1/content/c_tides') {
        reads.detail++;
        return Promise.resolve(Response.json(opts.detail()));
      }
      if (input.startsWith('/api/v1/content')) {
        reads.list++;
        return Promise.resolve(
          Response.json({ items: [summary()], counts: counts({ review: 1 }) }),
        );
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    return {
      posts,
      reads,
      answer: () => {
        status = opts.status ?? 'applied';
      },
    };
  }

  function renderPage(qc: QueryClient, entry = '/content?content=c_tides'): void {
    act(() => {
      root.render(wrap(<ContentPage />, qc, entry));
    });
  }
  function renderItem(qc: QueryClient, d: ContentDetail): void {
    act(() => {
      root.render(wrap(<ContentItemView detail={d} />, qc));
    });
  }

  const button = (label: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  const click = (label: string): void => {
    act(() => {
      button(label)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };
  async function waitFor(check: () => void): Promise<void> {
    await act(async () => {
      await vi.waitFor(check);
    });
  }
  async function session(): Promise<void> {
    // The CSRF token comes from the session, asked for first.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('approves exactly the displayed version and hash with the CSRF token', async () => {
    const s = server({ detail: () => detail() });
    const qc = client();
    renderPage(qc);
    await waitFor(() => {
      expect(s.reads.detail).toBe(1);
      expect(container.textContent).toContain('Approve v2');
    });
    await act(async () => {
      button('Approve v2')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/content/approve',
      body: { id: 'c_tides', versionId: 'v_2', hash: HASH2 },
      csrf: 'csrf-1',
    });
    await waitFor(() => {
      expect(container.textContent).toContain('recording the approval');
    });
    s.answer();
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['admin', 'request', REQ_ID] });
      await vi.waitFor(() => {
        expect(container.textContent).toContain('Approved ✓');
        expect(s.reads.detail).toBeGreaterThanOrEqual(2);
        expect(s.reads.list).toBeGreaterThanOrEqual(2);
      });
    });
  });

  it('does not approve an older version shown with the picker', async () => {
    const s = server({ detail: () => detail() });
    renderItem(client(), detail());
    await session();
    const select = container.querySelector('select');
    expect(select?.value).toBe('2');
    act(() => {
      if (select !== null) {
        select.value = '1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(container.textContent).toContain('Only the current version can be approved');
    expect(button('Approve v1')?.disabled).toBe(true);
    expect(s.posts).toHaveLength(0);
  });

  it('reloads the item after a stale refusal and says why', async () => {
    let v = 2;
    const s = server({
      detail: () =>
        detail(
          { currentVersion: v },
          {
            versions: Array.from({ length: v }, (_, i) =>
              version(i + 1, { hash: String(i + 1).repeat(64) }),
            ),
          },
        ),
      code: 'stale',
      status: 'refused',
    });
    const qc = client();
    renderPage(qc);
    await waitFor(() => {
      expect(container.textContent).toContain('Approve v2');
    });
    await act(async () => {
      button('Approve v2')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    // She wrote a v3 meanwhile: root refuses the approval of v2 as stale.
    v = 3;
    s.answer();
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['admin', 'request', REQ_ID] });
      await vi.waitFor(() => {
        expect(container.textContent).toContain(STALE_NOTE);
        expect(s.reads.detail).toBeGreaterThanOrEqual(2);
        expect(container.textContent).toContain('Approve v3');
      });
    });
  });

  it('asks for changes only with a note', async () => {
    const s = server({ detail: () => detail() });
    renderItem(client(), detail());
    await session();
    click('Ask for changes');
    expect(button('Send the changes')?.disabled).toBe(true);
    const area = container.querySelector('textarea');
    act(() => {
      if (area !== null) typeInto(area, '  Shorter, and cite the tide table. ');
    });
    await act(async () => {
      button('Send the changes')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]?.url).toBe('/admin/content/decide');
    expect(s.posts[0]?.body).toEqual({
      id: 'c_tides',
      decision: 'changes',
      note: 'Shorter, and cite the tide table.',
    });
  });

  it('edits into a new version against the current one, with a live counter', async () => {
    const s = server({ detail: () => detail() });
    renderItem(client(), detail());
    await session();
    click('Edit');
    const areas = [
      ...container.querySelectorAll('form[aria-label="Edit the text"] textarea'),
    ] as HTMLTextAreaElement[];
    expect(areas).toHaveLength(3); // two posts and the image brief
    const first = areas[0];
    act(() => {
      if (first !== undefined) typeInto(first, 'x'.repeat(281));
    });
    expect(container.textContent).toContain('281 / 280');
    expect(container.querySelector('[data-over="true"]')).not.toBeNull();
    act(() => {
      if (first !== undefined) typeInto(first, 'Tides turn twice a day, my way.');
    });
    expect(container.textContent).toContain('31 / 280');
    await act(async () => {
      button('Save as a new version')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/content/edit',
      body: {
        id: 'c_tides',
        baseVersionId: 'v_2',
        posts: [
          { text: 'Tides turn twice a day, my way.' },
          { text: 'The moon pulls the water, and the Earth turns under it.' },
        ],
        imageBrief: 'chibi Yuki at the shore, pointing at the moon',
      },
      csrf: 'csrf-1',
    });
  });

  it('copies the exact approved text, a thread with its separators', async () => {
    server({ detail: () => detail() });
    const writes: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (t: string) => {
          writes.push(t);
          return Promise.resolve();
        },
      },
    });
    const approvedV1 = version(1, {
      posts: [{ text: 'First, exactly.' }, { text: ' Second 🌊\nline ' }],
    });
    renderItem(
      client(),
      detail(
        { status: 'approved' },
        {
          versions: [approvedV1, version(2)],
          approvals: [
            {
              id: 'a_1',
              versionId: 'v_1',
              hash: HASH1,
              at: '2026-12-27T11:10:00.000Z',
              revokedAt: null,
            },
          ],
          allowed: ['withdraw', 'publish'],
        },
      ),
    );
    await session();
    await act(async () => {
      button('Copy the thread')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      button('Copy post 2')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(writes).toEqual(['First, exactly.\n\n---\n\n Second 🌊\nline ', ' Second 🌊\nline ']);
  });

  it('refuses a link that is not a post on X before sending, then records a good one', async () => {
    const s = server({ detail: () => detail() });
    renderItem(
      client(),
      detail(
        { status: 'approved' },
        {
          approvals: [
            {
              id: 'a_1',
              versionId: 'v_2',
              hash: HASH2,
              at: '2026-12-27T11:10:00.000Z',
              revokedAt: null,
            },
          ],
          allowed: ['withdraw', 'publish'],
        },
      ),
    );
    await session();
    const input = container.querySelector('form[aria-label="Record the post"] input');
    const form = container.querySelector('form[aria-label="Record the post"]');
    expect(input).not.toBeNull();
    act(() => {
      if (input instanceof HTMLInputElement) typeInto(input, 'https://x.com.evil.example/status/1');
    });
    act(() => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(s.posts).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Only a post on X (x.com or twitter.com) can be recorded.',
    );
    act(() => {
      if (input instanceof HTMLInputElement) typeInto(input, 'https://x.com/yuki/status/1874');
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/content/publish',
      body: {
        id: 'c_tides',
        approvalId: 'a_1',
        platform: 'x',
        url: 'https://x.com/yuki/status/1874',
      },
      csrf: 'csrf-1',
    });
  });

  it('plans the day of an approved item and clears it', async () => {
    const d = (): ContentDetail =>
      detail(
        { status: 'approved', plannedFor: null },
        {
          approvals: [
            {
              id: 'a_1',
              versionId: 'v_2',
              hash: HASH2,
              at: '2026-12-27T11:10:00.000Z',
              revokedAt: null,
            },
          ],
          allowed: ['withdraw', 'publish', 'plan', 'image'],
        },
      );
    const s = server({ detail: d });
    renderItem(client(), d());
    await session();
    const form = container.querySelector('form[aria-label="Plan the day"]');
    const input = form?.querySelector('input[type="date"]');
    act(() => {
      if (input instanceof HTMLInputElement) typeInto(input, '2026-12-30');
    });
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => {
        expect(s.posts).toHaveLength(1);
      });
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/content/plan',
      body: { id: 'c_tides', day: '2026-12-30' },
      csrf: 'csrf-1',
    });
  });
});
