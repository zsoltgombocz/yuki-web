import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { HealthPage } from '../src/pages/health';
import { LivePage } from '../src/pages/live';

const render = (el: ReactElement): string =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{el}</MemoryRouter>
    </QueryClientProvider>,
  );

describe('the monitor pages', () => {
  it('render their sections before any data arrived', () => {
    const live = render(<LivePage />);
    expect(live).toContain('Recent conversations');
    expect(live).toContain('What just happened');
    expect(live).toContain('Needs you');
    expect(live).toContain('Right now');
    const health = render(<HealthPage />);
    expect(health).toContain('Model errors');
    expect(health).toContain('href="/costs"');
    expect(health).toContain('Needs you');
    expect(health).toContain('href="/settings"');
    expect(health).toContain('Change the limits');
    expect(health).not.toMatch(/<button[^>]*>(Back up|Update|Run)/);
  });
});
