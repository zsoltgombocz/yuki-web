import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { MemoryDetailView } from '../src/components/memory-view';
import { AuthProvider } from '../src/lib/auth';
import { NO_PERSON_PAGE, PersonPagesCard } from '../src/components/person-page-card';
import { memoryKindLabel, MEMORY_KINDS } from '../src/lib/memories';
import type { MemoryItem } from '../src/lib/people';
import {
  isListSection,
  orderPages,
  parsePersonPage,
  sortThreads,
  threadTiming,
} from '../src/lib/person-page';

const at = (h: number, m = 0, day = 21): number => new Date(2026, 11, day, h, m).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();
const NOW = at(20);

const PAGE = [
  'Who they are to me: Morgan is my tide-pool friend: patient, curious.',
  'Shared topics: tide pools; sourdough; old maps',
  'Running jokes:',
  '- the crab that "owes us rent"',
  '- Morgan pretending to hate puns',
  'Ongoing stories:',
  '- the sourdough starter named Kevin',
  'Things I want to ask:',
  'How they like to talk: short messages, lots of questions.',
].join('\n');

const item = (over: Partial<MemoryItem> = {}): MemoryItem => ({
  id: 'pp1',
  kind: 'person_page',
  personId: 'discord:1',
  personName: 'Morgan',
  title: null,
  section: null,
  content: PAGE,
  status: 'open',
  visibility: { kind: 'public' },
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: iso(at(3)),
  revisions: 3,
  endsAt: null,
  ...over,
});

function render(el: ReactElement): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter>{el}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('parsePersonPage', () => {
  it('splits a page into sections with their text and items', () => {
    const s = parsePersonPage(PAGE);
    expect(s.map((x) => x.heading)).toEqual([
      'Who they are to me',
      'Shared topics',
      'Running jokes',
      'Ongoing stories',
      'Things I want to ask',
      'How they like to talk',
    ]);
    expect(s[0]?.text).toBe('Morgan is my tide-pool friend: patient, curious.');
    expect(s[1]?.text).toBe('tide pools; sourdough; old maps');
    expect(s[2]?.items).toEqual(['the crab that "owes us rent"', 'Morgan pretending to hate puns']);
    expect(s[3]?.items).toEqual(['the sourdough starter named Kevin']);
    expect(s[4]?.items).toEqual([]);
    expect(s[5]?.text).toBe('short messages, lots of questions.');
  });

  it('keeps text before the first heading, continues plain lines and skips blank ones', () => {
    const s = parsePersonPage('Met in a channel.\n\nWho they are to me: Taylor.\nA night owl.\n\n');
    expect(s).toEqual([
      { heading: null, text: 'Met in a channel.', items: [] },
      { heading: 'Who they are to me', text: 'Taylor.\nA night owl.', items: [] },
    ]);
  });

  it('does not take a long sentence with a colon, a URL or a lowercase start for a heading', () => {
    const long = 'This is a very long sentence that happens to contain a colon: here';
    const s = parsePersonPage(`${long}\nhttps://example.org/x\nnote: lowercase`);
    expect(s).toHaveLength(1);
    expect(s[0]?.heading).toBeNull();
    expect(s[0]?.text.split('\n')).toHaveLength(3);
  });

  it('gives no sections for an empty page, and items without a heading their own section', () => {
    expect(parsePersonPage('  \n\n')).toEqual([]);
    expect(parsePersonPage('- one\n* two')).toEqual([
      { heading: null, text: '', items: ['one', 'two'] },
    ]);
  });

  it('treats the three list headings as lists even when empty', () => {
    const s = parsePersonPage(PAGE);
    expect(s.map(isListSection)).toEqual([false, false, true, true, true, false]);
  });
});

describe('orderPages', () => {
  it('shows the private page first', () => {
    const pub = item({ id: 'pub' });
    const priv = item({ id: 'priv', visibility: { kind: 'private', audience: ['discord:1'] } });
    expect(orderPages([pub, priv]).map((p) => p.id)).toEqual(['priv', 'pub']);
  });
});

describe('threadTiming and sortThreads', () => {
  it('reads a running activity with its end time', () => {
    expect(threadTiming({ endsAt: iso(at(21, 30)) }, NOW)).toEqual({
      state: 'running',
      label: 'doing this now · until 21:30',
      endsAt: iso(at(21, 30)),
    });
  });

  it('reads an ended activity with its end time and how long ago', () => {
    expect(threadTiming({ endsAt: iso(at(18)) }, NOW)?.label).toBe('ended 18:00 · 2 h ago');
    const t = threadTiming({ endsAt: iso(at(21, 30, 20)) }, NOW);
    expect(t?.state).toBe('ended');
    expect(t?.label).toMatch(/^ended \w{3}, Dec 20 21:30 · yesterday 21:30$/);
  });

  it('names the day of an end that is not today', () => {
    expect(threadTiming({ endsAt: iso(at(1, 0, 22)) }, NOW)?.label).toMatch(
      /^doing this now · until \w{3}, Dec 22 01:00$/,
    );
  });

  it('is null without an end (or for an older core)', () => {
    expect(threadTiming({ endsAt: null }, NOW)).toBeNull();
    expect(threadTiming({}, NOW)).toBeNull();
    expect(threadTiming({ endsAt: 'soon' }, NOW)).toBeNull();
  });

  it('puts running activities first, soonest end first, and keeps the rest in order', () => {
    const threads = [
      { id: 'a', endsAt: null },
      { id: 'b', endsAt: iso(at(18)) },
      { id: 'c', endsAt: iso(at(23)) },
      { id: 'd', endsAt: iso(at(21)) },
    ];
    expect(sortThreads(threads, NOW).map((t) => t.id)).toEqual(['d', 'c', 'a', 'b']);
  });
});

describe('PersonPagesCard', () => {
  it('shows the sections as headings and the three lists as bullets, with the history link', () => {
    const html = render(<PersonPagesCard pages={[item()]} now={NOW} />);
    expect(html).toContain('Her page about them');
    expect(html).toContain('<h4');
    expect(html).toContain('Who they are to me');
    expect(html).toContain('<li class="break-words">the crab that &quot;owes us rent&quot;</li>');
    expect(html).toContain('Nothing right now.');
    expect(html).toContain('href="/memory?memory=pp1"');
    expect(html).toContain('History');
  });

  it('shows two pages private first, each with its visibility label', () => {
    const html = render(
      <PersonPagesCard
        pages={[
          item({ id: 'pub', content: 'Who they are to me: public side' }),
          item({
            id: 'priv',
            content: 'Who they are to me: private side',
            visibility: { kind: 'private', audience: ['discord:1'] },
          }),
        ]}
        now={NOW}
      />,
    );
    expect(html.indexOf('private side')).toBeLessThan(html.indexOf('public side'));
    expect(html).toContain('private · 1 person');
    expect(html).toContain('>public<');
  });

  it('says when there is no page yet, and when the core is too old for pages', () => {
    expect(render(<PersonPagesCard pages={[]} now={NOW} />)).toContain(NO_PERSON_PAGE);
    expect(render(<PersonPagesCard pages={undefined} now={NOW} />)).toContain('contract 2.21.0');
  });
});

describe('person_page kind and thread timing in the memory drawer', () => {
  it('lists person_page as a memory kind with a label', () => {
    expect(MEMORY_KINDS).toContain('person_page');
    expect(memoryKindLabel('person_page')).toBe('Person page');
  });

  it('shows a running activity on a thread', () => {
    const html = render(
      <MemoryDetailView
        detail={{
          memory: item({ kind: 'thread', content: 'Watching a movie', endsAt: iso(at(21, 30)) }),
          revisions: [],
        }}
        now={NOW}
      />,
    );
    expect(html).toContain('doing this now · until 21:30');
  });
});
