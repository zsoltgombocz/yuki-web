/*
 * The owner's moves on the monitor pages (contract 2.35.0), as the bodies yuki-web files for
 * root: a node transition (`mind_transition`), a capability decision (`capability_decide`), an
 * answer to her ask (`ask_answer`) and a mode change or pause (`mode_set`). The bodies carry
 * exactly the keys of their params; optional keys are left out when empty.
 */

/** Where each move is posted. */
export const MONITOR_PATHS = {
  transition: '/admin/mind/transition',
  capability: '/admin/capabilities/decide',
  answer: '/admin/asks/answer',
  mode: '/admin/mode',
} as const;

/** The longest reason of a transition. */
export const TRANSITION_REASON_MAX = 300;
/** The longest note of a capability decision. */
export const CAPABILITY_NOTE_MAX = 500;
/** The longest answer to an ask. */
export const ANSWER_MAX = 4000;

/** `mind_transition`: `{ nodeId, to, from?, reason? }` (`from` is the status the owner saw). */
export function transitionBody(
  nodeId: string,
  to: string,
  from?: string,
  reason?: string,
): { nodeId: string; to: string; from?: string; reason?: string } {
  const r = reason?.trim() ?? '';
  return {
    nodeId,
    to,
    ...(from !== undefined && /^[a-z_]{1,30}$/.test(from) ? { from } : {}),
    ...(r !== '' ? { reason: r.slice(0, TRANSITION_REASON_MAX) } : {}),
  };
}

/** What the owner decides about a capability or a gap. */
export type CapabilityDecision = 'grant' | 'decline' | 'defer';

/** `capability_decide`: `{ id, decision, note? }`. */
export function capabilityDecideBody(
  id: string,
  decision: CapabilityDecision,
  note?: string,
): { id: string; decision: CapabilityDecision; note?: string } {
  const n = note?.trim() ?? '';
  return { id, decision, ...(n !== '' ? { note: n.slice(0, CAPABILITY_NOTE_MAX) } : {}) };
}

/** Why an answer cannot be sent, or null. */
export function answerProblem(text: string): string | null {
  if (text.trim() === '') return 'Write an answer first.';
  if (text.length > ANSWER_MAX) return `At most ${String(ANSWER_MAX)} characters.`;
  return null;
}

/** `ask_answer`: `{ askId, text }`. */
export function askAnswerBody(askId: string, text: string): { askId: string; text: string } {
  return { askId, text: text.trim() };
}

/** `mode_set`: `{ mode?, paused?, minutes? }`. */
export function modeSetBody(o: {
  mode?: 'private' | 'stream' | 'quiet';
  paused?: boolean;
  minutes?: number;
}): { mode?: 'private' | 'stream' | 'quiet'; paused?: boolean; minutes?: number } {
  return {
    ...(o.mode !== undefined ? { mode: o.mode } : {}),
    ...(o.paused !== undefined ? { paused: o.paused } : {}),
    ...(o.minutes !== undefined ? { minutes: o.minutes } : {}),
  };
}

/** The statuses of a question of hers that still wait for an answer. */
export const OPEN_ASK_STATUSES: readonly string[] = ['pending', 'asked'];

/** Whether a question of hers still waits for an answer. */
export function askIsOpen(status: string): boolean {
  return OPEN_ASK_STATUSES.includes(status);
}

/** The statuses of a promise from which the core lets it be dropped or reopened. */
const ACTIVE_PROMISE_STATUSES = ['open', 'in_progress', 'waiting'];

/** A node as "Not needed" reads it: its id and the status the owner saw. */
export interface NodeAt {
  id: string;
  status: string;
}

/**
 * The `mind_transition` bodies of "Not needed" on a question of hers: the question is dropped
 * (`pending` or `asked` → `dropped`); a promise it holds up (still open, in progress or waiting)
 * is dropped with it, or, when the owner keeps the promise, a waiting one goes back to `open`
 * (dropping a question does not reopen it by itself, only an answer does).
 */
export function dropAskBodies(
  ask: NodeAt,
  promise: NodeAt | null,
  keepPromise = false,
): ReturnType<typeof transitionBody>[] {
  const out = [transitionBody(ask.id, 'dropped', ask.status, 'Not needed')];
  if (promise === null || !ACTIVE_PROMISE_STATUSES.includes(promise.status)) return out;
  if (!keepPromise) out.push(transitionBody(promise.id, 'dropped', promise.status, 'Not needed'));
  else if (promise.status === 'waiting')
    out.push(transitionBody(promise.id, 'open', 'waiting', 'Its question was dropped'));
  return out;
}

/**
 * The status that ends a node without an answer, as the core's move tables allow it from where it
 * is (a promise is dropped, finished work closed, a deliverable expired, a situation closed), or
 * null when nothing ends it from there.
 */
export function endStatusFor(type: string, status: string): string | null {
  switch (type) {
    case 'commitment':
      return ACTIVE_PROMISE_STATUSES.includes(status)
        ? 'dropped'
        : status === 'fulfilled' || status === 'delivered'
          ? 'closed'
          : null;
    case 'ask':
      return askIsOpen(status) ? 'dropped' : null;
    case 'deliverable':
      return status === 'ready' || status === 'offered' ? 'expired' : null;
    case 'situation':
      return ['upcoming', 'ongoing', 'ended'].includes(status) ? 'closed' : null;
    case 'curiosity':
      return ['open', 'researching', 'parked', 'needs_owner', 'needs_person'].includes(status)
        ? 'dropped'
        : null;
    default:
      return null;
  }
}

/**
 * The nodes a question holds up: the promises linked to it with `blocked_by` (the promise is the
 * edge's `from`), or the `blocks` id it was asked for.
 */
export function heldUpBy(
  askId: string,
  edges: readonly { from: string; to: string; kind: string }[],
  data: Readonly<Record<string, unknown>> = {},
): string[] {
  const ids = edges.filter((e) => e.kind === 'blocked_by' && e.to === askId).map((e) => e.from);
  if (typeof data.blocks === 'string' && !ids.includes(data.blocks)) ids.push(data.blocks);
  return ids;
}

/** The questions a promise waits for (`blocked_by` edges from it). */
export function waitsFor(
  nodeId: string,
  edges: readonly { from: string; to: string; kind: string }[],
): string[] {
  return edges.filter((e) => e.kind === 'blocked_by' && e.from === nodeId).map((e) => e.to);
}
