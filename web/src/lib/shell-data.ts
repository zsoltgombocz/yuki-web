import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, getJson } from './api';
import { backupKeys, backupStatusSchema } from './backup';
import { browserClock, type Clock } from './clock';
import { mergeListQuery } from './merges';
import { isMindUnsupported, mindGraphSchema, mindKeys } from './mind';
import { peopleKeys, personListSchema } from './people';
import { openPromiseListSchema, promiseKeys } from './promises';
import { releaseKeys, releasesSchema } from './releases';
import type { People } from './runs';

/*
 * The shared reads behind the app shell (sidebar badges, alert strip) and the Live page. They use
 * the same query keys as their own pages, so a page and the shell share one cached answer. A core
 * that lacks an endpoint (an older contract) answers 404 or 503: the hooks then report no data and
 * the shell simply shows nothing for it.
 */

const SHELL_REFRESH_MS = 5 * 60_000;

function unsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 503);
}

const retry = (count: number, e: unknown): boolean => !unsupported(e) && count < 2;

/** `GET /api/v1/backup` (contract 2.10.0). */
export function useBackupStatus() {
  return useQuery({
    queryKey: backupKeys.status,
    queryFn: ({ signal }) => getJson('/api/v1/backup', backupStatusSchema, {}, signal),
    refetchInterval: SHELL_REFRESH_MS,
    retry,
  });
}

/** `GET /api/v1/promises` (contract 2.11.0). */
export function usePromiseList() {
  return useQuery({
    queryKey: promiseKeys.list,
    queryFn: ({ signal }) => getJson('/api/v1/promises', openPromiseListSchema, {}, signal),
    refetchInterval: SHELL_REFRESH_MS,
    retry,
  });
}

/** The open merge proposals (contract 2.19.0), shared with the Memory page's Merges tab. */
export function useOpenMerges() {
  return useQuery({ ...mergeListQuery('open'), refetchInterval: SHELL_REFRESH_MS });
}

/** Root's release list (`GET /admin/releases`), the one the Update page reads. */
export function useReleaseList() {
  return useQuery({
    queryKey: releaseKeys.list,
    queryFn: ({ signal }) => getJson('/admin/releases', releasesSchema, {}, signal),
    refetchInterval: SHELL_REFRESH_MS,
    retry,
  });
}

/** The mind graph (contract 2.12.0), shared with the Mind page. */
export function useMindGraph() {
  return useQuery({
    queryKey: mindKeys.graph,
    queryFn: ({ signal }) => getJson('/api/v1/mind/graph', mindGraphSchema, {}, signal),
    retry: (count, e) => !isMindUnsupported(e) && count < 2,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

/** `GET /api/v1/people` (contract 2.13.0), shared with the People page and the person filters. */
export function usePeopleList() {
  return useQuery({
    queryKey: peopleKeys.list,
    queryFn: ({ signal }) => getJson('/api/v1/people', personListSchema, {}, signal),
    refetchInterval: SHELL_REFRESH_MS,
    retry,
  });
}

/**
 * Person ids to display names, from what the core reports: its people list (contract 2.13.0),
 * the mind graph's people and the people promises were made to. Chips fall back to the DM lane
 * name or the bare id for anyone not listed here.
 */
export function usePeople(): People {
  const graph = useMindGraph();
  const promises = usePromiseList();
  const list = usePeopleList();
  return useMemo(() => {
    const m = new Map<string, string>();
    for (const p of graph.data?.people ?? []) if (p.name.trim() !== '') m.set(p.id, p.name);
    for (const p of promises.data?.items ?? [])
      if (p.person !== null && p.person.name.trim() !== '') m.set(p.person.id, p.person.name);
    for (const p of list.data?.items ?? []) if (p.name.trim() !== '') m.set(p.id, p.name);
    return m;
  }, [graph.data, promises.data, list.data]);
}

/** The current time, re-read every `everyMs` so relative times stay fresh. */
export function useNow(everyMs = 30_000, clock: Clock = browserClock): number {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    let cancel: () => void = () => undefined;
    const tick = (): void => {
      setNow(clock.now());
      cancel = clock.setTimer(tick, everyMs);
    };
    cancel = clock.setTimer(tick, everyMs);
    return () => {
      cancel();
    };
  }, [everyMs, clock]);
  return now;
}
