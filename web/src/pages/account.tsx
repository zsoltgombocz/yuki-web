import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';
import { AuditTable, SessionsTable } from '../components/account-view';
import { ChangeAuthenticatorDialog } from '../components/change-authenticator';
import { ChangePasswordCard } from '../components/change-password';
import { IconKey, IconLock, IconRefresh } from '../components/icons';
import { RecoveryCodes } from '../components/recovery-codes';
import { StepUpDialog } from '../components/step-up-dialog';
import { LoadMore } from '../components/infinite';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { StatusBadge } from '../components/kit/status-badge';
import {
  ACCOUNT_INFO_PATH,
  accountInfoSchema,
  newRecoveryCodesSchema,
  RECOVERY_CODES_PATH,
  recoveryCodesLeft,
  type AccountInfo,
} from '../lib/account-info';
import { errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePagedList } from '../lib/paged';
import { auditEntrySchema, sessionsListSchema } from '../lib/schemas';
import { useNow } from '../lib/shell-data';
import { relativeTime } from '../lib/time';

/** The command that resets the password and the authenticator on the server. */
export const RESET_COMMAND = 'sudo yukictl web reset-password';

/** One way to sign in: what it is, its state, a line about it and what you can do. */
function WayRow({
  title,
  badge,
  children,
  acts,
  after,
}: {
  title: string;
  badge?: ReactNode;
  children?: ReactNode;
  acts?: ReactNode;
  /** What opens under the buttons (the change-password form). */
  after?: ReactNode;
}) {
  return (
    <article className="y-row" aria-label={title}>
      <div className="y-rt">
        <span className="y-t">{title}</span>
        {badge}
      </div>
      {children}
      {acts !== undefined && <div className="y-acts">{acts}</div>}
      {after}
    </article>
  );
}

/**
 * The ways to sign in: the password (and, when `passwordForm` is given, "Change it" opens the
 * form under it), the authenticator (changed through the step-up dialog) and the recovery codes.
 */
export function AccountSecurityCards({
  onChangeAuthenticator,
  passwordForm,
  info,
  now = 0,
  onNewCodes,
  newCodes,
}: {
  onChangeAuthenticator: () => void;
  /** The change-password form, opened under the password with "Change it". */
  passwordForm?: ReactNode;
  /** When the password was set and the recovery codes left (absent while loading). */
  info?: AccountInfo;
  now?: number;
  /** "Make new recovery codes" (absent: the button is not shown). */
  onNewCodes?: () => void;
  /** New recovery codes just made, shown once under the recovery codes. */
  newCodes?: ReactNode;
}) {
  const [changing, setChanging] = useState(false);
  const left = info === undefined ? null : recoveryCodesLeft(info);
  return (
    <section className="y-sec" aria-label="Ways to sign in">
      <h2 className="y-h2">
        Ways to sign in <span className="y-h2-n">3</span>
      </h2>
      <div className="y-card">
        <WayRow
          title="Password"
          badge={<StatusBadge tone="ok" label="set" />}
          after={changing ? passwordForm : undefined}
          acts={
            passwordForm === undefined ? undefined : (
              <button
                type="button"
                className="y-btn"
                aria-expanded={changing}
                onClick={() => {
                  setChanging(!changing);
                }}
              >
                <IconLock className="size-4" />
                {changing ? 'Close the form' : 'Change it'}
              </button>
            )
          }
        >
          {info !== undefined && (
            <p className="y-d">
              Changed {relativeTime(new Date(info.passwordChangedAt).toISOString(), now)}
            </p>
          )}
          <p className="y-m">
            Signs you in, together with the authenticator. Want a new one? Change it below with the
            current password and an authenticator code. Forgot it? Run{' '}
            <code className="y-setkey text-fg">{RESET_COMMAND}</code> on the server: it sets a new
            password and a new authenticator and signs every session out.
          </p>
        </WayRow>
        <WayRow
          title="Authenticator app"
          badge={<StatusBadge tone="ok" label="on" />}
          acts={
            <button type="button" className="y-btn" onClick={onChangeAuthenticator}>
              <IconKey className="size-4" />
              Change authenticator
            </button>
          }
        >
          <p className="y-m">
            Confirms sign-ins and admin actions. Moving to a new phone? Change it with your password
            and a current code (or a recovery code). You get new recovery codes, and every other
            session is signed out.
          </p>
        </WayRow>
        <WayRow
          title="Recovery codes"
          {...(left !== null ? { badge: <StatusBadge tone={left.tone} label={left.label} /> } : {})}
          {...(onNewCodes !== undefined
            ? {
                acts: (
                  <button type="button" className="y-btn" onClick={onNewCodes}>
                    <IconRefresh className="size-4" />
                    Make new recovery codes
                  </button>
                ),
              }
            : {})}
          after={newCodes}
        >
          {info !== undefined && info.recoveryCodesTotal > 0 && (
            <p className="y-d">
              Made {relativeTime(new Date(info.recoveryCodesAt).toISOString(), now)}
            </p>
          )}
          <p className="y-m">
            Each works once in place of an authenticator code. They are shown once, when they are
            made: at setup, when the authenticator changes, or with Make new recovery codes (the old
            ones stop working). Lost them and the phone? Use the reset command on the server.
          </p>
        </WayRow>
      </div>
    </section>
  );
}

/**
 * Account: the ways to sign in (the password, changed with the current one and a code; the
 * authenticator, changed through the shared step-up dialog; the recovery codes), where you are
 * signed in (end any other session), the recent sign-ins, and logging out here or everywhere.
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
  const info = useQuery({
    queryKey: [ACCOUNT_INFO_PATH],
    queryFn: ({ signal }) => getJson(ACCOUNT_INFO_PATH, accountInfoSchema, {}, signal),
  });
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [askingCodes, setAskingCodes] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const makeCodes = useMutation({
    mutationFn: (totpCode: string) =>
      postJson(RECOVERY_CODES_PATH, { totpCode }, newRecoveryCodesSchema, auth.csrfToken),
    onSuccess: (r) => {
      setCodes(r.recoveryCodes);
      setAskingCodes(false);
      void qc.invalidateQueries({ queryKey: [ACCOUNT_INFO_PATH] });
      void qc.invalidateQueries({ queryKey: ['/auth/audit'] });
    },
  });
  const refreshAccount = (): void => {
    void qc.invalidateQueries({ queryKey: ['sessions'] });
    void qc.invalidateQueries({ queryKey: ['/auth/audit'] });
    void qc.invalidateQueries({ queryKey: [ACCOUNT_INFO_PATH] });
  };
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
    <div className="flex max-w-[960px] flex-col gap-7">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Account</h1>
          <p className="y-sub">
            How you sign in to this app, where you are signed in, and every attempt.
          </p>
        </div>
        <div className="y-tools">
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
      {error !== null && (
        <p className="y-request" data-tone="bad" role="alert">
          <span className="y-request-dot" aria-hidden="true" />
          <span className="text-fg">{error}</span>
        </p>
      )}

      <AccountSecurityCards
        onChangeAuthenticator={() => {
          setChanging(true);
        }}
        passwordForm={<ChangePasswordCard onChanged={refreshAccount} />}
        {...(info.data !== undefined ? { info: info.data } : {})}
        now={now}
        onNewCodes={() => {
          makeCodes.reset();
          setAskingCodes(true);
        }}
        newCodes={
          codes === null ? undefined : (
            <div className="y-card y-card-warn y-pad flex flex-col gap-3" role="status">
              <p className="y-t">Your new recovery codes</p>
              <p className="y-m">
                Shown only now: save them somewhere safe. The old codes no longer work.
              </p>
              <RecoveryCodes codes={codes} />
              <div className="y-acts">
                <button
                  type="button"
                  className="y-btn"
                  data-variant="primary"
                  onClick={() => {
                    setCodes(null);
                  }}
                >
                  I saved them
                </button>
              </div>
            </div>
          )
        }
      />

      <section className="y-sec" aria-label="Where you are signed in">
        <h2 className="y-h2">
          Where you are signed in{' '}
          {list !== undefined && <span className="y-h2-n">{list.items.length}</span>}
        </h2>
        {list !== undefined && (
          <p className="y-m">
            {others === 0
              ? 'Only this browser.'
              : `This browser and ${String(others)} other ${others === 1 ? 'session' : 'sessions'}.`}
          </p>
        )}
        {sessions.isPending ? (
          <SkeletonRows rows={2} lines={2} tight label="Loading the sessions" />
        ) : sessions.isError ? (
          <LoadFailed
            what="The sessions"
            error={sessions.error}
            onRetry={() => void sessions.refetch()}
          />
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
      </section>

      <section className="y-sec" aria-label="Recent sign-ins">
        <h2 className="y-h2">Recent sign-ins</h2>
        <p className="y-m">Sign-ins, failures, step-ups and sign-outs, newest first.</p>
        {audit.isPending ? (
          <SkeletonRows rows={3} lines={2} tight label="Loading the sign-ins" />
        ) : audit.isError ? (
          <LoadFailed what="The sign-ins" error={audit.error} />
        ) : audit.items.length === 0 ? (
          <EmptyCard title="No sign-ins yet">Every sign-in and failed try shows up here.</EmptyCard>
        ) : (
          <div className="y-card">
            <AuditTable items={audit.items} now={now} />
            <LoadMore
              hasMore={audit.hasNextPage}
              loading={audit.isFetchingNextPage}
              onLoad={() => void audit.fetchNextPage()}
            />
          </div>
        )}
      </section>

      {changing && (
        <ChangeAuthenticatorDialog
          onClose={() => {
            setChanging(false);
          }}
          onChanged={refreshAccount}
        />
      )}

      {askingCodes && (
        <StepUpDialog
          title="Make new recovery codes"
          confirmLabel="Make new codes"
          busy={makeCodes.isPending}
          error={makeCodes.isError ? errorMessage(makeCodes.error) : null}
          onConfirm={(code) => {
            makeCodes.mutate(code);
          }}
          onClose={() => {
            setAskingCodes(false);
          }}
        >
          <p className="y-m">
            You get a new set of recovery codes, shown once. The old ones stop working at once. Your
            password, authenticator and sessions stay as they are.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
