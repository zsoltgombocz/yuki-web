import { useSyncExternalStore } from 'react';
import { draftChanges, type LivePersona } from './persona';

/**
 * The persona editor's draft, kept in memory only (never in browser storage), so moving to
 * another page and back keeps it. Leaving or reloading the page with unsaved changes asks first.
 */
export interface DraftState {
  /** The live set the draft was started from: its `base` goes into the apply request. */
  startedFrom: LivePersona | null;
  /** Edited and new files: name → full content. Untouched files are not in here. */
  files: Readonly<Record<string, string>>;
}

let state: DraftState = { startedFrom: null, files: {} };
const listeners = new Set<() => void>();

function set(next: DraftState): void {
  state = next;
  for (const l of listeners) l();
}

/** Whether the draft has changes against the live set it started from. */
export function isDraftDirty(s: DraftState = state): boolean {
  return s.startedFrom !== null && draftChanges(s.startedFrom.files, s.files).length > 0;
}

/** Actions on the draft. */
export const personaDraft = {
  get: (): DraftState => state,
  subscribe: (fn: () => void): (() => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  /** Starts (or rebases) the draft on a live set; edits are kept. */
  setStartedFrom(live: LivePersona): void {
    set({ ...state, startedFrom: live });
  },
  setFile(name: string, content: string): void {
    set({ ...state, files: { ...state.files, [name]: content } });
  },
  /** Drops the edits of one file (a new file disappears). */
  revertFile(name: string): void {
    const { [name]: _dropped, ...rest } = state.files;
    set({ ...state, files: rest });
  },
  /** Drops every edit and forgets the live set (it is re-read). */
  clear(): void {
    set({ startedFrom: null, files: {} });
  },
};

/** The current draft, re-rendering on change. */
export function usePersonaDraft(): DraftState {
  return useSyncExternalStore(personaDraft.subscribe, personaDraft.get, personaDraft.get);
}

/** Whether the draft has unsaved changes, re-rendering on change. */
export function usePersonaDirty(): boolean {
  return isDraftDirty(usePersonaDraft());
}

if (typeof window !== 'undefined') {
  // Unsaved-changes guard for leaving or reloading the page (in-app navigation keeps the draft).
  window.addEventListener('beforeunload', (e) => {
    if (isDraftDirty()) e.preventDefault();
  });
}
