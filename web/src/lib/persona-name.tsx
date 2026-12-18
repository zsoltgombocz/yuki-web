import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
import { getJson } from './api';
import { statusSchema, type Status } from './schemas';

/**
 * The persona's name when the core does not report one (a core older than contract 2.9.0, or
 * the status not loaded yet).
 */
export const DEFAULT_PERSONA_NAME = 'Yuki';

/** The query key of `GET /api/v1/status` (shared by every page that reads it). */
export const STATUS_KEY = ['status'] as const;

/** The daemon's live status, re-read every 30 seconds. */
export function useStatus() {
  return useQuery({
    queryKey: STATUS_KEY,
    queryFn: ({ signal }) => getJson('/api/v1/status', statusSchema, {}, signal),
    refetchInterval: 30_000,
  });
}

/** The persona's name from a status: the title of its character.md, or the default. */
export function personaNameOf(status: Pick<Status, 'persona'> | undefined): string {
  const name = status?.persona?.name.trim();
  return name === undefined || name === '' ? DEFAULT_PERSONA_NAME : name;
}

/** The persona name in effect (provided by {@link PersonaNameProvider}; set directly in tests). */
export const PersonaNameContext = createContext<string>(DEFAULT_PERSONA_NAME);

/**
 * Provides the persona's name (from the core's status) to every label that means the persona
 * rather than the software, so a renamed persona is shown by her own name.
 */
export function PersonaNameProvider({ children }: { children: ReactNode }) {
  const status = useStatus();
  return (
    <PersonaNameContext.Provider value={personaNameOf(status.data)}>
      {children}
    </PersonaNameContext.Provider>
  );
}

/** The persona's name; {@link DEFAULT_PERSONA_NAME} outside a {@link PersonaNameProvider}. */
export function usePersonaName(): string {
  return useContext(PersonaNameContext);
}
