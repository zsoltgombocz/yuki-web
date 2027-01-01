/*
 * The console's navigation: four places. Home (is she OK, what waits for you), Mind (the graph),
 * Content (posts), and System (everything else, in one menu of its own: Running, Settings and
 * Look back). Old addresses keep working: each page lives under System or redirects.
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
    label: 'Main',
    quiet: false,
    items: [
      { to: '/', label: 'Home', icon: 'live' },
      { to: '/mind', label: 'Mind', icon: 'mind' },
      { to: '/content', label: 'Content', icon: 'content' },
      { to: '/system', label: 'System', icon: 'settings' },
    ],
  },
];

/** One group of the System menu: Running, Settings, Look back. */
export interface SystemGroup {
  label: string;
  items: readonly NavItem[];
}

/**
 * The System menu: everything that is not Home, Mind or Content. Each page keeps its own address;
 * History is the runs, activity and logs together (one page with a switch between them).
 */
export const SYSTEM_MENU: readonly SystemGroup[] = [
  {
    label: 'Running',
    items: [
      { to: '/health', label: 'Health', icon: 'health' },
      { to: '/backup', label: 'Backup', icon: 'backup' },
      { to: '/update', label: 'Update', icon: 'update' },
      { to: '/costs', label: 'Costs', icon: 'costs' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { to: '/persona', label: 'Persona', icon: 'persona' },
      { to: '/settings', label: 'Config', icon: 'settings' },
      { to: '/talk-sessions', label: 'Talk page', icon: 'access' },
      { to: '/account', label: 'Account', icon: 'access' },
    ],
  },
  {
    label: 'Look back',
    items: [
      { to: '/runs', label: 'History', icon: 'runs' },
      { to: '/memory', label: 'Memory', icon: 'memory' },
      { to: '/voicelab', label: 'Voice lab', icon: 'voicelab' },
    ],
  },
];

/** The pages of History: one switch between them. */
export const HISTORY_TABS: readonly { to: string; label: string }[] = [
  { to: '/runs', label: 'Runs' },
  { to: '/activity', label: 'Changes' },
  { to: '/logs', label: 'Logs' },
];

/** Every page of the System menu. */
export function systemPages(): NavItem[] {
  return SYSTEM_MENU.flatMap((g) => [...g.items]);
}

/** The System menu entry a path belongs to (`/runs/01MA` and `/logs` → History), or null. */
export function systemEntryOf(pathname: string): string | null {
  const first = firstSegment(pathname);
  if (first === '/activity' || first === '/logs' || first === '/messages') return '/runs';
  if (first === '/analysis') return '/health';
  return systemPages().some((p) => p.to === first) ? first : null;
}

/** The place (Home, Mind, Content, System) a path belongs to. */
export function placeOf(pathname: string): string {
  const first = firstSegment(pathname);
  if (first === '/') return '/';
  if (['/mind', '/people', '/promises', '/heartbeats', '/search'].includes(first)) return '/mind';
  if (first === '/content' || first === '/productions') return '/content';
  return '/system';
}

/** Every entry of a section, its sub-groups included. */
export function groupItems(g: NavGroup): NavItem[] {
  return [...g.items, ...(g.subgroups ?? []).flatMap((s) => s.items)];
}

/** Every page the navigation links to (not the reserved ones). */
export function navPages(): NavItem[] {
  return [
    ...NAV_GROUPS.flatMap((g) => groupItems(g).filter((i) => i.later !== true)),
    ...systemPages(),
  ];
}

/** The first path segment as a route (`/runs/01MA` → `/runs`, `/` → `/`). */
function firstSegment(pathname: string): string {
  return `/${pathname.split('/').find((p) => p !== '') ?? ''}`;
}

/**
 * Pages outside the menus, with the place they belong to (their title links back there). People,
 * promises and heartbeats belong to Mind; productions to Content.
 */
const OFF_NAV: Readonly<Record<string, { label: string; parent?: { label: string; to: string } }>> =
  {
    '/search': { label: 'Find', parent: { label: 'Mind', to: '/mind' } },
    '/people': { label: 'People', parent: { label: 'Mind', to: '/mind' } },
    '/productions': { label: 'Videos', parent: { label: 'Content', to: '/content' } },
    '/messages': { label: 'Message', parent: { label: 'History', to: '/runs' } },
    '/heartbeats': { label: 'Heartbeats', parent: { label: 'Mind', to: '/mind' } },
    '/promises': { label: 'Promises', parent: { label: 'Mind', to: '/mind' } },
    '/analysis': { label: 'Analysis', parent: { label: 'System', to: '/system' } },
  };

/** The Mind pages under `/mind/` with their labels. `/mind` itself is the graph. */
export const MIND_SUBPAGES: Readonly<Record<string, string>> = {
  now: 'Now',
  commitments: 'Commitments',
  curiosities: 'Questions',
  capabilities: 'Capabilities',
  decisions: 'Decisions',
};

/**
 * Addresses that moved. The old home (Overview, then Live) is Home; Jobs and Doctor are folds of
 * Health; Export is part of Backup; the graph (Explore) is Mind itself, and Find replaced Search
 * and the Mind lists.
 */
export const REDIRECTS: Readonly<Record<string, string>> = {
  '/overview': '/',
  '/live': '/',
  '/jobs': '/health',
  '/doctor': '/health',
  '/export': '/backup',
  '/mind/explore': '/mind',
  // The old Mind tabs fold into the map: a preset filter, or the page that took them over.
  '/mind/now': '/mind',
  '/mind/commitments': '/mind?kinds=promises',
  '/mind/curiosities': '/mind?kinds=questions,findings',
  '/mind/capabilities': '/health',
  '/mind/decisions': '/runs',
  '/search': '/mind',
};

/** Where an old address goes now, or null when the path is a page of its own. */
export function redirectOf(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return REDIRECTS[p] ?? null;
}

/**
 * The new address with the old one's query kept (`/search?q=x` → `/mind?q=x`,
 * `/mind/curiosities?node=n` → `/mind?kinds=questions,findings&node=n`).
 */
export function movedAddress(to: string, search: string, hash = ''): string {
  const [path = '', preset = ''] = to.split('?');
  const q = new URLSearchParams(preset);
  for (const [k, v] of new URLSearchParams(search)) q.set(k, v);
  const s = q.toString();
  return `${path}${s !== '' ? `?${s}` : ''}${hash}`;
}

/** The place a path belongs to, by its label (`/runs` → `System`). */
export function sectionOf(pathname: string): string | null {
  return pageLabel(placeOf(pathname));
}

/** The title line of a path: its place or System page, then the item shown. */
export function breadcrumb(pathname: string): { label: string; to?: string }[] {
  if (pathname === '/') return [{ label: 'Home' }];
  const parts = pathname.split('/').filter((p) => p !== '');
  const first = firstSegment(pathname);
  const off = OFF_NAV[first];
  if (off !== undefined)
    return off.parent !== undefined ? [off.parent, { label: off.label }] : [{ label: off.label }];
  if (first === '/mind') {
    if (parts.length === 1) return [{ label: 'Mind' }];
    const sub = parts.length === 2 ? MIND_SUBPAGES[parts[1] ?? ''] : undefined;
    return sub !== undefined
      ? [{ label: 'Mind', to: '/mind' }, { label: sub }]
      : [{ label: 'Not found' }];
  }
  if (first === '/system') return [{ label: 'System' }];
  const entry = systemEntryOf(pathname);
  const page =
    NAV_GROUPS.flatMap((g) => groupItems(g)).find((n) => n.to === first) ??
    systemPages().find((n) => n.to === entry);
  if (page === undefined) return [{ label: 'Not found' }];
  const history = HISTORY_TABS.find((t) => t.to === first);
  if (parts.length === 1)
    return history !== undefined && first !== '/runs'
      ? [{ label: 'History', to: '/runs' }, { label: history.label }]
      : [{ label: page.label }];
  const last = decodeURIComponent(parts[parts.length - 1] ?? '');
  const item = last.length > 9 ? `${last.slice(0, 8)}…` : last;
  return [{ label: page.label, to: page.to }, { label: item }];
}

/** Which page tools a page shows above its content: its own text search and the date range. */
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

/** The phone's bottom bar: the same four places as the sidebar. */
export const PHONE_TABS: readonly NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** Which bottom-bar tab a path belongs to: its place. */
export function phoneTab(pathname: string): string {
  return placeOf(pathname);
}

/**
 * The place an item is decided on, from its link (`/mind/curiosities?node=x` → `/mind`,
 * `/costs` → `/system`), or null for an empty link.
 */
export function pageOf(to: string): string | null {
  const path = to.split(/[?#]/)[0] ?? '';
  if (path === '') return null;
  return placeOf(path);
}

/** A place's label (`/mind` → `Mind`), or null for a path that is not a place. */
export function pageLabel(page: string): string | null {
  return NAV_GROUPS.flatMap((g) => groupItems(g)).find((p) => p.to === page)?.label ?? null;
}

/**
 * How many things wait: all of them count on Home, where they are decided. A place with nothing
 * waiting is left out, so its counter is hidden.
 */
export function navCounts(items: readonly unknown[]): Record<string, number> {
  return items.length > 0 ? { '/': items.length } : {};
}
