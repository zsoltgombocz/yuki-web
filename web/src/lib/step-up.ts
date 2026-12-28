import type { AdminRequest } from './persona';

/*
 * Every action that needs an authenticator code (persona apply, rollback and clean start, update,
 * voicelab run) goes the same way: a clear button, a step-up dialog with a 6-digit code (or a
 * recovery code), then a status line that follows the request to its end ("Waiting for the
 * server…" → "Applied ✓" / "Refused: reason"). These pure helpers drive that flow; the dialog
 * and the banner only render what they return.
 */

/** Which code the step-up dialog asks for. */
export type StepUpMode = 'totp' | 'recovery';

/** Digits of an authenticator code. */
export const TOTP_DIGITS = 6;
/** Longest recovery code the field takes (the server checks the real format). */
export const RECOVERY_MAX = 40;

/**
 * The code field's value after the user typed or pasted `raw`: in authenticator mode only digits,
 * at most six (so a pasted `419 203` or `419-203` works); in recovery mode the text as typed,
 * capped.
 */
export function normalizeCode(raw: string, mode: StepUpMode): string {
  if (mode === 'totp') return raw.replace(/\D/g, '').slice(0, TOTP_DIGITS);
  return raw.slice(0, RECOVERY_MAX);
}

/** Whether the code can be sent: six digits, or a non-empty recovery code. */
export function codeReady(code: string, mode: StepUpMode): boolean {
  if (mode === 'totp') return /^\d{6}$/.test(code);
  return code.trim() !== '';
}

/** The six boxes of the code field: each digit typed so far, and which box has the caret. */
export function codeBoxes(code: string): { digit: string; active: boolean }[] {
  const out: { digit: string; active: boolean }[] = [];
  for (let i = 0; i < TOTP_DIGITS; i++)
    out.push({
      digit: code.charAt(i),
      active: i === Math.min(code.length, TOTP_DIGITS - 1),
    });
  return out;
}

/** Where a step-up action is, from the dialog to the request's end. */
export type StepUpPhase =
  /** Nothing asked yet: the action button is available. */
  | 'idle'
  /** The dialog is open, waiting for a code. */
  | 'confirming'
  /** The code is on its way to yuki-web. */
  | 'sending'
  /** yuki-web filed the request; root has not answered yet (or the action is running). */
  | 'waiting'
  /** Root applied it. */
  | 'done'
  /** Root (or yuki-web) refused it, it failed or it expired. */
  | 'refused';

/**
 * The phase of a step-up action: the dialog first, then the filed request. A request whose result
 * file cannot be read counts as refused (it will not change by itself).
 */
export function stepUpPhase(input: {
  dialogOpen: boolean;
  sending: boolean;
  request: Pick<AdminRequest, 'status' | 'resultError'> | null | undefined;
  /** Whether a request id is known (the request may not have been read yet). */
  filed: boolean;
}): StepUpPhase {
  if (input.sending) return 'sending';
  if (input.dialogOpen) return 'confirming';
  if (!input.filed) return 'idle';
  const r = input.request;
  if (r === null || r === undefined) return 'waiting';
  if (r.status === 'applied') return 'done';
  if (r.status === 'pending' && r.resultError !== null) return 'refused';
  if (r.status === 'pending' || r.status === 'running') return 'waiting';
  return 'refused';
}

const DONE_LABEL: Record<string, string> = {
  persona_apply: 'Applied',
  persona_rollback: 'Rolled back',
  persona_epoch_new: 'Clean start done',
  persona_epoch_revert: 'Clean start reverted',
  update: 'Updated',
  refresh_releases: 'Release list fetched',
  voicelab_estimate: 'Estimate ready',
  voicelab_run: 'Run started',
  backup_run: 'Backup started',
  backup_check: 'Check started',
  backup_restore_test: 'Restore test started',
  promise_close: 'Closed',
  promise_drop: 'Dropped',
  memory_revert: 'Reverted',
  config_apply: 'Applied',
  config_rollback: 'Rolled back',
  merge_apply: 'Merged',
  merge_reject: 'Kept both',
  doctor_run: 'Checks done',
  idea_decide: 'Decided',
  influence_label: 'Labelled',
  production_review: 'Review recorded',
  production_new: 'Video started',
  mind_revert: 'Undone',
  content_new: 'Item created',
  content_decide: 'Decided',
  content_approve: 'Approved',
  content_edit: 'New version saved',
  content_publish: 'Post recorded',
  content_plan: 'Planned',
  content_image: 'Picture saved',
  mind_transition: 'Moved',
  capability_decide: 'Decided',
  ask_answer: 'Answer sent',
  mode_set: 'Mode changed',
};

const WAITING_LABEL: Record<string, string> = {
  persona_apply: 'applying the persona',
  persona_rollback: 'rolling back the persona',
  persona_epoch_new: 'starting clean',
  persona_epoch_revert: 'reverting the clean start',
  update: 'updating',
  refresh_releases: 'fetching the release list',
  voicelab_estimate: 'counting the calls',
  voicelab_run: 'starting the run',
  backup_run: 'starting the backup',
  backup_check: 'starting the repository check',
  backup_restore_test: 'starting the restore test',
  promise_close: 'closing the promise',
  promise_drop: 'dropping the promise',
  memory_revert: 'reverting the memory',
  config_apply: 'applying the config and restarting',
  config_rollback: 'restoring the config and restarting',
  merge_apply: 'merging the memories',
  merge_reject: 'keeping both memories',
  doctor_run: 'running the checks',
  idea_decide: 'recording the decision',
  influence_label: 'recording the label',
  production_review: 'recording the review',
  production_new: 'starting the video',
  mind_revert: 'undoing the change',
  content_new: 'creating the item',
  content_decide: 'recording the decision',
  content_approve: 'recording the approval',
  content_edit: 'saving your version',
  content_publish: 'recording the post',
  content_plan: 'recording the day',
  content_image: 'saving the picture',
  mind_transition: 'moving the node',
  capability_decide: 'recording the decision',
  ask_answer: 'sending your answer',
  mode_set: 'changing the mode',
};

/** What the owner reads when the memory store refuses to drop a statement of a lesson. */
export const LESSONS_REFUSAL = 'Lessons only grow: this version would drop a statement.';

/**
 * Whether a request is a `memory_revert` refused because the older version leaves out a lesson
 * statement (the memory store's code, `rewrite_loses_lessons`, leads the result's message).
 */
export function isLessonsRefusal(
  r: Pick<AdminRequest, 'action' | 'result'> | null | undefined,
): boolean {
  return (
    r?.action === 'memory_revert' &&
    r.result?.code === 'memory_failed' &&
    r.result.message.trimStart().startsWith('rewrite_loses_lessons')
  );
}

/** The status line of a request: its tone, a short title and a muted detail. */
export interface RequestBanner {
  tone: 'run' | 'ok' | 'bad' | 'warn';
  title: string;
  detail: string;
}

/**
 * The one-line status of an admin request, the same for every action: waiting (violet, with what
 * the server is doing), done (green, with the result's message), refused or failed (red, with the
 * reason) and expired (amber). Every part is plain text.
 */
export function requestBanner(
  r: Pick<AdminRequest, 'action' | 'status' | 'result' | 'resultError' | 'hint'>,
): RequestBanner {
  const doing = WAITING_LABEL[r.action] ?? 'processing the request';
  if (r.resultError !== null)
    return {
      tone: 'bad',
      title: 'The result could not be read',
      detail: `${r.resultError.code}: ${r.resultError.message}`,
    };
  const message = r.result?.message ?? '';
  switch (r.status) {
    case 'pending':
      return {
        tone: 'run',
        title: 'Waiting for the server…',
        detail: r.hint ?? doing,
      };
    case 'running':
      return { tone: 'run', title: 'Running…', detail: message !== '' ? message : doing };
    case 'applied':
      if (r.result?.rolledBack === true)
        return { tone: 'warn', title: 'Rolled back', detail: message };
      return { tone: 'ok', title: `${DONE_LABEL[r.action] ?? 'Done'} ✓`, detail: message };
    case 'expired':
      return {
        tone: 'warn',
        title: 'Expired',
        detail: message !== '' ? message : 'The server did not pick it up in time. Try again.',
      };
    case 'refused':
      if (isLessonsRefusal(r)) return { tone: 'bad', title: 'Refused', detail: LESSONS_REFUSAL };
      return { tone: 'bad', title: `Refused${reason(r)}`, detail: message };
    case 'failed':
      return {
        tone: r.result?.rolledBack === true ? 'warn' : 'bad',
        title: r.result?.rolledBack === true ? 'Failed and rolled back' : `Failed${reason(r)}`,
        detail: message,
      };
  }
}

function reason(r: Pick<AdminRequest, 'result'>): string {
  const code = r.result?.code;
  return code === undefined || code === '' ? '' : `: ${code.replace(/_/g, ' ')}`;
}
