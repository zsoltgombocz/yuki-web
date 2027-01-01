import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../src/lib/auth';
import { HealthPage } from '../src/pages/health';
import { HomePage } from '../src/pages/home';

const render = (el: ReactElement): string =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter>{el}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );

describe('the pages that open the places', () => {
  it('Home shows her state and what waits before any data arrived, and nothing else', () => {
    const home = render(<HomePage />);
    expect(home).toContain('aria-label="Her state"');
    expect(home).toContain('Waits for you');
    expect(home).toContain('Loading…');
    // The old Live sections are gone from the first screen.
    expect(home).not.toContain('Recent conversations');
    expect(home).not.toContain('Needs you');
  });

  it('Health opens with its answer, the doctor, and one fold per part', () => {
    const health = render(<HealthPage />);
    expect(health).toContain('Everything works');
    expect(health).toMatch(/<button[^>]*>Run the doctor</);
    for (const part of ['Models', 'Connections', 'Jobs', 'Doctor'])
      expect(health).toContain(`<span class="flex-1">${part}</span>`);
    // No helper paragraph under the title, no budget (it lives on Costs).
    expect(health).not.toContain('y-sub');
    expect(health).not.toContain('Change the limits');
  });
});
