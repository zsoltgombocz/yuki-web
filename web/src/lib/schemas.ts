import { z } from 'zod';

/*
 * Response schemas of yuki-core's read-only API (contract ^2.4.0, see contracts/*.schema.json).
 * Unknown fields are ignored so minor contract additions do not break the viewer.
 */

const nullableString = z.string().nullable();

export const visibilitySchema = z.union([
  z.object({ kind: z.literal('public') }),
  z.object({ kind: z.literal('private'), audience: z.array(z.string()) }),
]);
export type Visibility = z.infer<typeof visibilitySchema>;

export const turnSummarySchema = z.object({
  runId: z.string(),
  startedAt: z.string(),
  endedAt: nullableString,
  kind: z.string(),
  lane: nullableString,
  laneName: z.string(),
  person: nullableString,
  /** The person's display name, when the core knows it (contract 2.13.0; absent on an older core). */
  personName: nullableString.optional(),
  outcome: z.string(),
  models: z.array(z.string()),
  fallback: z.boolean(),
  tools: z.array(z.object({ name: z.string(), ok: z.boolean() })),
  latencyMs: z.number().nullable(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cachedTokens: z.number(),
  costUsd: z.number(),
  error: nullableString,
  question: nullableString,
  reply: nullableString,
  replyMessageId: nullableString,
  replyPlatformMessageId: nullableString,
  hasTrace: z.boolean(),
});
export type TurnSummary = z.infer<typeof turnSummarySchema>;

export const llmCallSchema = z.object({
  id: z.string(),
  time: z.string(),
  role: z.string(),
  model: z.string(),
  purpose: z.string(),
  attempt: z.number(),
  inputTokens: z.number(),
  cachedTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
  latencyMs: z.number(),
  outcome: z.string(),
  error: nullableString,
});
export type LlmCall = z.infer<typeof llmCallSchema>;

export const toolCallSchema = z.object({
  id: z.string(),
  time: z.string(),
  tool: z.string(),
  arguments: z.string(),
  resultSummary: nullableString,
  ok: z.boolean(),
  durationMs: z.number(),
});
export type ToolCall = z.infer<typeof toolCallSchema>;

export const runMessageSchema = z.object({
  id: z.string(),
  time: z.string(),
  role: z.enum(['user', 'yuki']),
  personId: nullableString,
  channel: z.string(),
  text: z.string(),
  platformMessageId: nullableString,
});
export type RunMessage = z.infer<typeof runMessageSchema>;

export const runDetailSchema = z.object({
  run: turnSummarySchema,
  visibility: visibilitySchema,
  llmCalls: z.array(llmCallSchema),
  toolCalls: z.array(toolCallSchema),
  messages: z.array(runMessageSchema),
  links: z.object({ trace: nullableString, logs: z.string(), activity_log: z.string() }),
});
export type RunDetail = z.infer<typeof runDetailSchema>;

export const contextLayerSchema = z.object({
  layer: z.string(),
  tokens: z.number(),
  items: z.array(z.object({ id: z.string(), kind: z.string() })),
  dropped: z.number().optional(),
});

export const traceSchema = z.object({
  schemaVersion: z.number(),
  runId: z.string(),
  createdAt: z.string(),
  lane: z.string(),
  kind: z.string(),
  purpose: z.string(),
  visibility: visibilitySchema,
  outcome: z.string().optional(),
  error: z.string().optional(),
  turn: z
    .object({
      id: z.string(),
      kind: z.string(),
      source: z.string(),
      addressed: z.boolean(),
      priority: z.number(),
      events: z.number(),
      waitedMs: z.number(),
      reason: z.string(),
      person: z.string().optional(),
      proactive: z
        .object({ origin: z.string(), reasons: z.array(z.string()), late: z.boolean() })
        .optional(),
    })
    .optional(),
  context: z
    .object({
      layers: z.array(contextLayerSchema),
      totalTokens: z.number(),
      limitTokens: z.number().optional(),
      overBudget: z.boolean(),
    })
    .optional(),
  llm: z.array(
    z.object({
      purpose: z.string(),
      role: z.string(),
      request: z.array(z.unknown()),
      toolNames: z.array(z.string()),
      contextLimit: z.number().optional(),
      adjustments: z
        .array(z.object({ model: z.string(), reason: z.string(), limitTokens: z.number() }))
        .optional(),
      response: z
        .object({
          model: z.string(),
          provider: z.string().optional(),
          fallback: z.boolean(),
          content: z.string(),
          toolCalls: z.array(z.object({ name: z.string(), arguments: z.string() })),
          inputTokens: z.number(),
          outputTokens: z.number(),
          cachedTokens: z.number(),
          costUsd: z.number(),
          latencyMs: z.number(),
          reasoning: z.string().optional(),
          reasoningEffort: z.string().optional(),
        })
        .optional(),
      error: z.string().optional(),
    }),
  ),
  tools: z.array(
    z.object({
      name: z.string(),
      arguments: z.string(),
      ok: z.boolean(),
      result: z.string(),
      truncated: z.boolean(),
    }),
  ),
  promise: z.unknown().optional(),
  mood: z
    .object({ source: z.string(), value: nullableString, error: z.string().optional() })
    .optional(),
  expression: z
    .object({
      mood: nullableString,
      value: nullableString,
      position: z.string(),
      skippedRecent: z.number(),
      stripped: z.boolean(),
    })
    .optional(),
  toolLeaks: z
    .array(z.object({ model: z.string(), snippet: z.string(), action: z.string() }))
    .optional(),
  promiseWithoutAction: z
    .array(
      z.object({
        model: z.string(),
        phrase: z.string(),
        expected: z.array(z.string()),
        action: z.string(),
      }),
    )
    .optional(),
  rationale: z.object({ label: z.string(), text: z.string() }).optional(),
  closing: z
    .object({
      status: z.string(),
      leaving: z.boolean(),
      confidence: z.number().optional(),
      activity: nullableString.optional(),
      latencyMs: z.number().optional(),
      error: z.string().optional(),
    })
    .optional(),
  repetition: z
    .object({
      similarity: z.number(),
      threshold: z.number(),
      regenerated: z.boolean(),
      rephraseRunId: z.string().optional(),
      rephraseOf: z.string().optional(),
    })
    .optional(),
  guard: z.object({ decision: z.string(), reason: z.string().optional() }).optional(),
  /**
   * The output content filter's hits on this reply (contract 2.26.0; absent on an older core or
   * when nothing was hit). Never the matched words, only the layer, category and action. Layer
   * and action are read as strings so a value a newer core adds still parses.
   */
  contentFilter: z
    .array(z.object({ layer: z.string(), category: z.string(), action: z.string() }))
    .optional(),
  delivery: z
    .object({
      status: z.string(),
      text: z.string().optional(),
      platformMessageIds: z.array(z.string()).optional(),
      reason: z.string().optional(),
      at: z.string(),
    })
    .optional(),
});
export type Trace = z.infer<typeof traceSchema>;

/** The content filter's layers (contract 2.26.0): the owner's blocklist, or the topic check. */
export const CONTENT_FILTER_LAYERS = ['blocklist', 'topic'] as const;
/** What a content filter hit did to the text (contract 2.26.0). */
export const CONTENT_FILTER_ACTIONS = ['rewritten', 'deflected', 'held', 'logged'] as const;

export const ACTIVITY_CATEGORIES = [
  'heartbeat',
  'result',
  'decision',
  'memory',
  'tools',
  'user_tools',
  'cost',
  'alert',
  'nightly',
  'backup',
] as const;

export const activityEntrySchema = z.object({
  id: z.number(),
  time: z.string(),
  category: z.string(),
  type: z.string(),
  lane: nullableString,
  runId: nullableString,
  text: z.string(),
  link: nullableString,
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

export const logEventSchema = z.object({
  id: z.number(),
  time: z.string(),
  level: z.enum(LOG_LEVELS),
  module: nullableString,
  lane: nullableString,
  runId: nullableString,
  eventId: nullableString,
  msg: z.string(),
  fields: z.record(z.string(), z.unknown()),
});
export type LogEvent = z.infer<typeof logEventSchema>;

export const budgetSchema = z.object({
  day: z.string(),
  spentUsd: z.number(),
  dailyUsd: z.number(),
  level: z.string(),
  /**
   * Today's inner-life spend (thought ticks, research, heartbeats) and its cap (contract 2.13.0;
   * absent on an older core).
   */
  innerLife: z.object({ spentUsd: z.number(), capUsd: z.number() }).optional(),
});
export type Budget = z.infer<typeof budgetSchema>;

export const costItemSchema = z.object({
  day: z.string(),
  role: z.string(),
  model: z.string(),
  calls: z.number(),
  failedCalls: z.number(),
  inputTokens: z.number(),
  cachedTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
});
export type CostItem = z.infer<typeof costItemSchema>;

/** Where spend comes from: replies and outreach, the inner life, or upkeep (nightly, weekly…). */
export const COST_ORIGINS = ['chat', 'inner_life', 'upkeep'] as const;

/** Spend of one local day and origin (contract 2.13.0). Unknown origins are kept as text. */
export const costOriginRowSchema = z.object({
  day: z.string(),
  origin: z.string(),
  calls: z.number(),
  costUsd: z.number(),
});
export type CostOriginRow = z.infer<typeof costOriginRowSchema>;

export const costSummarySchema = z.object({
  items: z.array(costItemSchema),
  nextCursor: nullableString,
  totals: z.object({ calls: z.number(), costUsd: z.number() }),
  /** Spend per day by origin, for every role and model (absent on an older core). */
  byOrigin: z.array(costOriginRowSchema).optional(),
  /** The whole range per model (contract 2.43.0; absent on an older core). */
  byModel: z
    .array(
      z.object({
        model: z.string(),
        calls: z.number(),
        failedCalls: z.number(),
        costUsd: z.number(),
        /** Median answer time of its successful calls (null: none). */
        medianMs: z.number().nullable(),
      }),
    )
    .optional(),
  /** The whole range per recorded purpose (contract 2.43.0; absent on an older core). */
  byPurpose: z
    .array(
      z.object({
        purpose: z.string(),
        origin: z.string(),
        calls: z.number(),
        failedCalls: z.number(),
        costUsd: z.number(),
      }),
    )
    .optional(),
  budget: budgetSchema,
});
export type CostSummary = z.infer<typeof costSummarySchema>;

export const jobSchema = z.object({
  name: z.string(),
  lastRunAt: nullableString,
  lastOutcome: nullableString,
  state: z.record(z.string(), z.unknown()),
});
export type Job = z.infer<typeof jobSchema>;

export const REMINDER_STATUSES = ['pending', 'delivered', 'cancelled', 'failed'] as const;

export const reminderSchema = z.object({
  id: z.string(),
  dueAt: z.string(),
  note: z.string(),
  origin: z.string(),
  requestedBy: nullableString,
  personId: nullableString,
  channel: nullableString,
  status: z.string(),
  createdRunId: nullableString,
  deliveredAt: nullableString,
  error: nullableString.optional(),
});
export type Reminder = z.infer<typeof reminderSchema>;

/** One background job in the runner's queue (contract 2.25.0). */
export const runnerJobSchema = z.object({
  key: z.string(),
  /** `outreach_check`, `promise_step`, `habit`, `research`, `discovery`, `project`, `production`, … */
  kind: z.string(),
  class: z.enum(['deadline', 'project', 'inner']),
  state: z.enum(['waiting', 'running']),
  submittedAt: z.string(),
  /** How often it was aborted and put back. */
  attempts: z.number(),
});
export type RunnerJob = z.infer<typeof runnerJobSchema>;

/** `status.initiative`: her own initiative paused or quiet, and when a timed pause ends. */
export const initiativeSchema = z.object({
  paused: z.boolean(),
  until: z.string().nullable(),
  quiet: z.boolean(),
});
export type Initiative = z.infer<typeof initiativeSchema>;

export const statusSchema = z.object({
  contractVersion: z.string(),
  /** The core release (contract 2.7.0). */
  version: z.string().optional(),
  startedAt: z.string(),
  uptimeSeconds: z.number(),
  mode: z.string(),
  lanes: z.array(
    z.object({ lane: z.string(), laneName: z.string(), state: z.string(), queued: z.number() }),
  ),
  queued: z.number(),
  running: z.number(),
  pendingProactive: z.number(),
  outboxPending: z.number(),
  budget: budgetSchema,
  logStore: z.boolean(),
  traces: z.boolean(),
  /**
   * Whether her own initiative runs now (contract 2.35.0; absent on an older core): paused (until
   * `until`, or until resumed when null) and quiet (no message of her own goes).
   */
  initiative: initiativeSchema.optional(),
  /**
   * The persona the daemon loaded and its active clean start (contract 2.9.0; absent on an older
   * core).
   */
  persona: z
    .object({
      name: z.string(),
      epoch: z.object({ id: z.string(), startedAt: z.string() }).nullable(),
    })
    .optional(),
  /**
   * The balance of the last 24 hours of heartbeats (contract 2.11.0; absent on an older core).
   * `dominant` names a kind that took more than the configured share; null when balanced.
   */
  heartbeat: z
    .object({
      total: z.number(),
      counts: z.record(z.string(), z.number()),
      dominant: z.object({ kind: z.string(), percent: z.number() }).nullable(),
    })
    .optional(),
  /**
   * What is going on right now (contract 2.13.0; absent on an older core): runs in flight, lanes
   * that moved in the last day with their last message, the background job running and the
   * curiosity a research run is on.
   */
  now: z
    .object({
      running: z.array(
        z.object({
          runId: z.string(),
          lane: nullableString,
          laneName: z.string(),
          kind: z.string(),
          since: z.string(),
        }),
      ),
      lanes: z.array(
        z.object({ lane: z.string(), laneName: z.string(), lastMessageAt: z.string() }),
      ),
      jobRunning: nullableString,
      research: z.object({ nodeId: z.string(), title: z.string() }).nullable(),
      /**
       * What starts her own work (contract 2.25.0; absent on an older core): `unified`, the thought
       * tick and one runner, or `heartbeat`, the old hourly loop.
       */
      scheduler: z.enum(['unified', 'heartbeat']).optional(),
      /**
       * The runner's background jobs (contract 2.25.0; absent on an older core): the running one
       * first, then the waiting ones by priority. Empty with the heartbeat scheduler.
       */
      queue: z.array(runnerJobSchema).optional(),
    })
    .optional(),
  /**
   * The mind loop right now (contract 2.15.0; absent on an older core): the hourly web slot and
   * which way the last 24 hours of thoughts turned.
   */
  mind: z
    .object({
      webSlot: z
        .object({
          free: z.boolean(),
          reason: z.string(),
          used: z
            .object({
              by: z.string(),
              kind: z.string(),
              node: z.string().optional(),
              title: z.string().optional(),
              at: z.string(),
              status: z.string(),
            })
            .optional(),
          usedToday: z.number(),
          perDay: z.number(),
          nextAt: nullableString,
          queued: z.object({ id: z.string(), title: z.string() }).nullable(),
        })
        .nullable(),
      facing: z.object({ outward: z.number(), inward: z.number(), unknown: z.number() }),
    })
    .optional(),
});
export type Status = z.infer<typeof statusSchema>;

export const messageRunSchema = z.object({ messageId: z.string(), runId: z.string() });

/** A cursor-paged list. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: nullableString });
}
export type Page<T> = { items: T[]; nextCursor: string | null };

export const errorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/* yuki-web's own auth endpoints. */

export const sessionStateSchema = z.union([
  z.object({ state: z.literal('authenticated'), csrfToken: z.string(), sessionId: z.string() }),
  z.object({ state: z.enum(['anonymous', 'no_account']) }),
]);
export type SessionState = z.infer<typeof sessionStateSchema>;

export const auditEntrySchema = z.object({
  id: z.number(),
  time: z.number(),
  event: z.string(),
  client: z.string(),
  userAgent: z.string(),
  detail: nullableString,
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const sessionInfoSchema = z.object({
  id: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  expiresAt: z.number(),
  client: z.string(),
  userAgent: z.string(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;

export const sessionsListSchema = z.object({
  items: z.array(sessionInfoSchema),
  currentId: z.string(),
});

export const enrolmentSchema = z.object({
  enrolmentId: z.string(),
  purpose: z.enum(['setup', 'reset']),
  secret: z.string(),
  otpauthUri: z.string(),
});
export type Enrolment = z.infer<typeof enrolmentSchema>;

export const setupDoneSchema = z.object({
  recoveryCodes: z.array(z.string()),
  purpose: z.enum(['setup', 'reset']),
});

/** A started authenticator change: the new secret to scan, valid for a few minutes. */
export const totpChangeStartSchema = z.object({
  enrolmentId: z.string(),
  secret: z.string(),
  otpauthUri: z.string(),
  expiresAt: z.number(),
});
export type TotpChangeStart = z.infer<typeof totpChangeStartSchema>;

export const totpChangeDoneSchema = z.object({
  recoveryCodes: z.array(z.string()),
  sessionsEnded: z.number(),
});
