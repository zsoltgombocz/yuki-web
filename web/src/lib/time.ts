/*
 * Times made human: "12 min ago", "yesterday 21:40", "Sun, Dec 13", and day separators for long
 * lists ("Today · Sun, Dec 20"). Everything takes the current time as an argument (the page's
 * clock), so it is tested without real time. Days are local calendar days.
 */

const DAY_MS = 86_400_000;

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole local calendar days from `then` to `now` (0 = the same day, 1 = yesterday). */
export function daysBetween(then: number, now: number): number {
  return Math.round((startOfLocalDay(now) - startOfLocalDay(then)) / DAY_MS);
}

function hm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** `Sun, Dec 13`. */
export function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * A relative time for lists: `just now`, `12 min ago`, `3 h ago` (today), `yesterday 21:40`,
 * `Thu 09:12` (this week), `Sun, Dec 13` (older). A time ahead of the clock reads `in 5 min`.
 */
export function relativeTime(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const diff = now - t;
  if (diff < 0) {
    const ahead = -diff;
    if (ahead < 45_000) return 'just now';
    if (ahead < 3_600_000) return `in ${Math.max(1, Math.round(ahead / 60_000))} min`;
    if (ahead < DAY_MS) return `in ${Math.round(ahead / 3_600_000)} h`;
    return shortDate(t);
  }
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))} min ago`;
  const days = daysBetween(t, now);
  if (days === 0) return `${Math.floor(diff / 3_600_000)} h ago`;
  const d = new Date(t);
  if (days === 1) return `yesterday ${hm(d)}`;
  if (days < 7) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${hm(d)}`;
  return shortDate(t);
}

/** A clock time for rows under a day separator: `21:40`. */
export function clockTime(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? hm(new Date(t)) : iso;
}

/** The exact local time for a tooltip: `Sun, Dec 20, 2026, 21:40:03`. */
export function exactTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/** `Today · Sun, Dec 20`, `Yesterday · Sat, Dec 19`, `Thu, Dec 17`. */
export function dayLabel(ms: number, now: number): string {
  const days = daysBetween(ms, now);
  if (days === 0) return `Today · ${shortDate(ms)}`;
  if (days === 1) return `Yesterday · ${shortDate(ms)}`;
  return shortDate(ms);
}

/** Items of one local day, in their list order. */
export interface DayGroup<T> {
  /** The local day as `YYYY-MM-DD`. */
  day: string;
  label: string;
  items: T[];
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Groups a list (already in time order, usually newest first) into runs of the same local day,
 * keeping the order. An item with an unreadable time joins the group before it.
 */
export function groupByDay<T>(
  items: readonly T[],
  timeOf: (item: T) => string,
  now: number,
): DayGroup<T>[] {
  const out: DayGroup<T>[] = [];
  for (const item of items) {
    const t = Date.parse(timeOf(item));
    const last = out[out.length - 1];
    if (!Number.isFinite(t)) {
      if (last !== undefined) last.items.push(item);
      else out.push({ day: '', label: 'Unknown day', items: [item] });
      continue;
    }
    const key = dayKey(t);
    if (last?.day === key) last.items.push(item);
    else out.push({ day: key, label: dayLabel(t, now), items: [item] });
  }
  return out;
}

/** Start of the local day of `now`, as an ISO instant. */
export function todayStartIso(now: number): string {
  return new Date(startOfLocalDay(now)).toISOString();
}

/** Start of the local day `days` before the day of `now`, as an ISO instant. */
export function daysAgoStartIso(now: number, days: number): string {
  const d = new Date(startOfLocalDay(now));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - days).toISOString();
}
