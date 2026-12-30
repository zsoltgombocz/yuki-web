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
