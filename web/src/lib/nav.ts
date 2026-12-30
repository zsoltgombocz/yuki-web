/*
 * The console's navigation, as a tree: five monitors on top (what is happening, her mind, the
 * people she knows, her content, the health of the system), Settings under them, then a quiet
 * section the owner opens on purpose (Advanced, with the raw lists and the system pages). Account
 * and Log out live in the account menu; search is the ⌘K palette.
 */

/** Icon names of the navigation (mapped to components by the sidebar). */
export type NavIcon =
  | 'live'
  | 'health'
  | 'activity'
  | 'runs'
  | 'heart'
  | 'mind'
  | 'productions'
  | 'content'
  | 'analysis'
  | 'promise'
  | 'people'
  | 'access'
  | 'memory'
  | 'costs'
  | 'jobs'
  | 'logs'
  | 'backup'
  | 'update'
  | 'settings'
  | 'doctor'
  | 'export'
  | 'persona'
  | 'voicelab';

/** One navigation entry. */
export interface NavItem {
  to: string;
  label: string;
  icon: NavIcon;
  /** Not built yet: shown with "later", not a link. */
  later?: boolean;
}

/** A labelled sub-group inside a section (Advanced › System). */
export interface NavSubGroup {
  label: string;
  items: NavItem[];
}

/** A section of the navigation. */
export interface NavGroup {
  label: string;
  /**
   * A quiet section: folded in the sidebar until the owner opens it (or is on one of its pages),
   * set apart from the monitors.
   */
  quiet: boolean;
  items: NavItem[];
  /** Labelled groups under the section's own items. */
  subgroups?: NavSubGroup[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Monitor',
    quiet: false,
    items: [
      { to: '/', label: 'Live', icon: 'live' },
      { to: '/mind', label: 'Mind', icon: 'mind' },
      { to: '/people', label: 'People', icon: 'people' },
      { to: '/content', label: 'Content', icon: 'content' },
      { to: '/health', label: 'Health', icon: 'health' },
    ],
  },
  {
    label: 'Settings',
    quiet: false,
    items: [
      { to: '/settings', label: 'Config', icon: 'settings' },
      { to: '/persona', label: 'Persona', icon: 'persona' },
      { to: '/talk-sessions', label: 'Access', icon: 'access' },
    ],
  },
  {
    label: 'Advanced',
    quiet: true,
    items: [
      { to: '/runs', label: 'Runs & traces', icon: 'runs' },
      { to: '/activity', label: 'Activity', icon: 'activity' },
      { to: '/logs', label: 'Logs', icon: 'logs' },
      { to: '/memory', label: 'Memory & merges', icon: 'memory' },
      { to: '/jobs', label: 'Jobs', icon: 'jobs' },
      { to: '/analysis', label: 'Analysis', icon: 'analysis' },
    ],
    subgroups: [
      {
        label: 'System',
        items: [
          { to: '/backup', label: 'Backup', icon: 'backup' },
          { to: '/update', label: 'Update', icon: 'update' },
          { to: '/doctor', label: 'Doctor', icon: 'doctor' },
          { to: '/export', label: 'Export', icon: 'export' },
        ],
      },
    ],
  },
];

/** Every entry of a section, its sub-groups included. */
export function groupItems(g: NavGroup): NavItem[] {
  return [...g.items, ...(g.subgroups ?? []).flatMap((s) => s.items)];
}

/** Every page the navigation links to (not the reserved ones). */
export function navPages(): NavItem[] {
  return NAV_GROUPS.flatMap((g) => groupItems(g).filter((i) => i.later !== true));
}

/** The first path segment as a route (`/runs/01MA` → `/runs`, `/` → `/`). */
function firstSegment(pathname: string): string {
  return `/${pathname.split('/').find((p) => p !== '') ?? ''}`;
}

/**
 * Pages reached from a monitor rather than the navigation, with the page they belong to (the
 * breadcrumb links back there).
 */
const OFF_NAV: Readonly<Record<string, { label: string; parent?: { label: string; to: string } }>> =
  {
    '/account': { label: 'Account' },
    // Voicelab left the navigation; its pages still work for anyone who has the link.
    '/voicelab': { label: 'Voicelab' },
    '/search': { label: 'Search' },
    '/costs': { label: 'Costs', parent: { label: 'Health', to: '/health' } },
    // Productions left the navigation (video items on the Content page link to it).
    '/productions': { label: 'Productions', parent: { label: 'Content', to: '/content' } },
    '/messages': { label: 'Message', parent: { label: 'Runs & traces', to: '/runs' } },
    // Heartbeats left the navigation: the mind's steps are on Mind › Decisions.
    '/heartbeats': { label: 'Heartbeats', parent: { label: 'Decisions', to: '/mind/decisions' } },
    // Promises left the navigation: commitments are on Mind › Commitments and each person's page.
    '/promises': { label: 'Promises', parent: { label: 'Commitments', to: '/mind/commitments' } },
  };

/** The Mind pages under `/mind/` with their labels (the breadcrumb names them). */
export const MIND_SUBPAGES: Readonly<Record<string, string>> = {
  commitments: 'Commitments',
  curiosities: 'Curiosities & results',
  capabilities: 'Capabilities',
  decisions: 'Decisions',
  explore: 'Explore',
};

/**
 * Addresses that moved. Every page kept its URL in the new navigation (only the labels changed);
 * the old home, the Overview, became Live at `/`, so its name still leads there.
 */
export const REDIRECTS: Readonly<Record<string, string>> = {
  '/overview': '/',
};

/** Where an old address goes now, or null when the path is a page of its own. */
export function redirectOf(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return REDIRECTS[p] ?? null;
}

/** The section a path belongs to (for folding the quiet sections open), or null. */
export function sectionOf(pathname: string): string | null {
  const first = firstSegment(pathname);
  if (first === '/messages') return 'Advanced';
  if (first === '/voicelab') return 'Settings';
  for (const g of NAV_GROUPS) if (groupItems(g).some((i) => i.to === first)) return g.label;
  return null;
}

/** The breadcrumb of a path: its page, then the item shown (`Runs & traces / 01MA9QX4…`). */
export function breadcrumb(pathname: string): { label: string; to?: string }[] {
  if (pathname === '/') return [{ label: 'Live' }];
  const parts = pathname.split('/').filter((p) => p !== '');
  const first = firstSegment(pathname);
  const off = OFF_NAV[first];
  if (off !== undefined)
    return off.parent !== undefined ? [off.parent, { label: off.label }] : [{ label: off.label }];
  const page = navPages().find((n) => n.to === first);
  if (page === undefined) return [{ label: 'Not found' }];
  if (first === '/mind') {
    const sub = parts.length === 2 ? MIND_SUBPAGES[parts[1] ?? ''] : undefined;
    if (parts.length === 1) return [{ label: 'Mind' }, { label: 'Now' }];
    return sub !== undefined
      ? [{ label: 'Mind', to: '/mind' }, { label: sub }]
      : [{ label: 'Not found' }];
  }
  if (parts.length === 1) return [{ label: page.label }];
  const last = decodeURIComponent(parts[parts.length - 1] ?? '');
  const item = last.length > 9 ? `${last.slice(0, 8)}…` : last;
  return [{ label: page.label, to: page.to }, { label: item }];
}

/** Which top-bar tools a page uses: its own text search and the date range. */
export function topBarTools(pathname: string): { search: boolean; dates: boolean } {
  switch (pathname) {
    case '/heartbeats':
    case '/logs':
      return { search: true, dates: true };
    case '/activity':
    case '/runs':
      return { search: false, dates: true };
    default:
      return { search: false, dates: false };
  }
}

/**
 * The link tabs of the phone's bottom bar. After them comes "More" (opens the full menu); "Needs
 * you" is in the top bar on every width.
 */
export const PHONE_TABS: readonly NavItem[] = [
  { to: '/', label: 'Live', icon: 'live' },
  { to: '/mind', label: 'Mind', icon: 'mind' },
  { to: '/content', label: 'Content', icon: 'content' },
];

/**
 * Which bottom-bar tab a path belongs to: its own tab (a Productions page counts as Content),
 * else "more" for every page reached through the menu.
 */
export function phoneTab(pathname: string): string {
  if (pathname === '/') return '/';
  const first = firstSegment(pathname);
  if (first === '/productions') return '/content';
  return PHONE_TABS.some((t) => t.to === first) ? first : 'more';
}

/**
 * Pages outside the navigation whose waiting items count on a page that is in it: costs and the
 * system pages on Health, promises and heartbeats on Mind, productions on Content.
 */
const COUNTED_ON: Readonly<Record<string, string>> = {
  '/costs': '/health',
  '/backup': '/health',
  '/update': '/health',
  '/doctor': '/health',
  '/promises': '/mind',
  '/heartbeats': '/mind',
  '/productions': '/content',
};

/**
 * The navigation page an item is decided on, from its link (`/mind/curiosities?node=x` → `/mind`,
 * `/costs` → `/health`), or null when it is decided outside the navigation.
 */
export function pageOf(to: string): string | null {
  const path = to.split(/[?#]/)[0] ?? '';
  const first = firstSegment(path);
  const page = COUNTED_ON[first] ?? first;
  return navPages().some((p) => p.to === page) ? page : null;
}

/** A navigation page's label (`/mind` → `Mind`), or null for a path outside the navigation. */
export function pageLabel(page: string): string | null {
  return navPages().find((p) => p.to === page)?.label ?? null;
}

/**
 * How many waiting items each navigation page has, from where each item is decided (its link).
 * A page with nothing waiting is left out, so its counter is hidden.
 */
export function navCounts(items: readonly { to: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) {
    const page = pageOf(i.to);
    if (page === null) continue;
    out[page] = (out[page] ?? 0) + 1;
  }
  return out;
}
