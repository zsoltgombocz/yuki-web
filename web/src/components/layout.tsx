import { useState, type SyntheticEvent, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../lib/auth';
import { usePersonaDirty } from '../lib/persona-draft';
import { PersonaNameProvider, useStatus } from '../lib/persona-name';
import { useTheme, type ThemePref } from '../lib/theme';
import { HeartbeatBalanceDot } from './heartbeat-balance';
import {
  IconAccount,
  IconActivity,
  IconAvatar,
  IconBackup,
  IconCosts,
  IconExport,
  IconHeart,
  IconJobs,
  IconLogs,
  IconMenu,
  IconMind,
  IconMonitor,
  IconMoon,
  IconOverview,
  IconPersona,
  IconPromise,
  IconRuns,
  IconSearch,
  IconSun,
  IconUpdate,
  IconVoicelab,
  type IconProps,
} from './icons';

interface NavItem {
  to: string;
  label: string;
  icon: (p: IconProps) => ReactNode;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: IconOverview },
  { to: '/activity', label: 'Activity', icon: IconActivity },
  { to: '/runs', label: 'Runs', icon: IconRuns },
  { to: '/heartbeats', label: 'Heartbeats', icon: IconHeart },
  { to: '/mind', label: 'Mind', icon: IconMind },
  { to: '/logs', label: 'Logs', icon: IconLogs },
  { to: '/costs', label: 'Costs', icon: IconCosts },
  { to: '/jobs', label: 'Jobs & reminders', icon: IconJobs },
  { to: '/promises', label: 'Promises', icon: IconPromise },
  { to: '/export', label: 'Export', icon: IconExport },
  { to: '/persona', label: 'Persona', icon: IconPersona },
  { to: '/backup', label: 'Backup', icon: IconBackup },
  { to: '/update', label: 'Update', icon: IconUpdate },
  { to: '/voicelab', label: 'Voicelab', icon: IconVoicelab },
];

/** Which top-bar filters a page supports. */
const TOPBAR: { prefix: string; search: boolean; dates: boolean }[] = [
  { prefix: '/activity', search: true, dates: true },
  { prefix: '/runs', search: true, dates: true },
  { prefix: '/heartbeats', search: true, dates: true },
  { prefix: '/logs', search: true, dates: true },
  { prefix: '/costs', search: false, dates: true },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const personaDirty = usePersonaDirty();
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium transition ${
      isActive
        ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/40 dark:text-accent-200'
        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
    }`;
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 p-3">
      <div className="flex items-center gap-2 px-2 pt-1">
        <img src="/favicon.svg" alt="" className="size-7" />
        <div>
          <div className="font-semibold leading-tight">Yuki</div>
          <div className="text-xs text-zinc-500">web console</div>
        </div>
      </div>
      <ul className="flex flex-col gap-0.5">
        {NAV.map((n) => (
          <li key={n.to}>
            <NavLink to={n.to} end={n.to === '/'} className={link} onClick={onNavigate}>
              <n.icon />
              {n.label}
              {n.to === '/persona' && personaDirty && (
                <span
                  className="ml-auto size-2 rounded-full bg-amber-500"
                  title="Unsaved persona changes"
                >
                  <span className="sr-only">(unsaved changes)</span>
                </span>
              )}
            </NavLink>
          </li>
        ))}
        <li>
          {/* Reserved for the 2D avatar viewer and editor (later milestone). */}
          <span
            aria-disabled="true"
            title="Coming later"
            className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium text-zinc-400 dark:text-zinc-600"
          >
            <IconAvatar />
            Avatar (later)
          </span>
        </li>
      </ul>
      <ul className="mt-auto flex flex-col gap-0.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <li>
          <NavLink to="/account" className={link} onClick={onNavigate}>
            <IconAccount />
            Account
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}

function ThemeSwitch() {
  const { pref, setPref } = useTheme();
  const options: { value: ThemePref; label: string; icon: ReactNode }[] = [
    { value: 'light', label: 'Light theme', icon: <IconSun /> },
    { value: 'dark', label: 'Dark theme', icon: <IconMoon /> },
    { value: 'system', label: 'System theme', icon: <IconMonitor /> },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="flex rounded-md border border-zinc-200 p-0.5 dark:border-zinc-700"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={pref === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => {
            setPref(o.value);
          }}
          className={`rounded p-1 ${pref === o.value ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-700 dark:text-zinc-100' : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'}`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}

function CoreStatus() {
  const q = useStatus();
  if (q.isError)
    return (
      <span className="flex items-center gap-1.5 text-xs text-red-600">
        <span className="size-2 rounded-full bg-red-500" aria-hidden="true" />
        core unreachable
      </span>
    );
  if (q.data === undefined) return null;
  return (
    <>
      <HeartbeatBalanceDot status={q.data} />
      <span
        className="hidden items-center gap-1.5 text-xs text-zinc-500 md:flex"
        title={`contract ${q.data.contractVersion}`}
      >
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
        {q.data.mode}
      </span>
    </>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const features = TOPBAR.find((t) => location.pathname === t.prefix) ?? {
    search: false,
    dates: false,
  };
  const [q, setQ] = useState(params.get('q') ?? '');
  const [seenQ, setSeenQ] = useState(params.get('q') ?? '');
  const urlQ = params.get('q') ?? '';
  if (urlQ !== seenQ) {
    setSeenQ(urlQ);
    setQ(urlQ);
  }

  const setParam = (key: string, value: string): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === '') next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const onSearch = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (features.search) setParam('q', q.trim());
    else void navigate(`/runs?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-zinc-200 bg-white/80 px-4 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/80">
      <button type="button" className="btn p-1.5 lg:hidden" aria-label="Open menu" onClick={onMenu}>
        <IconMenu />
      </button>
      <form
        role="search"
        onSubmit={onSearch}
        className="relative flex max-w-md flex-1 items-center"
      >
        <IconSearch className="pointer-events-none absolute left-2.5 size-4 text-zinc-400" />
        <input
          type="search"
          aria-label={features.search ? 'Search this page' : 'Search runs'}
          placeholder={features.search ? 'Search this page…' : 'Search runs…'}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
          }}
          className="w-full pl-8"
        />
      </form>
      {features.dates && (
        <div className="hidden items-center gap-1.5 sm:flex">
          <input
            type="date"
            aria-label="From day"
            value={params.get('from') ?? ''}
            onChange={(e) => {
              setParam('from', e.target.value);
            }}
          />
          <span className="text-zinc-400">–</span>
          <input
            type="date"
            aria-label="To day"
            value={params.get('to') ?? ''}
            onChange={(e) => {
              setParam('to', e.target.value);
            }}
          />
        </div>
      )}
      <div className="ml-auto flex items-center gap-3">
        <CoreStatus />
        <ThemeSwitch />
      </div>
    </header>
  );
}

/**
 * The app frame: sidebar, top bar and the content. The grid keeps a third column free for the
 * future avatar viewer and editor panel (`panel`), unused in this version.
 */
export function Layout({ panel }: { panel?: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { state } = useAuth();
  return (
    <PersonaNameProvider>
      <div
        className={`min-h-screen lg:grid ${panel !== undefined ? 'lg:grid-cols-[15rem_1fr_22rem]' : 'lg:grid-cols-[15rem_1fr]'}`}
      >
        <aside className="sticky top-0 hidden h-screen border-r border-zinc-200 bg-white lg:block dark:border-zinc-800 dark:bg-zinc-900">
          <Sidebar />
        </aside>
        {menuOpen && (
          <div
            className="fixed inset-0 z-30 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-zinc-950/40"
              onClick={() => {
                setMenuOpen(false);
              }}
            />
            <div className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl dark:bg-zinc-900">
              <Sidebar
                onNavigate={() => {
                  setMenuOpen(false);
                }}
              />
            </div>
          </div>
        )}
        <div className="min-w-0">
          <TopBar
            onMenu={() => {
              setMenuOpen(true);
            }}
          />
          <main className="mx-auto max-w-7xl p-4 sm:p-6" data-session={state?.state}>
            <Outlet />
          </main>
        </div>
        {panel !== undefined && (
          <aside
            aria-label="Avatar"
            className="sticky top-0 hidden h-screen border-l border-zinc-200 lg:block dark:border-zinc-800"
          >
            {panel}
          </aside>
        )}
      </div>
    </PersonaNameProvider>
  );
}
