import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { getJson } from '../lib/api';
import { backupItems } from '../lib/attention';
import { DOCTOR_ACTION, latestDoctorRun } from '../lib/doctor';
import { formatUsd } from '../lib/format';
import { failedJobs } from '../lib/health';
import { HISTORY_TABS, SYSTEM_MENU, systemEntryOf } from '../lib/nav';
import { adminRequestListSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { useStatus } from '../lib/persona-name';
import { recommendedRelease } from '../lib/releases';
import { jobSchema, pageSchema } from '../lib/schemas';
import { useBackupStatus, useNow, useReleaseList } from '../lib/shell-data';
import { clockTime } from '../lib/time';
import { IconCheck, IconChevron } from './icons';
import { PageTools } from './page-tools';

/*
 * System: one menu (Running, Settings, Look back) beside the page it opens. Each Running entry
 * says its answer in a few words ("All fine", "Fine, 03:15", "Newest", "$0.84 today"). On a phone
 * `/system` is the menu, and every System page starts with a way back to it.
 */

/** A short answer beside a menu entry, and whether it is a problem. */
export interface EntryAnswer {
  text: string;
  bad: boolean;
}

/** The answers of the Running entries, from the reads the shell already shares. */
export function useSystemAnswers(): Readonly<Record<string, EntryAnswer>> {
  const now = useNow(60_000);
  const status = useStatus();
  const backup = useBackupStatus();
  const releases = useReleaseList();
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: ({ signal }) => getJson('/api/v1/jobs', pageSchema(jobSchema), { limit: 200 }, signal),
    refetchInterval: 5 * 60_000,
  });
  const doctor = useQuery({
    queryKey: [...personaKeys.requests, DOCTOR_ACTION],
    queryFn: ({ signal }) =>
      getJson(
        '/admin/requests',
        adminRequestListSchema,
        { action: DOCTOR_ACTION, limit: 10 },
        signal,
      ),
  });
  const out: Record<string, EntryAnswer> = {};
  const failed = failedJobs(jobs.data?.items).length;
  const run = doctor.data !== undefined ? latestDoctorRun(doctor.data.items) : null;
  const doctorFailed = (run?.result?.checks ?? []).some((c) => !c.ok);
  if (jobs.data !== undefined || run !== null)
    out['/health'] =
      failed > 0 || doctorFailed
        ? { text: failed > 0 ? `${String(failed)} failed` : 'Check failed', bad: true }
        : { text: 'All fine', bad: false };
  if (backup.data !== undefined) {
    const problems = backupItems(backup.data, now);
    const last = backup.data.lastRunAt;
    out['/backup'] =
      problems.length > 0
        ? { text: 'Failed', bad: true }
        : { text: last !== null ? `Fine, ${clockTime(last)}` : 'None yet', bad: false };
  }
  if (releases.data !== undefined) {
    const r = recommendedRelease(releases.data);
    out['/update'] =
      r !== null ? { text: `${r.version} ready`, bad: false } : { text: 'Newest', bad: false };
  }
  if (status.data !== undefined)
    out['/costs'] = { text: `${formatUsd(status.data.budget.spentUsd)} today`, bad: false };
  return out;
}

/** The System menu: its groups, each entry with its answer. */
export function SystemMenu({ answers }: { answers: Readonly<Record<string, EntryAnswer>> }) {
  const location = useLocation();
  const entry = systemEntryOf(location.pathname);
  return (
    <nav aria-label="System" className="y-sysmenu">
      {SYSTEM_MENU.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h2 className="y-sysmenu-h">{g.label}</h2>
          <ul>
            {g.items.map((i) => {
              const a = answers[i.to];
              return (
                <li key={i.to}>
                  <Link
                    to={i.to}
                    className="y-sysmenu-link"
                    aria-current={entry === i.to ? 'page' : undefined}
                  >
                    <span className="flex-1">{i.label}</span>
                    {a !== undefined && (
                      <span className={`y-sysmenu-a ${a.bad ? 'text-bad-fg' : ''}`}>
                        {!a.bad && <IconCheck className="size-3.5" />}
                        {a.text}
                      </span>
                    )}
                    <IconChevron className="size-4 text-muted md:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/** The switch between the three parts of History (runs, changes, logs). */
export function HistoryTabs() {
  const location = useLocation();
  const first = `/${location.pathname.split('/').find((p) => p !== '') ?? ''}`;
  return (
    <div className="y-tabs" role="tablist" aria-label="History">
      {HISTORY_TABS.map((t) => (
        <Link key={t.to} to={t.to} role="tab" className="y-tab" aria-selected={first === t.to}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}

/**
 * The answer a System page opens with: one line in large type ("Backups are fine"), a short line
 * under it, and the page's one main action on the right. Details come below, folded.
 */
export function AnswerHead({
  title,
  sub,
  tone = 'ok',
  action,
}: {
  title: string;
  sub?: ReactNode;
  tone?: 'ok' | 'bad' | 'warn' | 'quiet';
  action?: ReactNode;
}) {
  return (
    <header className="y-answer" data-tone={tone}>
      <div className="min-w-0">
        <h1 className="y-answer-t">
          {tone === 'ok' && <IconCheck className="size-6 shrink-0 text-ok-fg" />}
          {title}
        </h1>
        {sub !== undefined && <p className="y-answer-s">{sub}</p>}
      </div>
      {action !== undefined && <div className="shrink-0">{action}</div>}
    </header>
  );
}

/** A fold of a System page: a title, its short state on the right, the details inside. */
export function Fold({
  title,
  state,
  bad = false,
  ok = !bad,
  open,
  children,
}: {
  title: string;
  state?: string;
  bad?: boolean;
  /** Mark the state as fine (a check); false for a neutral state ("not run yet"). */
  ok?: boolean;
  /** Open at first (a fold with a problem opens by itself). */
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="y-sfold" open={open ?? bad}>
      <summary>
        <span className="flex-1">{title}</span>
        {state !== undefined && (
          <span className={`y-sfold-s ${bad ? 'text-bad-fg' : ''}`}>
            {ok && !bad && <IconCheck className="size-3.5 text-ok-fg" />}
            {state}
          </span>
        )}
      </summary>
      <div className="y-sfold-b">{children}</div>
    </details>
  );
}

/** The folds of a System page, one after another under its answer. */
export function Folds({ children }: { children: ReactNode }) {
  return <div className="y-sfolds">{children}</div>;
}

/**
 * The System frame around its pages: the menu on the left from the medium breakpoint, the page on
 * the right. On a phone `/system` shows the menu alone, and a page shows "System" to go back.
 */
export function SystemFrame() {
  const location = useLocation();
  const answers = useSystemAnswers();
  const home = location.pathname === '/system';
  return (
    <div className="y-system">
      <aside className={`y-system-menu ${home ? '' : 'max-md:hidden'}`}>
        <h1 className="y-h1 mb-4 max-md:mb-3">System</h1>
        <SystemMenu answers={answers} />
      </aside>
      <div className={`y-system-page ${home ? 'max-md:hidden' : ''}`}>
        {!home && (
          <Link to="/system" className="y-back md:hidden">
            <IconChevron className="size-4 rotate-180" />
            System
          </Link>
        )}
        <PageTools />
        <Outlet />
      </div>
    </div>
  );
}
