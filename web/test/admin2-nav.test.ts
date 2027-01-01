import { describe, expect, it } from 'vitest';
import {
  breadcrumb,
  HISTORY_TABS,
  movedAddress,
  NAV_GROUPS,
  navCounts,
  navPages,
  PHONE_TABS,
  phoneTab,
  placeOf,
  redirectOf,
  REDIRECTS,
  sectionOf,
  SYSTEM_MENU,
  systemEntryOf,
} from '../src/lib/nav';

/*
 * The four places: Home, Mind, Content and System, with everything else in System's own menu or
 * redirected. Old addresses keep working.
 */

describe('the four places', () => {
  it('are Home, Mind, Content and System, in the sidebar and the phone bar alike', () => {
    const places = NAV_GROUPS.flatMap((g) => g.items);
    expect(places.map((i) => [i.to, i.label])).toEqual([
      ['/', 'Home'],
      ['/mind', 'Mind'],
      ['/content', 'Content'],
      ['/system', 'System'],
    ]);
    expect(PHONE_TABS.map((t) => t.label)).toEqual(['Home', 'Mind', 'Content', 'System']);
  });

  it('put every page in its place', () => {
    expect(placeOf('/')).toBe('/');
    for (const p of ['/mind', '/mind/curiosities', '/people/discord:1', '/promises', '/search'])
      expect(placeOf(p)).toBe('/mind');
    expect(placeOf('/productions')).toBe('/content');
    for (const p of ['/health', '/runs/01MA', '/logs', '/account', '/analysis', '/system'])
      expect(placeOf(p)).toBe('/system');
    expect(phoneTab('/runs/01MA')).toBe('/system');
    expect(sectionOf('/backup')).toBe('System');
  });
});

describe('the System menu', () => {
  it('has Running, Settings and Look back, each short', () => {
    expect(SYSTEM_MENU.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Running', ['Health', 'Backup', 'Update', 'Costs']],
      ['Settings', ['Persona', 'Config', 'Talk page', 'Account']],
      ['Look back', ['History', 'Memory', 'Voice lab']],
    ]);
  });

  it('keeps runs, changes and logs together as History', () => {
    expect(HISTORY_TABS.map((t) => t.label)).toEqual(['Runs', 'Changes', 'Logs']);
    for (const p of ['/runs', '/runs/01MA', '/activity', '/logs', '/messages/12'])
      expect(systemEntryOf(p)).toBe('/runs');
    expect(systemEntryOf('/talk-sessions')).toBe('/talk-sessions');
    expect(systemEntryOf('/mind')).toBeNull();
  });

  it('is what the palette can go to, with the places', () => {
    const pages = navPages().map((p) => p.label);
    expect(pages).toContain('Home');
    expect(pages).toContain('Health');
    expect(pages).toContain('Talk page');
  });
});

describe('old addresses', () => {
  it('lead to where their page went', () => {
    expect(redirectOf('/overview')).toBe('/');
    expect(redirectOf('/live')).toBe('/');
    expect(redirectOf('/jobs')).toBe('/health');
    expect(redirectOf('/doctor/')).toBe('/health');
    expect(redirectOf('/export')).toBe('/backup');
    expect(redirectOf('/mind/explore')).toBe('/mind');
    expect(redirectOf('/mind/now')).toBe('/mind');
    expect(redirectOf('/mind/commitments')).toBe('/mind?kinds=promises');
    expect(redirectOf('/mind/capabilities')).toBe('/health');
    expect(redirectOf('/mind/decisions')).toBe('/runs');
    expect(redirectOf('/search')).toBe('/mind');
    // The old query comes along, after the preset.
    expect(movedAddress('/mind?kinds=questions,findings', '?node=n1')).toBe(
      '/mind?kinds=questions%2Cfindings&node=n1',
    );
    expect(movedAddress('/mind', '?q=sleep', '#x')).toBe('/mind?q=sleep#x');
    for (const p of ['/runs', '/activity', '/logs', '/health', '/backup', '/people'])
      expect(redirectOf(p)).toBeNull();
    expect(Object.keys(REDIRECTS)).not.toContain('/costs');
  });

  it('keep every page reachable with a title (no page turns into Not found)', () => {
    const pages = [
      '/',
      '/mind',
      '/mind/now',
      '/mind/curiosities',
      '/content',
      '/productions',
      '/people',
      '/promises',
      '/heartbeats',
      '/search',
      '/system',
      '/health',
      '/backup',
      '/update',
      '/costs',
      '/persona',
      '/settings',
      '/talk-sessions',
      '/account',
      '/runs',
      '/activity',
      '/logs',
      '/memory',
      '/voicelab',
      '/analysis',
      '/messages/12',
    ];
    for (const p of pages) expect(breadcrumb(p), p).not.toEqual([{ label: 'Not found' }]);
    expect(breadcrumb('/')).toEqual([{ label: 'Home' }]);
    expect(breadcrumb('/mind')).toEqual([{ label: 'Mind' }]);
    expect(breadcrumb('/talk-sessions')).toEqual([{ label: 'Talk page' }]);
    expect(breadcrumb('/logs')).toEqual([{ label: 'History', to: '/runs' }, { label: 'Logs' }]);
    expect(breadcrumb('/runs/01MA9QX4ABCDEF')).toEqual([
      { label: 'History', to: '/runs' },
      { label: '01MA9QX4…' },
    ]);
  });
});

describe('the Home counter', () => {
  it('counts everything that waits on Home, and nothing when nothing does', () => {
    expect(navCounts([{}, {}, {}])).toEqual({ '/': 3 });
    expect(navCounts([])).toEqual({});
  });
});
