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
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';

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
    <>
      <section className="y-sec" aria-label="Activity per hour">
        <h2 className="y-h2">
          Her loop, per hour <span className="y-h2-n">the last {data.hours.length} hours</span>
        </h2>
        {data.today !== undefined && data.today !== null && (
          <p className="y-m tabular-nums" aria-label="Today">
            Today ({data.today.day}):{' '}
            <span className="font-semibold text-fg">
              {formatInt(data.today.steps)} {data.today.steps === 1 ? 'step' : 'steps'}
            </span>
            {data.today.deferred > 0 && (
              <span>
                {' '}
                · {formatInt(data.today.deferred)} held back (night, pause or a moved wake)
              </span>
            )}
          </p>
        )}
        <div className="y-card y-pad grid gap-4 md:grid-cols-2 xl:grid-cols-3">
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
      </section>
      <section className="y-sec" aria-label="Background jobs">
        <h2 className="y-h2">
          Background jobs <span className="y-h2-n">7 days</span>
        </h2>
        {data.jobs.length === 0 ? (
          <EmptyCard title="No job ran">
            Her background jobs of the last week show up here.
          </EmptyCard>
        ) : (
          <div className="y-card">
            <table className="y-tbl" data-stack="true">
              <thead>
                <tr>
                  <th scope="col">Job</th>
                  <th scope="col" className="y-num-c">
                    Runs
                  </th>
                  <th scope="col" className="y-num-c">
                    Failed
                  </th>
                  <th scope="col">Last</th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.map((j) => (
                  <tr key={j.name}>
                    <th scope="row" className="font-mono text-[12.5px]">
                      {j.name}
                    </th>
                    <td className="y-num-c" data-l="Runs">
                      {formatInt(j.runs)}
                    </td>
                    <td
                      className={`y-num-c ${j.failures > 0 ? 'text-bad-fg' : ''}`}
                      data-l="Failed"
                    >
                      {formatInt(j.failures)}
                    </td>
                    <td className="text-[12.5px]">
                      {j.lastOutcome !== null && <StatusBadge word={j.lastOutcome} />}{' '}
                      {j.lastRunAt !== null && (
                        <RelTime iso={j.lastRunAt} now={now} className="text-muted" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="y-sec" aria-label="Doctor">
        <h2 className="y-h2">Doctor</h2>
        {data.doctor === null ? (
          <EmptyCard title="No doctor check yet">
            The last check of the system shows up here.
          </EmptyCard>
        ) : (
          <div className="y-card y-row">
            <div className="y-rt">
              <span className="y-t">
                {data.doctor.failed.length === 0 ? 'Every check passed' : 'Some checks failed'}
              </span>
              <StatusBadge
                tone={data.doctor.failed.length === 0 ? 'ok' : 'bad'}
                label={
                  data.doctor.failed.length === 0
                    ? `${String(data.doctor.passed)} passed`
                    : `${String(data.doctor.failed.length)} failed`
                }
              />
            </div>
            <p className="y-m">
              {data.doctor.automatic ? 'automatic, ' : 'from the web, '}
              <RelTime iso={data.doctor.at} now={now} />
            </p>
            {data.doctor.failed.length > 0 && (
              <p className="font-mono text-[12.5px] text-bad-fg">{data.doctor.failed.join(', ')}</p>
            )}
          </div>
        )}
      </section>
    </>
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
  if (q.isPending)
    return (
      <section className="y-sec" aria-label="Activity per hour">
        <h2 className="y-h2">Her loop, per hour</h2>
        <SkeletonRows rows={2} lines={2} label="Loading her loop per hour" />
      </section>
    );
  if (q.isError)
    return isRouteUnsupported(q.error) ? null : (
      <LoadFailed what="Her loop per hour" error={q.error} onRetry={() => void q.refetch()} />
    );
  return <HealthActivityView data={q.data} now={now} />;
}
