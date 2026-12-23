import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { TalkAvatar } from '../components/talk-avatar';
import { ApiError, errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { browserClock } from '../lib/clock';
import { readSse } from '../lib/sse';
import {
  FALLBACK_PROFILE,
  INITIAL_AVATAR,
  TALK_MIN_CORE,
  addMessage,
  latestReply,
  parseTalkEvent,
  reduceStage,
  stageProfileSchema,
  talkAcceptedSchema,
  talkHistorySchema,
  type AvatarModel,
  type StageProfile,
  type TalkMessage,
} from '../lib/talk';

/** Why the page cannot work with this core, or null. */
function unavailable(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null;
  if (e.status === 404) return `The talk page needs ${TALK_MIN_CORE}.`;
  if (e.status === 503)
    return 'The talk page is off. Turn it on with web_chat.enabled: true in the Settings page.';
  return null;
}

/**
 * The talk page: her avatar full screen, the subtitle of her latest reply, a short scrollback
 * and a text box. Her replies and the avatar's signals come live from the core.
 */
export function TalkPage() {
  const { csrfToken } = useAuth();
  const [messages, setMessages] = useState<TalkMessage[]>([]);
  const [profile, setProfile] = useState<StageProfile>(FALLBACK_PROFILE);
  const [problem, setProblem] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const avatar = useRef<AvatarModel>(INITIAL_AVATAR);
  const model = useCallback(() => avatar.current, []);

  useEffect(() => {
    const controller = new AbortController();
    getJson('/api/v1/talk/history', talkHistorySchema, undefined, controller.signal).then(
      (h) => {
        setMessages((now) => h.items.reduce((list, m) => addMessage(list, m), now));
      },
      (e: unknown) => {
        if (!controller.signal.aborted) setProblem(unavailable(e) ?? errorMessage(e));
      },
    );
    getJson('/api/v1/talk/stage-profile', stageProfileSchema, undefined, controller.signal).then(
      setProfile,
      () => {
        // The calm fallback stays.
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (problem !== null) return;
    const controller = new AbortController();
    let attempt = 0;
    let cancelTimer: (() => void) | null = null;
    const connect = (): void => {
      void readSse('/api/v1/talk/stream', {
        signal: controller.signal,
        onOpen: () => {
          attempt = 0;
          setLive(true);
        },
        onEvent: (ev) => {
          const e = parseTalkEvent(ev.data);
          if (e === null) return;
          if (e.kind === 'message') setMessages((list) => addMessage(list, e.message));
          else avatar.current = reduceStage(avatar.current, e.signal, browserClock.now());
        },
      }).then((end) => {
        setLive(false);
        if (end.kind === 'aborted' || controller.signal.aborted) return;
        if (
          end.kind === 'error' &&
          (end.status === 401 || end.status === 404 || end.status === 503)
        )
          return;
        attempt++;
        cancelTimer = browserClock.setTimer(
          connect,
          Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)),
        );
      });
    };
    connect();
    return () => {
      controller.abort();
      cancelTimer?.();
    };
  }, [problem]);

  const send = (e: SyntheticEvent): void => {
    e.preventDefault();
    const t = text.trim();
    if (t === '' || sending) return;
    setSending(true);
    setSendError(null);
    postJson('/api/v1/talk/messages', { text: t }, talkAcceptedSchema, csrfToken).then(
      () => {
        setText('');
        setSending(false);
      },
      (err: unknown) => {
        setSendError(unavailable(err) ?? errorMessage(err));
        setSending(false);
      },
    );
  };

  const reply = latestReply(messages);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-canvas">
      <TalkAvatar model={model} profile={profile} />
      <div className="absolute left-4 top-4 flex items-center gap-3 text-[12.5px] text-muted">
        <Link to="/" className="text-brand-fg hover:underline">
          ← Admin
        </Link>
        <span>{live ? 'live' : problem === null ? 'connecting…' : 'offline'}</span>
        <button
          type="button"
          className="hover:underline"
          onClick={() => {
            setShowLog((v) => !v);
          }}
        >
          {showLog ? 'Hide messages' : 'Messages'}
        </button>
      </div>
      {showLog && (
        <ol
          className="absolute right-4 top-12 max-h-[50vh] w-80 overflow-y-auto rounded-lg border border-line bg-surface/90 p-3 text-[13px]"
          aria-label="Messages"
        >
          {messages.slice(-30).map((m) => (
            <li key={m.id} className="mb-2">
              <span className="text-muted">{m.role === 'yuki' ? 'She' : 'You'}: </span>
              {m.text}
            </li>
          ))}
          {messages.length === 0 && <li className="text-muted">No messages yet.</li>}
        </ol>
      )}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-6">
        {problem !== null ? (
          <p className="rounded-lg bg-surface/90 px-4 py-2 text-sm" role="status">
            {problem}
          </p>
        ) : (
          reply !== undefined && (
            <p
              className="max-w-2xl rounded-lg bg-surface/85 px-4 py-2 text-center text-[15px] leading-relaxed"
              aria-live="polite"
            >
              {reply.text}
            </p>
          )
        )}
        <form onSubmit={send} className="flex w-full max-w-2xl gap-2">
          <label htmlFor="talk-input" className="sr-only">
            Your message
          </label>
          <input
            id="talk-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
            maxLength={8000}
            placeholder="Write to her…"
            autoComplete="off"
            disabled={problem !== null}
            className="flex-1 rounded-lg border border-line bg-surface/90 px-3 py-2"
          />
          <button
            type="submit"
            className="y-btn"
            disabled={problem !== null || sending || text.trim() === ''}
          >
            Send
          </button>
        </form>
        {sendError !== null && (
          <p className="text-[12.5px] text-bad-fg" role="alert">
            {sendError}
          </p>
        )}
      </div>
    </div>
  );
}
