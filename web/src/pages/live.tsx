import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { IconXCircle } from '../components/icons';
import { LaneChip, RunChip } from '../components/kit/chips';
import { RelTime } from '../components/kit/rel-time';
import { StatusBadge } from '../components/kit/status-badge';
import { AttentionList, useNeedsYou } from '../components/needs-you';
import { Card, MindPreview, RightNow } from '../components/right-now';
import { categoryInfo } from '../lib/activity-feed';
import { getJson } from '../lib/api';
import { isOffline } from '../lib/attention';
import { formatUptime, formatUsd } from '../lib/format';
import { capUse } from '../lib/health';
import {
  activeConversations,
  activityLine,
  frontTiles,
  liveLine,
  mergeTimeline,
  mindEventLine,
  thoughtLine,
  withMessages,
  type LiveConversation,
  type TimelineEntry,
} from '../lib/live';
import { useLiveStream } from '../lib/live-stream';
import { retryUnlessUnsupported } from '../lib/core-support';
import {
  conversationsSchema,
  frontsSchema,
  liveSourceLabel,
  mind2Keys,
  mindStimuliSchema,
} from '../lib/mind2';
import {
  FrontTileView,
  ModeControls,
  ServerConversationCard,
  StimuliCard,
} from '../components/live-monitor';
import { isMindUnsupported, mindKeys, thoughtsPageSchema, type MindEvent } from '../lib/mind';
import { useMindStream } from '../lib/mind-stream';
import { overviewHeadline, turnStats } from '../lib/overview';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { activityEntrySchema, pageSchema, turnSummarySchema } from '../lib/schemas';
import { useMindGraph, useNow } from '../lib/shell-data';
import { daysAgoStartIso } from '../lib/time';

const runHref = (runId: string): string => `/runs?run=${encodeURIComponent(runId)}`;

const LANE_TONE: Record<string, 'run' | 'warn' | 'quiet'> = { running: 'run', waiting: 'warn' };

function ConversationCard({ c, now }: { c: LiveConversation; now: number }) {
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <LaneChip lane={c.lane} laneName={c.laneName} />
        {c.people.length > 0 && <span className="text-muted">with {c.people.join(', ')}</span>}
        <span className="ml-auto text-muted">
          <RelTime iso={c.lastAt} now={now} />
        </span>
      </div>
      <ol className="mt-2 flex flex-col gap-1.5" aria-label={`Messages in ${c.laneName}`}>
        {c.messages.map((m) => (
          <li
            key={m.key}
            className={`max-w-[90%] rounded-lg px-2.5 py-1.5 text-[13px] break-words ${m.from === 'her' ? 'self-end bg-brand-soft' : 'self-start bg-raised'}`}
          >
            <span className="mr-1.5 text-[11.5px] font-semibold text-muted">
              {m.from === 'her' ? 'her' : (m.who ?? 'them')}
            </span>
            <span className="line-clamp-4 whitespace-pre-wrap">{m.text}</span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex justify-end">
        <Link to={runHref(c.lastRunId)} className="y-link text-[12px]">
          Open the run →
        </Link>
      </div>
    </li>
  );
}

function TimelineLine({ e, now }: { e: TimelineEntry; now: number }) {
  const label =
    e.source === 'activity'
      ? e.kind === 'activity'
        ? 'Activity'
        : categoryInfo(e.kind).label
      : e.source === 'thought'
        ? 'Thought'
        : liveSourceLabel(e.source);
  return (
    <li className="flex gap-3 border-b border-line py-2 last:border-b-0">
      <span className="w-14 shrink-0 text-right text-[11.5px] text-muted tabular-nums">
        <RelTime iso={e.at} now={now} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
          <span className="y-chip">{label}</span>
          {e.runId !== null && <RunChip runId={e.runId} to={runHref(e.runId)} />}
        </div>
        <p
          className={`mt-0.5 line-clamp-3 text-[13px] break-words ${e.source === 'thought' ? 'italic' : ''}`}
        >
          {e.text}
        </p>
      </div>
    </li>
  );
}

/**
 * Follows the live mind stream after the graph's last event, keeping the newest events as
 * timeline lines. Off while the graph is not loaded (or the core has no mind).
 */
function useLiveMindLines(enabled: boolean): { lines: TimelineEntry[]; live: boolean } {
  const graph = useMindGraph();
  const [lines, setLines] = useState<TimelineEntry[]>([]);
  const onEvent = useCallback((e: MindEvent) => {
    const line = mindEventLine(e);
    if (line !== null) setLines((prev) => [line, ...prev].slice(0, 50));
  }, []);
  const stream = useMindStream(enabled ? (graph.data?.lastEventId ?? null) : null, onEvent);
  return { lines, live: stream.status === 'live' };
}

/**
 * Live, the home page: is she well, which fronts she is on, the conversations of the last half
 * hour, what she is doing now and next, and one timeline of her activity and her thoughts. What
 * needs the owner and today's spend stay one glance away.
 */
export function LivePage() {
  const name = usePersonaName();
  const now = useNow(15_000);
  const status = useStatus();
  const needsYou = useNeedsYou();
  const since = daysAgoStartIso(now, 1);
  const turns = useQuery({
    queryKey: ['turns', 'live', since.slice(0, 10)],
    queryFn: ({ signal }) =>
      getJson('/api/v1/turns', pageSchema(turnSummarySchema), { since, limit: 200 }, signal),
    refetchInterval: 15_000,
  });
  const activity = useQuery({
    queryKey: ['recent-activity', 'live'],
    queryFn: ({ signal }) =>
      getJson('/api/v1/activity-log', pageSchema(activityEntrySchema), { limit: 30 }, signal),
    refetchInterval: 15_000,
  });
  const thoughts = useQuery({
    queryKey: mindKeys.thoughts,
    queryFn: ({ signal }) =>
      getJson('/api/v1/mind/thoughts', thoughtsPageSchema, { limit: 50 }, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
  });
  const liveStream = useLiveStream();
  // The old mind stream only where the core has no merged live timeline.
  const mindLive = useLiveMindLines(liveStream.status === 'unsupported');
  const fronts2 = useQuery({
    queryKey: mind2Keys.fronts,
    queryFn: ({ signal }) => getJson('/api/v1/fronts', frontsSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 15_000,
  });
  const conversations2 = useQuery({
    queryKey: mind2Keys.conversations,
    queryFn: ({ signal }) =>
      getJson('/api/v1/conversations', conversationsSchema, { active: 'true' }, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 15_000,
  });
  const stimuli = useQuery({
    queryKey: mind2Keys.stimuli,
    queryFn: ({ signal }) => getJson('/api/v1/mind/stimuli', mindStimuliSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 15_000,
  });

  const s = status.data;
  const offline = isOffline(status.error) && s === undefined;
  const cap = s !== undefined ? capUse(s.budget) : null;
  const stats =
    turns.data !== undefined
      ? turnStats(turns.data.items, turns.data.nextCursor !== null, now)
      : null;
  const conversations = turns.data !== undefined ? activeConversations(turns.data.items, now) : [];
  const fronts = s !== undefined ? frontTiles(s) : [];
  const serverConversations =
    conversations2.data !== undefined
      ? withMessages(conversations2.data.items, conversations)
      : null;
  const timeline = mergeTimeline([
    liveStream.events.map(liveLine),
    mindLive.lines,
    (activity.data?.items ?? []).map(activityLine),
    (thoughts.data?.items ?? []).slice(0, 20).map(thoughtLine),
  ]);
  const realAttention = needsYou.filter((i) => i.key !== 'offline');

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">
          {overviewHeadline(name, offline, realAttention.length)}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px]" aria-label="Status">
          {s !== undefined ? (
            <>
              <StatusBadge tone="ok" label="running" />
              <span className="y-chip">mode: {s.mode}</span>
              <span className="text-muted">up {formatUptime(s.uptimeSeconds)}</span>
              <span className="text-muted tabular-nums">
                · {s.running} running · {s.queued} queued · {s.pendingProactive} proactive pending ·{' '}
                {s.outboxPending} in the outbox
              </span>
              {cap !== null && (
                <Link to="/health" className="y-chip hover:border-line-strong">
                  <span
                    className={
                      cap.tone === 'bad' ? 'text-bad-fg' : cap.tone === 'warn' ? 'text-warn-fg' : ''
                    }
                  >
                    {formatUsd(cap.spentUsd)} of {formatUsd(cap.capUsd)} today
                  </span>
                </Link>
              )}
              {stats !== null && (
                <span className="text-muted">
                  · {stats.today.conversations}
                  {stats.complete ? '' : '+'} conversations, {stats.today.messages}
                  {stats.complete ? '' : '+'} messages today
                </span>
              )}
            </>
          ) : status.isPending ? (
            <span className="y-skeleton h-5 w-64" />
          ) : null}
        </div>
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

      {s !== undefined && <ModeControls mode={s.mode} initiative={s.initiative} now={now} />}

      {fronts2.data !== undefined && fronts2.data.items.length > 0 ? (
        <section aria-label="Fronts" className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {fronts2.data.items.map((f) => (
              <FrontTileView key={`${f.source}:${f.name ?? ''}`} f={f} now={now} />
            ))}
          </div>
          {!fronts2.data.live && (
            <p className="text-[11.5px] text-muted">
              The senses do not report here: read from the stored events of the last 7 days.
            </p>
          )}
        </section>
      ) : (
        fronts.length > 0 && (
          <section
            aria-label="Fronts"
            className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
          >
            {fronts.map((f) => (
              <div key={f.lane} className="y-card min-w-0 p-3">
                <div className="flex items-center justify-between gap-2">
                  <LaneChip lane={f.lane} laneName={f.laneName} />
                  <StatusBadge
                    tone={LANE_TONE[f.state] ?? 'quiet'}
                    label={f.state === 'running' ? 'active' : f.state}
                  />
                </div>
                <div className="mt-2 text-[12px] text-muted">
                  {f.lastMessageAt !== null ? (
                    <>
                      last message <RelTime iso={f.lastMessageAt} now={now} />
                    </>
                  ) : (
                    'no message in the last day'
                  )}
                  {f.queued > 0 && ` · ${String(f.queued)} waiting`}
                </div>
              </div>
            ))}
          </section>
        )
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,26rem)] 2xl:grid-cols-[minmax(0,1fr)_30rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card
            title="Conversations"
            sub={
              serverConversations !== null
                ? 'Active now (a message in the last 15 minutes)'
                : 'The last 30 minutes, newest first'
            }
            action={{ to: '/runs', label: 'All runs' }}
          >
            {serverConversations !== null ? (
              serverConversations.length === 0 ? (
                <p className="text-[13px] text-muted">No conversation in the last 15 minutes.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {serverConversations.map(({ c, messages }) => (
                    <ServerConversationCard key={c.lane} c={c} messages={messages} now={now} />
                  ))}
                </ul>
              )
            ) : turns.isPending ? (
              <div className="y-skeleton h-24 w-full" />
            ) : turns.isError ? (
              <p className="text-[13px] text-muted">{turns.error.message}</p>
            ) : conversations.length === 0 ? (
              <p className="text-[13px] text-muted">No conversation in the last 30 minutes.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {conversations.map((c) => (
                  <ConversationCard key={c.lane} c={c} now={now} />
                ))}
              </ul>
            )}
          </Card>
          {s !== undefined && (
            <RightNow status={s} now={now} lanes={false} title="Doing now and next" />
          )}
          {stimuli.data !== undefined && <StimuliCard data={stimuli.data} now={now} />}
          <Card
            title="Timeline"
            sub={
              liveStream.status === 'live'
                ? 'Her mind, steps, activity and messages · live'
                : mindLive.live
                  ? 'Her activity and her thoughts · the mind stream is live'
                  : 'Her activity and her thoughts'
            }
            action={{ to: '/activity', label: 'All activity' }}
          >
            {activity.isPending ? (
              <div className="flex flex-col gap-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="y-skeleton h-10 w-full" />
                ))}
              </div>
            ) : activity.isError && timeline.length === 0 ? (
              <p className="text-[13px] text-muted">{activity.error.message}</p>
            ) : timeline.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing yet. Her day shows up here.</p>
            ) : (
              <ol aria-label="Timeline">
                {timeline.map((e) => (
                  <TimelineLine key={e.key} e={e} now={now} />
                ))}
              </ol>
            )}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Needs you">
            {realAttention.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing needs you right now.</p>
            ) : (
              <AttentionList items={realAttention} />
            )}
          </Card>
          <MindPreview now={now} />
        </div>
      </div>
    </div>
  );
}
