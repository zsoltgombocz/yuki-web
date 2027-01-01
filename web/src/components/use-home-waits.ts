import { useQuery } from '@tanstack/react-query';
import { getJson } from '../lib/api';
import { retryUnlessUnsupported } from '../lib/core-support';
import { homeWaits, type WaitItem } from '../lib/home-waits';
import { attentionSchema, mind2Keys } from '../lib/mind2';
import { needsYouItems } from '../lib/needs-you';
import { useStatus } from '../lib/persona-name';
import {
  useBackupStatus,
  useNow,
  useOpenMerges,
  usePromiseList,
  useReleaseList,
} from '../lib/shell-data';
import { TALK_SESSIONS_KEY, talkSessionsSchema } from '../lib/talk-sessions';

/**
 * Everything that waits for the owner, as Home's lines: the server's list (`GET /attention`), the
 * backup's failed steps and the requests to talk, or the older client list for a core without
 * the server's. The same query keys as the pages, so nothing is fetched twice.
 */
export function useHomeWaits(): { items: WaitItem[]; loading: boolean } {
  const attention = useQuery({
    queryKey: mind2Keys.attention,
    queryFn: ({ signal }) => getJson('/api/v1/attention', attentionSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 60_000,
  });
  const talk = useQuery({
    queryKey: TALK_SESSIONS_KEY,
    queryFn: ({ signal }) => getJson('/api/v1/talk-sessions', talkSessionsSchema, {}, signal),
    retry: retryUnlessUnsupported,
    refetchInterval: 30_000,
  });
  const status = useStatus();
  const backup = useBackupStatus();
  const promises = usePromiseList();
  const releases = useReleaseList();
  const merges = useOpenMerges();
  const now = useNow(60_000);
  const client =
    attention.data === undefined
      ? needsYouItems({
          status: status.data,
          statusError: status.error,
          backup: backup.data,
          promises: promises.data?.items,
          releases: releases.data,
          merges: merges.data?.items,
          content: undefined,
          now,
        })
      : [];
  return {
    items: homeWaits({
      attention: attention.data,
      client,
      backup: backup.data,
      applicants: talk.data?.applicants,
      now,
    }),
    loading: attention.isPending && status.isPending,
  };
}
