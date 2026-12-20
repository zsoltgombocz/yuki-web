import type { ReactNode } from 'react';
import { Link } from 'react-router';

/**
 * A stat tile: a label, a big number, a line under it (a delta vs yesterday, a budget) and a
 * visual on the right (a sparkline or a ring). With `to`, the whole tile is a link.
 */
export function StatTile({
  label,
  value,
  sub,
  visual,
  to,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  visual?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <div className="text-[12px] font-medium text-muted">{label}</div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="text-[26px] leading-none font-semibold tracking-tight tabular-nums">
          {value}
        </div>
        {visual}
      </div>
      {sub !== undefined && <div className="mt-2 text-[12px] text-muted">{sub}</div>}
    </>
  );
  const cls = 'y-card block min-w-0 p-4';
  if (to !== undefined)
    return (
      <Link to={to} className={`${cls} transition-colors hover:border-line-strong`}>
        {body}
      </Link>
    );
  return <div className={cls}>{body}</div>;
}

/** A delta against yesterday: `+2 vs yesterday` in green, `−4 vs yesterday` muted. */
export function Delta({ today, yesterday }: { today: number; yesterday: number }) {
  const d = today - yesterday;
  if (d === 0) return <span>same as yesterday</span>;
  return (
    <span className={d > 0 ? 'text-ok-fg' : 'text-muted'}>
      {d > 0 ? `+${d}` : `−${Math.abs(d)}`} vs yesterday
    </span>
  );
}
