import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Bars, Meter } from '../components/kit/charts';
import { Segmented } from '../components/kit/controls';
import { StatusBadge } from '../components/kit/status-badge';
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
import { daysAgoStartIso } from '../lib/time';

function Card({
  title,
  sub,
  action,
  children,
}: {
  title: string;
  sub?: ReactNode;
  action?: { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="y-card p-4" aria-label={title}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="y-card-title">{title}</h2>
          {sub !== undefined && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}
        </div>
        {action !== undefined && (
          <Link to={action.to} className="y-link shrink-0 text-[12.5px]">
            {action.label} →
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

const TONE_LABEL: Record<SystemTile['tone'], string> = {
  ok: 'fine',
  warn: 'look',
  bad: 'failing',
  quiet: 'unknown',
};

/** One system tile, linking to its page under Advanced › System (or Jobs). */
export function SystemTileView({ tile }: { tile: SystemTile }) {
  return (
    <Link
      to={tile.to}
      className="y-card block min-w-0 p-4 transition-colors hover:border-line-strong"
      aria-label={`${tile.label}: ${tile.value}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted">{tile.label}</span>
        <StatusBadge tone={tile.tone} label={TONE_LABEL[tile.tone]} />
      </div>
      <div className="mt-1.5 truncate text-[20px] leading-tight font-semibold tracking-tight">
        {tile.value}
      </div>
      <div className="mt-1.5 line-clamp-2 text-[12px] break-words text-muted">{tile.detail}</div>
    </Link>
  );
}

type Span = '7' | '30';

/**
 * Health: is the system well. Today's spend against the cap and the spend of the last 7 or 30
 * days, how often the models failed, and one tile per system part linking to its page. A monitor
 * only: what changes something (a backup, an update, a doctor run) stays on its own page.
 */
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

  return (
    <div className="flex max-w-6xl flex-col gap-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Health</h1>
        <p className="mt-0.5 text-[13px] text-muted">
          What it costs, how often the models fail, and how the system parts are. Everything that
          changes something stays on its own page.
        </p>
      </div>

      <section aria-label="System" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {tiles.map((t) => (
          <SystemTileView key={t.key} tile={t} />
        ))}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card
          title="Spend"
          sub={cap !== null ? capLine(cap) : status.isError ? 'The status could not be read.' : ''}
          action={{ to: '/costs', label: 'Costs in detail' }}
        >
          {cap !== null && (
            <div className="flex flex-col gap-1.5">
              <Meter
                fill={cap.capUsd > 0 ? cap.spentUsd / cap.capUsd : cap.spentUsd > 0 ? 1 : 0}
                tone={cap.tone}
                label="Today's spend of the daily cap"
              />
              {inner !== null && (
                <>
                  <div className="mt-2 text-[12px] text-muted">
                    Inner life: {formatUsd(inner.spentUsd)} of {formatUsd(inner.capUsd)}
                    {inner.percent !== null ? ` · ${String(inner.percent)} %` : ''}
                  </div>
                  <Meter fill={inner.fill} tone={inner.tone} label="Inner-life spend of its cap" />
                </>
              )}
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-[12px] text-muted">
              {costs.data !== undefined
                ? `${formatUsd(total)} in ${span} days · avg ${formatUsd(total / Number(span))} / day`
                : costs.isError
                  ? 'The costs could not be read.'
                  : 'Loading…'}
            </span>
            <Segmented<Span>
              label="Days shown"
              value={span}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
              ]}
              onChange={setSpan}
            />
          </div>
          <div className="mt-2">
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
        </Card>

        <Card
          title="Model errors"
          sub={
            costs.data !== undefined
              ? `${formatRate(errors7.total.rate)} of ${formatInt(errors7.total.calls)} calls failed in 7 days · today ${formatRate(errorsToday.total.rate)}`
              : undefined
          }
          action={{ to: '/runs', label: 'Runs' }}
        >
          {th !== null && (
            <p className="mb-3 text-[13px]">
              Last 24 hours: {formatInt(th.turns)} turns · {formatInt(th.failed)} failed ·{' '}
              {formatInt(th.fallbacks)} answered by a fallback model
              {turns.data?.nextCursor !== null
                ? ' (more than one page: counts are lower bounds)'
                : ''}
            </p>
          )}
          {errors7.models.length === 0 ? (
            <p className="text-[13px] text-muted">
              {costs.isError ? 'The costs could not be read.' : 'No model calls in 7 days.'}
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="y-table" data-density="dense">
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col" className="text-right">
                      Calls
                    </th>
                    <th scope="col" className="text-right">
                      Failed
                    </th>
                    <th scope="col" className="text-right">
                      Rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {errors7.models.slice(0, 8).map((m) => (
                    <tr key={m.model}>
                      <td className="font-mono text-[12px] break-all">{m.model}</td>
                      <td className="text-right tabular-nums">{formatInt(m.calls)}</td>
                      <td className="text-right tabular-nums">{formatInt(m.failed)}</td>
                      <td
                        className={`text-right tabular-nums ${m.rate >= 0.05 ? 'text-bad-fg' : ''}`}
                      >
                        {formatRate(m.rate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      <HealthActivitySection now={now} />
      <AnalysisExportPanel now={now} />
    </div>
  );
}
