import { useQuery } from '@tanstack/react-query';
import { getJson } from '../lib/api';
import { isRouteUnsupported, retryUnlessUnsupported } from '../lib/core-support';
import { formatInt, formatUsd } from '../lib/format';
import {
  activityTotals,
  healthActivitySchema,
  mind2Keys,
  type ActivityHour,
  type HealthActivity,
} from '../lib/mind2';
import { Bars } from './kit/charts';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { ErrorState } from './ui';

/*
 * Health's activity of the one mind (`GET /health/activity`, contract 2.35.0): steps, steps that
 * called a model, model calls, model errors and cost per hour of the last day; the history of
 * every background job over a week; the last doctor check the daemon knows of; and today's step
 * count (a number to watch, not a cap) when the core sends it.
 */

const SERIES: { key: keyof Omit<ActivityHour, 'hour'>; label: string; money?: boolean }[] = [
  { key: 'steps', label: 'Steps' },
  { key: 'llmSteps', label: 'Steps with a model' },
  { key: 'llmCalls', label: 'Model calls' },
  { key: 'llmErrors', label: 'Model errors' },
  { key: 'costUsd', label: 'Cost', money: true },
];

function hourLabel(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

/** The activity section for a loaded document. */
export function HealthActivityView({ data, now }: { data: HealthActivity; now: number }) {
  const totals = activityTotals(data.hours);
  const last = data.hours.length - 1;
  return (
    <section className="y-card flex flex-col gap-4 p-4" aria-label="Activity per hour">
      <header>
        <h2 className="y-card-title">Her loop, per hour</h2>
        <p className="mt-0.5 text-[12px] text-muted">The last {data.hours.length} hours</p>
        {data.today !== undefined && data.today !== null && (
          <p className="mt-1 text-[12.5px] tabular-nums" aria-label="Today">
            Today ({data.today.day}):{' '}
            <span className="font-semibold">
              {formatInt(data.today.steps)} {data.today.steps === 1 ? 'step' : 'steps'}
            </span>
            {data.today.deferred > 0 && (
              <span className="text-muted">
                {' '}
                · {formatInt(data.today.deferred)} held back (night, pause or a moved wake)
              </span>
            )}
          </p>
        )}
      </header>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {SERIES.map((s) => (
          <div key={s.key} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="text-muted">{s.label}</span>
              <span
                className={`font-semibold tabular-nums ${s.key === 'llmErrors' && totals.llmErrors > 0 ? 'text-bad-fg' : ''}`}
              >
                {s.money === true ? formatUsd(totals[s.key]) : formatInt(totals[s.key])}
              </span>
            </div>
            <Bars
              label={`${s.label} per hour`}
              data={data.hours.map((h, i) => ({
                key: h.hour,
                value: h[s.key],
                label: i % 6 === 0 ? hourLabel(h.hour) : '',
                title: `${hourLabel(h.hour)}: ${s.money === true ? formatUsd(h[s.key]) : formatInt(h[s.key])}`,
                current: i === last,
              }))}
            />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <h3 className="mb-1 text-[12.5px] font-semibold">Background jobs (7 days)</h3>
          {data.jobs.length === 0 ? (
            <p className="text-[12.5px] text-muted">No job ran.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="y-table" data-density="dense">
                <thead>
                  <tr>
                    <th scope="col">Job</th>
                    <th scope="col" className="text-right">
                      Runs
                    </th>
                    <th scope="col" className="text-right">
                      Failed
                    </th>
                    <th scope="col">Last</th>
                  </tr>
                </thead>
                <tbody>
                  {data.jobs.map((j) => (
                    <tr key={j.name}>
                      <td className="font-mono text-[12px]">{j.name}</td>
                      <td className="text-right tabular-nums">{formatInt(j.runs)}</td>
                      <td
                        className={`text-right tabular-nums ${j.failures > 0 ? 'text-bad-fg' : ''}`}
                      >
                        {formatInt(j.failures)}
                      </td>
                      <td className="text-[12px]">
                        {j.lastOutcome !== null && <StatusBadge word={j.lastOutcome} />}{' '}
                        {j.lastRunAt !== null && <RelTime iso={j.lastRunAt} now={now} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div aria-label="Doctor">
          <h3 className="mb-1 text-[12.5px] font-semibold">Doctor</h3>
          {data.doctor === null ? (
            <p className="text-[12.5px] text-muted">No doctor check known yet.</p>
          ) : (
            <div className="flex flex-col gap-1 text-[12.5px]">
              <span>
                <StatusBadge
                  tone={data.doctor.failed.length === 0 ? 'ok' : 'bad'}
                  label={
                    data.doctor.failed.length === 0
                      ? `${String(data.doctor.passed)} passed`
                      : `${String(data.doctor.failed.length)} failed`
                  }
                />{' '}
                <span className="text-muted">
                  {data.doctor.automatic ? 'automatic, ' : 'from the web, '}
                  <RelTime iso={data.doctor.at} now={now} />
                </span>
              </span>
              {data.doctor.failed.length > 0 && (
                <span className="font-mono text-[12px] text-bad-fg">
                  {data.doctor.failed.join(', ')}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** The activity section, read from the core; nothing on a core without the route. */
export function HealthActivitySection({ now }: { now: number }) {
  const q = useQuery({
    queryKey: mind2Keys.activity(24),
    queryFn: ({ signal }) =>
      getJson('/api/v1/health/activity', healthActivitySchema, { hours: 24, days: 7 }, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 5 * 60_000,
  });
  if (q.isPending) return <div className="y-skeleton h-40 w-full" />;
  if (q.isError)
    return isRouteUnsupported(q.error) ? null : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  return <HealthActivityView data={q.data} now={now} />;
}
