import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ActivityFeed, laneNameMap } from '../components/activity-feed';
import { IconAlert, IconInfoDot, IconXCircle } from '../components/icons';
import { BalanceBar, Bars, Ring, Sparkline } from '../components/kit/charts';
import { JobChip, LaneChip, NodeChip, RunChip } from '../components/kit/chips';
import { RelTime } from '../components/kit/rel-time';
import { StatTile, Delta } from '../components/kit/stat-tile';
import { StatusBadge } from '../components/kit/status-badge';
import { getJson } from '../lib/api';
import { attentionItems, isOffline, stalePromises, type AttentionItem } from '../lib/attention';
import { formatInt, formatUptime, formatUsd } from '../lib/format';
import { isMindUnsupported, mindKeys, thoughtsOnDay, thoughtsPageSchema } from '../lib/mind';
import {
  constellation,
  heartbeatParts,
  jobLabel,
  laneRows,
  overviewHeadline,
  runnerClassLabel,
  runnerKindLabel,
  schedulerInfo,
  turnStats,
  weekSpend,
} from '../lib/overview';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { kindInfo } from '../lib/runs';
import {
  activityEntrySchema,
  costSummarySchema,
  pageSchema,
  turnSummarySchema,
  type RunnerJob,
  type Status,
} from '../lib/schemas';
import {
  useBackupStatus,
  useMindGraph,
  useNow,
  usePromiseList,
  useReleaseList,
} from '../lib/shell-data';
import { daysAgoStartIso, relativeTime } from '../lib/time';
import { TYPE_FILL_CLASS } from '../components/kit/node-colors';

function Card({
  title,
  sub,
  action,
  children,
  className,
}: {
  title: string;
  sub?: string;
  action?: { to: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`y-card p-4 ${className ?? ''}`} aria-label={title}>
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

const LANE_TONE: Record<string, 'run' | 'warn' | 'quiet'> = { running: 'run', waiting: 'warn' };

/**
 * The runner's queue (contract 2.25.0): the running background job first, then the waiting ones by
 * priority, each with its kind, priority class and how long ago it was queued. With the hourly
 * heartbeat there is no queue.
 */
export function RunnerQueue({
  scheduler,
  queue,
  now,
}: {
  scheduler: 'unified' | 'heartbeat' | undefined;
  queue: readonly RunnerJob[];
  now: number;
}) {
  if (queue.length === 0)
    return (
      <p className="mt-2.5 text-[13px] text-muted">
        {scheduler === 'heartbeat'
          ? 'No runner queue: the hourly heartbeat starts her work.'
          : 'Her own work: nothing queued.'}
      </p>
    );
  return (
    <div className="mt-2.5">
      <p className="text-[12px] text-muted">Her own work, in the order it runs</p>
      <ol className="mt-1 flex flex-col gap-1.5" aria-label="The runner's queue">
        {queue.map((j) => (
          <li key={j.key} className="flex flex-wrap items-center gap-2 text-[13px]">
            <StatusBadge
              tone={j.state === 'running' ? 'run' : 'quiet'}
              label={j.state === 'running' ? 'running' : 'waiting'}
            />
            <span className="font-medium">{runnerKindLabel(j.kind)}</span>
            <span className="y-chip" title="Priority: deadline, then project, then inner life">
              {runnerClassLabel(j.class)}
            </span>
            <span className="text-muted">· queued {relativeTime(j.submittedAt, now)}</span>
            {j.attempts > 0 && (
              <span className="text-muted" title="Put back after a conversation interrupted it">
                · restarted {j.attempts}×
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function RightNow({ status, now }: { status: Status; now: number }) {
  const busy = status.lanes.filter((l) => l.state !== 'idle');
  const rows = laneRows(status);
  const live = status.now;
  const showLast = live !== undefined;
  return (
    <Card title="Right now" action={{ to: '/activity', label: 'Open Activity' }}>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <StatusBadge tone="ok" label="daemon running" />
        <span className="text-muted">up {formatUptime(status.uptimeSeconds)}</span>
        <span className="y-chip">mode: {status.mode}</span>
        {live?.scheduler !== undefined && (
          <span className="y-chip" title={schedulerInfo(live.scheduler).title}>
            scheduler: {schedulerInfo(live.scheduler).label}
          </span>
        )}
        <span className="text-muted tabular-nums">
          {status.running} running · {status.queued} queued · {status.pendingProactive} proactive
          pending · {status.outboxPending} in the outbox
        </span>
      </div>
      {live !== undefined
        ? (live.running.length > 0 || live.jobRunning !== null || live.research !== null) && (
            <ul className="mt-2.5 flex flex-col gap-1.5" aria-label="What she is doing">
              {live.running.map((r) => (
                <li key={r.runId} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <StatusBadge tone="run" label={kindInfo(r.kind).label.toLowerCase()} />
                  {r.lane !== null || r.laneName !== '' ? (
                    <>
                      <span className="text-muted">in</span>
                      <LaneChip lane={r.lane} laneName={r.laneName} />
                    </>
                  ) : null}
                  <RunChip
                    runId={r.runId}
                    kind={r.kind}
                    to={`/runs?run=${encodeURIComponent(r.runId)}`}
                  />
                  <span className="text-muted">· since {relativeTime(r.since, now)}</span>
                </li>
              ))}
              {live.jobRunning !== null && (
                <li className="flex flex-wrap items-center gap-2 text-[13px]">
                  <StatusBadge tone="run" label="background job" />
                  <JobChip name={jobLabel(live.jobRunning)} backup={live.jobRunning === 'backup'} />
                </li>
              )}
              {live.research !== null && (
                <li className="flex flex-wrap items-center gap-2 text-[13px]">
                  <StatusBadge tone="run" label="researching" />
                  <NodeChip
                    id={live.research.nodeId}
                    title={live.research.title}
                    type="curiosity"
                  />
                </li>
              )}
            </ul>
          )
        : busy.length > 0 && (
            <ul className="mt-2.5 flex flex-col gap-1.5">
              {busy.map((l) => (
                <li key={l.lane} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <StatusBadge
                    tone={LANE_TONE[l.state] ?? 'quiet'}
                    label={l.state === 'running' ? 'working' : l.state}
                  />
                  <span className="text-muted">in</span>
                  <LaneChip lane={l.lane} laneName={l.laneName} />
                  {l.queued > 0 && <span className="text-muted">· {l.queued} waiting</span>}
                </li>
              ))}
            </ul>
          )}
      {live?.queue !== undefined && (
        <RunnerQueue scheduler={live.scheduler} queue={live.queue} now={now} />
      )}
      {rows.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <table className="y-table" data-density="dense">
            <thead>
              <tr>
                <th scope="col">Lane</th>
                <th scope="col">State</th>
                <th scope="col" className="text-right">
                  Queue
                </th>
                {showLast && (
                  <th scope="col" className="text-right">
                    Last message
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.lane}>
                  <td>
                    <LaneChip lane={l.lane} laneName={l.laneName} />
                  </td>
                  <td>
                    <StatusBadge
                      tone={LANE_TONE[l.state] ?? 'quiet'}
                      label={l.state === 'running' ? 'active' : l.state}
                    />
                  </td>
                  <td className="text-right tabular-nums">{l.queued}</td>
                  {showLast && (
                    <td className="text-right text-muted tabular-nums">
                      {l.lastMessageAt === null ? (
                        <span className="text-subtle">—</span>
                      ) : (
                        <RelTime iso={l.lastMessageAt} now={now} />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AttentionCard({ items }: { items: readonly AttentionItem[] }) {
  return (
    <Card title="Needs your attention">
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">Nothing needs you right now.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((i) => (
            <li key={i.key} className="y-attention" data-tone={i.tone}>
              <span className="mt-0.5 shrink-0 text-[var(--c-fg)]">
                {i.tone === 'bad' ? (
                  <IconXCircle className="size-4" />
                ) : i.tone === 'warn' ? (
                  <IconAlert className="size-4" />
                ) : (
                  <IconInfoDot className="size-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold">{i.title}</div>
                <div className="mt-0.5 text-[12px] text-muted">{i.detail}</div>
              </div>
              <Link
                to={i.to}
                className="shrink-0 text-[12.5px] font-semibold whitespace-nowrap text-[var(--c-fg)] hover:underline"
              >
                {i.action} →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MindPreview({ now }: { now: number }) {
  const graph = useMindGraph();
  const thoughts = useQuery({
    queryKey: mindKeys.thoughts,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { limit: 50 }, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
  });
  const unsupported =
    (graph.isError && isMindUnsupported(graph.error)) ||
    (thoughts.isError && isMindUnsupported(thoughts.error));
  const nodes = graph.data?.nodes ?? [];
  const W = 280;
  const H = 120;
  const stars = constellation(nodes, W, H);
  const at = new Map(stars.map((s) => [s.id, s]));
  const links = (graph.data?.edges ?? [])
    .map((e) => ({ a: at.get(e.from), b: at.get(e.to), id: e.id }))
    .filter((l) => l.a !== undefined && l.b !== undefined)
    .slice(0, 60);
  const latest = thoughts.data?.items[0];
  const today = thoughtsOnDay(thoughts.data?.items ?? [], now);
  return (
    <Card
      title="Mind"
      {...(graph.data !== undefined
        ? {
            sub: `${formatInt(nodes.length)} nodes · ${today} ${today === 1 ? 'thought' : 'thoughts'} today`,
          }
        : {})}
      action={{ to: '/mind', label: 'Open Mind' }}
    >
      {unsupported ? (
        <p className="text-[13px] text-muted">Her mind needs yuki-core 0.10.0 or later.</p>
      ) : graph.isError ? (
        <p className="text-[13px] text-muted">Her mind could not be read: {graph.error.message}</p>
      ) : (
        <>
          <Link
            to="/mind"
            aria-label="Open her mind"
            className="mind-stage block overflow-hidden rounded-lg"
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-32 w-full"
              role="img"
              aria-label={`${nodes.length} nodes`}
            >
              {links.map((l) =>
                l.a !== undefined && l.b !== undefined ? (
                  <line
                    key={l.id}
                    x1={l.a.x}
                    y1={l.a.y}
                    x2={l.b.x}
                    y2={l.b.y}
                    className="stroke-white/15"
                    strokeWidth="0.6"
                  />
                ) : null,
              )}
              {stars.map((s) => (
                <circle
                  key={s.id}
                  cx={s.x}
                  cy={s.y}
                  r={s.r}
                  className={TYPE_FILL_CLASS[s.type] ?? 'fill-cat-note'}
                />
              ))}
            </svg>
          </Link>
          {latest !== undefined ? (
            <div className="mt-3 rounded-lg border border-line bg-raised p-3">
              <div className="text-[11.5px] text-muted">
                Latest thought · {relativeTime(latest.ts, now)}
              </div>
              <p className="mt-1 line-clamp-3 text-[13px] italic break-words">“{latest.text}”</p>
            </div>
          ) : thoughts.isSuccess ? (
            <p className="mt-3 text-[12.5px] text-muted">No thoughts yet.</p>
          ) : null}
        </>
      )}
    </Card>
  );
}

function SpendWeek({ now, status }: { now: number; status: Status | undefined }) {
  const since = daysAgoStartIso(now, 6);
  const costs = useQuery({
    queryKey: ['costs', 'week', since.slice(0, 10)],
    queryFn: ({ signal }) =>
      getJson('/api/v1/costs', costSummarySchema, { since, limit: 200 }, signal),
  });
  const days = weekSpend(costs.data?.items ?? [], now);
  const total = days.reduce((s, d) => s + d.usd, 0);
  const daily = status?.budget.dailyUsd;
  return (
    <Card
      title="Spend this week"
      {...(costs.data !== undefined
        ? {
            sub: `${formatUsd(total)} · avg ${formatUsd(total / 7)} / day${daily !== undefined ? ` · budget ${formatUsd(daily)} / day` : ''}`,
          }
        : {})}
      action={{ to: '/costs', label: 'Costs' }}
    >
      {costs.isError ? (
        <p className="text-[13px] text-muted">Costs could not be read.</p>
      ) : (
        <Bars
          label="Spend per day, last 7 days"
          data={days.map((d) => ({
            key: d.day,
            value: d.usd,
            label: d.label,
            title: `${d.day}: ${formatUsd(d.usd)}`,
            current: d.today,
          }))}
        />
      )}
    </Card>
  );
}

/** The home page: is she OK, what is she doing, what does it cost, what needs a look. */
export function OverviewPage() {
  const name = usePersonaName();
  const now = useNow();
  const status = useStatus();
  const backup = useBackupStatus();
  const promises = usePromiseList();
  const releases = useReleaseList();
  const since = daysAgoStartIso(now, 1);
  const turns = useQuery({
    queryKey: ['turns', 'overview', since.slice(0, 10)],
    queryFn: ({ signal }) =>
      getJson('/api/v1/turns', pageSchema(turnSummarySchema), { since, limit: 200 }, signal),
    refetchInterval: 60_000,
  });
  const thoughts = useQuery({
    queryKey: mindKeys.thoughts,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { limit: 50 }, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
  });
  const recent = useQuery({
    queryKey: ['recent-activity'],
    queryFn: ({ signal }) =>
      getJson('/api/v1/activity-log', pageSchema(activityEntrySchema), { limit: 10 }, signal),
    refetchInterval: 30_000,
  });
  const offline = isOffline(status.error) && status.data === undefined;
  const items = attentionItems({
    status: status.data,
    statusError: status.error,
    backup: backup.data,
    promises: promises.data?.items,
    releases: releases.data,
    now,
  }).filter((i) => i.key !== 'offline');
  const s = status.data;
  const stats =
    turns.data !== undefined
      ? turnStats(turns.data.items, turns.data.nextCursor !== null, now)
      : null;
  const stale = stalePromises(promises.data?.items).length;
  const hb = s?.heartbeat;
  const latestThought = thoughts.data?.items[0];
  const thoughtsToday = thoughtsOnDay(thoughts.data?.items ?? [], now);
  const date = new Date(now).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  const plus = stats !== null && !stats.complete ? '+' : '';

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">
          {overviewHeadline(name, offline, items.length)}
        </h1>
        <p className="mt-0.5 text-[13px] text-muted">
          {date}
          {s !== undefined &&
            ` · online for ${formatUptime(s.uptimeSeconds)} · spent ${formatUsd(s.budget.spentUsd)} of today’s ${formatUsd(s.budget.dailyUsd)}`}
        </p>
      </div>

      {offline && (
        <div className="y-attention" data-tone="bad" role="alert">
          <IconXCircle className="mt-0.5 size-4 shrink-0 text-bad-fg" />
          <div className="text-[13px]">
            <div className="font-semibold">yuki-core is not answering</div>
            <div className="text-muted">
              The live status could not be read. Check the daemon on the host (
              <span className="font-mono">yukictl status</span>).
            </div>
          </div>
          <button
            type="button"
            className="y-btn ml-auto"
            data-size="sm"
            onClick={() => void status.refetch()}
          >
            Try again
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Today’s spend"
          to="/costs"
          value={s !== undefined ? formatUsd(s.budget.spentUsd) : '—'}
          {...(s !== undefined
            ? {
                sub: `of ${formatUsd(s.budget.dailyUsd)} budget · ${s.budget.dailyUsd > 0 ? Math.round((s.budget.spentUsd / s.budget.dailyUsd) * 100) : 0} %`,
                visual: (
                  <Ring
                    value={s.budget.spentUsd}
                    max={s.budget.dailyUsd}
                    label="Spent of today's budget"
                  />
                ),
              }
            : {})}
        />
        <StatTile
          label="Conversations"
          to="/runs"
          value={stats !== null ? `${stats.today.conversations}${plus}` : '—'}
          {...(stats !== null
            ? {
                sub: stats.complete ? (
                  <Delta
                    today={stats.today.conversations}
                    yesterday={stats.yesterday.conversations}
                  />
                ) : (
                  'today (more than one page)'
                ),
              }
            : {})}
        />
        <StatTile
          label="Messages sent"
          to="/runs"
          value={stats !== null ? `${stats.today.messages}${plus}` : '—'}
          {...(stats !== null
            ? {
                sub: stats.complete ? (
                  <Delta today={stats.today.messages} yesterday={stats.yesterday.messages} />
                ) : (
                  'today'
                ),
                visual: <Sparkline values={stats.slots} label="Messages sent today, by 3 hours" />,
              }
            : {})}
        />
        <StatTile
          label="Heartbeats · 24 h"
          to="/heartbeats"
          value={hb !== undefined ? hb.total : '—'}
          sub={
            hb !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <BalanceBar parts={heartbeatParts(hb)} label="Heartbeats by kind" />
                <span>
                  {hb.dominant === null
                    ? 'balanced'
                    : `${hb.dominant.kind} ${hb.dominant.percent} %`}
                </span>
              </div>
            ) : (
              'needs a newer yuki-core'
            )
          }
        />
        <StatTile
          label="Thoughts today"
          to="/mind"
          value={thoughts.data !== undefined ? thoughtsToday : '—'}
          sub={
            latestThought !== undefined
              ? `last one ${relativeTime(latestThought.ts, now)}`
              : thoughts.isError
                ? 'not available'
                : 'none yet'
          }
        />
        <StatTile
          label="Open promises"
          to="/promises"
          value={promises.data !== undefined ? promises.data.items.length : '—'}
          sub={
            stale > 0 ? (
              <StatusBadge tone="warn" label={`${stale} stale`} />
            ) : promises.isError ? (
              'not available'
            ) : (
              'none stale'
            )
          }
        />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,26rem)] 2xl:grid-cols-[minmax(0,1fr)_30rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {s !== undefined && <RightNow status={s} now={now} />}
          <Card title="Latest activity" action={{ to: '/activity', label: 'All activity' }}>
            {recent.isPending ? (
              <div className="flex flex-col gap-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="y-skeleton h-10 w-full" />
                ))}
              </div>
            ) : recent.isError ? (
              <p className="text-[13px] text-muted">{recent.error.message}</p>
            ) : recent.data.items.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing yet. Her day shows up here.</p>
            ) : (
              <div className="-mx-3">
                <ActivityFeed
                  items={recent.data.items}
                  now={now}
                  laneNames={laneNameMap(s?.lanes)}
                  runHref={(runId) => `/runs?run=${encodeURIComponent(runId)}`}
                />
              </div>
            )}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <AttentionCard items={items} />
          <MindPreview now={now} />
          <SpendWeek now={now} status={s} />
        </div>
      </div>
    </div>
  );
}
