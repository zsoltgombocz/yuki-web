import { z } from 'zod';
import { ApiError, errorMessage, withQuery } from './api';
import { exportProblem } from './export';
import { formatUsd } from './format';

/*
 * The Analysis page: yuki-core's `GET /api/v1/analysis` (contract 2.20.0), a read-only analysis of
 * her inner life over a range of local days. The core computes every number and warning; the page
 * only lays them out. An older core answers 404: the page then says which release it needs.
 */

/** The release that brought the analysis. */
export const ANALYSIS_MIN_CORE = 'yuki-core with contract 2.20.0';

/** What the page says on a core without the route. */
export const ANALYSIS_NEEDS_CORE = `The analysis needs ${ANALYSIS_MIN_CORE}: update yuki-core.`;

/** Whether an error means the core has no analysis yet (404). */
export function isAnalysisUnsupported(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

/** The message of a failed analysis: an older core gets the release it needs. */
export function analysisErrorMessage(e: unknown): string {
  return isAnalysisUnsupported(e) ? ANALYSIS_NEEDS_CORE : errorMessage(e);
}

const visibilitySchema = z.object({ kind: z.string() }).loose();

/** How close replies came to what of her mind they carried (cosine similarity, buckets by value). */
const impactSimilaritySchema = z.object({
  measured: z.number(),
  median: z.number().nullable(),
  under30: z.number(),
  under40: z.number(),
  under50: z.number(),
  atLeast50: z.number(),
});

/**
 * Whether her mind reaches her replies (contract 2.27.0): of the delivered replies built with the
 * inner state, how many carried a thought or a finding and how close the reply came to it.
 */
export const mindImpactSchema = z.object({
  replies: z.number(),
  withThought: z.number(),
  withFinding: z.number(),
  distinctThoughts: z.number(),
  thought: impactSimilaritySchema,
  finding: impactSimilaritySchema,
  closest: z.array(
    z.object({
      runId: z.string(),
      ts: z.string(),
      lane: z.string(),
      kind: z.string(),
      similarity: z.number(),
      excerpt: z.string().nullable(),
      visibility: visibilitySchema,
    }),
  ),
});
export type MindImpact = z.infer<typeof mindImpactSchema>;
export type MindImpactSimilarity = MindImpact['thought'];

/** The release that brought the influence measuring (sections after impact). */
export const INFLUENCE_MIN_CORE = 'yuki-core 0.22.0';
/** What a section says on a core without it. */
export const NEEDS_INFLUENCE_CORE = `needs ${INFLUENCE_MIN_CORE}`;

const count = z.number();
const labelValue = z.enum(['uses', 'no', 'unsure']);
export type InfluenceLabelValue = z.infer<typeof labelValue>;
export type InfluenceKind = 'finding' | 'thought' | 'opinion';
export const INFLUENCE_KINDS: readonly InfluenceKind[] = ['finding', 'thought', 'opinion'];
const labelCounts = z.object({ uses: count, no: count, unsure: count });

/** One reply that may have used a finding, a thought or an opinion (heuristic). */
export const influenceCandidateSchema = z.object({
  runId: z.string(),
  ts: z.string(),
  lane: z.string(),
  itemId: z.string(),
  nodeId: z.string().nullable(),
  excerpt: z.string().nullable(),
  similarity: z.number(),
  visibility: visibilitySchema,
  label: labelValue.nullable(),
});
export type InfluenceCandidate = z.infer<typeof influenceCandidateSchema>;

/** Context inclusion, notes opened, candidates, labels, reliability, cost (contract 2.30.0). */
export const influenceSchema = z.object({
  thoughtMeasuredSince: z.string().nullable(),
  nodesMeasuredSince: z.string().nullable(),
  notesOpened: z.object({
    chatRuns: count,
    runs: count,
    items: z.array(
      z.object({
        runId: z.string(),
        ts: z.string(),
        lane: z.string(),
        note: z.string().nullable(),
        visibility: visibilitySchema,
      }),
    ),
  }),
  contextNodes: z
    .object({
      replies: count,
      withNodes: count,
      top: z.array(
        z.object({
          nodeId: z.string(),
          title: z.string().nullable(),
          type: z.string().nullable(),
          replies: count,
          visibility: visibilitySchema.nullable(),
        }),
      ),
    })
    .nullable(),
  vectorsSince: z.string().nullable(),
  candidates: z.object({
    finding: z.array(influenceCandidateSchema),
    thought: z.array(influenceCandidateSchema),
    opinion: z.array(influenceCandidateSchema),
  }),
  labels: z.object({ finding: labelCounts, thought: labelCounts, opinion: labelCounts }),
  reliability: z.array(
    z.object({
      kind: z.enum(['finding', 'thought', 'opinion']),
      band: z.string(),
      uses: count,
      no: count,
      unsure: count,
      precision: z.number().nullable(),
    }),
  ),
  vectorCost: z.array(
    z.object({
      day: z.string(),
      mindVectorsUsd: z.number(),
      mindImpactUsd: z.number(),
      calls: count,
    }),
  ),
});
export type Influence = z.infer<typeof influenceSchema>;

export const lifecycleSchema = z.object({
  days: z.array(
    z.object({
      day: z.string(),
      created: count,
      answered: count,
      dropped: z.object({ bored: count, crowdedOut: count, other: count }),
      merged: count,
      openAtEnd: count.nullable(),
    }),
  ),
  openAge: z.object({ under1d: count, d1to3: count, d3to7: count, over7d: count }),
  openNeverResearched: count,
  researchOutcomes: z.array(z.object({ outcome: z.string(), runs: count })),
});
export type Lifecycle = z.infer<typeof lifecycleSchema>;

export const developmentSchema = z.object({
  measured: count,
  items: z.array(
    z.object({
      thoughtId: z.string(),
      ts: z.string(),
      excerpt: z.string(),
      earlierId: z.string(),
      earlierTs: z.string(),
      earlierExcerpt: z.string(),
      similarity: z.number(),
      sharedNodes: count,
      visibility: visibilitySchema,
    }),
  ),
});
export type Development = z.infer<typeof developmentSchema>;

export const opinionSchema = z.object({
  nodeId: z.string(),
  statement: z.string(),
  status: z.string(),
  confidence: z.number().nullable(),
  createdAt: z.string(),
  changedInRange: z.boolean(),
  visibility: visibilitySchema,
  history: z.array(
    z.object({
      at: z.string(),
      statement: z.string(),
      confidence: z.number(),
      reason: z.string().nullable(),
      runId: z.string().nullable(),
    }),
  ),
  majorChanges: z.array(
    z.object({ ts: z.string(), text: z.string(), runId: z.string().nullable() }),
  ),
});
export type Opinion = z.infer<typeof opinionSchema>;

/** `GET /api/v1/analysis`. Unknown fields are ignored (the contract only adds them). */
export const analysisSchema = z.object({
  contractVersion: z.string(),
  timezone: z.string(),
  from: z.string(),
  to: z.string(),
  generatedAt: z.string(),
  coverage: z.object({
    heartbeatsFrom: z.string().nullable(),
    webSlotsFrom: z.string().nullable(),
    thoughtsKeptDays: z.number().nullable(),
  }),
  warnings: z.array(
    z.object({
      code: z.string(),
      text: z.string(),
      days: z.array(z.string()),
      numbers: z.record(z.string(), z.number()),
    }),
  ),
  days: z.array(
    z.object({
      day: z.string(),
      complete: z.boolean(),
      thoughts: z.object({
        total: z.number(),
        outward: z.number(),
        inward: z.number(),
        inferred: z.number(),
      }),
      ticks: z.number(),
      researchRuns: z.number(),
      discoveryRuns: z.number(),
      webSlots: z.object({ used: z.number(), interrupted: z.number(), cap: z.number() }).nullable(),
      readyCuriosities: z.number(),
      heartbeats: z
        .object({
          promise: z.number(),
          roam: z.number(),
          inner: z.number(),
          rest: z.number(),
          total: z.number(),
        })
        .nullable(),
      innerLifeUsd: z.number(),
      innerLifeCapUsd: z.number().nullable(),
      spendUsd: z.number(),
    }),
  ),
  topics: z.object({
    researchRuns: z.number(),
    selfRuns: z.number(),
    selfShare: z.number().nullable(),
    maxTopicShare: z.number(),
    top: z.array(
      z.object({
        topic: z.string(),
        title: z.string(),
        runs: z.number(),
        share: z.number(),
        about: z.string(),
        visibility: visibilitySchema,
      }),
    ),
  }),
  repetition: z.object({
    thoughts: z.number(),
    repeating: z.number(),
    share: z.number().nullable(),
    longestRun: z.number(),
    longestRunAt: z.string().nullable(),
    window: z.number(),
    clusters: z.array(
      z.object({
        size: z.number(),
        thoughts: z.array(
          z.object({
            id: z.string(),
            ts: z.string(),
            excerpt: z.string(),
            visibility: visibilitySchema,
          }),
        ),
      }),
    ),
  }),
  curiosities: z.object({
    openAtStart: z.number(),
    openAtEnd: z.number(),
    created: z.number(),
    answered: z.number(),
    dropped: z.object({ bored: z.number(), crowdedOut: z.number(), other: z.number() }),
    merged: z.number(),
    selfShareAtEnd: z.number().nullable(),
    selfShareCap: z.number(),
    relatedLinksCreated: z.number(),
    nodesCreated: z.number(),
  }),
  promises: z.object({
    created: z.number(),
    closed: z.number(),
    dropped: z.number(),
    openAtEnd: z.number(),
    waitingOnOther: z.number(),
    heartbeats: z.number(),
    heartbeatShare: z.number().nullable(),
  }),
  /** Optional: a core before contract 2.27.0 has no impact. */
  impact: mindImpactSchema.optional(),
  /** Optional from here on: a core before 0.22.0 (contract 2.30.0) has none of these. */
  influence: influenceSchema.optional(),
  lifecycle: lifecycleSchema.optional(),
  thoughtDays: z.array(z.object({ day: z.string(), nodes: count, topics: count })).optional(),
  development: developmentSchema.optional(),
  opinions: z.array(opinionSchema).optional(),
  topicDays: z
    .array(
      z.object({
        day: z.string(),
        researchRuns: count,
        selfRuns: count,
        top: z
          .object({ topic: z.string(), title: z.string(), runs: count, share: z.number() })
          .nullable(),
      }),
    )
    .optional(),
  health: z
    .object({
      days: z.array(
        z.object({
          day: z.string(),
          failedRuns: count,
          interruptedRuns: count,
          droppedJobs: count,
        }),
      ),
    })
    .optional(),
});
export type Analysis = z.infer<typeof analysisSchema>;
export type AnalysisDay = Analysis['days'][number];
export type AnalysisWarning = Analysis['warnings'][number];

/** The quick picks of the Analysis page. `epoch` only while a persona epoch is active. */
export type AnalysisPreset = '7d' | 'epoch' | 'custom';

/** The quick picks in order. */
export function analysisPresets(
  epochStart: string | null,
): readonly { value: AnalysisPreset; label: string }[] {
  return [
    { value: '7d', label: 'Last 7 days' },
    ...(epochStart !== null ? [{ value: 'epoch' as const, label: 'This epoch' }] : []),
    { value: 'custom', label: 'Custom' },
  ];
}

/** Query keys of the Analysis page. */
export const analysisKeys = {
  range: (from: string, to: string) => ['analysis', from, to] as const,
};

/** The proxy path and query of an analysis. */
export function analysisHref(from: string, to: string): string {
  return withQuery('/api/v1/analysis', { from, to: to === from ? undefined : to });
}

/** What is wrong with a range, or null (the export's rules: local days, at most 31). */
export function analysisProblem(from: string, to: string, today: string): string | null {
  return exportProblem(from, to, today)?.replace('per export', 'per analysis') ?? null;
}

const WARNING_TITLE: Record<string, string> = {
  repetition_run: 'Thoughts repeat',
  topic_dominates: 'One topic takes over',
  inward_days: 'Turned inward',
  silent_days: 'Silent days',
  promise_heavy: 'Promises crowd her time',
  web_underuse: 'Web hours left unused',
  web_overuse: 'Every web hour used',
  inner_life_cap: 'Inner life at its cap',
  interrupted_runs: 'Runs interrupted',
};

/** A short title for a warning card (an unknown code from a newer core: its words). */
export function warningTitle(code: string): string {
  return WARNING_TITLE[code] ?? code.replace(/_/g, ' ');
}

/** The tone of a warning: the ones about her inner life are amber, broken runs red. */
export function warningTone(code: string): 'warn' | 'bad' {
  return code === 'interrupted_runs' ? 'bad' : 'warn';
}

/** The numbers behind a warning as short text (`share 75% · runs 3`). Shares show as percent. */
export function warningNumbers(numbers: Record<string, number>): string {
  return Object.entries(numbers)
    .map(([k, v]) => {
      const label = k.replace(/([A-Z])/g, ' $1').toLowerCase();
      const isShare = /share|limit/i.test(k) && v <= 1 && !Number.isInteger(v);
      const text = isShare
        ? percent(v)
        : /usd/i.test(k)
          ? formatUsd(v)
          : String(Math.round(v * 1000) / 1000);
      return `${label.replace(/ usd$/, '')} ${text}`;
    })
    .join(' · ');
}

/** A share 0–1 as `42%`, or `–` when there is none. */
export function percent(v: number | null): string {
  return v === null ? '–' : `${Math.round(v * 100)}%`;
}

/** The share of a day's thoughts that faced inward, or null without thoughts. */
export function inwardShare(d: AnalysisDay): number | null {
  return d.thoughts.total > 0 ? d.thoughts.inward / d.thoughts.total : null;
}

/** The tone of a day's web slot use against its cap (null: no log for the day). */
export function slotTone(d: AnalysisDay): 'ok' | 'warn' | null {
  if (d.webSlots === null) return null;
  const { used, cap } = d.webSlots;
  if (cap === 0) return 'ok';
  if (d.complete && used < 0.2 * cap && d.readyCuriosities > 0) return 'warn';
  return used >= cap ? 'warn' : 'ok';
}

/** The tone of a day's inner-life spend against its cap. */
export function innerLifeTone(d: AnalysisDay): 'ok' | 'warn' | 'bad' {
  if (d.innerLifeCapUsd === null || d.innerLifeCapUsd <= 0) return 'ok';
  const r = d.innerLifeUsd / d.innerLifeCapUsd;
  return r >= 1 ? 'bad' : r >= 0.8 ? 'warn' : 'ok';
}

/** Short weekday and day for a chart label (`Mon 14`), from a local day `YYYY-MM-DD`. */
export function dayLabel(day: string): string {
  const d = new Date(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10)),
  );
  return `${d.toLocaleDateString('en', { weekday: 'short' })} ${d.getDate()}`;
}

/** The days totalled: thoughts, research, discovery, web slots and spend over the range. */
export function analysisTotals(a: Analysis): {
  thoughts: number;
  inward: number;
  research: number;
  discovery: number;
  slotsUsed: number;
  spendUsd: number;
  innerLifeUsd: number;
} {
  return a.days.reduce(
    (t, d) => ({
      thoughts: t.thoughts + d.thoughts.total,
      inward: t.inward + d.thoughts.inward,
      research: t.research + d.researchRuns,
      discovery: t.discovery + d.discoveryRuns,
      slotsUsed: t.slotsUsed + (d.webSlots?.used ?? 0),
      spendUsd: t.spendUsd + d.spendUsd,
      innerLifeUsd: t.innerLifeUsd + d.innerLifeUsd,
    }),
    {
      thoughts: 0,
      inward: 0,
      research: 0,
      discovery: 0,
      slotsUsed: 0,
      spendUsd: 0,
      innerLifeUsd: 0,
    },
  );
}

/** What the Mind in replies section says when no similarity was measured. */
export const IMPACT_NOT_MEASURED = 'No similarity measured: semantic recall off or no replies yet.';

/** A cosine similarity as `.42` (two decimals, no leading zero), or `–` when there is none. */
export function similarity(v: number | null): string {
  if (v === null) return '–';
  const t = v.toFixed(2);
  return t.startsWith('0.') ? t.slice(1) : t.startsWith('-0.') ? `-${t.slice(2)}` : t;
}

/** The similarity buckets of a summary in order, with their labels. */
export function similarityBuckets(
  s: MindImpactSimilarity,
): readonly { key: string; label: string; value: number }[] {
  return [
    { key: 'under30', label: '<.30', value: s.under30 },
    { key: 'under40', label: '.30–.40', value: s.under40 },
    { key: 'under50', label: '.40–.50', value: s.under50 },
    { key: 'atLeast50', label: '.50+', value: s.atLeast50 },
  ];
}

/** The yuki-web endpoint that files an `influence_label` request. */
export const INFLUENCE_LABEL_PATH = '/admin/influence/label';

/** What a kind of candidate is called. */
export const KIND_TITLE: Record<InfluenceKind, string> = {
  finding: 'Research findings',
  thought: 'Thoughts',
  opinion: 'Opinions',
};

/** The similarity bands in order with their labels. */
export const BAND_LABEL: Record<string, string> = {
  under30: '<.30',
  under40: '.30–.40',
  under50: '.40–.50',
  atLeast50: '.50+',
};

/** "12 of 40" with a share, or "not available" when nothing was measured. */
export function ofText(part: number, total: number): string {
  return total === 0 ? 'not available' : `${part} of ${total} (${percent(part / total)})`;
}

/** The measuring cost over the range (vectors and similarity), in USD. */
export function measuringCost(i: Influence): number {
  return i.vectorCost.reduce((n, d) => n + d.mindVectorsUsd + d.mindImpactUsd, 0);
}
