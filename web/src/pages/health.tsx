import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Bars, Meter } from '../components/kit/charts';
import { Segmented } from '../components/kit/controls';
import { StatusBadge } from '../components/kit/status-badge';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { IconCheck } from '../components/icons';
import { AnalysisExportPanel } from '../components/analysis-export';
import { HealthActivitySection } from '../components/health-activity';
import { getJson } from '../lib/api';
import { innerLifeMeter } from '../lib/costs';
import { DOCTOR_ACTION, latestDoctorRun } from '../lib/doctor';
import { formatInt, formatUsd } from '../lib/format';
import {
  capLine,
  capUse,
  formatRate,
  modelErrorRates,
  spendByDay,
  systemTiles,
  turnHealth,
  type SystemTile,
} from '../lib/health';
import { adminRequestListSchema } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { useStatus } from '../lib/persona-name';
import {
  costSummarySchema,
  jobSchema,
  pageSchema,
  turnSummarySchema,
  type CostItem,
  type CostSummary,
} from '../lib/schemas';
import { useBackupStatus, useNow, useReleaseList } from '../lib/shell-data';
import { dayBefore } from '../lib/costs';
import { answerTime, type CostModelRow } from '../lib/cost-kinds';
import { daysAgoStartIso, todayStartIso } from '../lib/time';

const TONE_LABEL: Record<SystemTile['tone'], string> = {
  ok: 'working',
  warn: 'look',
  bad: 'not working',
  quiet: 'unknown',
};

/** One part of the system as a row: its state, what it says, and a link to its page. */
export function SystemTileView({ tile }: { tile: SystemTile }) {
  return (
    <li className="y-row" data-tight="true">
      <div className="y-rt">
        <div className="y-line">
          <span className="y-state-dot" data-tone={tile.tone} aria-hidden="true" />
          <Link to={tile.to} className="y-t" aria-label={`${tile.label}: ${tile.value}`}>
            {tile.label}
          </Link>
        </div>
        <StatusBadge tone={tile.tone} label={TONE_LABEL[tile.tone]} />
      </div>
      <p className="y-m">
        {tile.value !== '—' && `${tile.value} · `}
        {tile.detail}
      </p>
    </li>
  );
}

/** The page each system part links to, for the button of a problem in Needs you. */
const OPEN_LABEL: Record<SystemTile['key'], string> = {
  backup: 'Open Backup',
  update: 'Look at the update',
  jobs: 'Open Jobs',
  doctor: 'Open Doctor',
};

type Span = '7' | '30';

/**
 * Health: is everything working, and what does it cost. What needs you first (a failed backup or
 * job, an update, a failed doctor check, the budget near its cap), then the models' failures, her
 * loop per hour, the jobs and the doctor, and beside them the budget, the spend per day and one
 * row per system part linking to its page. A monitor only: what changes something (a backup, an
 * update, a doctor run) stays on its own page.
 */
/**
 * The model providers today (contract 2.43.0): each model's calls, failed calls, median answer
 * time of its successful calls and cost, most expensive first.
 */
export function ProviderTable({ models }: { models: readonly CostModelRow[] }) {
  return (
    <div className="y-card">
      <table className="y-tbl" data-stack="true">
        <caption className="sr-only">Model providers today</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col" className="y-num-c">
              Calls
            </th>
            <th scope="col" className="y-num-c">
              Failed
            </th>
            <th scope="col" className="y-num-c">
              Usual answer
            </th>
            <th scope="col" className="y-num-c">
              Cost
            </th>
          </tr>
        </thead>
        <tbody>
          {models.map((m) => (
            <tr key={m.model}>
              <th scope="row" className="font-mono text-[12.5px] [overflow-wrap:anywhere]">
                {m.model}
              </th>
              <td className="y-num-c" data-l="Calls">
                {formatInt(m.calls)}
              </td>
              <td className={`y-num-c ${m.failedCalls > 0 ? 'text-bad-fg' : ''}`} data-l="Failed">
                {formatInt(m.failedCalls)}
              </td>
              <td className="y-num-c" data-l="Usual answer">
                {answerTime(m.medianMs)}
              </td>
              <td className="y-num-c" data-l="Cost">
                {formatUsd(m.costUsd)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HealthPage() {
  const now = useNow(60_000);
  const status = useStatus();
  const backup = useBackupStatus();
  const releases = useReleaseList();
  const [span, setSpan] = useState<Span>('7');
  const since = daysAgoStartIso(now, 29);
  const costs = useQuery({
    queryKey: ['costs', 'health', since.slice(0, 10)],
    queryFn: async ({ signal }) => {
      const items: CostItem[] = [];
      let cursor: string | null = null;
      // A month of rows per role and model fits in a page or two; stop after five.
      for (let i = 0; i < 5; i++) {
        const page: CostSummary = await getJson(
          '/api/v1/costs',
          costSummarySchema,
          { since, limit: 1000, cursor },
          signal,
        );
        items.push(...page.items);
        cursor = page.nextCursor;
        if (cursor === null) break;
      }
      return { items, complete: cursor === null };
    },
    refetchInterval: 5 * 60_000,
  });
  const todayStart = todayStartIso(now);
  // Today per model, with the median answer time (a core with contract 2.43.0 sends it).
  const today = useQuery({
    queryKey: ['costs', 'health-today', todayStart],
    queryFn: ({ signal }) =>
      getJson('/api/v1/costs', costSummarySchema, { since: todayStart, limit: 1 }, signal),
    refetchInterval: 5 * 60_000,
  });
  const providers = today.data?.byModel;
  const turnsSince = new Date(now - 24 * 3_600_000).toISOString();
  const turns = useQuery({
    queryKey: ['turns', 'health', turnsSince.slice(0, 13)],
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/turns',
        pageSchema(turnSummarySchema),
        { since: turnsSince, limit: 1000 },
        signal,
      ),
    refetchInterval: 5 * 60_000,
  });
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

  const s = status.data;
  const cap = s !== undefined ? capUse(s.budget) : null;
  const inner = innerLifeMeter(s?.budget);
  const days = spendByDay(costs.data?.items ?? [], now, Number(span));
  const total = days.reduce((sum, d) => sum + d.usd, 0);
  const errors7 = modelErrorRates(costs.data?.items ?? [], dayBefore(now, 6));
  const errorsToday = modelErrorRates(costs.data?.items ?? [], dayBefore(now, 0));
  const th = turns.data !== undefined ? turnHealth(turns.data.items, now - 24 * 3_600_000) : null;
  const tiles = systemTiles({
    backup: backup.data,
    releases: releases.data,
    coreVersion: s?.version,
    jobs: jobs.data?.items,
    doctor: doctor.data !== undefined ? latestDoctorRun(doctor.data.items) : undefined,
    now,
  });

  const problems = tiles.filter((t) => t.tone === 'bad' || t.tone === 'warn');
  const budgetProblem = cap !== null && cap.tone !== 'ok';
  const needsCount = problems.length + (budgetProblem ? 1 : 0);

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Health</h1>
          <p className="y-sub">Is everything working, and what does it cost.</p>
        </div>
        <div className="y-tools">
          <Segmented<Span>
            label="Days shown"
            value={span}
            options={[
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
            ]}
            onChange={setSpan}
          />
        </div>
      </div>

      <section className="y-sec" aria-label="Needs you">
        <h2 className="y-h2">
          Needs you <span className="y-h2-n">{needsCount}</span>
        </h2>
        {needsCount === 0 ? (
          <EmptyCard title="Everything works" icon={<IconCheck className="size-6" />}>
            Problems with the backup, the update, the jobs, the doctor or the budget show up here
            first.
          </EmptyCard>
        ) : (
          <div className="y-card">
            {budgetProblem && (
              <article className="y-row">
                <div className="y-rt">
                  <span className="y-t">
                    {cap.tone === 'bad'
                      ? 'The daily budget is used up'
                      : 'The budget is nearly used'}
                  </span>
                  <StatusBadge
                    tone={cap.tone}
                    label={cap.tone === 'bad' ? 'over the cap' : 'near the cap'}
                  />
                </div>
                <p className="y-m">{capLine(cap)}</p>
                <div className="y-acts">
                  <Link to="/costs" className="y-btn" data-variant="primary">
                    See where the money goes
                  </Link>
                  <Link to="/settings" className="y-btn">
                    Change the limits
                  </Link>
                </div>
              </article>
            )}
            {problems.map((t) => (
              <article key={t.key} className="y-row">
                <div className="y-rt">
                  <span className="y-t">
                    {t.label}: {t.value}
                  </span>
                  <StatusBadge tone={t.tone} label={TONE_LABEL[t.tone]} />
                </div>
                <p className="y-m">{t.detail}</p>
                <div className="y-acts">
                  <Link to={t.to} className="y-btn" data-variant="primary">
                    {OPEN_LABEL[t.key]}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="y-two">
        <div className="y-col">
          {providers !== undefined && (
            <section className="y-sec" aria-label="Model providers">
              <h2 className="y-h2">
                Model providers <span className="y-h2-n">today</span>
              </h2>
              {providers.length === 0 ? (
                <EmptyCard title="No model calls today">
                  Each model shows up here with its calls, failures, usual answer time and cost.
                </EmptyCard>
              ) : (
                <ProviderTable models={providers} />
              )}
              <p className="y-d">Usual answer: the median time of its calls that worked.</p>
            </section>
          )}
          <section className="y-sec" aria-label="Model errors">
            <h2 className="y-h2">
              Model errors <span className="y-h2-n">{errors7.models.length}</span>
            </h2>
            {costs.data !== undefined && (
              <p className="y-m">
                {formatRate(errors7.total.rate)} of {formatInt(errors7.total.calls)} calls failed in
                7 days · today {formatRate(errorsToday.total.rate)}
              </p>
            )}
            {th !== null && (
              <p className="y-m">
                Last 24 hours: {formatInt(th.turns)} turns · {formatInt(th.failed)} failed ·{' '}
                {formatInt(th.fallbacks)} answered by a fallback model
                {turns.data?.nextCursor !== null
                  ? ' (more than one page: counts are lower bounds)'
                  : ''}
              </p>
            )}
            {costs.isPending ? (
              <SkeletonRows rows={3} lines={1} tight label="Loading the model calls" />
            ) : costs.isError ? (
              <LoadFailed
                what="The costs"
                error={costs.error}
                onRetry={() => void costs.refetch()}
              />
            ) : errors7.models.length === 0 ? (
              <EmptyCard title="No model calls in 7 days">
                Every call to a model is counted here, with the ones that failed.
              </EmptyCard>
            ) : (
              <div className="y-card">
                <table className="y-tbl" data-stack="true">
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col" className="y-num-c">
                        Calls
                      </th>
                      <th scope="col" className="y-num-c">
                        Failed
                      </th>
                      <th scope="col" className="y-num-c">
                        Rate
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {errors7.models.slice(0, 8).map((m) => (
                      <tr key={m.model}>
                        <th scope="row" className="font-mono text-[12.5px] break-all">
                          {m.model}
                        </th>
                        <td className="y-num-c" data-l="Calls">
                          {formatInt(m.calls)}
                        </td>
                        <td className="y-num-c" data-l="Failed">
                          {formatInt(m.failed)}
                        </td>
                        <td
                          className={`y-num-c ${m.rate >= 0.05 ? 'text-bad-fg' : ''}`}
                          data-l="Rate"
                        >
                          {formatRate(m.rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <HealthActivitySection now={now} />
          <AnalysisExportPanel now={now} />
        </div>

        <div className="y-col">
          <section className="y-sec" aria-label="Budget">
            <h2 className="y-h2">Budget</h2>
            {cap !== null ? (
              <div className="y-card">
                <div className="y-pad flex flex-col gap-2">
                  <p>
                    <b className="y-big">{formatUsd(cap.spentUsd)}</b>{' '}
                    <span className="y-m">of {formatUsd(cap.capUsd)} today</span>
                  </p>
                  <Meter
                    fill={cap.capUsd > 0 ? cap.spentUsd / cap.capUsd : cap.spentUsd > 0 ? 1 : 0}
                    tone={cap.tone}
                    label="Today's spend of the daily cap"
                  />
                  {cap.percent !== null && (
                    <p className="y-d">{cap.percent} % of the daily budget used</p>
                  )}
                </div>
                {inner !== null && (
                  <div className="y-pad flex flex-col gap-2 border-t border-line">
                    <p>
                      <b className="y-big">{formatUsd(inner.spentUsd)}</b>{' '}
                      <span className="y-m">of {formatUsd(inner.capUsd)} for her inner life</span>
                    </p>
                    <Meter
                      fill={inner.fill}
                      tone={inner.tone}
                      label="Inner-life spend of its cap"
                    />
                    <p className="y-d">
                      Thinking, research and heartbeats
                      {inner.percent !== null ? ` · ${String(inner.percent)} %` : ''}
                    </p>
                  </div>
                )}
              </div>
            ) : status.isError ? (
              <LoadFailed what="The status" error={status.error} />
            ) : (
              <SkeletonRows rows={1} lines={2} label="Loading the budget" />
            )}
            <div className="y-line">
              <Link to="/settings" className="y-btn">
                Change the limits
              </Link>
              <Link to="/costs" className="y-link text-[13px]">
                See where the money goes
              </Link>
            </div>
          </section>

          <section className="y-sec" aria-label="Spend per day">
            <h2 className="y-h2">
              Spend per day <span className="y-h2-n">{span} days</span>
            </h2>
            <div className="y-card y-pad flex flex-col gap-2">
              <p className="y-m">
                {costs.data !== undefined
                  ? `${formatUsd(total)} in ${span} days · avg ${formatUsd(total / Number(span))} / day`
                  : costs.isError
                    ? 'The costs could not be read.'
                    : 'Loading…'}
              </p>
              <Bars
                label={`Spend per day, last ${span} days`}
                data={days.map((d) => ({
                  key: d.day,
                  value: d.usd,
                  label: d.label,
                  title: `${d.day}: ${formatUsd(d.usd)}`,
                  current: d.today,
                }))}
              />
            </div>
          </section>

          <section className="y-sec" aria-label="System">
            <h2 className="y-h2">
              System <span className="y-h2-n">{tiles.length}</span>
            </h2>
            <ul className="y-card">
              {tiles.map((t) => (
                <SystemTileView key={t.key} tile={t} />
              ))}
            </ul>
            <Link to="/jobs" className="y-link text-[13px]">
              All jobs
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
