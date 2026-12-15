import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { AuditTable, SessionsTable } from '../components/account-view';
import { LoadMore } from '../components/infinite';
import { Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui';
import { errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePagedList } from '../lib/paged';
import { auditEntrySchema, sessionsListSchema } from '../lib/schemas';

/** Login audit, sessions, logout and logout everywhere. */
export function AccountPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: ({ signal }) => getJson('/auth/sessions', sessionsListSchema, {}, signal),
  });
  const audit = usePagedList('/auth/audit', auditEntrySchema, {});
  const [error, setError] = useState<string | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) =>
      postJson('/auth/sessions/revoke', { id }, z.object({ revoked: z.boolean() }), auth.csrfToken),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sessions'] });
      void qc.invalidateQueries({ queryKey: ['/auth/audit'] });
    },
    onError: (e) => {
      setError(errorMessage(e));
    },
  });

  const run = (fn: () => Promise<void>) => () => {
    setError(null);
    fn().catch((e: unknown) => {
      setError(errorMessage(e));
    });
  };

  return (
    <>
      <PageHeader
        title="Account"
        description="The owner account. Reset the password and authenticator with `sudo yukictl web reset-password` on the server."
        actions={
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={run(() => auth.logout())}>
              Log out
            </button>
            <button type="button" className="btn btn-danger" onClick={run(() => auth.logoutAll())}>
              Log out everywhere
            </button>
          </div>
        }
      />
      {error !== null && (
        <div className="mb-4">
          <ErrorState error={new Error(error)} />
        </div>
      )}
      <div className="flex flex-col gap-4">
        <Card title="Sessions">
          {sessions.isPending ? (
            <Spinner />
          ) : sessions.isError ? (
            <ErrorState error={sessions.error} />
          ) : (
            <SessionsTable
              items={sessions.data.items}
              currentId={sessions.data.currentId}
              busy={revoke.isPending}
              onRevoke={(id) => {
                revoke.mutate(id);
              }}
            />
          )}
        </Card>
        <Card title="Login audit">
          {audit.isPending ? (
            <Spinner />
          ) : audit.isError ? (
            <ErrorState error={audit.error} />
          ) : audit.items.length === 0 ? (
            <EmptyState>No entries.</EmptyState>
          ) : (
            <>
              <AuditTable items={audit.items} />
              <LoadMore
                hasMore={audit.hasNextPage}
                loading={audit.isFetchingNextPage}
                onLoad={() => void audit.fetchNextPage()}
              />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
