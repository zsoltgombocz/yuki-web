import { describe, expect, it } from 'vitest';
import {
  breadcrumb,
  groupItems,
  NAV_GROUPS,
  navPages,
  PHONE_TABS,
  navCounts,
  phoneTab,
  redirectOf,
  REDIRECTS,
  sectionOf,
} from '../src/lib/nav';

describe('the navigation tree', () => {
  it('puts five monitors on top, Settings open under them and Advanced folded below', () => {
    expect(NAV_GROUPS.map((g) => [g.label, g.quiet])).toEqual([
      ['Monitor', false],
      ['Settings', false],
      ['Advanced', true],
    ]);
    expect(NAV_GROUPS[0]?.items.map((i) => [i.label, i.to])).toEqual([
      ['Live', '/'],
      ['Mind', '/mind'],
      ['People', '/people'],
      ['Content', '/content'],
      ['Health', '/health'],
    ]);
  });

  it('keeps Settings to config, persona and access, and Advanced with a System group', () => {
    const settings = NAV_GROUPS.find((g) => g.label === 'Settings');
    expect(settings?.items.map((i) => i.label)).toEqual(['Config', 'Persona', 'Access']);
    const advanced = NAV_GROUPS.find((g) => g.label === 'Advanced');
    expect(advanced?.items.map((i) => i.label)).toEqual([
      'Runs & traces',
      'Activity',
      'Logs',
      'Memory & merges',
      'Jobs',
      'Analysis',
    ]);
    expect(advanced?.subgroups?.map((s) => [s.label, s.items.map((i) => i.to)])).toEqual([
      ['System', ['/backup', '/update', '/doctor', '/export']],
    ]);
    expect(advanced !== undefined && groupItems(advanced).length).toBe(10);
  });

  it('moves Promises and Heartbeats out of the navigation (routes kept) and names the Mind pages', () => {
    const tos = navPages().map((p) => p.to);
    expect(tos).not.toContain('/promises');
    expect(tos).not.toContain('/heartbeats');
    expect(breadcrumb('/heartbeats')).toEqual([
      { label: 'Decisions', to: '/mind/decisions' },
      { label: 'Heartbeats' },
    ]);
    expect(breadcrumb('/promises')).toEqual([
      { label: 'Commitments', to: '/mind/commitments' },
      { label: 'Promises' },
    ]);
    expect(breadcrumb('/mind')).toEqual([{ label: 'Mind' }, { label: 'Now' }]);
    expect(breadcrumb('/mind/capabilities')).toEqual([
      { label: 'Mind', to: '/mind' },
      { label: 'Capabilities' },
    ]);
    expect(breadcrumb('/mind/nope')).toEqual([{ label: 'Not found' }]);
    expect(sectionOf('/mind/decisions')).toBe('Monitor');
  });

  it('leaves Search, Account, Costs, Overview and Voicelab out of the navigation', () => {
    const tos = navPages().map((p) => p.to);
    for (const gone of ['/search', '/account', '/costs', '/overview', '/voicelab', '/productions'])
      expect(tos).not.toContain(gone);
    expect(new Set(tos).size).toBe(tos.length);
  });

  it('keeps every old page reachable with a breadcrumb (no page turns into Not found)', () => {
    const old = [
      '/activity',
      '/runs',
      '/heartbeats',
      '/mind',
      '/content',
      '/analysis',
      '/promises',
      '/people',
      '/talk-sessions',
      '/memory',
      '/costs',
      '/jobs',
      '/logs',
      '/backup',
      '/update',
      '/settings',
      '/doctor',
      '/export',
      '/persona',
      '/voicelab',
      '/productions',
      '/search',
      '/account',
      '/messages/12',
    ];
    for (const p of old) expect(breadcrumb(p)).not.toEqual([{ label: 'Not found' }]);
    expect(breadcrumb('/')).toEqual([{ label: 'Live' }]);
    expect(breadcrumb('/costs')).toEqual([{ label: 'Health', to: '/health' }, { label: 'Costs' }]);
    expect(breadcrumb('/runs/01MA9QX4ABCDEF')).toEqual([
      { label: 'Runs & traces', to: '/runs' },
      { label: '01MA9QX4…' },
    ]);
    expect(breadcrumb('/talk-sessions')).toEqual([{ label: 'Access' }]);
  });

  it('opens the section of the page shown', () => {
    expect(sectionOf('/')).toBe('Monitor');
    expect(sectionOf('/runs/01MA')).toBe('Advanced');
    expect(sectionOf('/doctor')).toBe('Advanced');
    expect(sectionOf('/persona')).toBe('Settings');
    expect(sectionOf('/account')).toBeNull();
  });
});

describe('redirects', () => {
  it('sends the old home name to Live and leaves every page that kept its URL alone', () => {
    expect(redirectOf('/overview')).toBe('/');
    expect(redirectOf('/overview/')).toBe('/');
    expect(redirectOf('/runs')).toBeNull();
    expect(redirectOf('/')).toBeNull();
    for (const to of Object.values(REDIRECTS))
      expect(to === '/' || navPages().some((p) => p.to === to)).toBe(true);
  });
});

describe('the phone bar', () => {
  it('has Live, Mind, People and Content as links (More is a button)', () => {
    expect(PHONE_TABS.map((t) => t.label)).toEqual(['Live', 'Mind', 'People', 'Content']);
    expect(phoneTab('/people/p1')).toBe('/people');
    expect(phoneTab('/')).toBe('/');
    expect(phoneTab('/mind')).toBe('/mind');
    expect(phoneTab('/productions/x')).toBe('/content');
    expect(phoneTab('/runs')).toBe('more');
    expect(phoneTab('/health')).toBe('more');
  });
});

describe('the sidebar counters', () => {
  it('counts what waits on the page where it is decided, and leaves a page with nothing out', () => {
    expect(
      navCounts([
        { to: '/content?content=c1' },
        { to: '/content' },
        { to: '/mind/curiosities?node=a1' },
        { to: '/promises' },
        { to: '/costs' },
        { to: '/backup' },
        { to: '/memory?tab=merges' },
        { to: '/persona' },
        { to: '/account' },
      ]),
    ).toEqual({ '/content': 2, '/mind': 2, '/health': 2, '/memory': 1, '/persona': 1 });
    expect(navCounts([])).toEqual({});
  });
});
