import { useQuery } from '@tanstack/react-query';
import { getJson } from './api';
import { livePersonaSchema, personaHistorySchema, personaVersionFilesSchema } from './persona';

/** Query keys of the persona pages (invalidate `personaKeys.all` after a change). */
export const personaKeys = {
  all: ['admin', 'persona'] as const,
  live: ['admin', 'persona', 'live'] as const,
  history: ['admin', 'persona', 'history'] as const,
  version: (id: string) => ['admin', 'persona', 'version', id] as const,
  requests: ['admin', 'requests'] as const,
};

/** The live persona files and their hashes. */
export function useLivePersona() {
  return useQuery({
    queryKey: personaKeys.live,
    queryFn: ({ signal }) => getJson('/admin/persona', livePersonaSchema, {}, signal),
    staleTime: 0,
  });
}

/** The saved versions, newest first. */
export function usePersonaHistory() {
  return useQuery({
    queryKey: personaKeys.history,
    queryFn: ({ signal }) => getJson('/admin/persona/history', personaHistorySchema, {}, signal),
  });
}

/** The files of one saved version. */
export function usePersonaVersion(id: string | null) {
  return useQuery({
    queryKey: personaKeys.version(id ?? ''),
    enabled: id !== null,
    queryFn: ({ signal }) =>
      getJson(
        `/admin/persona/history/${encodeURIComponent(id ?? '')}`,
        personaVersionFilesSchema,
        {},
        signal,
      ),
    staleTime: Infinity,
  });
}

/** Whether two `{ name: sha256 }` sets are equal. */
export function sameBase(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
}
