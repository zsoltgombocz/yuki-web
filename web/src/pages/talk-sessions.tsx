import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { RequestOutcome, useAdminRequest } from '../components/admin-requests';
import { TalkApplicants } from '../components/talk-applicants';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { SendingBanner } from '../components/request-status';
import { AnswerHead } from '../components/system-frame';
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
 * What waits for the owner comes first, then who logged in (when, last seen; end a session), then
 * the accounts that always get in.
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

  const data0 = list.data;
  const canTalk =
    data0 === undefined
      ? 0
      : data0.discordLogin.length +
        (data0.applicants ?? []).filter((a) => a.status === 'approved').length;
  const head =
    data0 === undefined ? (
      <AnswerHead title="Talk page" tone="quiet" />
    ) : !data0.enabled ? (
      <AnswerHead title="The talk page is off" tone="warn" />
    ) : (
      <AnswerHead
        title={canTalk === 1 ? '1 person can talk' : `${String(canTalk)} people can talk`}
        tone="ok"
      />
    );
  if (list.isPending)
    return (
      <div className="y-page">
        {head}
        <section className="y-sec">
          <h2 className="y-h2">Needs you</h2>
          <SkeletonRows rows={2} lines={3} label="Loading the requests" />
        </section>
        <section className="y-sec">
          <h2 className="y-h2">May talk to her</h2>
          <SkeletonRows rows={3} lines={1} tight label="Loading the sessions" />
        </section>
      </div>
    );
  if (list.isError) {
    const old = list.error instanceof ApiError && list.error.status === 404;
    return (
      <div className="y-page">
        {head}
        {old ? (
          <EmptyCard title="Access needs a newer yuki-core">
            Talk sessions need {TALK_SESSIONS_MIN_CORE}.
          </EmptyCard>
        ) : (
          <LoadFailed what="The requests" error={list.error} onRetry={() => void list.refetch()} />
        )}
      </div>
    );
  }
  const data = list.data;
  const sessions = sortSessions(data.sessions);

  return (
    <div className="y-page">
      {head}
      {!data.enabled && (
        <p className="y-request" data-tone="warn">
          <span className="y-request-dot" aria-hidden="true" />
          <span className="text-fg">
            The talk page is off. Turn it on with talk.enabled: true on the Config page.
          </span>
        </p>
      )}

      {data.applicants !== undefined && (
        <TalkApplicants
          applicants={data.applicants}
          freeMessagesPerDay={data.freeMessagesPerDay}
          now={now}
          {...(data.invites !== undefined ? { invites: data.invites } : {})}
        />
      )}

      <section className="y-sec" aria-label="Sessions">
        <h2 className="y-h2">
          May talk to her <span className="y-h2-n">{sessions.length}</span>
        </h2>
        {revokeId !== null &&
          (request.isError ? (
            <LoadFailed
              what="The request's state"
              error={request.error}
              onRetry={() => void request.refetch()}
            />
          ) : outcome === undefined ? (
            <SendingBanner />
          ) : (
            <RequestOutcome request={outcome} />
          ))}
        {revoke.isError && (
          <p className="y-request" data-tone="bad" role="alert">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{errorMessage(revoke.error)}</span>
          </p>
        )}
        {sessions.length === 0 ? (
          <EmptyCard title="Nobody has logged in yet">
            Everyone who logs in on the talk page gets a row here, with when they were last there.
          </EmptyCard>
        ) : (
          <div className="y-card">
            <table className="y-tbl" data-stack="true" data-mid="true">
              <caption className="sr-only">Sessions on the talk page</caption>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">State</th>
                  <th scope="col">Logged in</th>
                  <th scope="col">Last here</th>
                  <th scope="col">
                    <span className="sr-only">End</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => {
                  const state = sessionStateLabel(s);
                  return (
                    <tr key={s.id}>
                      <th scope="row">{s.personName}</th>
                      <td>
                        <span
                          className="y-badge"
                          data-tone={
                            state === 'active' ? 'ok' : state === 'ended' ? 'quiet' : 'warn'
                          }
                        >
                          {state}
                        </span>
                      </td>
                      <td data-l="logged in">{formatDateTime(s.createdAt)}</td>
                      <td data-l="last here">{formatDateTime(s.lastSeenAt)}</td>
                      <td className="text-right">
                        {s.revokedAt === null && (
                          <button
                            type="button"
                            className="y-btn"
                            data-variant="ghost"
                            aria-busy={
                              revoke.isPending && revoke.variables === s.id ? 'true' : undefined
                            }
                            disabled={revoke.isPending}
                            onClick={() => {
                              revoke.mutate(s.id);
                            }}
                          >
                            End this session
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="y-sec" aria-label="Always allowed">
        <h2 className="y-h2">
          Always allowed <span className="y-h2-n">{data.discordLogin.length}</span>
        </h2>
        <div className="y-card">
          {data.discordLogin.length === 0 ? (
            <div className="y-row" data-tight="true">
              <p className="y-m">Nobody may log in without asking now.</p>
            </div>
          ) : (
            data.discordLogin.map((id) => (
              <div key={id} className="y-row" data-tight="true">
                <div className="y-rt">
                  <span className="font-mono text-[13px]">{id}</span>
                  <span className="y-d">set in the config</span>
                </div>
              </div>
            ))
          )}
        </div>
        <p className="y-m">
          Only &quot;Log in with Discord&quot;. The Discord ids in{' '}
          <span className="y-setkey">talk.discord_login</span> always get in, with her voice and no
          daily limit; anyone else asks to talk (above). There are no invite links. Each talks as
          the person that Discord account is: you as yourself, someone she knows from Discord as
          themselves, anyone else as a new person under their Discord name. Change the list on the{' '}
          <Link to="/settings" className="y-link">
            Config
          </Link>{' '}
          page; taking an id off ends its sessions once the change is applied.
          {data.publicUrl !== null && <> The page: {data.publicUrl}</>}
        </p>
      </section>
    </div>
  );
}
