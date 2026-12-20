/*
 * The console's navigation: grouped as the owner thinks about it (what is happening now, her
 * memory and the people she knows, keeping the system running, her persona). People and Memory
 * are reserved for later and shown disabled.
 */

/** Icon names of the navigation (mapped to components by the sidebar). */
export type NavIcon =
  | 'overview'
  | 'activity'
  | 'runs'
  | 'heart'
  | 'mind'
  | 'promise'
  | 'people'
  | 'memory'
  | 'costs'
  | 'jobs'
  | 'logs'
  | 'backup'
  | 'update'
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

/** A labelled group of entries. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Live',
    items: [
      { to: '/', label: 'Overview', icon: 'overview' },
      { to: '/activity', label: 'Activity', icon: 'activity' },
      { to: '/runs', label: 'Runs', icon: 'runs' },
      { to: '/heartbeats', label: 'Heartbeats', icon: 'heart' },
      { to: '/mind', label: 'Mind', icon: 'mind' },
    ],
  },
  {
    label: 'Memory & people',
    items: [
      { to: '/promises', label: 'Promises', icon: 'promise' },
      { to: '/people', label: 'People', icon: 'people', later: true },
      { to: '/memory', label: 'Memory', icon: 'memory', later: true },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/costs', label: 'Costs', icon: 'costs' },
      { to: '/jobs', label: 'Jobs & reminders', icon: 'jobs' },
      { to: '/logs', label: 'Logs', icon: 'logs' },
      { to: '/backup', label: 'Backup', icon: 'backup' },
      { to: '/update', label: 'Update', icon: 'update' },
      { to: '/export', label: 'Export', icon: 'export' },
    ],
  },
  {
    label: 'Persona',
    items: [
      { to: '/persona', label: 'Persona', icon: 'persona' },
      { to: '/voicelab', label: 'Voicelab', icon: 'voicelab' },
    ],
  },
];

/** Every page the navigation links to (not the reserved ones). */
export function navPages(): NavItem[] {
  return NAV_GROUPS.flatMap((g) => g.items.filter((i) => i.later !== true));
}

/** The breadcrumb of a path: its page, then the item shown (`Runs / 01MA9QX4…`). */
export function breadcrumb(pathname: string): { label: string; to?: string }[] {
  if (pathname === '/') return [{ label: 'Overview' }];
  const parts = pathname.split('/').filter((p) => p !== '');
  const first = `/${parts[0] ?? ''}`;
  if (first === '/account') return [{ label: 'Account' }];
  if (first === '/messages') return [{ label: 'Runs', to: '/runs' }, { label: 'Message' }];
  const page = navPages().find((n) => n.to === first);
  if (page === undefined) return [{ label: 'Not found' }];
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

/** One command of the ⌘K palette. */
export interface PaletteAction {
  id: string;
  label: string;
  hint: string;
  to: string;
}

/**
 * The palette's commands for a query: "go to" every matching page, and with text, search the runs
 * or the activity log for it. (Searching people, memories and messages needs a search endpoint the
 * core does not have yet.)
 */
export function paletteActions(query: string): PaletteAction[] {
  const q = query.trim();
  const lower = q.toLowerCase();
  const pages = navPages()
    .filter((p) => lower === '' || p.label.toLowerCase().includes(lower))
    .map((p) => ({ id: `go:${p.to}`, label: `Go to ${p.label}`, hint: 'Page', to: p.to }));
  if (q === '') return pages;
  const enc = encodeURIComponent(q);
  return [
    { id: 'search:runs', label: `Search runs for “${q}”`, hint: 'Runs', to: `/runs?q=${enc}` },
    {
      id: 'search:activity',
      label: `Search activity for “${q}”`,
      hint: 'Activity',
      to: `/activity?q=${enc}`,
    },
    ...pages,
  ];
}

/** The tabs of the phone's bottom bar; "More" opens the full menu. */
export const PHONE_TABS: readonly NavItem[] = [
  { to: '/', label: 'Overview', icon: 'overview' },
  { to: '/activity', label: 'Activity', icon: 'activity' },
  { to: '/runs', label: 'Runs', icon: 'runs' },
  { to: '/mind', label: 'Mind', icon: 'mind' },
];

/**
 * Which bottom-bar tab a path belongs to: its own tab (a run's page counts as Runs), else "more"
 * for every page reached through the menu.
 */
export function phoneTab(pathname: string): string {
  if (pathname === '/') return '/';
  const first = `/${pathname.split('/').find((p) => p !== '') ?? ''}`;
  if (first === '/messages') return '/runs';
  return PHONE_TABS.some((t) => t.to === first) ? first : 'more';
}
