import { useQuery } from '@tanstack/react-query';
import { getJson } from '../lib/api';
import { contentListQuery } from '../lib/content';
import { retryUnlessUnsupported } from '../lib/core-support';
import { attentionSchema, mind2Keys } from '../lib/mind2';
import { backupItems } from '../lib/attention';
import { needsYouItems, serverNeedsYouItems, type NeedsYouItem } from '../lib/needs-you';
import { useStatus } from '../lib/persona-name';
import {
  useBackupStatus,
  useNow,
  useOpenMerges,
  usePromiseList,
  useReleaseList,
} from '../lib/shell-data';

/**
 * Everything that waits for the owner: the server's list (`GET /attention`, contract 2.35.0)
 * when the core has it, else computed here from the shell's shared reads (the same query keys as
 * the pages, so nothing is fetched twice) and the content board's list, as for older cores.
 */
export function useNeedsYou(): NeedsYouItem[] {
  const attention = useQuery({
    queryKey: mind2Keys.attention,
    queryFn: ({ signal }) => getJson('/api/v1/attention', attentionSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const status = useStatus();
  const backup = useBackupStatus();
  const promises = usePromiseList();
  const releases = useReleaseList();
  const merges = useOpenMerges();
  const content = useQuery({ ...contentListQuery(), refetchInterval: 5 * 60_000 });
  const now = useNow(60_000);
  const client = needsYouItems({
    status: status.data,
    statusError: status.error,
    backup: backup.data,
    promises: promises.data?.items,
    releases: releases.data,
    merges: merges.data?.items,
    content: content.data,
    now,
  });
  if (attention.data === undefined) return client;
  return serverNeedsYouItems(
    attention.data,
    client.find((i) => i.key === 'offline') ?? null,
    backup.data !== undefined
      ? // One line per target and step: keys made unique for the drawer's list.
        {
          items: backupItems(backup.data, now).map((i, n) => ({
            ...i,
            key: `backup:${String(n)}`,
          })),
        }
      : undefined,
  );
}
