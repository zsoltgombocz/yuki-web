// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TalkApplicants } from '../src/components/talk-applicants';
import { AuthProvider } from '../src/lib/auth';
import { peopleKeys, type PersonSummary } from '../src/lib/people';
import { PersonaNameContext } from '../src/lib/persona-name';
import type { TalkApplicant } from '../src/lib/talk-sessions';
import { AccountSecurityCards } from '../src/pages/account';
import { PeoplePage } from '../src/pages/people';
import { SetupSteps } from '../src/pages/setup';

/*
 * The People cards, the requests to talk as rows, the ways to sign in and the setup's steps, after
 * the admin design.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-30T16:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

function wrap(el: ReactElement, qc = client(), at = '/'): ReactElement {
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter initialEntries={[at]}>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function person(over: Partial<PersonSummary> = {}): PersonSummary {
  return {
    id: 'discord:1',
    name: 'Morgan',
    isOwner: false,
    outreach: 'enabled',
    lastDmAt: iso(NOW - 3_600_000),
    lastHeardAt: iso(NOW - 3_600_000),
    counts: { openThreads: 2, openPromises: 1, curiosities: 0, facts: 4 },
    mindNodes: 3,
    liveNodes: { commitment: 1 },
    ...over,
  };
}

function applicant(over: Partial<TalkApplicant> = {}): TalkApplicant {
  return {
    personId: 'discord:7',
    discordName: 'robin_k',
    email: 'robin@example.com',
    accountCreatedAt: iso(NOW - 5 * 86_400_000),
    adultConfirmedAt: iso(NOW - 3_600_000),
    status: 'pending',
    appliedAt: iso(NOW - 3_600_000),
    decidedAt: null,
    logins: 1,
    ...over,
  };
}

describe('People as cards', () => {
  it('shows each person as a card that opens their drawer, grouped', () => {
    const qc = client();
    qc.setQueryData(peopleKeys.list, {
      items: [
        person(),
        person({ id: 'discord:0', name: 'Owner', isOwner: true }),
        person({ id: 'discord:2', name: 'Robin', lastDmAt: null, liveNodes: {} }),
      ],
    });
    const html = renderToStaticMarkup(wrap(<PeoplePage />, qc, '/people'));
    expect(html).toContain('3 people Yuki knows');
    expect(html).toContain('href="/people?person=discord%3A1"');
    expect(html).toContain('Live now: 1 commitment');
    expect(html).toContain('1 promise · 2 open threads · 4 facts');
    expect(html).toContain('Never in a private message');
    expect(html).toContain('aria-label="Owner, owner"');
    expect(html).toContain('Never in a DM');
  });

  it('says when nobody is known yet', () => {
    const qc = client();
    qc.setQueryData(peopleKeys.list, { items: [] });
    const html = renderToStaticMarkup(wrap(<PeoplePage />, qc, '/people'));
    expect(html).toContain('She has not met anyone yet');
  });
});

describe('requests to talk as rows', () => {
  it('offers Let in, Turn down and Block (the last red step) and flags a new account', () => {
    const html = renderToStaticMarkup(
      wrap(<TalkApplicants applicants={[applicant()]} freeMessagesPerDay={20} now={NOW} />),
    );
    expect(html).toContain('Needs you <span class="y-h2-n">1</span>');
    expect(html).toMatch(/data-variant="primary"[^>]*>Let in</);
    expect(html).toMatch(/data-variant="danger-fill"[^>]*>Block</);
    expect(html).toContain('new account');
    expect(html).toContain('at most 20 messages a day');
  });

  it('folds answered requests away, with the answer that changes them', () => {
    const html = renderToStaticMarkup(
      wrap(
        <TalkApplicants
          applicants={[applicant({ status: 'rejected', decidedAt: iso(NOW - 60_000) })]}
          freeMessagesPerDay={undefined}
          now={NOW}
        />,
      ),
    );
    expect(html).toContain('Nobody is waiting');
    expect(html).toContain('<details class="y-card y-fold">');
    expect(html).toContain('turned down');
    expect(html).toContain('>Let in</button>');
    expect(html).not.toContain('>Block</button>');
  });
});

describe('ways to sign in', () => {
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
  });

  it('opens the password form under the password with Change it, and closes it again', () => {
    act(() => {
      root.render(
        <AccountSecurityCards
          onChangeAuthenticator={() => undefined}
          passwordForm={<p data-testid="form">the form</p>}
        />,
      );
    });
    const toggle = (): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Change it'));
    expect(container.querySelector('[data-testid="form"]')).toBeNull();
    act(() => {
      toggle()?.click();
    });
    expect(container.querySelector('[data-testid="form"]')).not.toBeNull();
    const close = [...container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Close the form'),
    );
    expect(close?.getAttribute('aria-expanded')).toBe('true');
    act(() => {
      close?.click();
    });
    expect(container.querySelector('[data-testid="form"]')).toBeNull();
  });
});

describe('the setup steps', () => {
  it('marks the steps done, the current one and the ones to come', () => {
    const html = renderToStaticMarkup(<SetupSteps at={3} />);
    expect(html).toContain(
      '<li data-done="true">1. Authenticator<span class="sr-only"> (done)</span></li>',
    );
    expect(html).toContain('<li aria-current="step"><b>3. Confirm</b></li>');
    expect(html).toContain('<li>4. Recovery codes</li>');
  });
});
