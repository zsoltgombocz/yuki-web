import type { MemoryItem } from './people';
import { clockTime, daysBetween, relativeTime, shortDate } from './time';

/*
 * Her page about a person (memory kind `person_page`, contract 2.21.0) and the end times of
 * time-bound threads. A page's content is the model's own text: lines like `Who they are to me: …`
 * or `Running jokes:` followed by `- item` lines. It is split into sections here and rendered as
 * text only, never as markup.
 */

/** The headings whose items are lists (each `- item` line is one bullet). */
export const PERSON_PAGE_LIST_HEADINGS = [
  'Running jokes',
  'Ongoing stories',
  'Things I want to ask',
] as const;

/** One section of a page: its heading (null for text before the first heading), text and items. */
export interface PageSection {
  heading: string | null;
  /** The text after the heading on its line, and any further plain lines, joined by newlines. */
  text: string;
  /** The `- item` lines under the heading. */
  items: string[];
}

/** The longest text before a colon that still counts as a heading. */
const MAX_HEADING = 40;

const ITEM = /^\s*[-*•]\s+(.*)$/;
const HEADING = /^([A-Z][^:]*):(?:\s+(.*))?$/;

/**
 * Splits a page's text into sections. A line `Heading: text` (a short heading starting with a
 * capital letter) starts a section; `- item` lines are the items of the current section; other
 * lines continue its text. Empty lines are dropped, and an empty page gives no sections.
 */
export function parsePersonPage(content: string): PageSection[] {
  const sections: PageSection[] = [];
  let current: PageSection | undefined;
  const open = (heading: string | null, text = ''): PageSection => {
    const s: PageSection = { heading, text, items: [] };
    sections.push(s);
    return s;
  };
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const item = ITEM.exec(line);
    if (item !== null) {
      current ??= open(null);
      current.items.push((item[1] ?? '').trim());
      continue;
    }
    const heading = HEADING.exec(line);
    const name = (heading?.[1] ?? '').trim();
    if (heading !== null && name.length <= MAX_HEADING) {
      current = open(name, (heading[2] ?? '').trim());
      continue;
    }
    current ??= open(null);
    current.text = current.text === '' ? line : `${current.text}\n${line}`;
  }
  return sections;
}

/** Whether a section's items read as a bullet list (a list heading, or any `- item` lines). */
export function isListSection(s: PageSection): boolean {
  return (
    s.items.length > 0 ||
    (s.heading !== null && (PERSON_PAGE_LIST_HEADINGS as readonly string[]).includes(s.heading))
  );
}

/** The pages in display order: private ones first, then public; newest first within each. */
export function orderPages(pages: readonly MemoryItem[]): MemoryItem[] {
  return [...pages].sort((a, b) => {
    const pa = a.visibility.kind === 'private' ? 0 : 1;
    const pb = b.visibility.kind === 'private' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

/** Where a time-bound thread stands: still running or ended, with its label. */
export interface ThreadTiming {
  state: 'running' | 'ended';
  label: string;
  /** The estimated end (ISO), for a tooltip. */
  endsAt: string;
}

/** `21:30` today, `Mon, Dec 21 21:30` on another day. */
function endClock(t: number, iso: string, now: number): string {
  return daysBetween(t, now) === 0 ? clockTime(iso) : `${shortDate(t)} ${clockTime(iso)}`;
}

/**
 * The timing of a thread with an estimated end: `doing this now · until 21:30` while it runs,
 * `ended 21:30 · 2 h ago` after. Null when the thread has no (readable) end.
 */
export function threadTiming(m: Pick<MemoryItem, 'endsAt'>, now: number): ThreadTiming | null {
  const iso = m.endsAt;
  if (iso === null || iso === undefined) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  if (t > now)
    return {
      state: 'running',
      label: `doing this now · until ${endClock(t, iso, now)}`,
      endsAt: iso,
    };
  return {
    state: 'ended',
    label: `ended ${endClock(t, iso, now)} · ${relativeTime(iso, now)}`,
    endsAt: iso,
  };
}

/** Threads with the running activities first (soonest end first); the rest keep their order. */
export function sortThreads<T extends Pick<MemoryItem, 'endsAt'>>(
  threads: readonly T[],
  now: number,
): T[] {
  const running = threads
    .map((m) => ({ m, t: threadTiming(m, now) }))
    .filter((x) => x.t?.state === 'running')
    .sort((a, b) => Date.parse(a.t?.endsAt ?? '') - Date.parse(b.t?.endsAt ?? ''))
    .map((x) => x.m);
  return [...running, ...threads.filter((m) => !running.includes(m))];
}
