import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/*
 * The breadcrumb's last part while a drawer shows one item ("Content / Chat-bait question"). The
 * drawer names its item; the top bar reads it. Without a provider (a page rendered alone in a
 * test) naming does nothing.
 */

interface CrumbState {
  tail: string | null;
  setTail: (t: string | null) => void;
}

const CrumbContext = createContext<CrumbState | null>(null);

/** Holds the item the open drawer shows, for the top bar. */
export function CrumbProvider({ children }: { children: ReactNode }) {
  const [tail, setTail] = useState<string | null>(null);
  return <CrumbContext.Provider value={{ tail, setTail }}>{children}</CrumbContext.Provider>;
}

/** The item an open drawer shows, or null. */
export function useCrumbTail(): string | null {
  return useContext(CrumbContext)?.tail ?? null;
}

/** Names the item a drawer shows while it is mounted (undefined or empty: nothing). */
export function useNameCrumb(label: string | undefined): void {
  const setTail = useContext(CrumbContext)?.setTail;
  useEffect(() => {
    if (setTail === undefined || label === undefined || label.trim() === '') return;
    setTail(label);
    return () => {
      setTail(null);
    };
  }, [setTail, label]);
}
