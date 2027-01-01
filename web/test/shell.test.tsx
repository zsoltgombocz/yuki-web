// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar, type PageMarks } from '../src/components/layout';
import { AuthProvider } from '../src/lib/auth';
import { herState, todaysCost } from '../src/lib/her-state';
import { PersonaNameContext, STATUS_KEY } from '../src/lib/persona-name';
import type { Status } from '../src/lib/schemas';

/*
 * The app shell: the four places in the sidebar, the Home counter, online at its foot; her state
 * and today's cost in words.
 */

const status = (over: Partial<Status> = {}): Status => ({
  contractVersion: '2.40.0',
  version: '0.34.0',
  startedAt: '2026-12-30T10:00:00.000Z',
  uptimeSeconds: 3600,
  mode: 'private',
  lanes: [],
  queued: 0,
  running: 0,
  pendingProactive: 0,
  outboxPending: 0,
  budget: { day: '2026-12-30', spentUsd: 0.84, dailyUsd: 2.5, level: 'ok' },
  logStore: true,
  traces: true,
  ...over,
});

function client(s: Status | null): QueryClient {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchInterval: false } },
  });
  if (s !== null) qc.setQueryData(STATUS_KEY, s);
  return qc;
}

function wrap(el: ReactElement, qc: QueryClient, at = '/content'): ReactElement {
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

const marks: PageMarks = { counts: { '/': 5 } };

describe('her state and the cost of the day', () => {
  it('names her state from the status', () => {
    expect(herState(status())).toEqual({ word: 'Resting', tone: 'ok' });
    expect(herState(status({ running: 1 }))).toEqual({ word: 'Thinking', tone: 'run' });
    expect(herState(status({ mode: 'quiet' }))).toEqual({ word: 'Quiet', tone: 'quiet' });
    expect(
      herState(status({ running: 1, initiative: { paused: true, until: null, quiet: false } })),
    ).toEqual({ word: 'Paused', tone: 'warn' });
  });

  it('puts today against the budget, and says how close it is', () => {
    expect(todaysCost(status())).toEqual({ text: '$0.84 of $2.50 today', tone: 'ok' });
    expect(
      todaysCost(status({ budget: { day: 'd', spentUsd: 2.1, dailyUsd: 2.5, level: 'ok' } })).tone,
    ).toBe('warn');
    expect(
      todaysCost(status({ budget: { day: 'd', spentUsd: 3, dailyUsd: 2.5, level: 'exceeded' } }))
        .tone,
    ).toBe('bad');
    expect(
      todaysCost(status({ budget: { day: 'd', spentUsd: 0.5, dailyUsd: 0, level: 'ok' } })).text,
    ).toBe('$0.50 today');
  });
});

describe('the sidebar', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    // The session behind the account menu's auth provider; nothing else is fetched.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'authenticated', csrfToken: 'x', sessionId: 's1' })),
    );
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows the four places, counts what waits on Home, and says online at the foot', () => {
    act(() => {
      root.render(wrap(<Sidebar marks={marks} />, client(status())));
    });
    const link = (name: string): Element | undefined =>
      [...container.querySelectorAll('a')].find((a) =>
        (a.getAttribute('aria-label') ?? '').startsWith(name),
      );
    expect(link('Home')?.getAttribute('aria-label')).toBe('Home (5 waiting for you)');
    expect(link('Home')?.textContent).toBe('Home5');
    expect(link('Mind')?.textContent).toBe('Mind');
    expect(link('Content')?.getAttribute('aria-current')).toBe('page');
    expect(link('System')).toBeDefined();
    // The old sections are gone.
    expect(link('Persona')).toBeUndefined();
    expect(link('Runs & traces')).toBeUndefined();
    expect(container.textContent).toContain('Online');
  });

  it('marks System as the place of a System page', () => {
    act(() => {
      root.render(wrap(<Sidebar marks={{ counts: {} }} />, client(status()), '/runs/01MA'));
    });
    const system = container.querySelector('a[aria-label="System"]');
    expect(system?.getAttribute('aria-current')).toBe('page');
    expect(container.querySelector('a[aria-label="Home"]')?.textContent).toBe('Home');
  });
});
