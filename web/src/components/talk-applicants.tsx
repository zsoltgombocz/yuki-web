import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { Card, ErrorState } from './ui';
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

function ApplicantRow({
  a,
  now,
  busy,
  onDecide,
}: {
  a: TalkApplicant;
  now: number;
  busy: boolean;
  onDecide: (personId: string, decision: TalkDecision) => void;
}) {
  const young = youngAccount(a.accountCreatedAt, now);
  return (
    <li className="flex flex-col gap-1.5 py-2.5 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{a.discordName}</span>
        <span className="text-muted">{applicantStatusLabel(a.status)}</span>
        <span className="font-mono text-[11.5px] text-muted">{a.personId}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted">
        <span>{a.email ?? 'no e-mail from Discord'}</span>
        <span className={young ? 'text-warn-fg' : undefined}>
          Discord account {accountAge(a.accountCreatedAt, now)} old
          {young ? ' (new account)' : ''}
        </span>
        <span>asked {formatDateTime(a.appliedAt)}</span>
        <span>18+ confirmed {formatDateTime(a.adultConfirmedAt)}</span>
        {a.logins > 1 && <span>{String(a.logins)} logins</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {answersFor(a.status).map((x) => (
          <button
            key={x.decision}
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant={
              x.decision === 'approve' ? 'primary' : x.decision === 'block' ? 'danger' : undefined
            }
            disabled={busy}
            onClick={() => {
              onDecide(a.personId, x.decision);
            }}
          >
            {x.label}
          </button>
        ))}
      </div>
    </li>
  );
}

/**
 * Requests to talk (contract 2.40.0): Discord accounts not on the list that confirmed being 18 or
 * older. The owner sees the Discord name, e-mail and how old the account is, and lets one in
 * (text only, within the daily limit), turns it down or blocks it. Names and e-mails are the
 * users' own text: rendered as React text only.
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
  return (
    <Card
      title={`Requests to talk${waiting.length > 0 ? ` (${String(waiting.length)} waiting)` : ''}`}
    >
      <div className="flex flex-col gap-2">
        <p className="text-[12.5px] text-muted">
          Anyone who logs in with Discord and confirms being 18 or older asks here. Let someone in
          and they talk to her in text
          {freeMessagesPerDay !== undefined
            ? `, at most ${String(freeMessagesPerDay)} messages a day`
            : ''}
          ; her voice stays with the accounts on the list.
        </p>
        {requestId !== null &&
          (request.isError ? (
            <ErrorState error={request.error} onRetry={() => void request.refetch()} />
          ) : outcome === undefined ? (
            <p className="text-[12.5px] text-muted">Sending…</p>
          ) : (
            <RequestOutcome request={outcome} />
          ))}
        {decide.isError && (
          <p className="text-[12.5px] text-bad-fg" role="alert">
            {errorMessage(decide.error)}
          </p>
        )}
        {waiting.length === 0 ? (
          <p className="text-[12.5px] text-muted">No request waits for you.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" aria-label="Waiting requests">
            {waiting.map((a) => (
              <ApplicantRow
                key={a.personId}
                a={a}
                now={now}
                busy={decide.isPending}
                onDecide={onDecide}
              />
            ))}
          </ul>
        )}
        {decided.length > 0 && (
          <details className="text-[12.5px]">
            <summary className="cursor-pointer text-muted">
              Answered ({String(decided.length)})
            </summary>
            <ul className="flex flex-col divide-y divide-line" aria-label="Answered requests">
              {decided.map((a) => (
                <ApplicantRow
                  key={a.personId}
                  a={a}
                  now={now}
                  busy={decide.isPending}
                  onDecide={onDecide}
                />
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}
