import { exactTime, relativeTime } from '../../lib/time';

/** A human time ("12 min ago", "yesterday 21:40") with the exact time on hover. */
export function RelTime({ iso, now, className }: { iso: string; now: number; className?: string }) {
  return (
    <time dateTime={iso} title={exactTime(iso)} className={className}>
      {relativeTime(iso, now)}
    </time>
  );
}
