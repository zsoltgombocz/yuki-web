import { facingShare, webSlotLine } from '../lib/mind-pulse';
import type { Status } from '../lib/schemas';

/**
 * The Mind page's pulse line: the hourly web slot (whether she can read on the web now, what has
 * this hour, the next one, the question planned for it, the day's count) and which way her
 * thoughts of the last 24 hours turned. Nothing on a core that does not report them.
 */
export function MindPulse({ mind, now }: { mind: Status['mind']; now: number }) {
  if (mind === undefined) return null;
  const slot = mind.webSlot;
  const line = slot !== null ? webSlotLine(slot, now) : null;
  const share = facingShare(mind.facing);
  return (
    <div
      className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-muted"
      aria-label="Her mind right now"
    >
      {slot !== null && line !== null && (
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${
              line.tone === 'ok' ? 'bg-ok' : line.tone === 'busy' ? 'bg-brand' : 'bg-subtle'
            }`}
          />
          <span className="text-fg">{line.text}</span>
          <span className="tabular-nums">
            · {slot.usedToday}/{slot.perDay} web hours today
          </span>
          {slot.queued !== null && (
            <span className="max-w-[22rem] truncate" title={slot.queued.title}>
              · planned: “{slot.queued.title}”
            </span>
          )}
        </span>
      )}
      {share.total > 0 && (
        <span
          className="flex items-center gap-2"
          title={`Thoughts of the last 24 hours: ${String(mind.facing.outward)} outward, ${String(mind.facing.inward)} inward`}
        >
          <span>Thoughts (24 h)</span>
          <span
            className="flex h-1.5 w-24 overflow-hidden rounded-full bg-control-hover"
            role="img"
            aria-label={`${String(share.outward)}% outward, ${String(share.inward)}% inward`}
          >
            <span className="bg-ok" style={{ width: `${String(share.outward)}%` }} />
            <span className="bg-warn" style={{ width: `${String(share.inward)}%` }} />
          </span>
          <span className="tabular-nums">
            {share.outward}% outward · {share.inward}% inward
          </span>
        </span>
      )}
    </div>
  );
}
