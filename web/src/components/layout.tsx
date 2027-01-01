import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useAuth } from '../lib/auth';
import {
  NAV_GROUPS,
  navCounts,
  PHONE_TABS,
  phoneTab,
  placeOf,
  type NavIcon,
  type NavItem,
} from '../lib/nav';
import { CrumbProvider } from '../lib/crumb';
import { usePersonaDirty } from '../lib/persona-draft';
import { PersonaNameProvider, usePersonaName, useStatus } from '../lib/persona-name';
import { useTheme } from '../lib/theme';
import { CommandPalette } from './command-palette';
import { PageTools } from './page-tools';
import { useHomeWaits } from './use-home-waits';
import {
  IconAccount,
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
  IconOverview,
  IconAnalysis,
  IconPersona,
  IconProductions,
  IconContent,
  IconPromise,
  IconRuns,
  IconSettings,
  IconWrench,
  IconSun,
  IconUpdate,
  IconUsers,
  IconVoicelab,
  type IconProps,
} from './icons';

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

/** What waits, by place: only Home counts (everything is decided there). */
export interface PageMarks {
  counts: Readonly<Record<string, number>>;
}

function NavEntry({
  item: n,
  marks,
  active,
  personaDirty,
}: {
  item: NavItem;
  marks: PageMarks;
  active: boolean;
  personaDirty: boolean;
}) {
  const Icon = ICONS[n.icon];
  const count = marks.counts[n.to];
  const label = `${n.label}${count !== undefined ? ` (${String(count)} waiting for you)` : ''}`;
  return (
    <li>
      <Link
        to={n.to}
        className="y-nav-link relative"
        aria-label={label}
        aria-current={active ? 'page' : undefined}
      >
        <Icon className="size-4 shrink-0" />
        {n.label}
        {count !== undefined && (
          <span className="y-nav-count" aria-hidden="true">
            {count}
          </span>
        )}
        {n.to === '/system' && personaDirty && (
          <span className="ml-auto size-2 rounded-full bg-warn" title="Unsaved persona changes">
            <span className="sr-only">(unsaved persona changes)</span>
          </span>
        )}
      </Link>
    </li>
  );
}

/** Online or offline, in the sidebar's foot (and the account menu beside it). */
function OnlineLine() {
  const q = useStatus();
  const offline = q.isError && q.data === undefined;
  if (!offline && q.data === undefined) return <span className="flex-1" />;
  return (
    <span className="flex flex-1 items-center gap-2 text-[13px] text-muted" role="status">
      <span className="y-state-dot" data-tone={offline ? 'bad' : 'ok'} aria-hidden="true" />
      {offline ? 'Offline' : 'Online'}
    </span>
  );
}

/** The sidebar: her name, the four places, and at the foot online or not and the account menu. */
export function Sidebar({ marks }: { marks: PageMarks }) {
  const personaDirty = usePersonaDirty();
  const name = usePersonaName();
  const location = useLocation();
  const place = placeOf(location.pathname);
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-0.5 px-3 py-3.5">
      <div className="flex items-center gap-2.5 px-1 pb-4 text-[14px] font-semibold">
        <span className="y-logo" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate">{name}</span>
      </div>
      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {NAV_GROUPS.flatMap((g) => g.items).map((n) => (
          <NavEntry
            key={n.to}
            item={n}
            marks={marks}
            active={place === n.to}
            personaDirty={personaDirty}
          />
        ))}
      </ul>
      <div className="mt-auto flex items-center gap-2 border-t border-line px-1.5 pt-3">
        <OnlineLine />
        <AccountMenu />
      </div>
    </nav>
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
          className="absolute right-0 bottom-full z-50 mb-1.5 flex w-52 flex-col rounded-xl border border-line-strong bg-surface p-1 shadow-xl"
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

/** The phone's bottom bar: the four places. Shown below the medium breakpoint. */
function PhoneTabBar({ marks }: { marks: PageMarks }) {
  const location = useLocation();
  const active = phoneTab(location.pathname);
  return (
    <nav
      aria-label="Main, phone"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid grid-cols-4">
        {PHONE_TABS.map((t) => {
          const Icon = ICONS[t.icon];
          const count = marks.counts[t.to];
          return (
            <li key={t.to}>
              <Link
                to={t.to}
                aria-current={active === t.to ? 'page' : undefined}
                aria-label={`${t.label}${count !== undefined ? ` (${String(count)} waiting for you)` : ''}`}
                className="y-phonebar-link relative"
              >
                <Icon className="size-4" />
                {t.label}
                {count !== undefined && (
                  <span
                    className="y-nav-count absolute top-1 right-[calc(50%-22px)]"
                    aria-hidden="true"
                  >
                    {count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Shell() {
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const waits = useHomeWaits();
  const { state } = useAuth();
  const marks: PageMarks = { counts: navCounts(waits.items) };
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
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-line bg-surface md:block">
        <Sidebar marks={marks} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <main
          className="mx-auto w-full max-w-[1920px] px-6 pt-[26px] pb-12 max-md:px-3.5 max-md:pt-[18px] max-md:pb-24"
          data-session={state?.state}
        >
          {placeOf(location.pathname) !== '/system' && <PageTools />}
          <Outlet />
        </main>
      </div>
      <PhoneTabBar marks={marks} />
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

/** The app frame: the four places (sidebar, or the bottom bar on a phone) and the content. */
export function Layout() {
  return (
    <PersonaNameProvider>
      <CrumbProvider>
        <Shell />
      </CrumbProvider>
    </PersonaNameProvider>
  );
}
