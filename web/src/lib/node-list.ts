import type { MindNodeItem } from './mind2';

/*
 * The long node lists of the Mind pages (Commitments, Curiosities & results): a text search and
 * a status filter over the loaded nodes, closed nodes kept apart, and per group the recent items
 * first with the older ones behind a "Show N older" toggle, so a list of hundreds stays short and
 * fast. Pure: the pages render what these return.
 */

/** What the owner filters a node list by: a text and a status (`''`: any). */
export interface NodeFilter {
  text: string;
  status: string;
}

/** No filter. */
export const NO_NODE_FILTER: NodeFilter = { text: '', status: '' };

/** How long an item counts as recent. */
export const RECENT_MS = 7 * 24 * 3_600_000;
/** At most this many recent items show per group before the toggle. */
export const SHOWN_MAX = 12;

/** Statuses that end a node, for a core that does not send the phase. */
const CLOSED_STATUSES = new Set([
  'closed',
  'dropped',
  'merged',
  'expired',
  'acknowledged',
  'answered',
  'no_audience',
  'superseded',
  'archived',
  'deleted',
]);

/** Whether a node is over (closed, dropped, answered, …). */
export function isClosedNode(n: Pick<MindNodeItem, 'phase' | 'status'>): boolean {
  return n.phase === 'closed' || CLOSED_STATUSES.has(n.status);
}

/** Whether any filter is set. */
export function filterActive(f: NodeFilter): boolean {
  return f.text.trim() !== '' || f.status !== '';
}

/**
 * Whether a node matches the filter: the status exactly, and every word of the text in its title,
 * type, status or the names of its people.
 */
export function nodeMatches(
  n: Pick<MindNodeItem, 'title' | 'type' | 'status' | 'people'>,
  f: NodeFilter,
  people: ReadonlyMap<string, string> = new Map(),
): boolean {
  if (f.status !== '' && n.status !== f.status) return false;
  const words = f.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [
    n.title,
    n.type,
    n.status.replaceAll('_', ' '),
    ...n.people.map((p) => people.get(p.personId) ?? p.personId),
  ]
    .join(' ')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The statuses present in a list, for the status filter (sorted). */
export function statusOptions(nodes: readonly Pick<MindNodeItem, 'status'>[]): string[] {
  return [...new Set(nodes.map((n) => n.status))].sort();
}

/**
 * One group split into what shows and what waits behind the toggle. The group is sorted already
 * (the most pressing first). Recent items show (changed in the last week, at most
 * {@link SHOWN_MAX}); a pinned item (it needs the owner, it is stale) and the selected one always
 * show.
 */
export function splitOlder<T extends Pick<MindNodeItem, 'id' | 'updatedAt'>>(
  items: readonly T[],
  now: number,
  o: { selectedId?: string | null; pinned?: (n: T) => boolean } = {},
): { shown: T[]; older: T[] } {
  const shown: T[] = [];
  const older: T[] = [];
  let recent = 0;
  for (const n of items) {
    const updated = Date.parse(n.updatedAt);
    const isRecent = Number.isFinite(updated) && now - updated <= RECENT_MS;
    if (n.id === o.selectedId || o.pinned?.(n) === true) shown.push(n);
    else if (isRecent && recent < SHOWN_MAX) {
      shown.push(n);
      recent += 1;
    } else older.push(n);
  }
  return { shown, older };
}
