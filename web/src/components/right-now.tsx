import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { getJson } from '../lib/api';
import { formatInt, formatUptime } from '../lib/format';
import { isMindUnsupported, mindKeys, thoughtsOnDay, thoughtsPageSchema } from '../lib/mind';
import {
  constellation,
  jobLabel,
  laneRows,
  runnerClassLabel,
  runnerKindLabel,
  schedulerInfo,
} from '../lib/overview';
import { kindInfo } from '../lib/runs';
import type { RunnerJob, Status } from '../lib/schemas';
import { useMindGraph } from '../lib/shell-data';
import { relativeTime } from '../lib/time';
import { JobChip, LaneChip, NodeChip, RunChip } from './kit/chips';
import { TYPE_FILL_CLASS } from './kit/node-colors';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';

/*
 * The cards the Live page is built from that describe her right now: what runs, what waits in
 * the runner's queue, and a small picture of her mind.
 */

/**
 * A titled section with an optional link to the page behind it (on the heading's right), one line
 * under the title, and its content in a card.
 */
export function Card({
  title,
  sub,
  action,
  children,
  className,
  bare = false,
}: {
  title: string;
  sub?: string;
  action?: { to: string; label: string };
  children: ReactNode;
  className?: string;
  /** The content draws its own card (rows); otherwise it sits in a padded card. */
  bare?: boolean;
}) {
  return (
    <section className={`y-sec ${className ?? ''}`} aria-label={title}>
      <h2 className="y-h2">
        {title}
        {action !== undefined && (
          <Link to={action.to} className="y-link ml-auto shrink-0 text-[13px] font-normal">
            {action.label}
          </Link>
        )}
      </h2>
      {sub !== undefined && <p className="y-d -mt-1">{sub}</p>}
      {bare ? children : <div className="y-card y-pad">{children}</div>}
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
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * What she is doing now and next: runs in flight, the background job, the research, the runner's
 * queue and (unless `lanes` is false) the lanes with their queue and last message.
 */
export function RightNow({
  status,
  now,
  lanes = true,
  title = 'Right now',
}: {
  status: Status;
  now: number;
  lanes?: boolean;
  title?: string;
}) {
  return (
    <Card title={title} action={{ to: '/activity', label: 'Open Activity' }}>
      <RightNowDetails status={status} now={now} lanes={lanes} />
    </Card>
  );
}

/**
 * The inside of {@link RightNow}: the daemon line, what runs, the runner's queue and the lanes
 * (Live folds it under "Details" of her state).
 */
export function RightNowDetails({
  status,
  now,
  lanes = true,
}: {
  status: Status;
  now: number;
  lanes?: boolean;
}) {
  const busy = status.lanes.filter((l) => l.state !== 'idle');
  const rows = laneRows(status);
  const live = status.now;
  const showLast = live !== undefined;
  return (
    <div>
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
      {lanes && rows.length > 0 && (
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
    </div>
  );
}

/** A small picture of her mind and her latest thought, linking to the Mind page. */
export function MindPreview({ now }: { now: number }) {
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
      title="Her mind"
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
            title="Her mind keeps its dark stage in both themes"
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
            <div className="y-voice mt-3">
              <p className="line-clamp-3">{latest.text}</p>
              <footer className="y-voice-foot">
                <span>Latest thought · {relativeTime(latest.ts, now)}</span>
              </footer>
            </div>
          ) : thoughts.isSuccess ? (
            <p className="mt-3 text-[12.5px] text-muted">No thoughts yet.</p>
          ) : null}
        </>
      )}
    </Card>
  );
}
