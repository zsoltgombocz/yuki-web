import type { Status } from './schemas';

/** The hourly web slot as the core reports it. */
export type WebSlot = NonNullable<NonNullable<Status['mind']>['webSlot']>;

/** `13:00` in local time. */
function hhmm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * The slot in a few words: whether she can read on the web this hour, who has the hour, and when
 * the next one opens. `now` decides whether the next one is today.
 */
export function webSlotLine(
  slot: WebSlot,
  now: number,
): { tone: 'ok' | 'busy' | 'quiet'; text: string } {
  const next =
    slot.nextAt === null
      ? undefined
      : `${new Date(slot.nextAt).toDateString() !== new Date(now).toDateString() ? 'tomorrow ' : ''}${hhmm(slot.nextAt)}`;
  const tail = next !== undefined ? ` · next ${next}` : '';
  switch (slot.reason) {
    case 'free':
      return { tone: 'ok', text: 'Web open this hour' };
    case 'used': {
      const what =
        slot.used?.kind === 'research'
          ? `reading “${slot.used.title ?? 'a question'}”`
          : 'roaming something new';
      const running = slot.used?.status === 'running' ? ' now' : '';
      return { tone: 'busy', text: `This hour: ${what}${running}${tail}` };
    }
    case 'quiet_hours':
      return { tone: 'quiet', text: `Quiet hours, no web${tail}` };
    case 'daily_cap':
      return { tone: 'quiet', text: `Today's web hours are used${tail}` };
    default:
      return { tone: 'quiet', text: 'Web reading of her own is off' };
  }
}

/** Outward and inward shares (whole percents) of the thoughts that say which way they turned. */
export function facingShare(f: { outward: number; inward: number; unknown: number }): {
  outward: number;
  inward: number;
  total: number;
} {
  const total = f.outward + f.inward;
  if (total === 0) return { outward: 0, inward: 0, total: 0 };
  const outward = Math.round((f.outward / total) * 100);
  return { outward, inward: 100 - outward, total };
}
