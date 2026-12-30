import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { RequestOutcome, useAdminRequest } from '../components/admin-requests';
import { TalkApplicants } from '../components/talk-applicants';
import { Card, ErrorState, PageHeader, Spinner } from '../components/ui';
import { ApiError, errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
import { useNow } from '../lib/shell-data';
import {
  TALK_SESSIONS_KEY,
  TALK_SESSIONS_MIN_CORE,
  sessionStateLabel,
  sortSessions,
  talkSessionsSchema,
} from '../lib/talk-sessions';

/**
 * The talk page's access (the separate public web app): the Discord ids in `talk.discord_login`
 * always log in; anyone else asks, and the owner answers the requests here (contract 2.40.0).
 * Who logged in, when, last seen; end a session.
 */
export function TalkSessionsPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  const now = useNow(60_000);
  const list = useQuery({
    queryKey: TALK_SESSIONS_KEY,
    queryFn: ({ signal }) => getJson('/api/v1/talk-sessions', talkSessionsSchema, {}, signal),
    refetchInterval: 15_000,
  });
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const request = useAdminRequest(revokeId);
  const handled = useRef<string | null>(null);

  const outcome = request.data;
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: TALK_SESSIONS_KEY });
  }, [outcome, qc]);

  const revoke = useMutation({
    mutationFn: (id: string) =>
      postJson('/admin/talk/revoke', { id }, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      handled.current = null;
      setRevokeId(id);
    },
  });

  if (list.isPending) return <Spinner />;
  if (list.isError) {
    const old = list.error instanceof ApiError && list.error.status === 404;
    return old ? (
      <p className="max-w-3xl text-muted">Talk sessions need {TALK_SESSIONS_MIN_CORE}.</p>
    ) : (
      <ErrorState error={list.error} onRetry={() => void list.refetch()} />
    );
  }
  const data = list.data;
  const sessions = sortSessions(data.sessions);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageHeader
        title="Talk sessions"
        description="Who is logged in on the talk page, where people write to her and her avatar answers."
      />
      {!data.enabled && (
        <p className="rounded-lg border border-warn/30 bg-warn/5 p-3 text-[13px]">
          The talk page is off. Turn it on with talk.enabled: true on the Settings page.
        </p>
      )}

      <Card title="Who may log in">
        <div className="flex flex-col gap-2 text-[13px]">
          <p>
            Only &quot;Log in with Discord&quot;. The Discord ids in{' '}
            <span className="font-mono text-xs">talk.discord_login</span> always get in, with her
            voice and no daily limit; anyone else asks to talk (below). There are no invite links.
            Each talks as the person that Discord account is: you as yourself, someone she knows
            from Discord as themselves, anyone else as a new person under their Discord name.
          </p>
          <p>
            {data.discordLogin.length === 0 ? (
              'Nobody may log in now.'
            ) : (
              <>
                Allowed now:{' '}
                <span className="font-mono text-xs">{data.discordLogin.join(', ')}</span>
              </>
            )}
          </p>
          <p className="text-muted">
            Change the list on the{' '}
            <Link to="/settings" className="y-link">
              Settings
            </Link>{' '}
            page (<span className="font-mono text-xs">talk.discord_login</span>). Taking an id off
            ends its sessions once the change is applied.
            {data.publicUrl !== null && <> The page: {data.publicUrl}</>}
          </p>
        </div>
      </Card>

      {data.applicants !== undefined && (
        <TalkApplicants
          applicants={data.applicants}
          freeMessagesPerDay={data.freeMessagesPerDay}
          now={now}
        />
      )}

      {revokeId !== null && (
        <Card title="Request">
          {request.isError ? (
            <ErrorState error={request.error} onRetry={() => void request.refetch()} />
          ) : outcome === undefined ? (
            <p className="text-muted">Sending…</p>
          ) : (
            <RequestOutcome request={outcome} />
          )}
        </Card>
      )}

      <Card title="Sessions">
        {sessions.length === 0 ? (
          <p className="text-muted">Nobody has logged in yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]">
                <span className="font-medium">{s.personName}</span>
                <span className="text-muted">{sessionStateLabel(s)}</span>
                <span className="text-muted">
                  logged in {formatDateTime(s.createdAt)} · last seen {formatDateTime(s.lastSeenAt)}
                </span>
                {s.revokedAt === null && (
                  <button
                    type="button"
                    className="ml-auto text-bad-fg hover:underline"
                    disabled={revoke.isPending}
                    onClick={() => {
                      revoke.mutate(s.id);
                    }}
                  >
                    End this session
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {revoke.isError && (
          <p className="mt-2 text-[12.5px] text-bad-fg" role="alert">
            {errorMessage(revoke.error)}
          </p>
        )}
      </Card>
    </div>
  );
}
