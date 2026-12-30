// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  NeedsYouPill,
  Sidebar,
  StatusPill,
  useCollapsed,
  type PageMarks,
} from '../src/components/layout';
import { herState, todaysCost } from '../src/lib/her-state';
import { PersonaNameContext, STATUS_KEY } from '../src/lib/persona-name';
import type { Status } from '../src/lib/schemas';

/*
 * The app shell: the sidebar's counters, its collapse button and the release at its foot; the
 * "Needs you" pill; her state and today's cost in the top bar.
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
      <PersonaNameContext.Provider value="Yuki">
        <MemoryRouter initialEntries={[at]}>{el}</MemoryRouter>
      </PersonaNameContext.Provider>
    </QueryClientProvider>
  );
}

const marks: PageMarks = {
  counts: { '/content': 8, '/mind': 5 },
  badges: { '/update': { tone: 'new', text: 'new', title: 'Update available' } },
};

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

  it('shows the state and the cost in the top bar, offline when the core does not answer', () => {
    const html = renderToStaticMarkup(wrap(<StatusPill />, client(status({ running: 2 }))));
    expect(html).toContain('Thinking');
    expect(html).toContain('$0.84 of $2.50 today');
    expect(html).toContain('href="/"');
    // Before the first answer there is nothing to show.
    expect(renderToStaticMarkup(wrap(<StatusPill />, client(null)))).toBe('');
  });
});

describe('the Needs you pill', () => {
  it('shows how many things wait, and no number when nothing does', () => {
    const some = renderToStaticMarkup(
      <NeedsYouPill badge={{ count: 18, tone: 'warn' }} onOpen={() => undefined} />,
    );
    expect(some).toContain('aria-label="Needs you: 18"');
    expect(some).toMatch(/class="y-num"[^>]*>18</);
    const none = renderToStaticMarkup(<NeedsYouPill badge={null} onOpen={() => undefined} />);
    expect(none).toContain('aria-label="Needs you: nothing"');
    expect(none).not.toContain('y-num');
  });
});

describe('the sidebar', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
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
  });

  function Harness() {
    const [collapsed, setCollapsed] = useCollapsed();
    return <Sidebar collapsed={collapsed} onCollapse={setCollapsed} marks={marks} />;
  }

  it('counts what waits on each page, hides a counter with nothing, and shows the release', () => {
    act(() => {
      root.render(wrap(<Harness />, client(status())));
    });
    const link = (name: string): Element | undefined =>
      [...container.querySelectorAll('a')].find((a) =>
        (a.getAttribute('aria-label') ?? '').startsWith(name),
      );
    expect(link('Content')?.getAttribute('aria-label')).toBe('Content (8 waiting for you)');
    expect(link('Content')?.textContent).toBe('Content8');
    expect(link('Mind')?.textContent).toBe('Mind5');
    expect(link('People')?.textContent).toBe('People');
    expect(link('Live')?.getAttribute('aria-label')).toBe('Live');
    // Settings is open; Advanced is folded.
    expect(link('Persona')).toBeDefined();
    expect(link('Runs & traces')).toBeUndefined();
    expect(container.textContent).toContain('yuki-core 0.34.0');
  });

  it('collapses to icons, remembers it, and expands again', () => {
    act(() => {
      root.render(wrap(<Harness />, client(status())));
    });
    const button = (label: string): HTMLButtonElement | null =>
      container.querySelector(`button[aria-label="${label}"]`);
    act(() => {
      button('Collapse the menu')?.click();
    });
    expect(localStorage.getItem('yuki-web-sidebar')).toBe('icons');
    expect(button('Collapse the menu')).toBeNull();
    // Labels and counters give way to icons; the counter becomes a dot, the name stays for readers.
    const content = container.querySelector('a[aria-label^="Content"]');
    expect(content?.textContent).toBe('');
    expect(content?.getAttribute('aria-label')).toBe('Content (8 waiting for you)');
    expect(container.textContent).not.toContain('yuki-core 0.34.0');
    act(() => {
      button('Expand the menu')?.click();
    });
    expect(localStorage.getItem('yuki-web-sidebar')).toBeNull();
    expect(button('Collapse the menu')).not.toBeNull();
  });
});
