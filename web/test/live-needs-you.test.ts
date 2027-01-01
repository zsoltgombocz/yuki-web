import { describe, expect, it } from 'vitest';
import { nowWords } from '../src/lib/her-state';
import { pageOf } from '../src/lib/nav';
import { groupSummary, needsYouGroups, toneWord, type NeedsYouItem } from '../src/lib/needs-you';

const item = (key: string, to: string, tone: NeedsYouItem['tone'] = 'warn'): NeedsYouItem => ({
  key,
  tone,
  title: `Item ${key}`,
  detail: '',
  to,
  action: 'Open',
});

describe('Needs you by page', () => {
  it('finds the navigation page an item is decided on', () => {
    expect(pageOf('/mind/curiosities?node=a1')).toBe('/mind');
    expect(pageOf('/costs')).toBe('/system');
    expect(pageOf('/promises')).toBe('/mind');
    expect(pageOf('/content?content=c1')).toBe('/content');
    expect(pageOf('/memory?tab=merges')).toBe('/system');
    expect(pageOf('/account')).toBe('/system');
    expect(pageOf('')).toBeNull();
  });

  it('groups items by page, the page with the worst item first, order kept inside', () => {
    const groups = needsYouGroups([
      item('a', '/mind/commitments?node=1'),
      item('b', '/content?content=x'),
      item('c', '/mind/capabilities?node=2'),
      item('d', '/backup', 'bad'),
      item('e', '/account', 'info'),
    ]);
    expect(groups.map((g) => [g.label, g.tone, g.items.map((i) => i.key)])).toEqual([
      ['System', 'bad', ['d', 'e']],
      ['Mind', 'warn', ['a', 'c']],
      ['Content', 'warn', ['b']],
    ]);
  });

  it('sums a group in one line: one item opens itself, more open the page', () => {
    const [mind] = needsYouGroups([
      item('a', '/mind/commitments?node=1'),
      item('b', '/mind/capabilities?node=2'),
      item('c', '/mind/curiosities?node=3'),
    ]);
    expect(mind && groupSummary(mind)).toEqual({
      title: '3 things in Mind',
      detail: 'Item a · Item b · and 1 more',
      to: '/mind',
    });
    const [one] = needsYouGroups([item('z', '/content?content=x')]);
    expect(one && groupSummary(one)).toEqual({
      title: '1 thing in Content',
      detail: 'Item z',
      to: '/content?content=x',
    });
  });

  it('names a tone in words before its colour', () => {
    expect(toneWord('bad')).toBe('urgent');
    expect(toneWord('warn')).toBe('waiting for you');
    expect(toneWord('info')).toBe('to look at');
  });
});

describe('what she does right now', () => {
  const label = (k: string): string => (k === 'reply' ? 'Reply' : k);
  const base = { running: 0, mode: 'private', initiative: undefined } as const;

  it('says the first run in flight with where and since when', () => {
    const w = nowWords(
      {
        ...base,
        running: 1,
        now: {
          running: [
            {
              runId: 'r',
              lane: 'l',
              laneName: '#general',
              kind: 'reply',
              since: '2026-12-30T10:00:00Z',
            },
          ],
          lanes: [],
          jobRunning: null,
          research: null,
        },
      },
      label,
    );
    expect(w).toEqual({
      badge: 'thinking',
      tone: 'run',
      line: 'Reply in #general',
      since: '2026-12-30T10:00:00Z',
    });
  });

  it('says her research, a job, or her state in a sentence', () => {
    const now = { running: [], lanes: [], jobRunning: null, research: null };
    expect(
      nowWords(
        { ...base, now: { ...now, research: { nodeId: 'n', title: 'Why tides turn' } } },
        label,
      ).line,
    ).toBe('Reading for an open question: Why tides turn');
    expect(nowWords({ ...base, now: { ...now, jobRunning: 'nightly_backup' } }, label).line).toBe(
      'Running the nightly backup job',
    );
    expect(nowWords({ ...base, now }, label)).toEqual({
      badge: 'resting',
      tone: 'ok',
      line: 'She is resting',
      since: null,
    });
    expect(nowWords({ ...base, mode: 'quiet', now }, label).line).toBe(
      'She is quiet: no message of her own goes',
    );
  });
});

describe('the shared list states', () => {
  it('say what did not load with Try again, load quietly, and show the itch in words', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { Itch, LoadFailed, SkeletonRows } = await import('../src/components/kit/states');
    const failed = renderToStaticMarkup(
      createElement(LoadFailed, {
        what: 'Her mind',
        error: new Error('The core did not answer.'),
        onRetry: () => undefined,
      }),
    );
    expect(failed).toContain('role="alert"');
    expect(failed).toContain('Her mind did not load');
    expect(failed).toContain('The core did not answer.');
    expect(failed).toMatch(/<button[^>]*>Try again<\/button>/);
    const loading = renderToStaticMarkup(
      createElement(SkeletonRows, { rows: 2, label: 'Loading x' }),
    );
    expect(loading).toContain('role="status"');
    expect(loading).toContain('aria-label="Loading x"');
    expect(loading.match(/class="y-sk"/g)).toHaveLength(4);
    const itch = renderToStaticMarkup(createElement(Itch, { level: 3.6 }));
    expect(itch).toContain('aria-label="Itch 4 of 5"');
    expect(itch.match(/data-on="true"/g)).toHaveLength(4);
  });
});
