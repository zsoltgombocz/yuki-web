import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { Meter } from '../components/kit/charts';
import { RunChip } from '../components/kit/chips';
import { RelTime } from '../components/kit/rel-time';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { useNeedsYou } from '../components/needs-you';
import { Card, MindPreview, RightNowDetails } from '../components/right-now';
import { categoryInfo } from '../lib/activity-feed';
import { getJson } from '../lib/api';
import { isOffline } from '../lib/attention';
import { formatUsd } from '../lib/format';
import { capUse } from '../lib/health';
import { herState, nowWords } from '../lib/her-state';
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
  spanWords,
} from '../lib/mind2';
import {
  FrontTileView,
  MessageLines,
  ModeControls,
  ServerConversationCard,
  StimuliCard,
} from '../components/live-monitor';
import { isMindUnsupported, mindKeys, thoughtsPageSchema, type MindEvent } from '../lib/mind';
import { useMindStream } from '../lib/mind-stream';
import { turnStats } from '../lib/overview';
import { needsYouGroups, groupSummary, toneWord } from '../lib/needs-you';
import { kindInfo } from '../lib/runs';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { activityEntrySchema, pageSchema, turnSummarySchema, type Status } from '../lib/schemas';
import { useMindGraph, useNow } from '../lib/shell-data';
import { clockTime, daysAgoStartIso, exactTime, relativeTime } from '../lib/time';

const runHref = (runId: string): string => `/runs?run=${encodeURIComponent(runId)}`;

const LANE_TONE: Record<string, 'run' | 'warn' | 'quiet'> = { running: 'run', waiting: 'warn' };

function ConversationCard({ c, now }: { c: LiveConversation; now: number }) {
  return (
    <li className="y-row" data-tight="true" aria-label={c.laneName}>
      <div className="y-rt">
        <span className="y-t">
          {c.laneName}
          {c.people.length > 0 && (
            <span className="font-normal text-muted"> with {c.people.join(', ')}</span>
          )}
        </span>
        <span className="y-d whitespace-nowrap">
          <RelTime iso={c.lastAt} now={now} />
        </span>
      </div>
      <MessageLines messages={c.messages} label={`Messages in ${c.laneName}`} />
      <div className="y-acts">
        <Link to={runHref(c.lastRunId)} className="y-btn" data-size="sm" data-variant="ghost">
          Open the run
        </Link>
      </div>
    </li>
  );
}

/** One line of "What just happened": the time, what kind, the run, and the text. */
function TimelineLine({ e }: { e: TimelineEntry }) {
  const label =
    e.source === 'activity'
      ? e.kind === 'activity'
        ? 'Activity'
        : categoryInfo(e.kind).label
      : e.source === 'thought'
        ? 'Thought'
        : liveSourceLabel(e.source);
  return (
    <li className="y-fi">
      <time dateTime={e.at} title={exactTime(e.at)}>
        {clockTime(e.at)}
      </time>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b className="font-semibold">{label}</b>
          {e.runId !== null && <RunChip runId={e.runId} to={runHref(e.runId)} />}
        </p>
        <p className={`line-clamp-3 break-words ${e.source === 'thought' ? 'y-said' : 'text-fg'}`}>
          {e.source === 'thought' ? `“${e.text}”` : e.text}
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

/** "Needs you" on Live: one row per page with what waits there, the worst page first. */
function NeedsYouSummary({
  items,
  restingWord,
}: {
  items: ReturnType<typeof useNeedsYou>;
  restingWord: string | null;
}) {
  const groups = needsYouGroups(items);
  if (groups.length === 0)
    return (
      <EmptyCard title="Nothing waits for you">
        {restingWord ?? 'When something needs your decision, it shows up here first.'}
      </EmptyCard>
    );
  return (
    <ul className="y-card overflow-hidden">
      {groups.map((g) => {
        const sum = groupSummary(g);
        return (
          <li key={g.page} className="y-row" data-tight="true">
            <div className="y-rt">
              <Link to={sum.to} className="y-t">
                {sum.title}
              </Link>
              <span className="y-badge" data-tone={g.tone === 'info' ? undefined : g.tone}>
                {toneWord(g.tone)}
              </span>
            </div>
            <p className="y-m break-words">{sum.detail}</p>
          </li>
        );
      })}
    </ul>
  );
}

/** "Right now": her letter, her state and what she does, and her last thought in her voice. */
function NowCard({
  status,
  now,
  initial,
  thought,
}: {
  status: Status;
  now: number;
  initial: string;
  thought: { text: string; ts: string } | null;
}) {
  const w = nowWords(status, (k) => kindInfo(k).label);
  return (
    <div className="y-card">
      <div className="y-now">
        <span className="y-ava" data-size="lg" aria-hidden="true">
          {initial}
        </span>
        <div>
          <div className="y-line">
            <span className="y-badge" data-tone={w.tone === 'ok' ? undefined : w.tone}>
              {w.badge}
            </span>
            {w.since !== null && (
              <span className="y-d">for {spanWords(now - Date.parse(w.since))}</span>
            )}
          </div>
          <p className="y-big">{w.line}</p>
          {thought !== null && (
            <div className="y-voice">
              <p className="line-clamp-4">{thought.text}</p>
              <footer className="y-voice-foot">
                <span>her last thought, {relativeTime(thought.ts, now)}</span>
              </footer>
            </div>
          )}
        </div>
      </div>
      <details className="y-fold border-t border-line px-4 py-3">
        <summary>Details</summary>
        <div className="pt-3">
          <RightNowDetails status={status} now={now} lanes={false} />
        </div>
      </details>
    </div>
  );
}

/** Today's budget: what she spent against the daily cap, and her inner life's share. */
function BudgetSection({ status }: { status: Status }) {
  const cap = capUse(status.budget);
  const inner = status.budget.innerLife;
  return (
    <section className="y-sec" aria-label="Today's budget">
      <h2 className="y-h2">Today&apos;s budget</h2>
      <div className="y-card y-pad">
        <p className="flex items-baseline gap-2">
          <b className="y-big tabular-nums">{formatUsd(cap.spentUsd)}</b>
          {cap.capUsd > 0 && <span className="y-m">of {formatUsd(cap.capUsd)}</span>}
        </p>
        {cap.capUsd > 0 && (
          <Meter
            fill={cap.spentUsd / cap.capUsd}
            tone={cap.tone}
            label={`${String(cap.percent ?? 0)} percent of today's budget`}
          />
        )}
        {inner !== undefined && (
          <dl className="y-kv mt-2" data-num="true">
            <dt>Her inner life</dt>
            <dd>
              {formatUsd(inner.spentUsd)}
              {inner.capUsd > 0 && (
                <span className="text-muted"> of {formatUsd(inner.capUsd)}</span>
              )}
            </dd>
            <dt>Everything else</dt>
            <dd>{formatUsd(Math.max(0, cap.spentUsd - inner.spentUsd))}</dd>
          </dl>
        )}
      </div>
      <Link to="/costs" className="y-link text-[13px] font-normal">
        Costs by provider
      </Link>
    </section>
  );
}

/**
 * Live, the home page, after the design: what needs the owner (by page), then what she is doing
 * right now with her last thought, what just happened, the recent conversations, and beside them
 * today's budget, what she plans next and where she is. Her initiative and a picture of her mind
 * close the side column.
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
  const latest = thoughts.data?.items[0];
  const state = s !== undefined ? herState(s) : null;
  const restingWord =
    state === null
      ? null
      : state.word === 'Resting'
        ? 'She is resting.'
        : state.word === 'Thinking'
          ? 'She is busy with her own things.'
          : state.word === 'Paused'
            ? 'Her own initiative is paused.'
            : 'She is quiet.';
  const statsLine =
    stats !== null
      ? `${String(stats.today.conversations)}${stats.complete ? '' : '+'} conversations, ${String(stats.today.messages)}${stats.complete ? '' : '+'} messages today`
      : undefined;

  return (
    <div className="flex max-w-[1360px] flex-col gap-7">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Live</h1>
          <p className="y-sub">What {name} is doing right now.</p>
        </div>
      </div>

      {offline && (
        <LoadFailed
          what="What she is doing"
          error={
            new Error('yuki-core is not answering. Check the daemon on the host (yukictl status).')
          }
          onRetry={() => void status.refetch()}
        />
      )}

      <section className="y-sec" aria-label="Needs you">
        <h2 className="y-h2">
          Needs you
          {realAttention.length > 0 && <span className="y-h2-n">{realAttention.length}</span>}
        </h2>
        <NeedsYouSummary items={realAttention} restingWord={restingWord} />
      </section>

      <div className="y-two">
        <div className="y-col">
          <section className="y-sec" aria-label="Right now">
            <h2 className="y-h2">Right now</h2>
            {s !== undefined ? (
              <NowCard
                status={s}
                now={now}
                initial={name.charAt(0).toUpperCase()}
                thought={latest !== undefined ? { text: latest.text, ts: latest.ts } : null}
              />
            ) : status.isPending ? (
              <SkeletonRows rows={1} lines={3} label="Loading what she is doing" />
            ) : null}
          </section>

          <Card
            title="What just happened"
            sub={
              liveStream.status === 'live'
                ? 'Her mind, steps, activity and messages · live'
                : mindLive.live
                  ? 'Her activity and her thoughts · the mind stream is live'
                  : 'Her activity and her thoughts'
            }
            action={{ to: '/activity', label: 'All activity' }}
            bare
          >
            {activity.isPending && timeline.length === 0 ? (
              <SkeletonRows rows={5} lines={1} tight label="Loading what happened" />
            ) : activity.isError && timeline.length === 0 ? (
              <LoadFailed
                what="What happened"
                error={activity.error}
                onRetry={() => void activity.refetch()}
              />
            ) : timeline.length === 0 ? (
              <EmptyCard title="Nothing yet">Her day shows up here.</EmptyCard>
            ) : (
              <ol className="y-card y-feed overflow-hidden" aria-label="Timeline">
                {timeline.map((e) => (
                  <TimelineLine key={e.key} e={e} />
                ))}
              </ol>
            )}
          </Card>

          <Card
            title="Recent conversations"
            sub={
              (serverConversations !== null
                ? 'Active now (a message in the last 15 minutes)'
                : 'The last 30 minutes, newest first') +
              (statsLine !== undefined ? ` · ${statsLine}` : '')
            }
            action={{ to: '/runs', label: 'All runs' }}
            bare
          >
            {serverConversations !== null ? (
              serverConversations.length === 0 ? (
                <EmptyCard title="No conversation right now">
                  No message in the last 15 minutes.
                </EmptyCard>
              ) : (
                <ul className="y-card overflow-hidden">
                  {serverConversations.map(({ c, messages }) => (
                    <ServerConversationCard key={c.lane} c={c} messages={messages} now={now} />
                  ))}
                </ul>
              )
            ) : turns.isPending ? (
              <SkeletonRows rows={3} lines={1} tight label="Loading the conversations" />
            ) : turns.isError ? (
              <LoadFailed
                what="The conversations"
                error={turns.error}
                onRetry={() => void turns.refetch()}
              />
            ) : conversations.length === 0 ? (
              <EmptyCard title="No conversation right now">
                No message in the last 30 minutes.
              </EmptyCard>
            ) : (
              <ul className="y-card overflow-hidden">
                {conversations.map((c) => (
                  <ConversationCard key={c.lane} c={c} now={now} />
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="y-col">
          {s !== undefined ? (
            <BudgetSection status={s} />
          ) : status.isPending ? (
            <section className="y-sec">
              <h2 className="y-h2">Today&apos;s budget</h2>
              <SkeletonRows rows={1} lines={2} label="Loading today's budget" />
            </section>
          ) : null}

          {stimuli.data !== undefined && <StimuliCard data={stimuli.data} now={now} />}

          <section className="y-sec" aria-label="Where she is">
            <h2 className="y-h2">Where she is</h2>
            {fronts2.data !== undefined && fronts2.data.items.length > 0 ? (
              <>
                <ul className="y-card overflow-hidden" aria-label="Fronts">
                  {fronts2.data.items.map((f) => (
                    <FrontTileView key={`${f.source}:${f.name ?? ''}`} f={f} now={now} />
                  ))}
                </ul>
                {!fronts2.data.live && (
                  <p className="y-d">
                    The senses do not report here: read from the stored events of the last 7 days.
                  </p>
                )}
              </>
            ) : fronts.length > 0 ? (
              <ul className="y-card overflow-hidden" aria-label="Fronts">
                {fronts.map((f) => (
                  <li key={f.lane} className="y-row" data-tight="true">
                    <div className="y-line">
                      <span
                        className="y-state-dot"
                        data-tone={LANE_TONE[f.state] ?? 'quiet'}
                        aria-hidden="true"
                      />
                      <span className="font-medium">{f.laneName}</span>
                      <span className="y-d">{f.state === 'running' ? 'active' : f.state}</span>
                    </div>
                    <p className="y-d">
                      {f.lastMessageAt !== null ? (
                        <>
                          last message <RelTime iso={f.lastMessageAt} now={now} />
                        </>
                      ) : (
                        'no message in the last day'
                      )}
                      {f.queued > 0 && ` · ${String(f.queued)} waiting`}
                    </p>
                  </li>
                ))}
              </ul>
            ) : fronts2.isPending || status.isPending ? (
              <SkeletonRows rows={3} lines={1} tight label="Loading where she is" />
            ) : (
              <EmptyCard title="No sense reports yet" />
            )}
          </section>

          {s !== undefined && (
            <section className="y-sec" aria-label="Her initiative">
              <h2 className="y-h2">Her initiative</h2>
              <div className="y-card y-pad">
                <ModeControls mode={s.mode} initiative={s.initiative} now={now} />
              </div>
            </section>
          )}

          <MindPreview now={now} />
        </div>
      </div>
    </div>
  );
}
