import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { jobLabel } from '../components/jobs-view';
import { StatusBadge } from '../components/kit/status-badge';
import { LoadFailed } from '../components/kit/states';
import { FrontTileView } from '../components/live-monitor';
import { useMonitorRequest } from '../components/monitor-kit';
import { AnswerHead, Fold, Folds } from '../components/system-frame';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { dayBefore } from '../lib/costs';
import { answerTime, type CostModelRow } from '../lib/cost-kinds';
import { DOCTOR_ACTION, DOCTOR_RUN_PATH, groupChecks, latestDoctorRun } from '../lib/doctor';
import { formatInt, formatUsd } from '../lib/format';
import { failedJobs, formatRate, modelErrorRates, type SystemTile } from '../lib/health';
import { frontsSchema, mind2Keys, mindCapabilitiesSchema } from '../lib/mind2';
import { adminRequestListSchema, isOpenRequest } from '../lib/persona';
import { personaKeys } from '../lib/persona-queries';
import { wordLabel } from '../lib/runs';
import {
  costSummarySchema,
  jobSchema,
  pageSchema,
  type CostItem,
  type CostSummary,
} from '../lib/schemas';
import { useNow } from '../lib/shell-data';
import { daysAgoStartIso, relativeTime, todayStartIso } from '../lib/time';
import { DoctorRunView } from './doctor';
import { JobsPage } from './jobs';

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

/**
 * Health: the answer first ("Everything works", or what does not), "Run the doctor", then one fold
 * per part: the models, the connections, the background jobs, her tools and the doctor's checks.
 * A fold with a problem opens by itself; the rest stay folded.
 */
export function HealthPage() {
  const now = useNow(60_000);
  const qc = useQueryClient();
  const doctorReq = useMonitorRequest();
  const since = daysAgoStartIso(now, 6);
  const week = useQuery({
    queryKey: ['costs', 'health', since.slice(0, 10)],
    queryFn: async ({ signal }) => {
      const items: CostItem[] = [];
      let cursor: string | null = null;
      // A week of rows per role and model fits in a page or two; stop after five.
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
    refetchInterval: (q) => (q.state.data?.items.some(isOpenRequest) === true ? 5_000 : false),
  });
  const fronts = useQuery({
    queryKey: mind2Keys.fronts,
    queryFn: ({ signal }) => getJson('/api/v1/fronts', frontsSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 30_000,
  });
  const tools = useQuery({
    queryKey: mind2Keys.capabilities,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/capabilities', mindCapabilitiesSchema, {}, signal),
    retry: retryUnlessUnsupported,
  });
  useEffect(() => {
    if (doctorReq.phase === 'done' || doctorReq.phase === 'refused')
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [doctorReq.phase, qc]);

  const errors = modelErrorRates(week.data?.items ?? [], dayBefore(now, 0));
  const badModels = errors.models.filter((m) => m.calls >= 5 && m.rate >= 0.25);
  const failed = failedJobs(jobs.data?.items);
  const latest = doctor.data !== undefined ? latestDoctorRun(doctor.data.items) : null;
  const checks = groupChecks(latest?.result?.checks);
  const down = (fronts.data?.items ?? []).filter((f) => f.connected === false);
  const broken = (tools.data?.items ?? []).filter(
    (t) => t.failCount > 0 && t.lastError !== null && t.failCount >= t.okCount,
  );
  const problems = [
    ...badModels.map((m) => `${m.model} is failing`),
    ...down.map((f) => `${f.name ?? f.source} is not connected`),
    ...failed.map((j) => `${jobLabel(j.name)} failed`),
    ...broken.map((t) => `${t.name} fails`),
    ...checks.failed.map((c) => `${c.name} failed`),
  ];
  const checkedAt = latest?.result?.processedAt ?? null;

  return (
    <div className="y-page">
      <AnswerHead
        title={
          problems.length === 0
            ? 'Everything works'
            : problems.length === 1
              ? (problems[0] ?? '')
              : `${String(problems.length)} things do not work`
        }
        tone={problems.length === 0 ? 'ok' : 'bad'}
        sub={checkedAt !== null ? `Checked ${relativeTime(checkedAt, now)}` : undefined}
        action={
          doctorReq.phase === 'idle' || doctorReq.phase === 'done' ? (
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                doctorReq.send(DOCTOR_RUN_PATH, {});
              }}
            >
              Run the doctor
            </button>
          ) : (
            <span className="y-m" role="status">
              {doctorReq.phase === 'refused' ? 'Did not run' : 'Sending…'}
            </span>
          )
        }
      />

      <Folds>
        <Fold
          title="Models"
          state={badModels.length > 0 ? `${String(badModels.length)} failing` : 'all answering'}
          bad={badModels.length > 0}
        >
          {today.data?.byModel !== undefined && today.data.byModel.length > 0 && (
            <ProviderTable models={today.data.byModel} />
          )}
          {week.isError ? (
            <LoadFailed
              what="The model calls"
              error={week.error}
              onRetry={() => void week.refetch()}
            />
          ) : (
            errors.models.length > 0 && (
              <p className="y-m">
                {formatRate(errors.total.rate)} of {formatInt(errors.total.calls)} calls failed
                today
              </p>
            )
          )}
        </Fold>

        <Fold
          title="Connections"
          state={down.length > 0 ? `${String(down.length)} down` : 'all up'}
          bad={down.length > 0}
        >
          {fronts.data !== undefined && fronts.data.items.length > 0 ? (
            <ul className="y-card overflow-hidden" aria-label="Connections">
              {fronts.data.items.map((f) => (
                <FrontTileView key={`${f.source}:${f.name ?? ''}`} f={f} now={now} />
              ))}
            </ul>
          ) : (
            <p className="y-m">{fronts.isPending ? 'Loading…' : 'No connection reports.'}</p>
          )}
        </Fold>

        <Fold
          title="Jobs"
          state={failed.length > 0 ? `${String(failed.length)} failed` : 'all ran'}
          bad={failed.length > 0}
        >
          <JobsPage embedded />
        </Fold>

        {tools.data !== undefined && (
          <Fold
            title="Her tools"
            state={broken.length > 0 ? `${String(broken.length)} failing` : 'all work'}
            bad={broken.length > 0}
          >
            <ul className="y-card overflow-hidden" aria-label="Her tools">
              {tools.data.items.map((t) => (
                <li key={t.id} className="y-row" data-tight="true">
                  <div className="y-rt">
                    <span className="y-t">{t.name}</span>
                    <span className={`y-d ${broken.includes(t) ? 'text-bad-fg' : ''}`}>
                      {broken.includes(t)
                        ? 'fails'
                        : t.status === 'available'
                          ? 'works'
                          : wordLabel(t.status)}
                    </span>
                  </div>
                  {broken.includes(t) && t.lastError !== null && (
                    <p className="y-m">{t.lastError}</p>
                  )}
                </li>
              ))}
            </ul>
          </Fold>
        )}

        <Fold
          title="Doctor"
          state={
            latest === null
              ? 'not run yet'
              : checks.failed.length > 0
                ? `${String(checks.failed.length)} failed`
                : 'passed'
          }
          bad={checks.failed.length > 0}
          ok={latest !== null}
        >
          {latest !== null ? (
            <DoctorRunView request={latest} now={now} />
          ) : (
            <p className="y-m">{doctor.isPending ? 'Loading…' : 'Press “Run the doctor”.'}</p>
          )}
        </Fold>
      </Folds>
    </div>
  );
}
