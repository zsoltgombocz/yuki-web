import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, PHONE_TABS, phoneTab, topBarTools } from '../src/lib/nav';

describe('phone navigation', () => {
  it('has four tabs that are all real pages, plus More', () => {
    const pages = NAV_GROUPS.flatMap((g) => g.items).filter((i) => i.later !== true);
    expect(PHONE_TABS.map((t) => t.label)).toEqual(['Overview', 'Activity', 'Runs', 'Mind']);
    for (const t of PHONE_TABS) expect(pages.some((p) => p.to === t.to)).toBe(true);
  });

  it('marks the tab a page belongs to, and More for the rest', () => {
    expect(phoneTab('/')).toBe('/');
    expect(phoneTab('/runs')).toBe('/runs');
    expect(phoneTab('/runs/01MA9QX')).toBe('/runs');
    expect(phoneTab('/messages/123')).toBe('/runs');
    expect(phoneTab('/mind')).toBe('/mind');
    expect(phoneTab('/costs')).toBe('more');
    expect(phoneTab('/persona')).toBe('more');
  });
});

describe('top bar tools', () => {
  it('shows the date range only where the page reads it', () => {
    expect(topBarTools('/runs').dates).toBe(true);
    expect(topBarTools('/costs').dates).toBe(false);
    expect(topBarTools('/heartbeats')).toEqual({ search: true, dates: true });
  });
});
