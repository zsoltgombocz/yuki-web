import { z } from 'zod';
import type { Db } from './db.js';
import type { SituationRating } from './voicelab-report.js';

/**
 * The owner's rankings of voicelab runs in web.db: per run and situation, the candidate labels
 * best first and an optional note. They stay on this server like the reports they rate.
 */
export interface VoicelabRatingsStore {
  /** Saves (or replaces) the ranking of one situation. */
  put(input: {
    requestId: string;
    situation: string;
    order: readonly string[];
    note: string | null;
    now: number;
  }): SituationRating;
  /** Every ranking of a run. */
  list(requestId: string): SituationRating[];
}

const rowSchema = z.object({
  situation: z.string(),
  ordering: z.string(),
  note: z.string().nullable(),
  updated_at: z.number().int(),
});

const orderSchema = z.array(z.string());

function toRating(raw: unknown): SituationRating | null {
  const r = rowSchema.parse(raw);
  let order: unknown;
  try {
    order = JSON.parse(r.ordering);
  } catch {
    return null;
  }
  const parsed = orderSchema.safeParse(order);
  if (!parsed.success) return null;
  return { situation: r.situation, order: parsed.data, note: r.note, updatedAt: r.updated_at };
}

/** Creates a {@link VoicelabRatingsStore} over web.db. */
export function createVoicelabRatingsStore(deps: { db: Db }): VoicelabRatingsStore {
  const { db } = deps;
  return {
    put({ requestId, situation, order, note, now }) {
      db.prepare(
        `INSERT INTO voicelab_ratings (request_id, situation, ordering, note, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (request_id, situation)
         DO UPDATE SET ordering = excluded.ordering, note = excluded.note, updated_at = excluded.updated_at`,
      ).run(requestId, situation, JSON.stringify(order), note, now);
      return { situation, order: [...order], note, updatedAt: now };
    },
    list(requestId) {
      return db
        .prepare(
          'SELECT situation, ordering, note, updated_at FROM voicelab_ratings WHERE request_id = ? ORDER BY situation',
        )
        .all(requestId)
        .map(toRating)
        .filter((r) => r !== null);
    },
  };
}
