// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonActions } from '../src/components/person-actions';
import { TalkApplicants } from '../src/components/talk-applicants';
import { AuthProvider } from '../src/lib/auth';
import { answerTime, costByKind, purposeKind } from '../src/lib/cost-kinds';
import { forgetConfirmed, hasPersonActions, renameProblem } from '../src/lib/person-actions';
import {
  inviteProblem,
  talkedLine,
  talkInviteBody,
  type TalkApplicant,
} from '../src/lib/talk-sessions';
import { CostByKind } from '../src/pages/costs';
import { ProviderTable } from '../src/pages/health';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

function wrap(el: ReactElement): ReactElement {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AuthProvider>
        <MemoryRouter>{el}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function applicant(over: Partial<TalkApplicant> = {}): TalkApplicant {
  return {
    personId: 'discord:1000000000000000007',
    discordName: 'robin_k',
    email: null,
    accountCreatedAt: iso(NOW - 400 * 86_400_000),
    adultConfirmedAt: iso(NOW - 86_400_000),
    status: 'approved',
    appliedAt: iso(NOW - 86_400_000),
    decidedAt: iso(NOW - 3_600_000),
    logins: 2,
    ...over,
  };
}

describe('cost by kind', () => {
  it('groups the recorded purposes into kinds, unknown ones as Other', () => {
    expect(purposeKind('reply')).toBe('talking');
    expect(purposeKind('talk_speech')).toBe('talking');
    expect(purposeKind('mood_classify')).toBe('talking');
    expect(purposeKind('output_guard')).toBe('talking');
    expect(purposeKind('mind_step')).toBe('thinking');
    expect(purposeKind('mind_tick')).toBe('thinking');
    expect(purposeKind('heartbeat')).toBe('thinking');
    expect(purposeKind('research')).toBe('research');
    expect(purposeKind('content_check')).toBe('posts');
    expect(purposeKind('image_generate')).toBe('posts');
    expect(purposeKind('caption')).toBe('posts');
    expect(purposeKind('segment_summary')).toBe('upkeep');
    expect(purposeKind('nightly_consolidate')).toBe('upkeep');
    expect(purposeKind('something_new')).toBe('other');
  });

  it('adds up each kind with its share, most expensive first', () => {
    const kinds = costByKind([
      { purpose: 'reply', origin: 'chat', calls: 10, failedCalls: 1, costUsd: 0.3 },
      { purpose: 'mood_classify', origin: 'chat', calls: 10, failedCalls: 0, costUsd: 0.1 },
      { purpose: 'mind_step', origin: 'inner_life', calls: 5, failedCalls: 0, costUsd: 0.6 },
    ]);
    expect(kinds.map((k) => [k.kind, k.costUsd, k.calls])).toEqual([
      ['thinking', 0.6, 5],
      ['talking', 0.4, 20],
    ]);
    expect(kinds[1]?.share).toBeCloseTo(0.4, 6);
    expect(kinds[1]?.purposes.map((p) => p.purpose)).toEqual(['reply', 'mood_classify']);
    expect(costByKind([])).toEqual([]);
  });

  it('shows the kinds with their parts, and the providers with their usual answer time', () => {
    const html = renderToStaticMarkup(
      <CostByKind
        kinds={costByKind([
          { purpose: 'image_generate', origin: 'chat', calls: 2, failedCalls: 1, costUsd: 0.08 },
        ])}
      />,
    );
    expect(html).toContain('Posts &amp; pictures');
    expect(html).toContain('image generate');
    expect(html).toContain('1 failed');
    expect(answerTime(null)).toBe('—');
    expect(answerTime(850)).toBe('850 ms');
    expect(answerTime(2400)).toBe('2.4 s');
    const table = renderToStaticMarkup(
      <ProviderTable
        models={[
          { model: 'openrouter/gemma', calls: 40, failedCalls: 2, costUsd: 0.12, medianMs: 2400 },
        ]}
      />,
    );
    expect(table).toContain('openrouter/gemma');
    expect(table).toContain('2.4 s');
    expect(table).toContain('Usual answer');
  });
});

describe('the talk page: voice, undo and invitations', () => {
  it('checks an invitation and leaves a blank name out', () => {
    expect(inviteProblem('', '')).toBe('Enter their Discord id.');
    expect(inviteProblem('12345', '')).toContain('15 to 21 digits');
    expect(inviteProblem(' 1000000000000000777 ', '')).toBeNull();
    expect(talkInviteBody(' 1000000000000000777 ', '  ', true)).toEqual({
      discordId: '1000000000000000777',
      voice: true,
    });
    expect(talkInviteBody('1000000000000000777', ' Morgan ', false)).toEqual({
      discordId: '1000000000000000777',
      name: 'Morgan',
      voice: false,
    });
    expect(talkedLine(applicant())).toBeNull();
    expect(talkedLine(applicant({ messages: 3, lastMessageAt: iso(NOW) }))).toEqual({
      messages: 3,
      lastAt: iso(NOW),
    });
  });

  it('with an older core: no voice switch, no Undo, no invitations', () => {
    const html = renderToStaticMarkup(
      wrap(<TalkApplicants applicants={[applicant()]} freeMessagesPerDay={20} now={NOW} />),
    );
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain('>Undo</button>');
    expect(html).not.toContain('Invite someone');
    expect(html).toContain('her voice stays with the accounts on the list');
  });

  it('with 2.43.0: talked line, the voice switch, Undo, the invite form and Withdraw', () => {
    const html = renderToStaticMarkup(
      wrap(
        <TalkApplicants
          applicants={[
            applicant({
              voice: true,
              invited: true,
              invitedAt: iso(NOW - 2 * 86_400_000),
              messages: 12,
              lastMessageAt: iso(NOW - 3_600_000),
            }),
          ]}
          freeMessagesPerDay={20}
          now={NOW}
          invites={[
            {
              personId: 'discord:1000000000000000888',
              name: 'Taylor',
              voice: false,
              invitedAt: iso(NOW - 600_000),
            },
          ]}
        />,
      ),
    );
    expect(html).toContain('Talked to Yuki: 12 messages · last 1 h ago');
    expect(html).toMatch(/role="switch"[^>]*checked=""/);
    expect(html).toContain('Her voice on');
    expect(html).toContain('>Undo</button>');
    expect(html).toContain('>invited<');
    expect(html).toContain('Invite someone');
    expect(html).toContain('Taylor');
    expect(html).toContain('text only');
    expect(html).toContain('>Withdraw</button>');
  });
});

describe('the person actions', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    // The session behind the auth provider; nothing is filed in these tests.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'authenticated', csrfToken: 'x', sessionId: 's1' })),
    );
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

  it('knows which core takes them and checks a rename and the typed name', () => {
    expect(hasPersonActions('2.43.0')).toBe(true);
    expect(hasPersonActions('2.44.1')).toBe(true);
    expect(hasPersonActions('2.42.0')).toBe(false);
    expect(hasPersonActions(undefined)).toBe(false);
    expect(renameProblem(' ', 'Morgan')).toBe('Enter a name.');
    expect(renameProblem('Morgan', 'Morgan')).toBe('That is already their name.');
    expect(renameProblem('Mo', 'Morgan')).toBeNull();
    expect(forgetConfirmed(' Morgan ', 'Morgan')).toBe(true);
    expect(forgetConfirmed('morgan', 'Morgan')).toBe(false);
  });

  it('forgets a person only after their name is typed, and says what stays', () => {
    act(() => {
      root.render(wrap(<PersonActions personId="discord:1" name="Morgan" isOwner={false} />));
    });
    const button = (label: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === label);
    act(() => {
      button('Forget this person')?.click();
    });
    expect(container.textContent).toContain('anything shared with other people: those stay');
    expect(button('Forget for good')?.disabled).toBe(true);
    const input = container.querySelector<HTMLInputElement>('input');
    if (input === null) throw new Error('no input');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'Morgan',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button('Forget for good')?.disabled).toBe(false);
    act(() => {
      button('Keep')?.click();
    });
    expect(button('Forget for good')).toBeUndefined();
  });

  it('offers no Forget for the owner', () => {
    const html = renderToStaticMarkup(
      wrap(<PersonActions personId="discord:0" name="Owner" isOwner />),
    );
    expect(html).toContain('>Rename</button>');
    expect(html).not.toContain('Forget this person');
  });
});
