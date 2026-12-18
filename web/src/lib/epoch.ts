import type { AdminResult } from './persona';
import type { Status } from './schemas';

/*
 * The persona's clean start (a persona epoch in yuki-core): what the persona page may offer and
 * how a result reads. The server checks the params again and root checks the name against the
 * live persona.
 */

/** Longest persona name a clean start can confirm (the contract's limit). */
export const PERSONA_NAME_MAX = 40;

/** The active clean start, as the core's status reports it. */
export interface ActiveEpoch {
  id: string;
  startedAt: string;
}

/** What the clean-start section can offer for a status. */
export type EpochAvailability =
  /** The core does not report the persona (older than contract 2.9.0). */
  | { kind: 'unsupported' }
  /** The persona's name cannot be confirmed (empty or longer than the contract allows). */
  | { kind: 'bad_name'; name: string; epoch: ActiveEpoch | null }
  | { kind: 'ready'; name: string; epoch: ActiveEpoch | null };

/** Reads {@link EpochAvailability} from the core's status. */
export function epochAvailability(status: Pick<Status, 'persona'>): EpochAvailability {
  const p = status.persona;
  if (p === undefined) return { kind: 'unsupported' };
  if (p.name.length === 0 || p.name.length > PERSONA_NAME_MAX)
    return { kind: 'bad_name', name: p.name, epoch: p.epoch };
  return { kind: 'ready', name: p.name, epoch: p.epoch };
}

/**
 * Whether the owner typed the persona's name: exactly, apart from spaces around it. Case
 * matters, so the confirmation is a deliberate act and not a near miss.
 */
export function confirmsName(typed: string, name: string): boolean {
  const t = typed.trim();
  return t !== '' && t === name.trim();
}

function count(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/**
 * One line about what a clean start or its revert moved: `Archived: 12 memories, 3 share items,
 * 2 notes.` (or `Restored: …`). Null when the result has no epoch part.
 */
export function epochCountsLine(result: Pick<AdminResult, 'action' | 'epoch'>): string | null {
  const e = result.epoch;
  if (e === undefined) return null;
  const verb = result.action === 'persona_epoch_revert' ? 'Restored' : 'Archived';
  return `${verb}: ${count(e.memories, 'memory', 'memories')}, ${count(e.shares, 'share item', 'share items')}, ${count(e.notes, 'note', 'notes')}.`;
}
