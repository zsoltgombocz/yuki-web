import { z } from 'zod';
import { adminResultSchema } from './persona';

/*
 * The voicelab pages: a replay of the owner's DM over one local day with chosen model variants,
 * rated blind (labels A, B, … in the report's own shuffled order) and unblinded from the key
 * only after every situation is rated. The server and root check every value again.
 */

/** Most variants in one run, most samples per variant and turn, the highest spend cap (USD). */
export const VOICELAB_MAX_VARIANTS = 6;
export const VOICELAB_MAX_SAMPLES = 3;
export const VOICELAB_MAX_USD = 20;
/** The spend cap a new run starts with (USD). */
export const VOICELAB_DEFAULT_USD = 2;
/** The variants chosen by default when the server offers them. */
export const VOICELAB_DEFAULT_VARIANTS = ['gemma-tuned', 'sonnet-ref', 'deepseek-pro'] as const;
/** Longest note of a rating. */
export const RATING_MAX_NOTE = 1000;

export const voicelabVariantsSchema = z.object({
  variants: z.array(z.object({ id: z.string(), model: z.string() })),
});
export type VoicelabVariant = z.infer<typeof voicelabVariantsSchema>['variants'][number];

const statusSchema = z.enum(['pending', 'applied', 'refused', 'failed', 'expired', 'running']);

export const voicelabRunSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  status: statusSchema,
  params: z
    .object({
      from: z.string(),
      to: z.string(),
      variants: z.array(z.string()),
      samples: z.number(),
      maxUsd: z.number(),
      personaFiles: z.array(z.string()),
    })
    .nullable(),
  result: adminResultSchema.nullable(),
  resultError: z.object({ code: z.string(), message: z.string() }).nullable(),
  hint: z.string().nullable(),
  report: z.object({ situations: z.number() }).nullable(),
  reportError: z.object({ code: z.string(), message: z.string() }).nullable(),
  rated: z.number(),
});
export type VoicelabRun = z.infer<typeof voicelabRunSchema>;
export const voicelabRunsSchema = z.object({ items: z.array(voicelabRunSchema) });

const cellSchema = z.object({
  label: z.string(),
  reply: z.string(),
  mood: z.string().nullable(),
  expression: z.string().nullable(),
  failed: z.boolean(),
});
const situationSchema = z.object({
  id: z.string(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  turn: z.string(),
  lookFor: z.string(),
  history: z.array(
    z.object({ from: z.enum(['person', 'yuki']), text: z.string(), at: z.string().nullable() }),
  ),
  reference: z.string().nullable(),
  cells: z.array(cellSchema),
});
export const blindReportSchema = z.object({
  run: z.string(),
  labels: z.array(z.string()),
  situations: z.array(situationSchema),
});
export type BlindReport = z.infer<typeof blindReportSchema>;
export type ReportSituation = z.infer<typeof situationSchema>;
export type ReportCell = z.infer<typeof cellSchema>;

export const ratingSchema = z.object({
  situation: z.string(),
  order: z.array(z.string()),
  note: z.string().nullable(),
  updatedAt: z.number(),
});
export type Rating = z.infer<typeof ratingSchema>;
export const ratingsSchema = z.object({ items: z.array(ratingSchema) });

export const voicelabResultsSchema = z.object({
  run: z.string(),
  variants: z.array(
    z.object({
      variant: z.string(),
      model: z.string().nullable(),
      avgRank: z.number(),
      wins: z.number(),
      situations: z.number(),
      avgChars: z.number().nullable(),
      askShare: z.number().nullable(),
      newTopicShare: z.number().nullable(),
    }),
  ),
  situations: z.array(
    z.object({
      id: z.string(),
      date: z.string().nullable(),
      time: z.string().nullable(),
      turn: z.string(),
      note: z.string().nullable(),
      order: z.array(
        z.object({ rank: z.number(), label: z.string(), variant: z.string(), sample: z.number() }),
      ),
    }),
  ),
});
export type VoicelabResults = z.infer<typeof voicelabResultsSchema>;

/** Query keys of the voicelab pages. */
export const voicelabKeys = {
  variants: ['admin', 'voicelab', 'variants'] as const,
  runs: ['admin', 'voicelab', 'runs'] as const,
  report: (id: string) => ['admin', 'voicelab', 'report', id] as const,
  ratings: (id: string) => ['admin', 'voicelab', 'ratings', id] as const,
  results: (id: string) => ['admin', 'voicelab', 'results', id] as const,
};

/** The default selection: the usual comparison set where the server offers it, else the first variant. */
export function defaultVariants(available: readonly string[]): string[] {
  const picked = VOICELAB_DEFAULT_VARIANTS.filter((v) => available.includes(v));
  if (picked.length > 0) return picked;
  return available.slice(0, 1);
}

/** The local span as the server wants it: `YYYY-MM-DD HH:MM`. */
export function localSpan(date: string, from: string, to: string): { from: string; to: string } {
  return { from: `${date} ${from}`, to: `${date} ${to}` };
}

/** Why the span is not accepted yet, or null (one local day, start before end). */
export function spanProblem(date: string, from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Choose a day.';
  if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) return 'Choose a start and an end.';
  if (to <= from) return 'The end must be after the start.';
  return null;
}

/** The params of an estimate or a run, exactly as sent (without the code). */
export interface VoicelabParams {
  from: string;
  to: string;
  variants: string[];
  samples: number;
  maxUsd: number;
  persona?: { name: string; content: string }[];
}

/** A stable text of params, to tell whether an estimate still matches the form. */
export function paramsKey(p: VoicelabParams): string {
  return JSON.stringify([
    p.from,
    p.to,
    [...p.variants].sort(),
    p.samples,
    p.maxUsd,
    (p.persona ?? []).map((f) => [f.name, f.content]).sort(),
  ]);
}

/** The ranking of one situation while the owner orders it. */
export interface RankingState {
  /** Labels, best first. */
  order: string[];
  /** Whether it differs from what was loaded or saved. */
  dirty: boolean;
}

/** A change to the ranking. */
export type RankingAction =
  /** Move a label up (negative) or down (positive) by some places. */
  | { type: 'move'; label: string; delta: number }
  /** Move a label to an index (drag and drop). */
  | { type: 'moveTo'; label: string; index: number }
  /** Start over from an order (loaded, or after saving). */
  | { type: 'reset'; order: readonly string[] };

/** The ranking after `a`. Unknown labels and moves past either end change nothing. */
export function rankingReducer(s: RankingState, a: RankingAction): RankingState {
  if (a.type === 'reset') return { order: [...a.order], dirty: false };
  const from = s.order.indexOf(a.label);
  if (from < 0) return s;
  const target = a.type === 'move' ? from + a.delta : a.index;
  const to = Math.max(0, Math.min(s.order.length - 1, target));
  if (to === from) return s;
  const order = [...s.order];
  order.splice(from, 1);
  order.splice(to, 0, a.label);
  return { order, dirty: true };
}

/** The starting order of a situation: its saved ranking, or the report's label order. */
export function initialOrder(situation: ReportSituation, rating: Rating | undefined): string[] {
  const labels = situation.cells.map((c) => c.label);
  if (rating !== undefined && isCompleteOrder(rating.order, labels)) return [...rating.order];
  return labels;
}

/** Whether `order` ranks exactly `labels` (all, each once). */
export function isCompleteOrder(order: readonly string[], labels: readonly string[]): boolean {
  return (
    order.length === labels.length &&
    new Set(order).size === order.length &&
    order.every((l) => labels.includes(l))
  );
}

/** How many situations have a valid saved ranking, and the first one without. */
export function ratingProgress(
  report: BlindReport,
  ratings: readonly Rating[],
): { rated: number; total: number; firstUnrated: number | null } {
  const byId = new Map(ratings.map((r) => [r.situation, r]));
  let rated = 0;
  let firstUnrated: number | null = null;
  report.situations.forEach((s, i) => {
    const r = byId.get(s.id);
    if (
      r !== undefined &&
      isCompleteOrder(
        r.order,
        s.cells.map((c) => c.label),
      )
    )
      rated += 1;
    else firstUnrated ??= i;
  });
  return { rated, total: report.situations.length, firstUnrated };
}

/** `12%`, or `–` when nothing could be classified. */
export function formatShare(v: number | null): string {
  return v === null ? '–' : `${Math.round(v * 100)}%`;
}

/** Where the followed voicelab run's request id is kept, so a reload resumes the progress. */
const TRACKED_KEY = 'yuki-web.voicelab-request';

/** The voicelab run being followed (this tab only), or null. */
export function trackedVoicelabRun(): string | null {
  try {
    return sessionStorage.getItem(TRACKED_KEY);
  } catch {
    return null;
  }
}

/** Starts or stops following a voicelab run across reloads. */
export function setTrackedVoicelabRun(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(TRACKED_KEY);
    else sessionStorage.setItem(TRACKED_KEY, id);
  } catch {
    // Private mode without storage: the progress still shows until the tab closes.
  }
}
