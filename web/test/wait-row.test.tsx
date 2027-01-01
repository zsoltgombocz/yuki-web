import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DoneRow, WaitRow } from '../src/components/wait-row';
import { AuthProvider } from '../src/lib/auth';
import { personWait, waitOfAttention } from '../src/lib/home-waits';

/* One line of Waits for you: one line with its action, opened with its details, and done. */

const NOW = Date.parse('2027-01-01T12:00:00.000Z');

const render = (el: ReactElement): string =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter>{el}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );

const robin = personWait(
  {
    personId: 'discord:1000000000000000999',
    discordName: 'Robin',
    email: 'robin@example.com',
    accountCreatedAt: '2023-01-01T00:00:00.000Z',
    adultConfirmedAt: '2027-01-01T00:00:00.000Z',
    status: 'pending',
    appliedAt: '2027-01-01T00:00:00.000Z',
    decidedAt: null,
    logins: 1,
  },
  NOW,
);

describe('a waiting line', () => {
  it('is one line with its action in place', () => {
    const html = render(<WaitRow item={robin} onDone={() => undefined} />);
    expect(html).toContain('<b>Let in Robin?</b>');
    expect(html).toMatch(/<button[^>]*>Let in</);
    expect(html).toMatch(/<button[^>]*>Turn down</);
    expect(html).not.toContain('Block');
  });

  it('opens with the details and every answer, the last one quiet', () => {
    const html = render(<WaitRow item={robin} initiallyOpen onDone={() => undefined} />);
    expect(html).toContain('Robin, 4 years old');
    expect(html).toContain('robin@example.com');
    expect(html).toContain('confirmed');
    expect(html).toMatch(/data-variant="ghost"[^>]*>Block</);
  });

  it('asks for the text of a post before it is approved', () => {
    const post = waitOfAttention({
      id: 'content_review:c1',
      kind: 'content_review',
      severity: 'info',
      title: 'first week on earth',
      detail: 'review',
      at: null,
      ref: { type: 'mind_node', id: 'c1' },
      visibility: { kind: 'public' },
    });
    if (post === null) throw new Error('no line');
    expect(render(<WaitRow item={post} onDone={() => undefined} />)).toMatch(/<button[^>]*>Read</);
  });

  it('shows its result when done', () => {
    const html = render(<DoneRow item={robin} word="Robin is in" />);
    expect(html).toContain('Robin is in');
    expect(html).not.toContain('<button');
  });
});
