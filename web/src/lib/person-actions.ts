import { compareVersions } from './releases';

/*
 * The owner's changes to a person from the People drawer (contract 2.43.0): rename them, forget
 * them (as their own deletion on the talk page does), and forget one remembered item. Each is an
 * admin request root checks again; forgetting a person is confirmed by typing their name.
 */

/** The contract that brought renaming and forgetting people and memories. */
export const PERSON_ACTIONS_CONTRACT = '2.43.0';

/** Whether a core of this contract version takes the person and memory actions. */
export function hasPersonActions(contractVersion: string | undefined): boolean {
  if (contractVersion === undefined) return false;
  const c = compareVersions(contractVersion, PERSON_ACTIONS_CONTRACT);
  return c !== null && c >= 0;
}

/** Why a new name cannot be sent yet, or null when it can. */
export function renameProblem(next: string, current: string): string | null {
  const n = next.trim();
  if (n === '') return 'Enter a name.';
  if (n.length > 100) return 'A name can have at most 100 characters.';
  if (n === current) return 'That is already their name.';
  return null;
}

/** Whether the typed name confirms forgetting this person (exactly their current name). */
export function forgetConfirmed(typed: string, name: string): boolean {
  return typed.trim() === name;
}
