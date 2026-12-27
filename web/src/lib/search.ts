import { z } from 'zod';
import { memoryPagePath } from './memories';
import { navPages } from './nav';
import { personPagePath } from './people';
import { runPagePath } from './runs';
import { visibilitySchema } from './schemas';

/*
 * The global search: yuki-core's `GET /api/v1/search?q=…` (contract 2.13.0) answers six groups in
 * one call. The command palette and the Search results page show them grouped, each hit opening
 * its own entity. Titles and snippets are people's and the model's words: rendered as text only.
 */

/** One hit of the search. */
export const searchHitSchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  snippet: z.string().nullable(),
  personId: z.string().nullable(),
  personName: z.string().nullable(),
  when: z.string().nullable(),
  visibility: visibilitySchema.nullable(),
  runId: z.string().nullable(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

/** `GET /api/v1/search`. */
export const searchResultSchema = z.object({
  people: z.array(searchHitSchema),
  memories: z.array(searchHitSchema),
  messages: z.array(searchHitSchema),
  promises: z.array(searchHitSchema),
  runs: z.array(searchHitSchema),
  mindNodes: z.array(searchHitSchema),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

/** A group of the search. */
export type SearchGroup = keyof SearchResult;

/** The groups in the order they are shown, with their headings. */
export const SEARCH_GROUPS: readonly { key: SearchGroup; title: string }[] = [
  { key: 'people', title: 'People' },
  { key: 'runs', title: 'Runs' },
  { key: 'messages', title: 'Messages' },
  { key: 'memories', title: 'Memories' },
  { key: 'promises', title: 'Promises' },
  { key: 'mindNodes', title: 'Mind' },
];

/** Shortest text the palette searches for (one letter matches nearly everything). */
export const SEARCH_MIN_CHARS = 2;
/** Hits per group in the palette. */
export const PALETTE_LIMIT = 5;
/** Hits per group on the Search results page (the core's maximum). */
export const PAGE_LIMIT = 20;

/** Query keys of the search. */
export const searchKeys = {
  query: (q: string, limit: number) => ['search', q, limit] as const,
};

/** The Search results page for a text. */
export function searchPagePath(q: string): string {
  return `/search?q=${encodeURIComponent(q.trim())}`;
}

/** The Mind page with a node selected. */
export function mindNodePath(id: string): string {
  return `/mind/explore?node=${encodeURIComponent(id)}`;
}

/**
 * Where a hit opens: a person in the People drawer, a memory in the Memory drawer, a run (or the
 * run a message belongs to) in the Runs drawer, a promise on the Promises page searched for its
 * text, a mind node selected on the Mind page.
 */
export function hitHref(group: SearchGroup, hit: SearchHit): string {
  switch (group) {
    case 'people':
      return personPagePath(hit.id);
    case 'memories':
      return memoryPagePath(hit.id);
    case 'runs':
      return `/runs?run=${encodeURIComponent(hit.id)}`;
    case 'messages':
      return hit.runId !== null
        ? `/runs?run=${encodeURIComponent(hit.runId)}`
        : `/messages/${encodeURIComponent(hit.id)}`;
    case 'promises':
      return `/promises?q=${encodeURIComponent(hit.title.slice(0, 80))}`;
    case 'mindNodes':
      return mindNodePath(hit.id);
  }
}

/** Where "see all" of a group goes: the page that lists it, searched for the text. */
export function seeAllHref(group: SearchGroup, q: string): string {
  const enc = encodeURIComponent(q.trim());
  switch (group) {
    case 'people':
      return `/people?q=${enc}`;
    case 'memories':
      return `/memory?q=${enc}`;
    case 'runs':
    case 'messages':
      return `/runs?q=${enc}`;
    case 'promises':
      return `/promises?q=${enc}`;
    case 'mindNodes':
      return '/mind';
  }
}

/** A run hit's full page, for Cmd/Ctrl-click. */
export function hitFullPage(group: SearchGroup, hit: SearchHit): string | null {
  if (group === 'runs') return runPagePath(hit.id);
  if (group === 'messages' && hit.runId !== null) return runPagePath(hit.runId);
  return null;
}

/** How many hits the result has in all. */
export function hitCount(r: SearchResult): number {
  return SEARCH_GROUPS.reduce((n, g) => n + r[g.key].length, 0);
}

/** One row of the palette. */
export interface PaletteItem {
  id: string;
  /** The section it is listed under. */
  section: string;
  label: string;
  /** Muted text on the right (when, kind, person). */
  hint: string;
  to: string;
  /** What kind of row it is (an icon is chosen from it). */
  type: 'page' | 'search' | 'all' | SearchGroup;
  /** The hit's snippet, when it has one. */
  snippet?: string;
}

/** The palette's sections, in order, with the flat list the arrow keys move through. */
export interface PaletteModel {
  sections: { title: string; items: PaletteItem[] }[];
  items: PaletteItem[];
}

/** A hit's muted line in the palette: who, what kind and when. */
function hitHint(group: SearchGroup, hit: SearchHit, when: (iso: string) => string): string {
  const parts: string[] = [];
  if (group !== 'people' && hit.personName !== null && hit.personName.trim() !== '')
    parts.push(hit.personName);
  if (group !== 'people' && hit.kind !== '') parts.push(hit.kind.replace(/_/g, ' '));
  if (hit.when !== null) parts.push(when(hit.when));
  return parts.join(' · ');
}

/**
 * The palette for a query: "go to" the matching pages (and, with text, searching the runs or the
 * activity log for it), then the hits grouped as {@link SEARCH_GROUPS}, then "all results". The
 * search part is left out while the result is not there (or the core has no search).
 */
export function paletteModel(
  query: string,
  result: SearchResult | null,
  when: (iso: string) => string,
): PaletteModel {
  const q = query.trim();
  const lower = q.toLowerCase();
  const sections: PaletteModel['sections'] = [];
  const pages: PaletteItem[] = navPages()
    .filter((p) => lower === '' || p.label.toLowerCase().includes(lower))
    .map((p) => ({
      id: `go:${p.to}`,
      section: 'Go to',
      label: `Go to ${p.label}`,
      hint: 'Page',
      to: p.to,
      type: 'page',
    }));
  if (q === '') {
    sections.push({ title: 'Go to', items: pages });
  } else {
    const enc = encodeURIComponent(q);
    sections.push({
      title: 'Go to',
      items: [
        {
          id: 'search:runs',
          section: 'Go to',
          label: `Runs matching “${q}”`,
          hint: 'Runs',
          to: `/runs?q=${enc}`,
          type: 'search',
        },
        {
          id: 'search:activity',
          section: 'Go to',
          label: `Activity matching “${q}”`,
          hint: 'Activity',
          to: `/activity?q=${enc}`,
          type: 'search',
        },
        ...pages,
      ],
    });
    if (result !== null) {
      for (const g of SEARCH_GROUPS) {
        const hits = result[g.key];
        if (hits.length === 0) continue;
        sections.push({
          title: g.title,
          items: hits.map((h) => ({
            id: `${g.key}:${h.id}`,
            section: g.title,
            label: h.title,
            hint: hitHint(g.key, h, when),
            to: hitHref(g.key, h),
            type: g.key,
            ...(h.snippet !== null && h.snippet.trim() !== '' && h.snippet !== h.title
              ? { snippet: h.snippet }
              : {}),
          })),
        });
      }
      sections.push({
        title: 'More',
        items: [
          {
            id: 'search:all',
            section: 'More',
            label: `All results for “${q}”`,
            hint: `${hitCount(result)} found`,
            to: searchPagePath(q),
            type: 'all',
          },
        ],
      });
    }
  }
  const nonEmpty = sections.filter((s) => s.items.length > 0);
  return { sections: nonEmpty, items: nonEmpty.flatMap((s) => s.items) };
}

/**
 * The text a hit's title or snippet is split into, with the matched parts marked, so the page can
 * highlight them without HTML. Case-insensitive; an empty query marks nothing.
 */
export function markMatches(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    const at = lower.indexOf(q, i);
    if (at === -1) {
      out.push({ text: text.slice(i), hit: false });
      break;
    }
    if (at > i) out.push({ text: text.slice(i, at), hit: false });
    out.push({ text: text.slice(at, at + q.length), hit: true });
    i = at + q.length;
  }
  return out.length === 0 ? [{ text, hit: false }] : out;
}
