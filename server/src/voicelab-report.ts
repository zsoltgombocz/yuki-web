import { z } from 'zod';

/*
 * The files of a finished voicelab run that root publishes to `<admin_dir>/voicelab/<request id>/`:
 * the blind report (what the owner rates), the key (which label is which variant) and the reply
 * metrics. They are written by yuki-core's `yukictl voicelab job`; unknown extra fields are
 * ignored so a newer core can add some. The results are computed here from the key once every
 * situation is rated, so the ranking is never influenced by knowing the variants.
 */

const label = z.string().min(1).max(8);

/** `report.json`: the situations with their candidate replies under neutral labels. */
export const blindReportSchema = z.object({
  run: z.string(),
  labels: z.array(label),
  situations: z.array(
    z.object({
      id: z.string().min(1).max(200),
      date: z.string().nullable(),
      time: z.string().nullable(),
      /** The owner's message(s) of this turn. */
      turn: z.string(),
      lookFor: z.string(),
      /** The last lines before the turn. */
      history: z.array(
        z.object({
          from: z.enum(['person', 'yuki']),
          text: z.string(),
          at: z.string().nullable(),
        }),
      ),
      /** What Yuki actually answered, or null. */
      reference: z.string().nullable(),
      cells: z.array(
        z.object({
          label,
          reply: z.string(),
          mood: z.string().nullable(),
          expression: z.string().nullable(),
          failed: z.boolean(),
        }),
      ),
    }),
  ),
});
export type BlindReport = z.infer<typeof blindReportSchema>;

const candidateSchema = z.union([
  z.object({ variant: z.string(), sample: z.number().int().min(0) }),
  // Older keys name only the variant (one sample per variant).
  z.string().transform((variant) => ({ variant, sample: 0 })),
]);

/** `key.json`: per situation, which label is which variant and sample. */
export const voicelabKeySchema = z.object({
  run: z.string(),
  labels: z.record(z.string(), z.record(z.string(), candidateSchema)),
  variants: z.array(z.object({ id: z.string(), model: z.string() })),
});
export type VoicelabKey = z.infer<typeof voicelabKeySchema>;

/** `metrics.json`: per variant, reply length and how often a reply asks about the person or opens a new topic. */
export const voicelabMetricsSchema = z.object({
  variants: z.array(
    z.object({
      variant: z.string(),
      model: z.string(),
      replies: z.number().int(),
      avgChars: z.number(),
      askShare: z.number().nullable(),
      newTopicShare: z.number().nullable(),
      unclassified: z.number().int(),
    }),
  ),
  replies: z.array(z.unknown()),
});
export type VoicelabMetrics = z.infer<typeof voicelabMetricsSchema>;

/** One saved ranking: the labels of a situation, best first. */
export interface SituationRating {
  situation: string;
  order: string[];
  note: string | null;
  updatedAt: number;
}

/** Per variant, from the rankings and the metrics. */
export interface VariantResult {
  variant: string;
  model: string | null;
  /** Average rank of the variant's replies (1 = best). */
  avgRank: number;
  /** Situations where one of its replies was ranked best. */
  wins: number;
  /** Situations it had a reply in. */
  situations: number;
  avgChars: number | null;
  askShare: number | null;
  newTopicShare: number | null;
}

/** One situation's ranking with the labels resolved. */
export interface SituationResult {
  id: string;
  date: string | null;
  time: string | null;
  turn: string;
  note: string | null;
  order: { rank: number; label: string; variant: string; sample: number }[];
}

/** The unblinded results of a fully rated run. */
export interface VoicelabResults {
  run: string;
  variants: VariantResult[];
  situations: SituationResult[];
}

/** Why the results cannot be computed. */
export type ResultsError =
  { code: 'not_rated'; rated: number; total: number } | { code: 'key_mismatch'; message: string };

/** The labels a situation's ranking must order (every candidate, each once). */
export function situationLabels(report: BlindReport, situation: string): string[] | null {
  const s = report.situations.find((x) => x.id === situation);
  return s === undefined ? null : s.cells.map((c) => c.label);
}

/** Whether `order` ranks exactly the labels `labels` (all of them, each once). */
export function isCompleteOrder(order: readonly string[], labels: readonly string[]): boolean {
  if (order.length !== labels.length) return false;
  const want = new Set(labels);
  const seen = new Set<string>();
  for (const l of order) {
    if (!want.has(l) || seen.has(l)) return false;
    seen.add(l);
  }
  return true;
}

/** The ratings that are complete orders for the report's current situations. */
export function validRatings(
  report: BlindReport,
  ratings: readonly SituationRating[],
): Map<string, SituationRating> {
  const byId = new Map(ratings.map((r) => [r.situation, r]));
  const out = new Map<string, SituationRating>();
  for (const s of report.situations) {
    const r = byId.get(s.id);
    if (
      r !== undefined &&
      isCompleteOrder(
        r.order,
        s.cells.map((c) => c.label),
      )
    )
      out.set(s.id, r);
  }
  return out;
}

/**
 * Unblinds a fully rated run: per variant the average rank (1 = best), the wins and the
 * situations it appeared in, next to its metrics; per situation the ranking with the variants.
 * Refuses while a situation is unrated, and when the key does not cover the report.
 */
export function computeResults(
  report: BlindReport,
  ratings: readonly SituationRating[],
  key: VoicelabKey,
  metrics: VoicelabMetrics | null,
): { ok: true; value: VoicelabResults } | { ok: false; error: ResultsError } {
  const rated = validRatings(report, ratings);
  if (rated.size < report.situations.length)
    return {
      ok: false,
      error: { code: 'not_rated', rated: rated.size, total: report.situations.length },
    };
  if (key.run !== report.run)
    return {
      ok: false,
      error: { code: 'key_mismatch', message: 'The key belongs to another run than the report.' },
    };

  const acc = new Map<string, { rankSum: number; count: number; wins: number; seen: number }>();
  const situations: SituationResult[] = [];
  for (const s of report.situations) {
    const rating = rated.get(s.id);
    const labels = key.labels[s.id];
    if (rating === undefined || labels === undefined)
      return {
        ok: false,
        error: { code: 'key_mismatch', message: `The key has no labels for situation ${s.id}.` },
      };
    const order: SituationResult['order'] = [];
    for (const [i, l] of rating.order.entries()) {
      const c = labels[l];
      if (c === undefined)
        return {
          ok: false,
          error: { code: 'key_mismatch', message: `The key has no label ${l} in ${s.id}.` },
        };
      order.push({ rank: i + 1, label: l, variant: c.variant, sample: c.sample });
    }
    const inSituation = new Set<string>();
    for (const o of order) {
      const a = acc.get(o.variant) ?? { rankSum: 0, count: 0, wins: 0, seen: 0 };
      a.rankSum += o.rank;
      a.count += 1;
      if (o.rank === 1) a.wins += 1;
      if (!inSituation.has(o.variant)) {
        a.seen += 1;
        inSituation.add(o.variant);
      }
      acc.set(o.variant, a);
    }
    situations.push({
      id: s.id,
      date: s.date,
      time: s.time,
      turn: s.turn,
      note: rating.note,
      order,
    });
  }

  const model = new Map(key.variants.map((v) => [v.id, v.model]));
  const metric = new Map((metrics?.variants ?? []).map((m) => [m.variant, m]));
  const variants: VariantResult[] = [...acc.entries()].map(([variant, a]) => {
    const m = metric.get(variant);
    return {
      variant,
      model: model.get(variant) ?? m?.model ?? null,
      avgRank: a.rankSum / a.count,
      wins: a.wins,
      situations: a.seen,
      avgChars: m?.avgChars ?? null,
      askShare: m?.askShare ?? null,
      newTopicShare: m?.newTopicShare ?? null,
    };
  });
  variants.sort(
    (x, y) => x.avgRank - y.avgRank || y.wins - x.wins || x.variant.localeCompare(y.variant),
  );
  return { ok: true, value: { run: report.run, variants, situations } };
}
