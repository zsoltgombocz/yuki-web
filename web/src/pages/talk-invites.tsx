import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { RequestOutcome, useAdminRequest } from '../components/admin-requests';
import { StepUpDialog } from '../components/step-up-dialog';
import { Card, ErrorState, PageHeader, Spinner } from '../components/ui';
import { ApiError, errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
import { usePeopleList } from '../lib/shell-data';
import {
  TALK_INVITES_KEY,
  TALK_INVITES_MIN_CORE,
  inviteCreatedSchema,
  inviteLink,
  inviteParams,
  inviteStateLabel,
  talkInvitesSchema,
} from '../lib/talk-invites';

type Draft = { label: string; personId?: string; uses: number; days?: number };

/**
 * Invite links of the talk page (the separate public web app): make one (a TOTP code; the link
 * is shown once, here), see who used which and when, and revoke an invite or one session.
 */
export function TalkInvitesPage() {
  const auth = useAuth();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: TALK_INVITES_KEY,
    queryFn: ({ signal }) => getJson('/api/v1/talk-invites', talkInvitesSchema, {}, signal),
    refetchInterval: 15_000,
  });
  const people = usePeopleList();
  const [form, setForm] = useState({ label: '', personId: '', uses: '1', days: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; requestId: string } | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const request = useAdminRequest(made?.requestId ?? revokeId);
  const handled = useRef<string | null>(null);
  const ids = { label: useId(), person: useId(), uses: useId(), days: useId() };

  const outcome = request.data;
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: TALK_INVITES_KEY });
  }, [outcome, qc]);

  const invite = useMutation({
    mutationFn: (input: { draft: Draft; code: string }) =>
      postJson(
        '/admin/talk/invite',
        { ...input.draft, totpCode: input.code },
        inviteCreatedSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id, code }) => {
      setDraft(null);
      setRevokeId(null);
      setCopied(false);
      handled.current = null;
      setMade({ code, requestId: id });
      setForm({ label: '', personId: '', uses: '1', days: '' });
    },
    onError: (e) => {
      setDialogError(errorMessage(e));
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) =>
      postJson('/admin/talk/revoke', { id }, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      setMade(null);
      handled.current = null;
      setRevokeId(id);
    },
  });

  if (list.isPending) return <Spinner />;
  if (list.isError) {
    const old = list.error instanceof ApiError && list.error.status === 404;
    return old ? (
      <p className="max-w-3xl text-muted">Talk invites need {TALK_INVITES_MIN_CORE}.</p>
    ) : (
      <ErrorState error={list.error} onRetry={() => void list.refetch()} />
    );
  }
  const data = list.data;
  const link = made !== null ? inviteLink(data.publicUrl, made.code) : null;
  const nameOf = (id: string | null): string =>
    id === null
      ? 'a new person per visitor'
      : (people.data?.items.find((p) => p.id === id)?.name ?? id);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <PageHeader
        title="Talk invites"
        description="Links to the talk page, where the people you invite write to her and her avatar answers."
      />
      {!data.enabled && (
        <p className="rounded-lg border border-warn/30 bg-warn/5 p-3 text-[13px]">
          The talk page is off. Turn it on with talk.enabled: true (and talk.public_url) on the
          Settings page; invites made now work once it is on.
        </p>
      )}

      <Card title="New invite">
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const p = inviteParams(form);
            if (!p.ok) {
              setFormError(p.message);
              return;
            }
            setFormError(null);
            setDialogError(null);
            setDraft(p.value);
          }}
        >
          <label htmlFor={ids.label} className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[12.5px] text-muted">Who it is for (only you see this)</span>
            <input
              id={ids.label}
              className="y-control px-3"
              value={form.label}
              maxLength={80}
              onChange={(e) => {
                setForm({ ...form, label: e.target.value });
              }}
            />
          </label>
          <label htmlFor={ids.person} className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[12.5px] text-muted">Talks as</span>
            <select
              id={ids.person}
              className="y-control px-3"
              value={form.personId}
              onChange={(e) => {
                setForm({ ...form, personId: e.target.value });
              }}
            >
              <option value="">A new person: each visitor gives a name</option>
              {(people.data?.items ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={ids.uses} className="flex flex-col gap-1">
            <span className="text-[12.5px] text-muted">Uses (people or devices)</span>
            <input
              id={ids.uses}
              className="y-control px-3"
              inputMode="numeric"
              value={form.uses}
              onChange={(e) => {
                setForm({ ...form, uses: e.target.value });
              }}
            />
          </label>
          <label htmlFor={ids.days} className="flex flex-col gap-1">
            <span className="text-[12.5px] text-muted">
              Valid for days (default {data.defaultDays})
            </span>
            <input
              id={ids.days}
              className="y-control px-3"
              inputMode="numeric"
              value={form.days}
              onChange={(e) => {
                setForm({ ...form, days: e.target.value });
              }}
            />
          </label>
          {form.personId !== '' && (
            <p className="text-[12.5px] text-warn-fg sm:col-span-2">
              Everyone who opens this link talks to her as {nameOf(form.personId)}, with what she
              knows privately about them.
            </p>
          )}
          {formError !== null && (
            <p className="text-[12.5px] text-bad-fg sm:col-span-2" role="alert">
              {formError}
            </p>
          )}
          <div className="sm:col-span-2">
            <button type="submit" className="y-btn">
              Make the link…
            </button>
          </div>
        </form>
      </Card>

      {made !== null && (
        <Card title="The new link">
          <div className="flex flex-col gap-2">
            {link !== null ? (
              <>
                <p className="text-[13px]">
                  Copy it now: it is shown only once (only its hash is kept). It works once the
                  request below is applied.
                </p>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={link}
                    className="y-control px-3 flex-1 font-mono text-xs"
                    aria-label="Invite link"
                  />
                  <button
                    type="button"
                    className="y-btn"
                    onClick={() => {
                      void navigator.clipboard.writeText(link).then(() => {
                        setCopied(true);
                      });
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[13px]">
                Set talk.public_url to get a link. The code, shown only now:{' '}
                <span className="font-mono text-xs">{made.code}</span>
              </p>
            )}
          </div>
        </Card>
      )}

      {(made !== null || revokeId !== null) && (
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

      {data.sessions.some((s) => s.via === 'discord') && (
        <Card title="Discord logins">
          <p className="mb-2 text-[12.5px] text-muted">
            People in talk.discord_login who logged in with Discord, as the person she knows.
          </p>
          <ul className="flex flex-col divide-y divide-line">
            {data.sessions
              .filter((s) => s.via === 'discord')
              .map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]">
                  <span>{s.personName}</span>
                  <span className="text-muted">
                    since {formatDateTime(s.createdAt)} · seen {formatDateTime(s.lastSeenAt)}
                    {s.revokedAt !== null ? ' · revoked' : ''}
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
        </Card>
      )}

      <Card title="Invites">
        {data.invites.length === 0 ? (
          <p className="text-muted">No invites yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {data.invites.map((i) => {
              const sessions = data.sessions.filter((s) => s.inviteId === i.id);
              return (
                <li key={i.id} className="flex flex-col gap-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.label}</span>
                    <span className="text-[12px] text-muted">{inviteStateLabel(i)}</span>
                    <span className="text-[12px] text-muted">
                      as {nameOf(i.personId)} · until {formatDateTime(i.expiresAt)}
                    </span>
                    {i.state !== 'revoked' && (
                      <button
                        type="button"
                        className="y-btn ml-auto"
                        disabled={revoke.isPending}
                        onClick={() => {
                          revoke.mutate(i.id);
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center gap-2 pl-4 text-[12.5px]"
                    >
                      <span>{s.personName}</span>
                      <span className="text-muted">
                        since {formatDateTime(s.createdAt)} · seen {formatDateTime(s.lastSeenAt)}
                        {s.revokedAt !== null ? ' · revoked' : ''}
                      </span>
                      {s.revokedAt === null && i.state !== 'revoked' && (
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
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
        {revoke.isError && (
          <p className="mt-2 text-[12.5px] text-bad-fg" role="alert">
            {errorMessage(revoke.error)}
          </p>
        )}
      </Card>

      {draft !== null && (
        <StepUpDialog
          title="New talk invite"
          confirmLabel="Make the link"
          busy={invite.isPending}
          error={dialogError}
          onClose={() => {
            setDraft(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            invite.mutate({ draft, code });
          }}
        >
          <p>
            A link for {draft.label},{' '}
            {draft.uses === 1 ? 'used once' : `up to ${String(draft.uses)} uses`}, talking as{' '}
            {nameOf(draft.personId ?? null)}, valid for {draft.days ?? data.defaultDays} days.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
