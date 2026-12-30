import { budgetExceeded, budgetNear } from './attention';
import { formatUsd } from './format';
import type { Status } from './schemas';

/*
 * Her state in one word for the top bar, and today's spend against the daily budget, from the
 * daemon's status. Nothing here is invented: a field an older core does not send is left out.
 */

/** The word and the dot's tone of her state right now. */
export interface HerState {
  word: string;
  tone: 'ok' | 'run' | 'warn' | 'bad' | 'quiet';
}

/**
 * Her state: paused (her own initiative is off), thinking (a run is in flight), quiet (no message
 * of her own goes) or resting (online, nothing running).
 */
export function herState(
  status: Pick<Status, 'running' | 'mode' | 'initiative' | 'now'>,
): HerState {
  if (status.initiative?.paused === true) return { word: 'Paused', tone: 'warn' };
  if (status.running > 0 || (status.now?.running.length ?? 0) > 0)
    return { word: 'Thinking', tone: 'run' };
  if (status.initiative?.quiet === true || status.mode === 'quiet')
    return { word: 'Quiet', tone: 'quiet' };
  return { word: 'Resting', tone: 'ok' };
}

/** Today's spend against the daily budget (`$0.84 of $2.50 today`), and how close it is. */
export function todaysCost(status: Pick<Status, 'budget'>): {
  text: string;
  tone: 'ok' | 'warn' | 'bad';
} {
  const b = status.budget;
  const text =
    b.dailyUsd > 0
      ? `${formatUsd(b.spentUsd)} of ${formatUsd(b.dailyUsd)} today`
      : `${formatUsd(b.spentUsd)} today`;
  return {
    text,
    tone: budgetExceeded(status) ? 'bad' : budgetNear(status) ? 'warn' : 'ok',
  };
}

/** What she does right now in words, for Live's "Right now": a badge, one line, and since when. */
export interface NowWords {
  badge: string;
  tone: HerState['tone'];
  line: string;
  /** When the work in the line started, or null when it is not known. */
  since: string | null;
}

/**
 * What she is doing: the first run in flight (its kind and where), her research, a background job,
 * else her state in a sentence. Only what the status says; nothing is guessed.
 */
export function nowWords(
  status: Pick<Status, 'running' | 'mode' | 'initiative' | 'now'>,
  kindLabel: (kind: string) => string,
): NowWords {
  const state = herState(status);
  const badge = state.word.toLowerCase();
  const run = status.now?.running[0];
  if (run !== undefined) {
    const where = run.laneName !== '' ? ` in ${run.laneName}` : '';
    return { badge, tone: state.tone, line: `${kindLabel(run.kind)}${where}`, since: run.since };
  }
  const research = status.now?.research ?? null;
  if (research !== null)
    return {
      badge,
      tone: state.tone,
      line: `Reading for an open question: ${research.title}`,
      since: null,
    };
  const job = status.now?.jobRunning ?? null;
  if (job !== null)
    return {
      badge,
      tone: state.tone,
      line: `Running the ${job.replaceAll('_', ' ')} job`,
      since: null,
    };
  const line =
    state.word === 'Paused'
      ? 'Her own initiative is paused'
      : state.word === 'Quiet'
        ? 'She is quiet: no message of her own goes'
        : state.word === 'Thinking'
          ? 'She is thinking'
          : 'She is resting';
  return { badge, tone: state.tone, line, since: null };
}
