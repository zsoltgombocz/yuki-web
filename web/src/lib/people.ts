import { z } from 'zod';
import { openPromiseSchema } from './promises';
import { turnSummarySchema, visibilitySchema } from './schemas';

/*
 * The People page: yuki-core's `GET /api/v1/people` and `GET /api/v1/people/{id}` (contract
 * 2.13.0; her pages about the person and thread end times since 2.21.0). Names, facts and threads are written by people and the model: the page renders them as
 * text only.
 */

/** Whether Yuki may reach out to a person on her own. */
export const OUTREACH = ['enabled', 'reduced', 'disabled'] as const;

/** `GET /api/v1/people`, one item. Unknown fields are ignored. */
export const personSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  isOwner: z.boolean(),
  outreach: z.string(),
  lastDmAt: z.string().nullable(),
  lastHeardAt: z.string().nullable(),
  counts: z.object({
    openThreads: z.number(),
    openPromises: z.number(),
    curiosities: z.number(),
    facts: z.number(),
  }),
  mindNodes: z.number(),
  /** Live mind nodes linked to them by type (contract 2.35.0; absent on an older core). */
  liveNodes: z.record(z.string(), z.number()).optional(),
});
export type PersonSummary = z.infer<typeof personSummarySchema>;

/** `GET /api/v1/people`. */
export const personListSchema = z.object({ items: z.array(personSummarySchema) });

/** A memory as `/people/{id}` and `/memories` report it. */
export const memoryItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  personId: z.string().nullable(),
  personName: z.string().nullable(),
  title: z.string().nullable(),
  section: z.string().nullable(),
  content: z.string(),
  status: z.string(),
  visibility: visibilitySchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  revisions: z.number(),
  /**
   * A thread that is a time-bound activity (a movie, an exam): its estimated end. Contract 2.21.0;
   * an older core sends nothing.
   */
  endsAt: z.string().nullable().optional(),
});
export type MemoryItem = z.infer<typeof memoryItemSchema>;

/** A mind node about a person. */
export const personMindNodeSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  status: z.string(),
  score: z.number().nullable(),
});

/** `GET /api/v1/people/{id}`. */
export const personDetailSchema = z.object({
  person: personSummarySchema,
  /**
   * Her pages about the person in her own words, one per compartment (public and their private
   * one). Contract 2.21.0; an older core sends nothing.
   */
  pages: z.array(memoryItemSchema).optional(),
  threads: z.array(memoryItemSchema),
  promises: z.array(openPromiseSchema),
  curiosities: z.array(memoryItemSchema),
  /** The newest facts (the core sends at most 50). */
  facts: z.array(memoryItemSchema),
  mindNodes: z.array(personMindNodeSchema),
  runs: z.array(turnSummarySchema),
});
export type PersonDetail = z.infer<typeof personDetailSchema>;

/** Query keys of the People page. */
export const peopleKeys = {
  all: ['people'] as const,
  list: ['people', 'list'] as const,
  detail: (id: string) => ['people', 'detail', id] as const,
};

/**
 * The API path of one person. Ids look like `discord:123`: the colon stays as it is (the proxy
 * only lets plain path characters through); anything else is encoded.
 */
export function personApiPath(id: string): string {
  return `/api/v1/people/${encodeURIComponent(id).replace(/%3A/gi, ':')}`;
}

/** The People page with a person open in the drawer. */
export function personPagePath(id: string): string {
  return `/people?person=${encodeURIComponent(id)}`;
}

/** How a person's outreach reads, with its badge tone. */
export function outreachInfo(outreach: string): {
  label: string;
  tone: 'ok' | 'warn' | 'quiet';
  title: string;
} {
  switch (outreach) {
    case 'enabled':
      return { label: 'outreach on', tone: 'ok', title: 'She may write to them on her own.' };
    case 'reduced':
      return {
        label: 'outreach reduced',
        tone: 'warn',
        title: 'She writes to them on her own only rarely.',
      };
    case 'disabled':
      return { label: 'outreach off', tone: 'quiet', title: 'She never writes to them first.' };
    default:
      return { label: outreach, tone: 'quiet', title: outreach };
  }
}

/** A group of the people list. */
export type PeopleGroup = 'owner' | 'week' | 'earlier' | 'never';

/** The headings of {@link groupPeople}'s groups, in order. */
export const PEOPLE_GROUPS: readonly { key: PeopleGroup; title: string }[] = [
  { key: 'owner', title: 'You' },
  { key: 'week', title: 'Talked this week' },
  { key: 'earlier', title: 'Earlier' },
  { key: 'never', title: 'Never in a DM' },
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The latest contact with a person (a DM or anything heard from them), in ms, or null. */
export function lastContact(p: Pick<PersonSummary, 'lastDmAt' | 'lastHeardAt'>): number | null {
  const times = [p.lastDmAt, p.lastHeardAt]
    .map((t) => (t === null ? Number.NaN : Date.parse(t)))
    .filter((t) => Number.isFinite(t));
  return times.length === 0 ? null : Math.max(...times);
}

/**
 * People grouped for the list: the owner first, then whoever she talked with in the last seven
 * days, then earlier contacts, then people she never had a DM with. Within a group, the latest
 * contact first (then by name).
 */
export function groupPeople(
  people: readonly PersonSummary[],
  now: number,
): { key: PeopleGroup; title: string; items: PersonSummary[] }[] {
  const sorted = [...people].sort((a, b) => {
    const ta = lastContact(a) ?? Number.NEGATIVE_INFINITY;
    const tb = lastContact(b) ?? Number.NEGATIVE_INFINITY;
    return ta === tb ? a.name.localeCompare(b.name) : ta < tb ? 1 : -1;
  });
  const groupOf = (p: PersonSummary): PeopleGroup => {
    if (p.isOwner) return 'owner';
    if (p.lastDmAt === null) return 'never';
    const last = lastContact(p);
    return last !== null && now - last <= WEEK_MS ? 'week' : 'earlier';
  };
  return PEOPLE_GROUPS.map((g) => ({
    ...g,
    items: sorted.filter((p) => groupOf(p) === g.key),
  })).filter((g) => g.items.length > 0);
}

/** People filtered by a text (name or id), case-insensitive. */
export function filterPeople(people: readonly PersonSummary[], query: string): PersonSummary[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...people];
  return people.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
}

/** The live node counts of a person in words, most first: `2 commitments · 1 ask`; `—` when none. */
export function liveNodesText(live: Readonly<Record<string, number>> | undefined): string {
  if (live === undefined) return '—';
  const plural: Record<string, string> = {
    commitment: 'commitments',
    deliverable: 'deliverables',
    situation: 'situations',
    ask: 'asks',
    fact: 'facts',
    impression: 'impressions',
    curiosity: 'curiosities',
  };
  const parts = Object.entries(live)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t, n]) => `${String(n)} ${n === 1 ? t : (plural[t] ?? `${t}s`)}`);
  return parts.length === 0 ? '—' : parts.join(' · ');
}
