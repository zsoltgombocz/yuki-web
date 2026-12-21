import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';
import { AuditTable, SessionsTable } from '../components/account-view';
import { ChangeAuthenticatorDialog } from '../components/change-authenticator';
import { ChangePasswordCard } from '../components/change-password';
import { IconKey, IconLock, IconShield } from '../components/icons';
import { LoadMore } from '../components/infinite';
import { TableMessage } from '../components/kit/data-table';
import { StatusBadge } from '../components/kit/status-badge';
import { ErrorState } from '../components/ui';
import { errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePagedList } from '../lib/paged';
import { auditEntrySchema, sessionsListSchema } from '../lib/schemas';
import { useNow } from '../lib/shell-data';

/** The command that resets the password and the authenticator on the server. */
export const RESET_COMMAND = 'sudo yukictl web reset-password';

/** A card of the Account page: an icon, a title, a line under it, an action and its body. */
function AccountCard({
  icon,
  title,
  sub,
  aside,
  children,
}: {
  icon?: ReactNode;
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="y-card flex min-w-0 flex-col gap-3 p-4" aria-label={title}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {icon !== undefined && (
            <span className="y-cat-icon" data-cat="reply" aria-hidden="true">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="y-card-title">{title}</h2>
            {sub !== undefined && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}
          </div>
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** The password, the authenticator and the recovery codes: what each is and how to change it. */
export function AccountSecurityCards({
  onChangeAuthenticator,
}: {
  onChangeAuthenticator: () => void;
}) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <AccountCard
        icon={<IconLock className="size-4" />}
        title="Password"
        sub="Signs you in, together with the authenticator"
      >
        <p className="text-[13px] text-muted">
          Want a new one? Change it below with the current password and an authenticator code.
          Forgot it? Run{' '}
          <code className="rounded bg-control px-1 py-0.5 font-mono text-[12px] text-fg">
            {RESET_COMMAND}
          </code>{' '}
          on the server: it sets a new password and a new authenticator and signs every session out.
        </p>
      </AccountCard>
      <AccountCard
        icon={<IconKey className="size-4" />}
        title="Authenticator"
        sub="Confirms sign-ins and admin actions"
        aside={<StatusBadge tone="ok" label="set up" />}
      >
        <p className="text-[13px] text-muted">
          Moving to a new phone? Change it with your password and a current code (or a recovery
          code). You get new recovery codes, and every other session is signed out.
        </p>
        <div>
          <button type="button" className="y-btn" onClick={onChangeAuthenticator}>
            <IconKey className="size-4" />
            Change authenticator
          </button>
        </div>
      </AccountCard>
      <AccountCard
        icon={<IconShield className="size-4" />}
        title="Recovery codes"
        sub="Each works once in place of an authenticator code"
      >
        <p className="text-[13px] text-muted">
          They were shown once, when the authenticator was set up or last changed. Changing the
          authenticator gives you a fresh set and the old ones stop working. Lost them and the
          phone? Use the reset command on the server.
        </p>
      </AccountCard>
    </div>
  );
}

/**
 * Account: the password (changed with the current one and a code), the authenticator (changed through the shared step-up dialog), the
 * recovery codes, the signed-in sessions (end any other one), the login audit, and logging out
 * here or everywhere.
 */
export function AccountPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  const now = useNow(60_000);
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: ({ signal }) => getJson('/auth/sessions', sessionsListSchema, {}, signal),
  });
  const audit = usePagedList('/auth/audit', auditEntrySchema, {});
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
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
  const list = sessions.data;
  const others = list === undefined ? 0 : list.items.filter((s) => s.id !== list.currentId).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Account</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            How you sign in, where you are signed in, and every attempt
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="y-btn" onClick={run(() => auth.logout())}>
            Log out
          </button>
          <button
            type="button"
            className="y-btn"
            data-variant="danger"
            onClick={run(() => auth.logoutAll())}
          >
            Log out everywhere
          </button>
        </div>
      </div>
      {error !== null && <ErrorState error={new Error(error)} />}

      <AccountSecurityCards
        onChangeAuthenticator={() => {
          setChanging(true);
        }}
      />

      <ChangePasswordCard
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: ['sessions'] });
          void qc.invalidateQueries({ queryKey: ['/auth/audit'] });
        }}
      />

      <AccountCard
        title="Sessions"
        sub={
          list === undefined
            ? 'Where you are signed in'
            : `${list.items.length} signed in · ${
                others === 0
                  ? 'only this browser'
                  : `${others} other ${others === 1 ? 'session' : 'sessions'}`
              }`
        }
      >
        {sessions.isPending ? (
          <div className="y-skeleton h-16 w-full" aria-label="Loading the sessions" />
        ) : sessions.isError ? (
          <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
        ) : (
          <SessionsTable
            items={sessions.data.items}
            currentId={sessions.data.currentId}
            busy={revoke.isPending}
            now={now}
            onRevoke={(id) => {
              revoke.mutate(id);
            }}
          />
        )}
      </AccountCard>

      <AccountCard
        title="Login audit"
        sub="Sign-ins, failures, step-ups and sign-outs, newest first"
      >
        {audit.isPending ? (
          <div className="y-skeleton h-24 w-full" aria-label="Loading the audit" />
        ) : audit.isError ? (
          <ErrorState error={audit.error} />
        ) : audit.items.length === 0 ? (
          <TableMessage icon="empty" title="No entries yet" />
        ) : (
          <>
            <AuditTable items={audit.items} now={now} />
            <LoadMore
              hasMore={audit.hasNextPage}
              loading={audit.isFetchingNextPage}
              onLoad={() => void audit.fetchNextPage()}
            />
          </>
        )}
      </AccountCard>

      {changing && (
        <ChangeAuthenticatorDialog
          onClose={() => {
            setChanging(false);
          }}
          onChanged={() => {
            void qc.invalidateQueries({ queryKey: ['sessions'] });
            void qc.invalidateQueries({ queryKey: ['/auth/audit'] });
          }}
        />
      )}
    </div>
  );
}
