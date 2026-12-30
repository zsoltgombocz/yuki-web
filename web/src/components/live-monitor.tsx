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
import { RelTime } from './kit/rel-time';
import { MonitorRequestStatus, nodeHref, useMonitorRequest } from './monitor-kit';

/*
 * The Live page's one-mind parts (contract 2.35.0): a row per sense with its health ("Where she
 * is"), the active conversations, what she plans next (her stimulus queue and her next wake), and
 * the controls that pause her own initiative or make her quiet (`mode_set`).
 */

/** One sense as a row of "Where she is": a dot, its name, and its state in words. */
export function FrontTileView({ f, now }: { f: FrontItem; now: number }) {
  const st = frontState(f);
  return (
    <li className="y-row" data-tight="true" aria-label={frontLabel(f)}>
      <div className="y-line">
        <span className="y-state-dot" data-tone={st.tone} aria-hidden="true" />
        <span className="font-medium">{frontLabel(f)}</span>
        <span className="y-d">{st.label}</span>
      </div>
      <p className="y-d">
        {f.lastEventAt !== null ? (
          <>
            last event <RelTime iso={f.lastEventAt} now={now} />
          </>
        ) : (
          'no event yet'
        )}
        {f.backlog !== null && f.backlog > 0 && ` · ${String(f.backlog)} waiting`}
      </p>
      {f.detail !== null && <p className="text-[12px] text-warn-fg">{f.detail}</p>}
    </li>
  );
}

/** Her last messages in a conversation: theirs plain, hers in her voice colour. */
export function MessageLines({
  messages,
  label,
}: {
  messages: readonly LiveMessage[];
  label: string;
}) {
  if (messages.length === 0) return null;
  return (
    <ol className="mt-1 flex flex-col gap-1" aria-label={label}>
      {messages.map((m) => (
        <li key={m.key} className="text-[13px] break-words">
          <span className="mr-1.5 text-[12px] font-semibold text-muted">
            {m.from === 'her' ? 'her' : (m.who ?? 'them')}
          </span>
          <span className={`line-clamp-4 whitespace-pre-wrap ${m.from === 'her' ? 'y-said' : ''}`}>
            {m.text}
          </span>
        </li>
      ))}
    </ol>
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
    <li className="y-row" data-tight="true" aria-label={c.laneName}>
      <div className="y-rt">
        <span className="y-t">
          {c.laneName}
          {names.length > 0 && (
            <span className="font-normal text-muted"> with {names.join(', ')}</span>
          )}
        </span>
        {c.visibility.kind === 'private' ? (
          <span className="y-badge" data-tone="warn" data-dot="false">
            private
          </span>
        ) : (
          <span className="y-d whitespace-nowrap">
            {c.lastSpeaker === 'yuki' ? 'she answered ' : 'they wrote '}
            <RelTime iso={c.lastMessageAt} now={now} />
          </span>
        )}
      </div>
      <p className="y-d">
        {c.kind}
        {c.lastMood !== null && ` · mood: ${c.lastMood}`} · {c.messages24h}{' '}
        {c.messages24h === 1 ? 'message' : 'messages'} in the last day
        {c.visibility.kind === 'private' && (
          <>
            {' · '}
            {c.lastSpeaker === 'yuki' ? 'she answered ' : 'they wrote '}
            <RelTime iso={c.lastMessageAt} now={now} />
          </>
        )}
      </p>
      <MessageLines messages={messages} label={`Messages in ${c.laneName}`} />
      {c.lastRunId !== null && (
        <div className="y-acts">
          <Link
            to={`/runs?run=${encodeURIComponent(c.lastRunId)}`}
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
          >
            Open the run
          </Link>
        </div>
      )}
    </li>
  );
}

/**
 * What she plans next: what runs now, her next wake and the stimuli waiting for her loop, as
 * rows. She can change her mind; these are plans, not a schedule.
 */
export function StimuliCard({ data, now }: { data: MindStimuli; now: number }) {
  return (
    <section className="y-sec" aria-label="What she plans next">
      <h2 className="y-h2">What she plans next</h2>
      {!data.available ? (
        <div className="y-card y-pad y-m">Her loop does not run in this process.</div>
      ) : (
        <>
          <ul className="y-card overflow-hidden">
            {data.running !== null && (
              <li className="y-row" data-tight="true">
                <div className="y-rt">
                  <span>Working on {data.running.kind.replaceAll('_', ' ')}</span>
                  <span className="y-badge" data-tone="run">
                    now
                  </span>
                </div>
                <p className="y-d">for {spanWords(now - Date.parse(data.running.startedAt))}</p>
              </li>
            )}
            {data.pending.map((s) => (
              <li key={s.key} className="y-row" data-tight="true">
                <div className="y-rt">
                  <span className="break-words">{s.summary ?? s.kind.replaceAll('_', ' ')}</span>
                  <span className="y-d whitespace-nowrap">{whenWords(s.dueAt, now)}</span>
                </div>
                <p className="y-d">
                  {s.kind.replaceAll('_', ' ')} · p{s.priority}
                  {s.nodeId !== null && (
                    <>
                      {' · '}
                      <Link to={nodeHref(s.nodeId)} title={s.nodeId} className="text-brand-fg">
                        open its node
                      </Link>
                    </>
                  )}
                </p>
              </li>
            ))}
            <li className="y-row" data-tight="true">
              {data.nextWake !== null ? (
                <>
                  <div className="y-rt">
                    <span>Next wake {whenWords(data.nextWake.at, now)}</span>
                  </div>
                  <p className="y-d break-words">{data.nextWake.why}</p>
                </>
              ) : (
                <span className="y-m">No wake scheduled.</span>
              )}
            </li>
          </ul>
          <p className="y-d">
            {data.pending.length === 0 && data.running === null
              ? 'Nothing waits for her loop. '
              : ''}
            She can change her mind. These are plans, not a schedule.
          </p>
        </>
      )}
    </section>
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
        <span className="y-d">Pausing stops her own initiative; replies still go.</span>
      </div>
      <MonitorRequestStatus req={req} />
    </div>
  );
}
