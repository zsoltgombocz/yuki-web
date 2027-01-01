import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Meter } from '../components/kit/charts';
import { DetailDrawer } from '../components/kit/drawer';
import { ModeControls } from '../components/live-monitor';
import { IconCheck, IconChevron } from '../components/icons';
import { useMonitorRequest } from '../components/monitor-kit';
import { useHomeWaits } from '../components/use-home-waits';
import { DoneRow, WaitRow } from '../components/wait-row';
import { getJson } from '../lib/api';
import { isOffline } from '../lib/attention';
import { DOCTOR_RUN_PATH } from '../lib/doctor';
import { formatUsd } from '../lib/format';
import { browserClock } from '../lib/clock';
import { capUse } from '../lib/health';
import { nowWords } from '../lib/her-state';
import type { WaitItem } from '../lib/home-waits';
import { activityLine, liveLine, mergeTimeline, thoughtLine } from '../lib/live';
import { useLiveStream } from '../lib/live-stream';
import { isMindUnsupported, mindKeys, thoughtsPageSchema } from '../lib/mind';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { kindInfo } from '../lib/runs';
import { activityEntrySchema, pageSchema } from '../lib/schemas';
import { useNow } from '../lib/shell-data';
import { clockTime, exactTime } from '../lib/time';

/*
 * Home: is she OK, what is she doing, and what waits for you. One line of state (online, what
 * she is doing, today's spend of the budget), "Watch live" for the stream and her mode, then the
 * waiting lines with their actions in place. Nothing else unless something is wrong.
 */

/** How long a done line stays with its result before it goes. */
const DONE_SHOWN_MS = 4000;

/** The Live drawer: what she did and said, newest first, and her mode at the foot. */
function LiveDrawer({ onClose }: { onClose: () => void }) {
  const status = useStatus();
  const now = useNow(15_000);
  const live = useLiveStream();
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
  const lines = mergeTimeline([
    live.events.map(liveLine),
    (activity.data?.items ?? []).map(activityLine),
    (thoughts.data?.items ?? []).slice(0, 20).map(thoughtLine),
  ]).slice(0, 60);
  return (
    <DetailDrawer overlay copyLink={false} label="Live" onClose={onClose}>
      <header className="y-dh pr-[64px]">
        <h2 className="y-h1 text-[18px]">Live</h2>
      </header>
      <div className="y-db">
        {lines.length === 0 ? (
          <p className="y-m">{activity.isPending ? 'Loading…' : 'Nothing yet.'}</p>
        ) : (
          <ol aria-label="What she did">
            {lines.map((e) => (
              <li key={e.key} className="y-ev">
                <time dateTime={e.at} title={exactTime(e.at)}>
                  {clockTime(e.at)}
                </time>
                <p className={`break-words ${e.source === 'thought' ? 'y-said' : ''}`}>
                  {e.source === 'thought' ? `“${e.text}”` : e.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
      {status.data !== undefined && (
        <footer className="y-df flex-col items-start gap-2">
          <h3 className="text-[13px] font-semibold">Mode</h3>
          <ModeControls mode={status.data.mode} initiative={status.data.initiative} now={now} />
        </footer>
      )}
    </DetailDrawer>
  );
}

/** The state line: online or not, what she is doing, today's spend of the budget. */
function StateLine({ onLive }: { onLive: () => void }) {
  const status = useStatus();
  const name = usePersonaName();
  const doctor = useMonitorRequest();
  const s = status.data;
  if (isOffline(status.error) && s === undefined)
    return (
      <section className="y-st" aria-label="Her state">
        <div>
          <p className="y-st-who">
            <span className="y-state-dot" data-tone="bad" aria-hidden="true" />
            Offline
          </p>
          <h1 className="y-st-h">{name} stopped answering</h1>
          {doctor.phase === 'idle' ? (
            <button
              type="button"
              className="y-btn mt-3"
              onClick={() => {
                doctor.send(DOCTOR_RUN_PATH, {});
              }}
            >
              Run the doctor
            </button>
          ) : (
            <p className="y-st-who mt-3" role="status">
              {doctor.phase === 'done' ? 'The doctor ran: see Health.' : 'Sending…'}
            </p>
          )}
        </div>
      </section>
    );
  if (s === undefined)
    return (
      <section className="y-st" aria-label="Her state">
        <div>
          <p className="y-st-who">Loading…</p>
        </div>
      </section>
    );
  const words = nowWords(s, (k) => kindInfo(k).label);
  const cap = capUse(s.budget);
  return (
    <section className="y-st" aria-label="Her state">
      <div className="min-w-0">
        <p className="y-st-who">
          <span className="y-state-dot" data-tone="ok" aria-hidden="true" />
          Online
        </p>
        <h1 className="y-st-h">{words.line}</h1>
        <button type="button" className="y-st-open" onClick={onLive}>
          Watch live
          <IconChevron className="size-4" />
        </button>
      </div>
      <div className="y-st-spend">
        <p>
          <b>{formatUsd(cap.spentUsd)}</b> of {formatUsd(cap.capUsd)} today
        </p>
        <Meter
          fill={cap.capUsd > 0 ? cap.spentUsd / cap.capUsd : cap.spentUsd > 0 ? 1 : 0}
          tone={cap.tone}
          label="Today's spend of the daily budget"
        />
      </div>
    </section>
  );
}

export function HomePage() {
  const waits = useHomeWaits();
  const [live, setLive] = useState(false);
  // Lines just done keep their result a moment after they leave the list.
  const [done, setDone] = useState<Record<string, { item: WaitItem; word: string; at: number }>>(
    {},
  );
  const onDone = useCallback(
    (key: string, word: string) => {
      const item = waits.items.find((w) => w.key === key);
      if (item === undefined) return;
      setDone((d) => ({ ...d, [key]: { item, word, at: browserClock.now() } }));
    },
    [waits.items],
  );
  useEffect(() => {
    const keys = Object.keys(done);
    if (keys.length === 0) return;
    return browserClock.setTimer(() => {
      setDone((d) =>
        Object.fromEntries(
          Object.entries(d).filter(([, v]) => browserClock.now() - v.at < DONE_SHOWN_MS),
        ),
      );
    }, DONE_SHOWN_MS);
  }, [done]);
  const current = new Set(waits.items.map((w) => w.key));
  const gone = Object.entries(done).filter(([k]) => !current.has(k));
  const firstPost = waits.items.find((w) => w.act.kind === 'post')?.key;
  const shown = waits.items.length + gone.length;
  return (
    <div className="y-calm">
      <StateLine
        onLive={() => {
          setLive(true);
        }}
      />
      <section aria-label="Waits for you" className="flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">Waits for you</h2>
        {shown === 0 ? (
          <p className="y-allclear">
            <IconCheck className="size-5 text-ok-fg" />
            {waits.loading ? 'Loading…' : 'Nothing. You’re done.'}
          </p>
        ) : (
          <ul className="y-wl">
            {waits.items.map((w) => (
              <WaitRow key={w.key} item={w} initiallyOpen={w.key === firstPost} onDone={onDone} />
            ))}
            {gone.map(([k, v]) => (
              <DoneRow key={k} item={v.item} word={v.word} />
            ))}
          </ul>
        )}
      </section>
      {live && (
        <LiveDrawer
          onClose={() => {
            setLive(false);
          }}
        />
      )}
    </div>
  );
}
