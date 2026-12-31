import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { alertStripItems, attentionItems, navBadges, type NavBadge } from '../lib/attention';
import { useAuth } from '../lib/auth';
import { RANGE_OPTIONS, presetRange, rangePreset, type RangePreset } from '../lib/date-range';
import { formatUptime } from '../lib/format';
import { herState, todaysCost } from '../lib/her-state';
import { needsYouBadge } from '../lib/needs-you';
import {
  breadcrumb,
  groupItems,
  NAV_GROUPS,
  navCounts,
  PHONE_TABS,
  phoneTab,
  sectionOf,
  topBarTools,
  type NavGroup,
  type NavIcon,
  type NavItem,
} from '../lib/nav';
import { CrumbProvider, useCrumbTail } from '../lib/crumb';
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
  IconClose,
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
import { SearchBox, Select } from './kit/controls';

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
export function useCollapsed(): [boolean, (v: boolean) => void] {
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

/** What waits on each page: the "Needs you" counts and the older badges (failed, new). */
export interface PageMarks {
  counts: Readonly<Record<string, number>>;
  badges: Readonly<Record<string, NavBadge>>;
}

/** A page's mark for screen readers ("3 waiting for you", "Backup failed"), or undefined. */
function markTitle(to: string, marks: PageMarks): string | undefined {
  const n = marks.counts[to];
  if (n !== undefined) return `${String(n)} waiting for you`;
  return marks.badges[to]?.title;
}

/** A page's counter: how many things wait there, else its badge ("!", "new"). */
function NavMark({ to, marks, collapsed }: { to: string; marks: PageMarks; collapsed: boolean }) {
  const n = marks.counts[to];
  const badge = marks.badges[to];
  if (n === undefined && badge === undefined) return null;
  if (collapsed)
    return (
      <span
        className={`y-nav-dot ${badge?.tone === 'bad' ? 'bg-bad' : n === undefined && badge?.tone === 'warn' ? 'bg-warn' : 'bg-brand'}`}
        aria-hidden="true"
      />
    );
  if (n !== undefined)
    return (
      <span className="y-nav-count" aria-hidden="true">
        {n}
      </span>
    );
  if (badge === undefined) return null;
  return (
    <span className="y-pill ml-auto" data-tone={badge.tone} aria-hidden="true">
      {badge.text}
    </span>
  );
}

function NavEntry({
  item: n,
  collapsed,
  marks,
  personaDirty,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  marks: PageMarks;
  personaDirty: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const Icon = ICONS[n.icon];
  const title = markTitle(n.to, marks);
  const label = `${n.label}${title !== undefined ? ` (${title})` : ''}`;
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
        title={collapsed ? label : title}
        aria-label={label}
        onClick={onNavigate}
      >
        <Icon className="size-4 shrink-0" />
        {!collapsed && n.label}
        <NavMark to={n.to} marks={marks} collapsed={collapsed} />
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
 * One section of the sidebar. Monitor and Settings are always open; a quiet section (Advanced) is
 * folded until the owner opens it, and opens by itself on one of its pages. A folded section still
 * shows a dot when one of its pages has something waiting.
 */
function NavSection({
  group: g,
  first,
  collapsed,
  marks,
  personaDirty,
  onNavigate,
}: {
  group: NavGroup;
  first: boolean;
  collapsed: boolean;
  marks: PageMarks;
  personaDirty: boolean;
  onNavigate: (() => void) | undefined;
}) {
  const location = useLocation();
  const here = sectionOf(location.pathname) === g.label;
  // The owner's own choice wins; until they make one, the section is open on its own pages.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = !g.quiet || (chosen ?? here);
  const shown = !g.quiet || open || collapsed;
  const hidden = groupItems(g).some(
    (i) => marks.counts[i.to] !== undefined || marks.badges[i.to] !== undefined,
  );
  const entry = (n: NavItem) => (
    <NavEntry
      key={n.to}
      item={n}
      collapsed={collapsed}
      marks={marks}
      personaDirty={personaDirty}
      onNavigate={onNavigate}
    />
  );
  const id = `nav-section-${g.label.toLowerCase()}`;
  return (
    <div className={!first && !collapsed ? 'mt-3 border-t border-line' : ''}>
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
            <IconChevron
              className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            />
          </span>
        </button>
      ) : (
        <div className={`y-nav-group ${first ? 'pt-1' : ''}`}>{g.label}</div>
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

/** Whether the theme in effect is dark (a "system" preference follows the device). */
function isDark(pref: ReturnType<typeof useTheme>['pref']): boolean {
  return (
    pref === 'dark' ||
    (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

/**
 * The account menu behind the round button at the end of the top bar: Account, the theme and Log
 * out. Esc or a click outside closes it.
 */
export function AccountMenu() {
  const auth = useAuth();
  const { pref, setPref } = useTheme();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dark = isDark(pref);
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
  };
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        title="Account, theme and log out"
        className="y-ava"
        onClick={() => {
          setOpen(!open);
        }}
      >
        O
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className="absolute top-full right-0 z-50 mt-1.5 flex w-52 flex-col rounded-xl border border-line-strong bg-surface p-1 shadow-xl"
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
    </div>
  );
}

/** The core's release for the sidebar's foot, or null before the status answers. */
function useCoreVersion(): string | null {
  const q = useStatus();
  const v = q.data?.version;
  return v === undefined ? null : `yuki-core ${v}`;
}

/** The sidebar: the name, the collapse button, the sections and the core's release at the foot. */
export function Sidebar({
  collapsed,
  onCollapse,
  marks,
}: {
  collapsed: boolean;
  onCollapse: (v: boolean) => void;
  marks: PageMarks;
}) {
  const personaDirty = usePersonaDirty();
  const name = usePersonaName();
  const version = useCoreVersion();
  return (
    <nav
      aria-label="Main"
      className={`flex h-full flex-col gap-0.5 py-3.5 ${collapsed ? 'px-3' : 'px-3'}`}
    >
      <div
        className={`flex items-center gap-2.5 pb-4 text-[14px] font-semibold ${collapsed ? 'justify-center' : 'px-1'}`}
      >
        {collapsed ? (
          <button
            type="button"
            className="y-logo cursor-pointer"
            aria-label="Expand the menu"
            title="Expand the menu"
            onClick={() => {
              onCollapse(false);
            }}
          >
            {name.charAt(0).toUpperCase()}
          </button>
        ) : (
          <>
            <span className="y-logo" aria-hidden="true">
              {name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate">
              {name} <small className="text-[12px] font-normal text-subtle">admin</small>
            </span>
            <button
              type="button"
              className="y-icon-btn"
              aria-label="Collapse the menu"
              title="Collapse the menu"
              onClick={() => {
                onCollapse(true);
              }}
            >
              <IconSidebar className="size-4" />
            </button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {NAV_GROUPS.map((g, gi) => (
          <NavSection
            key={g.label}
            group={g}
            first={gi === 0}
            collapsed={collapsed}
            marks={marks}
            personaDirty={personaDirty}
            onNavigate={undefined}
          />
        ))}
      </div>
      {!collapsed && version !== null && (
        <div className="mt-auto border-t border-line px-2.5 pt-3.5 pb-0.5 text-[12px] text-subtle">
          {version}
        </div>
      )}
    </nav>
  );
}

/**
 * Her state and today's cost against the budget, as a round pill that leads to Live. When the
 * daemon does not answer it says so; before the first answer it shows nothing.
 */
export function StatusPill() {
  const q = useStatus();
  if (q.isError && q.data === undefined)
    return (
      <span className="y-tpill cursor-default text-bad-fg" data-round="true" role="status">
        <span className="y-state-dot" data-tone="bad" aria-hidden="true" />
        <span className="max-md:sr-only">yuki-core </span>offline
      </span>
    );
  const s = q.data;
  if (s === undefined) return null;
  const state = herState(s);
  const cost = todaysCost(s);
  return (
    <Link
      to="/"
      className="y-tpill"
      data-round="true"
      aria-label={`${state.word}, ${cost.text}`}
      title={`yuki-core${s.version !== undefined ? ` ${s.version}` : ''} · contract ${s.contractVersion} · up ${formatUptime(s.uptimeSeconds)} · ${s.mode}`}
    >
      <span className="y-state-dot" data-tone={state.tone} aria-hidden="true" />
      {state.word}
      <em
        className={`max-md:hidden ${cost.tone === 'bad' ? 'text-bad-fg' : cost.tone === 'warn' ? 'text-warn-fg' : ''}`}
      >
        {cost.text}
      </em>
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

/** The "Needs you" pill: what waits for the owner (the count hidden when nothing does). */
export function NeedsYouPill({
  badge,
  onOpen,
}: {
  badge: { count: number; tone: 'bad' | 'warn' | 'info' } | null;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="y-tpill"
      aria-label={badge === null ? 'Needs you: nothing' : `Needs you: ${String(badge.count)}`}
      title="What waits for you"
    >
      <IconAlert className="size-4 text-muted" />
      <span className="max-md:hidden">Needs you</span>
      {badge !== null && (
        <span className="y-num" data-tone={badge.tone === 'bad' ? 'bad' : undefined}>
          {badge.count}
        </span>
      )}
    </button>
  );
}

/**
 * The phone's bottom bar: Live, Mind and Content one tap away, and More for the full menu
 * (People and Health are its first cards). Shown below the medium breakpoint, where the sidebar is hidden.
 */
function PhoneTabBar({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const location = useLocation();
  const active = moreOpen ? 'more' : phoneTab(location.pathname);
  return (
    <nav
      aria-label="Main, phone"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid grid-cols-4">
        {PHONE_TABS.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <li key={t.to}>
              <Link
                to={t.to}
                aria-current={active === t.to ? 'page' : undefined}
                className="y-phonebar-link"
              >
                <Icon className="size-4" />
                {t.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            aria-current={active === 'more' ? 'page' : undefined}
            aria-expanded={moreOpen}
            className="y-phonebar-link"
          >
            <IconMore className="size-4" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** One row of the phone menu: an icon, the page, what waits there and a chevron. */
function MenuRow({
  item,
  marks,
  onNavigate,
}: {
  item: NavItem;
  marks: PageMarks;
  onNavigate: () => void;
}) {
  const Icon = ICONS[item.icon];
  const n = marks.counts[item.to];
  const badge = marks.badges[item.to];
  const title = markTitle(item.to, marks);
  return (
    <li className="border-line not-first:border-t">
      <Link
        to={item.to}
        onClick={onNavigate}
        aria-label={`${item.label}${title !== undefined ? ` (${title})` : ''}`}
        className="flex items-center gap-3.5 px-4 py-[13px] text-fg hover:bg-hover"
      >
        <Icon className="size-4 shrink-0" />
        <span className="flex-1">{item.label}</span>
        {n !== undefined ? (
          <span className="y-num" aria-hidden="true">
            {n}
          </span>
        ) : badge !== undefined ? (
          <span className="y-pill" data-tone={badge.tone} aria-hidden="true">
            {badge.text}
          </span>
        ) : null}
        <IconChevron className="size-4 text-muted" />
      </Link>
    </li>
  );
}

/**
 * The phone's full menu ("More"): every page not in the bottom bar, as cards by section, with what
 * waits on each, and the core's release at the end. Esc or a link closes it.
 */
function PhoneMenu({ marks, onClose }: { marks: PageMarks; onClose: () => void }) {
  const version = useCoreVersion();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const tabs = new Set(PHONE_TABS.map((t) => t.to));
  const sections = NAV_GROUPS.flatMap((g) => [
    { label: g.label, items: g.items.filter((i) => !tabs.has(i.to) && i.later !== true) },
    ...(g.subgroups ?? []).map((sg) => ({ label: sg.label, items: sg.items })),
  ]).filter((sec) => sec.items.length > 0);
  return (
    <div
      ref={panel}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="More"
      className="fixed inset-x-0 top-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-40 overflow-y-auto bg-canvas outline-none md:hidden"
    >
      <div className="flex h-[54px] items-center border-b border-line px-3.5">
        <h2 className="flex-1 text-[13.5px] font-semibold">More</h2>
        <button
          type="button"
          className="y-icon-btn size-11"
          aria-label="Close the menu"
          onClick={onClose}
        >
          <IconClose className="size-4" />
        </button>
      </div>
      <div className="flex flex-col gap-6 px-3.5 pt-[18px] pb-7">
        {sections.map((sec) => (
          <section key={sec.label} className="y-sec" aria-label={sec.label}>
            <h3 className="y-h2">{sec.label}</h3>
            <ul className="y-card overflow-hidden">
              {sec.items.map((i) => (
                <MenuRow key={i.to} item={i} marks={marks} onNavigate={onClose} />
              ))}
            </ul>
          </section>
        ))}
        {version !== null && <p className="y-m">{version}</p>}
      </div>
    </div>
  );
}

/** Whether a breadcrumb part is an id (`01MA9QX4…`) rather than a name, to set it in mono. */
function isIdLike(label: string): boolean {
  return /\d/.test(label) && !/\s/.test(label);
}

function TopBar({
  onPalette,
  onNeedsYou,
  needsYou,
}: {
  onPalette: () => void;
  onNeedsYou: () => void;
  needsYou: { count: number; tone: 'bad' | 'warn' | 'info' } | null;
}) {
  const location = useLocation();
  const tail = useCrumbTail();
  const page = breadcrumb(location.pathname);
  // While a drawer shows one item, the page links back (closing it) and the item ends the line.
  const crumbs: { label: string; to?: string; item?: boolean }[] =
    tail === null
      ? page
      : [
          ...page.slice(0, -1),
          ...page.slice(-1).map((c) => ({ label: c.label, to: location.pathname })),
          { label: tail, item: true },
        ];
  const tools = topBarTools(location.pathname);
  // With the page's own search or dates in the bar, only the last part of the line fits until xl.
  const crowded = tools.search || tools.dates;
  const earlier = crowded ? 'max-xl:hidden' : 'max-md:hidden';
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-canvas px-6 max-md:h-[54px] max-md:px-3.5">
      <nav aria-label="Breadcrumb" className="mr-auto min-w-0 flex-1 overflow-hidden">
        <ol className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
          {crumbs.map((c, i) => (
            <li
              key={`${c.label}-${i}`}
              className={`flex min-w-0 items-center gap-1.5 ${i < crumbs.length - 1 ? earlier : ''}`}
            >
              {i > 0 && <span className={`shrink-0 text-muted ${earlier}`}>/</span>}
              {c.to !== undefined ? (
                <Link to={c.to} className="truncate whitespace-nowrap text-muted hover:text-fg">
                  {c.label}
                </Link>
              ) : (
                <span
                  className={`truncate font-semibold ${i > 0 && c.item !== true && isIdLike(c.label) ? 'font-mono text-[12.5px]' : ''}`}
                  aria-current="page"
                >
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {tools.search && (
        <div className="hidden shrink-0 xl:block">
          <PageSearch />
        </div>
      )}
      {tools.dates && (
        <div className="shrink-0">
          <DateRange />
        </div>
      )}
      <button
        type="button"
        onClick={onPalette}
        // With the page's own search and dates in the bar, the palette pill is an icon until 2xl.
        className={`y-icon-btn ${tools.search || tools.dates ? '2xl:hidden' : 'md:hidden'}`}
        aria-label="Go to or search"
      >
        <IconSearch className="size-4" />
      </button>
      <button
        type="button"
        onClick={onPalette}
        className={`y-tpill y-tpill-search hidden ${tools.search || tools.dates ? '2xl:inline-flex' : 'md:inline-flex'}`}
        aria-label="Open the command palette"
      >
        <IconSearch className="size-4" />
        <span className="flex-1 truncate text-left">Go to or search…</span>
        <kbd className="y-kbd">⌘K</kbd>
      </button>
      <NeedsYouPill badge={needsYou} onOpen={onNeedsYou} />
      <StatusPill />
      <AccountMenu />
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [needsYouOpen, setNeedsYouOpen] = useState(false);
  const needsYou = useNeedsYou();
  const needsYouCount = needsYouBadge(needsYou);
  const closeNeedsYou = useCallback(() => {
    setNeedsYouOpen(false);
  }, []);
  const closeMore = useCallback(() => {
    setMoreOpen(false);
  }, []);
  const [collapsed, setCollapsed] = useCollapsed();
  const { state } = useAuth();
  const { strip, badges } = useAttention();
  const marks: PageMarks = { counts: navCounts(needsYou), badges };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <div className="min-h-screen md:flex">
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-line bg-surface transition-[width] duration-200 motion-reduce:transition-none md:block ${collapsed ? 'w-[57px]' : 'w-60'}`}
      >
        <Sidebar collapsed={collapsed} onCollapse={setCollapsed} marks={marks} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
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
          className="mx-auto w-full max-w-[1920px] px-6 pt-[26px] pb-12 max-md:px-3.5 max-md:pt-[18px] max-md:pb-24"
          data-session={state?.state}
        >
          <Outlet />
        </main>
      </div>
      {moreOpen && <PhoneMenu marks={marks} onClose={closeMore} />}
      <PhoneTabBar
        moreOpen={moreOpen}
        onMore={() => {
          setMoreOpen(!moreOpen);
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
 * The app frame: the navigation tree, the top bar with breadcrumb, ⌘K, "Needs you", her state
 * with today's cost and the account menu, the alert strip and the content.
 */
export function Layout() {
  return (
    <PersonaNameProvider>
      <CrumbProvider>
        <Shell />
      </CrumbProvider>
    </PersonaNameProvider>
  );
}
