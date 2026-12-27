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
