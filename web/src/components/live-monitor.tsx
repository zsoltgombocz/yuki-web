import { Link } from 'react-router';
import {
  frontLabel,
  frontState,
  momentWords,
  spanWords,
  whenWords,
  type ConversationItem,
  type FrontItem,
  type MindStimuli,
} from '../lib/mind2';
import { modeSetBody, MONITOR_PATHS } from '../lib/monitor-actions';
import type { LiveMessage } from '../lib/live';
import type { Initiative } from '../lib/schemas';
import { LaneChip } from './kit/chips';
import { RelTime } from './kit/rel-time';
import { StatusBadge } from './kit/status-badge';
import { MonitorRequestStatus, nodeHref, useMonitorRequest } from './monitor-kit';
import { Card } from './right-now';

/*
 * The Live page's one-mind cards (contract 2.35.0): a tile per sense with its health, the
 * active conversations, what waits in her stimulus queue and her next wake, and the controls
 * that pause her own initiative or make her quiet (`mode_set`).
 */

/** One sense as a tile. */
export function FrontTileView({ f, now }: { f: FrontItem; now: number }) {
  const st = frontState(f);
  return (
    <div className="y-card min-w-0 p-3" aria-label={frontLabel(f)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-semibold">{frontLabel(f)}</span>
        <StatusBadge tone={st.tone} label={st.label} />
      </div>
      <div className="mt-2 text-[12px] text-muted">
        {f.lastEventAt !== null ? (
          <>
            last event <RelTime iso={f.lastEventAt} now={now} />
          </>
        ) : (
          'no event yet'
        )}
        {f.backlog !== null && f.backlog > 0 && ` · ${String(f.backlog)} waiting`}
      </div>
      {f.detail !== null && <div className="mt-1 text-[12px] text-warn-fg">{f.detail}</div>}
    </div>
  );
}

/** One active conversation from the server, with its last messages (the core's or the turns'). */
export function ServerConversationCard({
  c,
  messages,
  now,
}: {
  c: ConversationItem;
  messages: readonly LiveMessage[];
  now: number;
}) {
  const names = c.people.map((p) => p.name ?? p.id);
  return (
    <li className="rounded-lg border border-line p-3" aria-label={c.laneName}>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <LaneChip lane={c.lane} laneName={c.laneName} />
        {names.length > 0 && <span className="text-muted">with {names.join(', ')}</span>}
        <span className="y-chip">{c.kind}</span>
        {c.lastMood !== null && <span className="y-chip">mood: {c.lastMood}</span>}
        <span className="ml-auto text-muted">
          {c.lastSpeaker === 'yuki' ? 'she answered ' : 'they wrote '}
          <RelTime iso={c.lastMessageAt} now={now} />
        </span>
      </div>
      <p className="mt-1 text-[12px] text-muted tabular-nums">
        {c.messages24h} {c.messages24h === 1 ? 'message' : 'messages'} in the last day
      </p>
      {messages.length > 0 && (
        <ol className="mt-2 flex flex-col gap-1.5" aria-label={`Messages in ${c.laneName}`}>
          {messages.map((m) => (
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
      )}
      {c.lastRunId !== null && (
        <div className="mt-2 flex justify-end">
          <Link to={`/runs?run=${encodeURIComponent(c.lastRunId)}`} className="y-link text-[12px]">
            Open the run →
          </Link>
        </div>
      )}
    </li>
  );
}

/** The stimulus queue, what runs now and her next wake. */
export function StimuliCard({ data, now }: { data: MindStimuli; now: number }) {
  return (
    <Card title="Next" sub="What waits for her loop">
      {!data.available ? (
        <p className="text-[13px] text-muted">Her loop does not run in this process.</p>
      ) : (
        <div className="flex flex-col gap-2 text-[13px]">
          <p>
            {data.running !== null ? (
              <>
                Working on <span className="y-chip">{data.running.kind.replaceAll('_', ' ')}</span>{' '}
                for {spanWords(now - Date.parse(data.running.startedAt))}
              </>
            ) : (
              <span className="text-muted">Nothing runs right now.</span>
            )}
          </p>
          <p>
            {data.nextWake !== null ? (
              <>
                Next wake {whenWords(data.nextWake.at, now)}:{' '}
                <span className="text-muted">{data.nextWake.why}</span>
              </>
            ) : (
              <span className="text-muted">No wake scheduled.</span>
            )}
          </p>
          {data.pending.length === 0 ? (
            <p className="text-muted">The queue is empty.</p>
          ) : (
            <ol className="flex flex-col gap-1" aria-label="Stimulus queue">
              {data.pending.map((s) => (
                <li key={s.key} className="flex flex-wrap items-baseline gap-2 text-[12.5px]">
                  <span className="y-chip">{s.kind.replaceAll('_', ' ')}</span>
                  <span className="text-muted">p{s.priority}</span>
                  <span className="text-muted">{whenWords(s.dueAt, now)}</span>
                  {s.summary !== null && <span className="break-words">{s.summary}</span>}
                  {s.nodeId !== null && (
                    <Link to={nodeHref(s.nodeId)} title={s.nodeId} className="text-brand-fg">
                      open its node
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}

/** What the initiative line says: paused (until when) and quiet, or running. */
export function initiativeWords(i: Initiative, now: number): string {
  const parts: string[] = [];
  if (i.paused)
    parts.push(
      i.until !== null
        ? `Her initiative is paused until ${momentWords(Date.parse(i.until), now)} (${whenWords(i.until, now)})`
        : 'Her initiative is paused until you resume it',
    );
  else parts.push('Her initiative runs');
  if (i.quiet) parts.push('she is quiet: no message of her own goes');
  return `${parts.join('; ')}.`;
}

/**
 * Pause or resume her own initiative, and quiet mode for an hour or back to private. With the
 * core's `initiative` (2.35.0) it shows the current pause and quiet state and offers Resume only
 * while paused; an older core gets both buttons.
 */
export function ModeControls({
  mode,
  initiative,
  now,
}: {
  mode: string | null;
  initiative?: Initiative | undefined;
  now: number;
}) {
  const req = useMonitorRequest();
  const send = (body: ReturnType<typeof modeSetBody>): void => {
    req.send(MONITOR_PATHS.mode, body);
  };
  const paused = initiative?.paused;
  const quiet = initiative !== undefined ? initiative.quiet : mode === 'quiet';
  return (
    <div className="flex flex-col gap-1.5">
      {initiative !== undefined && (
        <p
          className={`text-[12.5px] ${initiative.paused || initiative.quiet ? 'text-warn-fg' : 'text-muted'}`}
          aria-label="Initiative state"
        >
          {initiativeWords(initiative, now)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Her initiative">
        {paused !== true && (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={req.busy}
            onClick={() => {
              send(modeSetBody({ paused: true, minutes: 60 }));
            }}
          >
            Pause 1 h
          </button>
        )}
        {paused !== false && (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={req.busy}
            onClick={() => {
              send(modeSetBody({ paused: false }));
            }}
          >
            Resume
          </button>
        )}
        {quiet ? (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={req.busy}
            onClick={() => {
              send(modeSetBody({ mode: 'private' }));
            }}
          >
            End quiet
          </button>
        ) : (
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={req.busy}
            onClick={() => {
              send(modeSetBody({ mode: 'quiet', minutes: 60 }));
            }}
          >
            Quiet 1 h
          </button>
        )}
        <span className="text-[11.5px] text-muted">
          Pausing stops her own initiative; replies still go.
        </span>
      </div>
      <MonitorRequestStatus req={req} />
    </div>
  );
}
