import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { LoadFailed } from './kit/states';
import { SendingBanner } from './request-status';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { relativeTime } from '../lib/time';
import { createdSchema } from '../lib/persona';
import {
  TALK_SESSIONS_KEY,
  accountAge,
  applicantStatusLabel,
  inviteProblem,
  sortApplicants,
  talkDecideBody,
  talkedLine,
  talkInviteBody,
  youngAccount,
  type TalkApplicant,
  type TalkDecision,
  type TalkInvite,
} from '../lib/talk-sessions';

/**
 * The answers offered for a request in each status. A core with contract 2.43.0 (`withUndo`) also
 * takes Undo on an answered request: it waits again, without her voice.
 */
function answersFor(
  status: string,
  withUndo: boolean,
): { decision: TalkDecision; label: string }[] {
  const approve = { decision: 'approve' as const, label: 'Let in' };
  const reject = { decision: 'reject' as const, label: 'Turn down' };
  const block = { decision: 'block' as const, label: 'Block' };
  const undo = { decision: 'undo' as const, label: 'Undo' };
  if (status === 'pending') return [approve, reject, block];
  const later = status === 'approved' ? [block] : [approve];
  return withUndo ? [...later, undo] : later;
}

/** The badge tone of a request's status. */
function statusTone(status: string): string {
  if (status === 'pending') return 'warn';
  if (status === 'approved') return 'ok';
  if (status === 'blocked') return 'bad';
  return 'quiet';
}

/** The button look of an answer: Let in is the main one, Block the last, red step. */
function variantOf(decision: TalkDecision): string | undefined {
  if (decision === 'approve') return 'primary';
  if (decision === 'block') return 'danger-fill';
  if (decision === 'undo') return 'ghost';
  return undefined;
}

function ApplicantRow({
  a,
  now,
  busy,
  sending,
  onDecide,
  onVoice,
}: {
  a: TalkApplicant;
  now: number;
  /** An answer is on its way (to any request): every answer waits. */
  busy: boolean;
  /** The answer being sent for this request, if any (its button spins). */
  sending: TalkDecision | null;
  onDecide: (personId: string, decision: TalkDecision) => void;
  onVoice: (personId: string, voice: boolean) => void;
}) {
  const young = youngAccount(a.accountCreatedAt, now);
  const talked = talkedLine(a);
  const voiceId = useId();
  const withUndo = a.voice !== undefined;
  return (
    <article className="y-row" aria-label={a.discordName}>
      <div className="y-rt">
        <span className="y-t">{a.discordName}</span>
        {a.invited === true && (
          <span className="y-badge" data-tone="quiet" data-dot="false">
            invited
          </span>
        )}
        <span className="y-badge" data-tone={statusTone(a.status)}>
          {applicantStatusLabel(a.status)}
        </span>
      </div>
      <p className="y-m">
        Logged in with Discord{a.email !== null ? ` as ${a.email}` : ', no e-mail from Discord'}.
        The Discord account is {accountAge(a.accountCreatedAt, now)} old
        {young && (
          <>
            {' '}
            <span className="y-badge" data-tone="warn" data-dot="false">
              new account
            </span>
          </>
        )}
      </p>
      {talked !== null && (
        <p className="y-d">
          {talked.messages === 0
            ? 'Has not talked to Yuki yet'
            : `Talked to Yuki: ${String(talked.messages)} message${talked.messages === 1 ? '' : 's'}`}
          {talked.lastAt !== null && ` · last ${relativeTime(talked.lastAt, now)}`}
        </p>
      )}
      {a.status === 'approved' && a.voice !== undefined && (
        <label className="y-chk self-start" htmlFor={voiceId}>
          <input
            id={voiceId}
            type="checkbox"
            role="switch"
            className="y-switch"
            checked={a.voice}
            disabled={busy}
            onChange={(e) => {
              onVoice(a.personId, e.target.checked);
            }}
          />
          Her voice {a.voice ? 'on' : 'off'}
        </label>
      )}
      <div className="y-acts">
        {answersFor(a.status, withUndo).map((x) => (
          <button
            key={x.decision}
            type="button"
            className="y-btn"
            data-variant={variantOf(x.decision)}
            aria-busy={sending === x.decision ? 'true' : undefined}
            disabled={busy}
            onClick={() => {
              onDecide(a.personId, x.decision);
            }}
          >
            {x.label}
          </button>
        ))}
        <span className="y-d y-dots flex flex-wrap gap-x-2">
          <span>asked {formatDateTime(a.appliedAt)}</span>
          <span>18+ confirmed {formatDateTime(a.adultConfirmedAt)}</span>
          {a.logins > 1 && <span>{String(a.logins)} logins</span>}
          {a.decidedAt !== null && <span>answered {formatDateTime(a.decidedAt)}</span>}
          <span className="font-mono">{a.personId}</span>
        </span>
      </div>
    </article>
  );
}

/**
 * Requests to talk (contract 2.40.0): Discord accounts not on the list that confirmed being 18 or
 * older. What waits is a row under "Needs you" with the Discord name, e-mail and how old the
 * account is, and the answers: Let in (text only, within the daily limit), Turn down, or Block.
 * Answered requests fold away below and can be changed. Names and e-mails are the users' own
 * text: rendered as React text only.
 */
export function TalkApplicants({
  applicants,
  freeMessagesPerDay,
  now,
  invites,
}: {
  applicants: readonly TalkApplicant[];
  freeMessagesPerDay: number | undefined;
  now: number;
  /** Invitations nobody used yet (contract 2.43.0); absent: the core cannot invite. */
  invites?: readonly TalkInvite[];
}) {
  const auth = useAuth();
  const qc = useQueryClient();
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);
  const outcome = request.data;
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: TALK_SESSIONS_KEY });
  }, [outcome, qc]);
  /** Every answer, voice change and invitation goes the same way: one request filed at a time. */
  const file = useMutation({
    mutationFn: (v: { path: string; body: unknown; personId: string; decision?: TalkDecision }) =>
      postJson(v.path, v.body, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      handled.current = null;
      setRequestId(id);
    },
  });
  const { waiting, decided } = sortApplicants(applicants);
  const voiceReady = applicants.some((a) => a.voice !== undefined) || invites !== undefined;
  const onDecide = (personId: string, decision: TalkDecision): void => {
    file.mutate({
      path: '/admin/talk/decide',
      body: talkDecideBody(personId, decision),
      personId,
      decision,
    });
  };
  const onVoice = (personId: string, voice: boolean): void => {
    file.mutate({ path: '/admin/talk/voice', body: { personId, voice }, personId });
  };
  const row = (a: TalkApplicant) => (
    <ApplicantRow
      key={a.personId}
      a={a}
      now={now}
      busy={file.isPending}
      sending={
        file.isPending && file.variables.personId === a.personId
          ? (file.variables.decision ?? null)
          : null
      }
      onDecide={onDecide}
      onVoice={onVoice}
    />
  );
  return (
    <>
      <section className="y-sec" aria-label="Requests to talk">
        <h2 className="y-h2">
          Needs you <span className="y-h2-n">{waiting.length}</span>
        </h2>
        <p className="y-m">
          Anyone who logs in with Discord and confirms being 18 or older asks here. Let someone in
          and they talk to her in text
          {freeMessagesPerDay !== undefined
            ? `, at most ${String(freeMessagesPerDay)} messages a day`
            : ''}
          {voiceReady
            ? '; switch her voice on for someone you let in.'
            : '; her voice stays with the accounts on the list.'}
        </p>
        {requestId !== null &&
          (request.isError ? (
            <LoadFailed
              what="The answer's state"
              error={request.error}
              onRetry={() => void request.refetch()}
            />
          ) : outcome === undefined ? (
            <SendingBanner />
          ) : (
            <RequestOutcome request={outcome} />
          ))}
        {file.isError && (
          <p className="y-request" data-tone="bad" role="alert">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{errorMessage(file.error)}</span>
          </p>
        )}
        {waiting.length === 0 ? (
          <div className="y-card y-empty">
            <p className="y-t">Nobody is waiting</p>
            <p className="y-m">New requests from the talk page show up here.</p>
          </div>
        ) : (
          <div className="y-card" aria-label="Waiting requests">
            {waiting.map(row)}
          </div>
        )}
      </section>
      {decided.length > 0 && (
        <details className="y-card y-fold">
          <summary>
            Answered <span className="y-h2-n">{decided.length}</span>
          </summary>
          <div className="border-t border-line" aria-label="Answered requests">
            {decided.map(row)}
          </div>
        </details>
      )}
      {invites !== undefined && (
        <Invitations
          invites={invites}
          now={now}
          busy={file.isPending}
          onInvite={(discordId, name, voice) => {
            file.mutate({
              path: '/admin/talk/invite',
              body: talkInviteBody(discordId, name, voice),
              personId: `discord:${discordId.trim()}`,
            });
          }}
          onWithdraw={(personId) => {
            onDecide(personId, 'undo');
          }}
        />
      )}
    </>
  );
}

/**
 * Invite someone before they ask (contract 2.43.0): their Discord id, an optional name for the
 * owner, and whether they get her voice. They log in without waiting, confirming being 18 or older
 * on the first login. Invitations nobody used yet are listed with Withdraw.
 */
export function Invitations({
  invites,
  now,
  busy,
  onInvite,
  onWithdraw,
}: {
  invites: readonly TalkInvite[];
  now: number;
  busy: boolean;
  onInvite: (discordId: string, name: string, voice: boolean) => void;
  onWithdraw: (personId: string) => void;
}) {
  const [discordId, setDiscordId] = useState('');
  const [name, setName] = useState('');
  const [voice, setVoice] = useState(false);
  const [tried, setTried] = useState(false);
  const idField = useId();
  const nameField = useId();
  const voiceField = useId();
  const problemId = useId();
  const problem = inviteProblem(discordId, name);
  const submit = (e: SyntheticEvent): void => {
    e.preventDefault();
    setTried(true);
    if (problem !== null || busy) return;
    onInvite(discordId, name, voice);
    setDiscordId('');
    setName('');
    setVoice(false);
    setTried(false);
  };
  return (
    <section className="y-sec" aria-label="Invitations">
      <h2 className="y-h2">
        Invite someone <span className="y-h2-n">{invites.length}</span>
      </h2>
      <p className="y-m">
        They can talk to her as soon as they log in with this Discord account, without waiting for
        you. They still confirm being 18 or older on the first login.
      </p>
      <form className="y-card y-pad flex flex-col gap-3" onSubmit={submit} noValidate>
        <div className="flex flex-wrap items-end gap-3">
          <label className="y-lab min-w-[14rem] flex-1" htmlFor={idField}>
            Discord id
            <input
              id={idField}
              className="y-control px-3 font-mono"
              inputMode="numeric"
              autoComplete="off"
              placeholder="1000000000000000000"
              value={discordId}
              aria-invalid={tried && problem !== null ? 'true' : undefined}
              aria-describedby={problemId}
              onChange={(e) => {
                setDiscordId(e.target.value);
              }}
            />
          </label>
          <label className="y-lab min-w-[12rem] flex-1" htmlFor={nameField}>
            Name (optional, for you)
            <input
              id={nameField}
              className="y-control px-3"
              maxLength={100}
              autoComplete="off"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
        </div>
        <label className="y-chk self-start" htmlFor={voiceField}>
          <input
            id={voiceField}
            type="checkbox"
            checked={voice}
            onChange={(e) => {
              setVoice(e.target.checked);
            }}
          />
          Give them her voice too
        </label>
        <div className="y-line">
          <button type="submit" className="y-btn" data-variant="primary" disabled={busy}>
            Invite
          </button>
          <span
            id={problemId}
            className={tried && problem !== null ? 'y-err text-[12.5px]' : 'y-d'}
          >
            {tried && problem !== null
              ? problem
              : 'Discord: Settings, Advanced, Developer Mode; then right-click the user, Copy User ID.'}
          </span>
        </div>
      </form>
      {invites.length > 0 && (
        <div className="y-card" aria-label="Waiting invitations">
          {invites.map((i) => (
            <article
              key={i.personId}
              className="y-row"
              data-tight="true"
              aria-label={i.name ?? i.personId}
            >
              <div className="y-rt">
                <span className="y-t">{i.name ?? 'Invited account'}</span>
                <span className="y-badge" data-tone="quiet" data-dot="false">
                  {i.voice ? 'text and voice' : 'text only'}
                </span>
                <button
                  type="button"
                  className="y-btn"
                  data-size="sm"
                  data-variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    onWithdraw(i.personId);
                  }}
                >
                  Withdraw
                </button>
              </div>
              <p className="y-d y-dots flex flex-wrap gap-x-2">
                <span>invited {relativeTime(i.invitedAt, now)}</span>
                <span>has not logged in yet</span>
                <span className="font-mono">{i.personId}</span>
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
