import type { MindEvent, Thought } from './mind';
import type { ConversationItem, LiveEvent } from './mind2';
import type { ActivityEntry, Status, TurnSummary } from './schemas';

/*
 * The Live page, from what the API serves today: the conversations she is in are stitched from
 * the turns list (each turn carries the message it answered and her reply), the fronts from the
 * status's lanes, and the timeline merges the activity log with her thoughts and the live mind
 * stream.
 */

/** How far back a conversation counts as active. */
export const ACTIVE_WINDOW_MS = 30 * 60_000;

/** How many messages a conversation card shows. */
export const MESSAGES_PER_CONVERSATION = 5;

/** One message of a stitched conversation. */
export interface LiveMessage {
  /** Stable key: the run and the side. */
  key: string;
  at: string;
  from: 'them' | 'her';
  /** Who wrote it: the person's name (or id) for `them`; null for her. */
  who: string | null;
  text: string;
  runId: string;
}

/** A conversation she had in the last half hour. */
export interface LiveConversation {
  lane: string;
  laneName: string;
  /** The people who wrote in it, by name where known. */
  people: string[];
  lastAt: string;
  /** The newest run, to open from the card. */
  lastRunId: string;
  /** Turns in the window (each a message she answered or sent). */
  turns: number;
  /** The last few messages, oldest first. */
  messages: LiveMessage[];
}

/**
 * The conversations with a turn in the last `windowMs`, newest first, each with its last
 * `perConversation` messages. A turn gives the message it answered (when there was one) and her
 * reply (when she sent one); turns without either (a heartbeat, a nightly job) are not
 * conversations.
 */
export function activeConversations(
  turns: readonly TurnSummary[],
  now: number,
  windowMs = ACTIVE_WINDOW_MS,
  perConversation = MESSAGES_PER_CONVERSATION,
): LiveConversation[] {
  const from = now - windowMs;
  const byLane = new Map<string, TurnSummary[]>();
  for (const t of turns) {
    if (t.question === null && t.reply === null) continue;
    const at = Date.parse(t.startedAt);
    if (!Number.isFinite(at) || at < from) continue;
    const lane = t.lane ?? t.laneName;
    if (lane === '') continue;
    const list = byLane.get(lane) ?? [];
    list.push(t);
    byLane.set(lane, list);
  }
  const out: LiveConversation[] = [];
  for (const [lane, list] of byLane) {
    const sorted = [...list].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const messages: LiveMessage[] = [];
    const people: string[] = [];
    for (const t of sorted) {
      const who = t.personName ?? t.person;
      if (t.question !== null) {
        messages.push({
          key: `${t.runId}:q`,
          at: t.startedAt,
          from: 'them',
          who,
          text: t.question,
          runId: t.runId,
        });
        if (who !== null && !people.includes(who)) people.push(who);
      }
      if (t.reply !== null)
        messages.push({
          key: `${t.runId}:r`,
          at: t.endedAt ?? t.startedAt,
          from: 'her',
          who: null,
          text: t.reply,
          runId: t.runId,
        });
    }
    const last = sorted[sorted.length - 1];
    if (last === undefined) continue;
    out.push({
      lane,
      laneName: last.laneName,
      people,
      lastAt: last.endedAt ?? last.startedAt,
      lastRunId: last.runId,
      turns: sorted.length,
      messages: messages.slice(-perConversation),
    });
  }
  return out.sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt));
}

/** One front she is present on, from the status's lanes. */
export interface FrontTile {
  lane: string;
  laneName: string;
  state: string;
  queued: number;
  lastMessageAt: string | null;
}

/**
 * The lanes as tiles: busy ones first, then the most recently active. A lane that moved in the
 * last day (`status.now.lanes`) but is idle now is listed too.
 */
export function frontTiles(status: Pick<Status, 'lanes' | 'now'>): FrontTile[] {
  const last = new Map((status.now?.lanes ?? []).map((l) => [l.lane, l]));
  const out = new Map<string, FrontTile>();
  for (const l of status.lanes)
    out.set(l.lane, {
      lane: l.lane,
      laneName: l.laneName,
      state: l.state,
      queued: l.queued,
      lastMessageAt: last.get(l.lane)?.lastMessageAt ?? null,
    });
  for (const l of status.now?.lanes ?? [])
    if (!out.has(l.lane))
      out.set(l.lane, {
        lane: l.lane,
        laneName: l.laneName,
        state: 'idle',
        queued: 0,
        lastMessageAt: l.lastMessageAt,
      });
  const busy = (t: FrontTile): number => (t.state === 'idle' ? 1 : 0);
  return [...out.values()].sort(
    (a, b) =>
      busy(a) - busy(b) ||
      (b.lastMessageAt === null ? 0 : Date.parse(b.lastMessageAt)) -
        (a.lastMessageAt === null ? 0 : Date.parse(a.lastMessageAt)) ||
      a.laneName.localeCompare(b.laneName),
  );
}

/** One line of the merged live timeline. */
export interface TimelineEntry {
  key: string;
  at: string;
  source: 'activity' | 'thought' | 'mind' | 'step' | 'message';
  /** The activity category, `thought`, the mind event type, or the live event's source. */
  kind: string;
  text: string;
  runId: string | null;
  lane: string | null;
}

/** A mind event as a timeline line; events without anything to say are left out. */
export function mindEventLine(e: MindEvent): TimelineEntry | null {
  if (e.type === 'thought' && e.thought !== undefined) return thoughtLine(e.thought);
  const title = typeof e.data.title === 'string' ? e.data.title : null;
  if (title === null) return null;
  return {
    key: `mind:${String(e.id)}`,
    at: e.ts,
    source: 'mind',
    kind: e.type,
    text: `${e.type.replaceAll('_', ' ')}: ${title}`,
    runId: e.runId,
    lane: null,
  };
}

/** A thought as a timeline line. */
export function thoughtLine(t: Thought): TimelineEntry {
  return {
    key: `thought:${t.id}`,
    at: t.ts,
    source: 'thought',
    kind: 'thought',
    text: t.text,
    runId: t.runId,
    lane: null,
  };
}

/** An activity entry as a timeline line. */
export function activityLine(a: ActivityEntry): TimelineEntry {
  return {
    key: `activity:${String(a.id)}`,
    at: a.time,
    source: 'activity',
    kind: a.category,
    text: a.text,
    runId: a.runId,
    lane: a.lane,
  };
}

/** The merged timeline: newest first, each entry once, at most `limit`. */
export function mergeTimeline(
  parts: readonly (readonly TimelineEntry[])[],
  limit = 40,
): TimelineEntry[] {
  const seen = new Map<string, TimelineEntry>();
  for (const list of parts) for (const e of list) if (!seen.has(e.key)) seen.set(e.key, e);
  return [...seen.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/**
 * A live timeline event as a line. Its key is its source and id, the same keys the activity and
 * mind lines use, so the same event read both ways shows once.
 */
export function liveLine(e: LiveEvent): TimelineEntry {
  const source: TimelineEntry['source'] =
    e.source === 'activity' || e.source === 'mind' || e.source === 'step' || e.source === 'message'
      ? e.source
      : 'activity';
  return {
    key: `${source}:${e.id}`,
    at: e.ts,
    source,
    kind: e.source,
    text: e.title,
    runId: e.runId,
    lane: e.lane,
  };
}

/** A server conversation with its last messages. */
export interface ServerConversation {
  c: ConversationItem;
  messages: LiveMessage[];
}

/** A conversation's `recent` messages as card messages (the speaker's name from its people). */
export function recentMessages(c: ConversationItem): LiveMessage[] {
  const names = new Map(c.people.map((p) => [p.id, p.name ?? p.id]));
  return (c.recent ?? []).map((m, i) => ({
    key: `${c.lane}:${String(i)}:${m.at}`,
    at: m.at,
    from: m.role === 'yuki' ? 'her' : 'them',
    who:
      m.role === 'yuki' ? null : m.personId !== null ? (names.get(m.personId) ?? m.personId) : null,
    text: m.text,
    runId: c.lastRunId ?? '',
  }));
}

/**
 * The server's active conversations, each with its last messages: the core's `recent` (2.35.0),
 * else the messages stitched from the turns of its lane (an older core).
 */
export function withMessages(
  items: readonly ConversationItem[],
  stitched: readonly LiveConversation[],
): ServerConversation[] {
  const byLane = new Map(stitched.map((s) => [s.lane, s.messages]));
  return items.map((c) => ({
    c,
    messages: c.recent !== undefined ? recentMessages(c) : (byLane.get(c.lane) ?? []),
  }));
}
