import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { LoadFailed } from './kit/states';
import { SendingBanner } from './request-status';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
import {
  TALK_SESSIONS_KEY,
  accountAge,
  applicantStatusLabel,
  sortApplicants,
  talkDecideBody,
  youngAccount,
  type TalkApplicant,
  type TalkDecision,
} from '../lib/talk-sessions';

/** The answers offered for a request in each status. */
function answersFor(status: string): { decision: TalkDecision; label: string }[] {
  const approve = { decision: 'approve' as const, label: 'Let in' };
  const reject = { decision: 'reject' as const, label: 'Turn down' };
  const block = { decision: 'block' as const, label: 'Block' };
  if (status === 'pending') return [approve, reject, block];
  if (status === 'approved') return [block];
  return [approve];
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
  return undefined;
}

function ApplicantRow({
  a,
  now,
  busy,
  sending,
  onDecide,
}: {
  a: TalkApplicant;
  now: number;
  /** An answer is on its way (to any request): every answer waits. */
  busy: boolean;
  /** The answer being sent for this request, if any (its button spins). */
  sending: TalkDecision | null;
  onDecide: (personId: string, decision: TalkDecision) => void;
}) {
  const young = youngAccount(a.accountCreatedAt, now);
  return (
    <article className="y-row" aria-label={a.discordName}>
      <div className="y-rt">
        <span className="y-t">{a.discordName}</span>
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
      <div className="y-acts">
        {answersFor(a.status).map((x) => (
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
}: {
  applicants: readonly TalkApplicant[];
  freeMessagesPerDay: number | undefined;
  now: number;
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
  const decide = useMutation({
    mutationFn: (v: { personId: string; decision: TalkDecision }) =>
      postJson(
        '/admin/talk/decide',
        talkDecideBody(v.personId, v.decision),
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      handled.current = null;
      setRequestId(id);
    },
  });
  const { waiting, decided } = sortApplicants(applicants);
  const onDecide = (personId: string, decision: TalkDecision): void => {
    decide.mutate({ personId, decision });
  };
  const row = (a: TalkApplicant) => (
    <ApplicantRow
      key={a.personId}
      a={a}
      now={now}
      busy={decide.isPending}
      sending={
        decide.isPending && decide.variables.personId === a.personId
          ? decide.variables.decision
          : null
      }
      onDecide={onDecide}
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
          ; her voice stays with the accounts on the list.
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
        {decide.isError && (
          <p className="y-request" data-tone="bad" role="alert">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{errorMessage(decide.error)}</span>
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
    </>
  );
}
