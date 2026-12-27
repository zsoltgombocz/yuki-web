import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { alertStripItems, attentionItems, navBadges, type NavBadge } from '../lib/attention';
import { useAuth } from '../lib/auth';
import { RANGE_OPTIONS, presetRange, rangePreset, type RangePreset } from '../lib/date-range';
import { formatUptime } from '../lib/format';
import { needsYouBadge } from '../lib/needs-you';
import {
  breadcrumb,
  groupItems,
  NAV_GROUPS,
  PHONE_TABS,
  phoneTab,
  sectionOf,
  topBarTools,
  type NavGroup,
  type NavIcon,
  type NavItem,
} from '../lib/nav';
import { usePersonaDirty } from '../lib/persona-draft';
import { PersonaNameProvider, usePersonaName, useStatus } from '../lib/persona-name';
import {
  useBackupStatus,
  useNow,
  useOpenMerges,
  usePromiseList,
  useReleaseList,
} from '../lib/shell-data';
import { useTheme } from '../lib/theme';
import { AlertStrip } from './alert-strip';
import { CommandPalette } from './command-palette';
import { NeedsYouDrawer, useNeedsYou } from './needs-you';
import {
  IconAccount,
  IconAlert,
  IconChevron,
  IconKey,
  IconLock,
  IconShield,
  IconActivity,
  IconBackup,
  IconCosts,
  IconDatabase,
  IconExport,
  IconHeart,
  IconJobs,
  IconLogs,
  IconMenu,
  IconMind,
  IconMoon,
  IconMore,
  IconOverview,
  IconAnalysis,
  IconPersona,
  IconProductions,
  IconContent,
  IconPromise,
  IconRuns,
  IconSearch,
  IconSettings,
  IconWrench,
  IconSidebar,
  IconSun,
  IconUpdate,
  IconUsers,
  IconVoicelab,
  type IconProps,
} from './icons';
import { isTyping, SearchBox, Select } from './kit/controls';

const ICONS: Record<NavIcon, (p: IconProps) => ReactNode> = {
  live: IconOverview,
  health: IconShield,
  access: IconKey,
  activity: IconActivity,
  runs: IconRuns,
  heart: IconHeart,
  mind: IconMind,
  productions: IconProductions,
  content: IconContent,
  analysis: IconAnalysis,
  promise: IconPromise,
  people: IconUsers,
  memory: IconDatabase,
  costs: IconCosts,
  jobs: IconJobs,
  logs: IconLogs,
  backup: IconBackup,
  update: IconUpdate,
  settings: IconSettings,
  doctor: IconWrench,
  export: IconExport,
  persona: IconPersona,
  voicelab: IconVoicelab,
};

const COLLAPSE_KEY = 'yuki-web-sidebar';

/** Whether the sidebar is collapsed to icons (a display preference kept in local storage). */
function useCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === 'icons';
    } catch {
      return false;
    }
  });
  const set = (v: boolean): void => {
    try {
      if (v) localStorage.setItem(COLLAPSE_KEY, 'icons');
      else localStorage.removeItem(COLLAPSE_KEY);
    } catch {
      // storage unavailable: keep it for this page only
    }
    setCollapsed(v);
  };
  return [collapsed, set];
}

function Badge({ badge, collapsed }: { badge: NavBadge; collapsed: boolean }) {
  if (collapsed)
    return (
      <span
        className={`y-nav-dot ${badge.tone === 'bad' ? 'bg-bad' : badge.tone === 'warn' ? 'bg-warn' : 'bg-brand'}`}
        aria-hidden="true"
      />
    );
  return (
    <span className="y-pill ml-auto" data-tone={badge.tone} aria-hidden="true">
      {badge.text}
    </span>
  );
}

function NavEntry({
  item: n,
  collapsed,
  badge,
  personaDirty,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  badge: NavBadge | undefined;
  personaDirty: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const Icon = ICONS[n.icon];
  const label = `${n.label}${badge !== undefined ? ` (${badge.title})` : ''}`;
  if (n.later === true)
    return (
      <li>
        <span
          className={`y-nav-link ${collapsed ? 'justify-center px-0' : ''}`}
          aria-disabled="true"
          title={`${n.label}: coming later`}
        >
          <Icon className="size-4 shrink-0" />
          {!collapsed && (
            <>
              {n.label}
              <span className="y-pill ml-auto" data-tone="later">
                later
              </span>
            </>
          )}
          <span className="sr-only">(coming later)</span>
        </span>
      </li>
    );
  return (
    <li>
      <NavLink
        to={n.to}
        end={n.to === '/'}
        className={`y-nav-link relative ${collapsed ? 'justify-center px-0' : ''}`}
        title={collapsed ? label : badge?.title}
        aria-label={label}
        onClick={onNavigate}
      >
        <Icon className="size-4 shrink-0" />
        {!collapsed && n.label}
        {badge !== undefined && <Badge badge={badge} collapsed={collapsed} />}
        {n.to === '/persona' && personaDirty && (
          <span
            className={collapsed ? 'y-nav-dot bg-warn' : 'ml-auto size-2 rounded-full bg-warn'}
            title="Unsaved persona changes"
          >
            <span className="sr-only">(unsaved changes)</span>
          </span>
        )}
      </NavLink>
    </li>
  );
}

/**
 * One section of the sidebar. The monitors are always open; a quiet section (Settings, Advanced)
 * is folded until the owner opens it, and opens by itself on one of its pages. A folded section
 * still shows a dot when one of its pages has a badge.
 */
function NavSection({
  group: g,
  first,
  collapsed,
  badges,
  personaDirty,
  onNavigate,
}: {
  group: NavGroup;
  first: boolean;
  collapsed: boolean;
  badges: Record<string, NavBadge>;
  personaDirty: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const location = useLocation();
  const here = sectionOf(location.pathname) === g.label;
  // The owner's own choice wins; until they make one, the section is open on its own pages.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = !g.quiet || (chosen ?? here);
  const shown = !g.quiet || open || collapsed;
  const hidden = groupItems(g).some((i) => badges[i.to] !== undefined);
  const entry = (n: NavItem) => (
    <NavEntry
      key={n.to}
      item={n}
      collapsed={collapsed}
      badge={badges[n.to]}
      personaDirty={personaDirty}
      onNavigate={onNavigate}
    />
  );
  const id = `nav-section-${g.label.toLowerCase()}`;
  return (
    <div className={g.quiet && !collapsed ? 'mt-3 border-t border-line pt-1' : ''}>
      {collapsed ? (
        !first && <div className="mx-2 my-2 h-px bg-line" aria-hidden="true" />
      ) : g.quiet ? (
        <button
          type="button"
          className="y-nav-group y-nav-section"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setChosen(!open);
          }}
        >
          <span>{g.label}</span>
          <span className="flex items-center gap-1.5">
            {!open && hidden && (
              <span className="size-1.5 rounded-full bg-warn" aria-hidden="true" />
            )}
            <IconChevron className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
          </span>
        </button>
      ) : (
        <div className="y-nav-group">{g.label}</div>
      )}
      {shown && (
        <div id={id}>
          <ul className="flex flex-col gap-0.5">{g.items.map(entry)}</ul>
          {(g.subgroups ?? []).map((sg) => (
            <div key={sg.label}>
              {collapsed ? (
                <div className="mx-3 my-1.5 h-px bg-line" aria-hidden="true" />
              ) : (
                <div className="y-nav-sub">{sg.label}</div>
              )}
              <ul className="flex flex-col gap-0.5">{sg.items.map(entry)}</ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The user menu at the foot of the sidebar: Account, the theme and Log out. Esc or a click
 * outside closes it.
 */
function UserMenu({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const auth = useAuth();
  const { pref, setPref } = useTheme();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dark =
    pref === 'dark' ||
    (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent): void => {
      if (box.current !== null && e.target instanceof Node && !box.current.contains(e.target))
        setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  const close = (): void => {
    setOpen(false);
    onNavigate?.();
  };
  return (
    <div ref={box} className={`relative border-t border-line py-3 ${collapsed ? 'px-2' : 'px-3'}`}>
      {open && (
        <div
          role="menu"
          aria-label="User menu"
          className={`absolute bottom-full z-50 mb-1 flex w-52 flex-col rounded-xl border border-line bg-surface p-1 shadow-xl ${collapsed ? 'left-2' : 'left-3'}`}
        >
          <Link role="menuitem" to="/account" className="y-nav-link" onClick={close}>
            <IconAccount className="size-4 shrink-0" />
            Account
          </Link>
          <button
            type="button"
            role="menuitem"
            className="y-nav-link w-full"
            onClick={() => {
              setPref(dark ? 'light' : 'dark');
            }}
          >
            {dark ? (
              <IconSun className="size-4 shrink-0" />
            ) : (
              <IconMoon className="size-4 shrink-0" />
            )}
            {dark ? 'Light theme' : 'Dark theme'}
          </button>
          <div className="my-1 h-px bg-line" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            className="y-nav-link w-full"
            onClick={() => {
              setError(null);
              auth.logout().catch((e: unknown) => {
                setError(e instanceof Error ? e.message : 'Logging out failed.');
              });
            }}
          >
            <IconLock className="size-4 shrink-0" />
            Log out
          </button>
          {error !== null && (
            <p className="px-2.5 pb-1 text-[12px] text-bad-fg" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="User menu"
        title="Account and log out"
        className={`flex w-full min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-control-hover ${collapsed ? 'justify-center' : ''}`}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-[12px] font-bold text-white">
          O
        </span>
        {!collapsed && (
          <span className="min-w-0 text-left leading-tight">
            <span className="block text-[13px] font-medium">Owner</span>
            <span className="block text-[11px] text-muted">Account · log out</span>
          </span>
        )}
      </button>
    </div>
  );
}

function Sidebar({
  collapsed,
  onCollapse,
  onNavigate,
  badges,
}: {
  collapsed: boolean;
  onCollapse?: (v: boolean) => void;
  onNavigate?: () => void;
  badges: Record<string, NavBadge>;
}) {
  const personaDirty = usePersonaDirty();
  const name = usePersonaName();
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div
        className={`flex h-14 items-center gap-2.5 ${collapsed ? 'justify-center px-2' : 'px-4'}`}
      >
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand text-[13px] font-bold text-white">
          {name.charAt(0).toUpperCase()}
        </span>
        {!collapsed && (
          <span className="min-w-0 flex-1 truncate">
            <span className="text-[14px] font-semibold">{name}</span>
            <span className="ml-1.5 text-[11px] text-subtle">admin</span>
          </span>
        )}
        {onCollapse !== undefined && !collapsed && (
          <button
            type="button"
            className="y-icon-btn border-transparent bg-transparent"
            data-size="sm"
            aria-label="Collapse the sidebar"
            title="Collapse the sidebar"
            onClick={() => {
              onCollapse(true);
            }}
          >
            <IconSidebar className="size-4" />
          </button>
        )}
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto pb-3 ${collapsed ? 'px-2' : 'px-3'}`}>
        {onCollapse !== undefined && collapsed && (
          <button
            type="button"
            className="y-nav-link mb-1 w-full justify-center px-0"
            aria-label="Expand the sidebar"
            title="Expand the sidebar"
            onClick={() => {
              onCollapse(false);
            }}
          >
            <IconSidebar className="size-4" />
          </button>
        )}
        {NAV_GROUPS.map((g, gi) => (
          <NavSection
            key={g.label}
            group={g}
            first={gi === 0}
            collapsed={collapsed}
            badges={badges}
            personaDirty={personaDirty}
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <UserMenu collapsed={collapsed} onNavigate={onNavigate} />
    </nav>
  );
}

function StatusPill() {
  const q = useStatus();
  if (q.isError)
    return (
      <span className="inline-flex h-8 items-center gap-2 rounded-full border border-line px-3 text-[12px] text-bad-fg">
        <span className="size-2 rounded-full bg-bad" aria-hidden="true" />
        yuki-core offline
      </span>
    );
  const s = q.data;
  if (s === undefined) return null;
  return (
    <Link
      to="/"
      className="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-control px-3 text-[12px] whitespace-nowrap text-muted hover:border-line-strong"
      title={`Contract ${s.contractVersion} · up ${formatUptime(s.uptimeSeconds)}`}
    >
      <span className="size-2 rounded-full bg-ok" aria-hidden="true" />
      <span className="font-medium text-fg">
        yuki-core{s.version !== undefined ? ` ${s.version}` : ''}
      </span>
      <span className="hidden sm:inline">· online ·</span>
      <span>{s.mode}</span>
    </Link>
  );
}

function DateRange() {
  const [params, setParams] = useSearchParams();
  const now = useNow(60_000);
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const preset = rangePreset(from, to, now);
  const [custom, setCustom] = useState(false);
  const set = (patch: Record<string, string>): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };
  const showCustom = custom || preset === 'custom';
  return (
    <div className="hidden items-center gap-1.5 md:flex">
      <Select<RangePreset>
        label="Date range"
        value={showCustom ? 'custom' : preset}
        options={RANGE_OPTIONS}
        onChange={(v) => {
          if (v === 'custom') {
            setCustom(true);
            return;
          }
          setCustom(false);
          set(presetRange(v, now));
        }}
      />
      {showCustom && (
        <>
          <input
            type="date"
            aria-label="From day"
            className="y-control px-2"
            value={from}
            onChange={(e) => {
              set({ from: e.target.value });
            }}
          />
          <span className="text-subtle">–</span>
          <input
            type="date"
            aria-label="To day"
            className="y-control px-2"
            value={to}
            onChange={(e) => {
              set({ to: e.target.value });
            }}
          />
        </>
      )}
    </div>
  );
}

function PageSearch() {
  const [params, setParams] = useSearchParams();
  return (
    <SearchBox
      label="Search this page"
      placeholder="Search this page…"
      value={params.get('q') ?? ''}
      className="w-64"
      onChange={(v) => {
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (v === '') next.delete('q');
            else next.set('q', v);
            return next;
          },
          { replace: true },
        );
      }}
    />
  );
}

/** The "Needs you" count as a small pill, in the worst tone of what waits. */
function NeedsYouCount({ badge }: { badge: { count: number; tone: 'bad' | 'warn' | 'info' } }) {
  return (
    <span
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold text-white ${badge.tone === 'bad' ? 'bg-bad' : badge.tone === 'warn' ? 'bg-warn' : 'bg-brand'}`}
      aria-hidden="true"
    >
      {badge.count}
    </span>
  );
}

/**
 * The phone's bottom bar: Live, Mind and Content one tap away, "Needs you" for the drawer and
 * More for the full menu. Shown below the large breakpoint, where the sidebar is hidden.
 */
function PhoneTabBar({
  onMore,
  onNeedsYou,
  needsYou,
}: {
  onMore: () => void;
  onNeedsYou: () => void;
  needsYou: { count: number; tone: 'bad' | 'warn' | 'info' } | null;
}) {
  const location = useLocation();
  const active = phoneTab(location.pathname);
  const tab = 'flex h-14 flex-col items-center justify-center gap-1 text-[10.5px] font-medium';
  return (
    <nav
      aria-label="Quick"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {PHONE_TABS.map((t) => {
          const Icon = ICONS[t.icon];
          const on = active === t.to;
          return (
            <li key={t.to}>
              <Link
                to={t.to}
                aria-current={on ? 'page' : undefined}
                className={`${tab} ${on ? 'text-brand-fg' : 'text-muted'}`}
              >
                <Icon className="size-5" />
                {t.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onNeedsYou}
            className={`relative w-full ${tab} text-muted`}
            aria-label={
              needsYou === null ? 'Needs you: nothing' : `Needs you: ${String(needsYou.count)}`
            }
          >
            <IconAlert className="size-5" />
            Needs you
            {needsYou !== null && (
              <span className="absolute top-1.5 right-[calc(50%-20px)]">
                <NeedsYouCount badge={needsYou} />
              </span>
            )}
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={onMore}
            aria-current={active === 'more' ? 'page' : undefined}
            className={`w-full ${tab} ${active === 'more' ? 'text-brand-fg' : 'text-muted'}`}
          >
            <IconMore className="size-5" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

function TopBar({
  onMenu,
  onPalette,
  onNeedsYou,
  needsYou,
}: {
  onMenu: () => void;
  onPalette: () => void;
  onNeedsYou: () => void;
  needsYou: { count: number; tone: 'bad' | 'warn' | 'info' } | null;
}) {
  const location = useLocation();
  const crumbs = breadcrumb(location.pathname);
  const tools = topBarTools(location.pathname);
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-canvas/85 px-4 backdrop-blur-md sm:px-6">
      <button
        type="button"
        className="y-icon-btn lg:hidden"
        data-size="sm"
        aria-label="Open menu"
        onClick={onMenu}
      >
        <IconMenu className="size-4" />
      </button>
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex items-center gap-1.5 text-[13px]">
          {crumbs.map((c, i) => (
            <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <span className="text-subtle">/</span>}
              {c.to !== undefined ? (
                <Link to={c.to} className="text-muted hover:text-fg">
                  {c.label}
                </Link>
              ) : (
                <span
                  className={`truncate font-semibold ${i > 0 ? 'font-mono text-[12.5px]' : ''}`}
                  aria-current="page"
                >
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        {tools.search && (
          <div className="hidden md:block">
            <PageSearch />
          </div>
        )}
        <button
          type="button"
          onClick={onPalette}
          className="y-icon-btn lg:hidden"
          data-size="sm"
          aria-label="Go to or search"
        >
          <IconSearch className="size-4" />
        </button>
        <button
          type="button"
          onClick={onPalette}
          className="y-control hidden w-60 items-center gap-2 px-2.5 text-left text-subtle lg:flex"
          aria-label="Open the command palette"
        >
          <IconSearch className="size-4 text-muted" />
          <span className="flex-1 truncate">Go to or search…</span>
          <kbd className="y-kbd">⌘K</kbd>
        </button>
        {tools.dates && <DateRange />}
        <button
          type="button"
          onClick={onNeedsYou}
          className="y-control hidden items-center gap-2 px-2.5 lg:flex"
          aria-label={
            needsYou === null ? 'Needs you: nothing' : `Needs you: ${String(needsYou.count)}`
          }
          title="What waits for you"
        >
          <IconAlert className="size-4 text-muted" />
          <span className="text-[12.5px]">Needs you</span>
          {needsYou !== null && <NeedsYouCount badge={needsYou} />}
        </button>
        <StatusPill />
      </div>
    </header>
  );
}

/** The attention items behind the alert strip and the sidebar badges. */
function useAttention() {
  const status = useStatus();
  const backup = useBackupStatus();
  const promises = usePromiseList();
  const releases = useReleaseList();
  const merges = useOpenMerges();
  const now = useNow(60_000);
  const input = {
    status: status.data,
    statusError: status.error,
    backup: backup.data,
    promises: promises.data?.items,
    releases: releases.data,
    merges: merges.data?.items,
    now,
  };
  return { strip: alertStripItems(attentionItems(input)), badges: navBadges(input) };
}

function Shell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [needsYouOpen, setNeedsYouOpen] = useState(false);
  const needsYou = useNeedsYou();
  const needsYouCount = needsYouBadge(needsYou);
  const closeNeedsYou = useCallback(() => {
    setNeedsYouOpen(false);
  }, []);
  const [collapsed, setCollapsed] = useCollapsed();
  const { state } = useAuth();
  const { strip, badges } = useAttention();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === 'Escape' && menuOpen && !isTyping(e.target)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  return (
    <div className="min-h-screen lg:flex">
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-line bg-surface transition-[width] duration-200 motion-reduce:transition-none lg:block ${collapsed ? 'w-16' : 'w-60'}`}
      >
        <Sidebar collapsed={collapsed} onCollapse={setCollapsed} badges={badges} />
      </aside>
      {menuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/50"
            onClick={() => {
              setMenuOpen(false);
            }}
          />
          <div className="absolute inset-y-0 left-0 w-64 border-r border-line bg-surface shadow-xl">
            <Sidebar
              collapsed={false}
              badges={badges}
              onNavigate={() => {
                setMenuOpen(false);
              }}
            />
          </div>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <TopBar
          onMenu={() => {
            setMenuOpen(true);
          }}
          onPalette={() => {
            setPalette(true);
          }}
          onNeedsYou={() => {
            setNeedsYouOpen(true);
          }}
          needsYou={needsYouCount}
        />
        <AlertStrip items={strip} />
        <main
          className="mx-auto w-full max-w-[1920px] p-4 pb-24 sm:p-6 sm:pb-24 lg:pb-6"
          data-session={state?.state}
        >
          <Outlet />
        </main>
      </div>
      <PhoneTabBar
        needsYou={needsYouCount}
        onNeedsYou={() => {
          setNeedsYouOpen(true);
        }}
        onMore={() => {
          setMenuOpen(true);
        }}
      />
      {needsYouOpen && <NeedsYouDrawer items={needsYou} onClose={closeNeedsYou} />}
      {palette && (
        <CommandPalette
          onClose={() => {
            setPalette(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * The app frame: the navigation tree, the top bar with breadcrumb, ⌘K, "Needs you" and status,
 * the alert strip and the content.
 */
export function Layout() {
  return (
    <PersonaNameProvider>
      <Shell />
    </PersonaNameProvider>
  );
}
