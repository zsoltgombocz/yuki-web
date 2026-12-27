import { describe, expect, it } from 'vitest';
import { topBarTools } from '../src/lib/nav';

describe('top bar tools', () => {
  it('shows the date range only where the page reads it', () => {
    expect(topBarTools('/runs').dates).toBe(true);
    expect(topBarTools('/costs').dates).toBe(false);
    expect(topBarTools('/heartbeats')).toEqual({ search: true, dates: true });
  });
});
