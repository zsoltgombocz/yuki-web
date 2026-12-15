import { useInfiniteQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { getJson, type Params } from './api';
import { pageSchema } from './schemas';

/**
 * A cursor-paged list (`{ items, nextCursor }`) for infinite scroll. Each filter change is a new
 * query key, so the list restarts from the newest entry.
 */
export function usePagedList<S extends z.ZodType>(path: string, item: S, params: Params) {
  const schema = pageSchema(item);
  const q = useInfiniteQuery({
    queryKey: [path, params],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      getJson(path, schema, { ...params, cursor: pageParam }, signal),
    getNextPageParam: (last) => last.nextCursor,
  });
  const items: z.infer<S>[] = q.data?.pages.flatMap((p) => p.items) ?? [];
  return { ...q, items };
}
