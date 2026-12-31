import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { LoadFailed } from './kit/states';
import { SendingBanner } from './request-status';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { peopleKeys } from '../lib/people';
import { forgetConfirmed, renameProblem } from '../lib/person-actions';
import { createdSchema } from '../lib/persona';

/**
 * Files one admin request about a person or a memory and follows it: the outcome line, and the
 * people lists read again once root answered.
 */
export function usePersonRequest() {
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
    void qc.invalidateQueries({ queryKey: peopleKeys.all });
    void qc.invalidateQueries({ queryKey: ['memories'] });
  }, [outcome, qc]);
  const file = useMutation({
    mutationFn: (v: { path: string; body: unknown }) =>
      postJson(v.path, v.body, createdSchema, auth.csrfToken),
    onSuccess: ({ id }) => {
      handled.current = null;
      setRequestId(id);
    },
  });
  const status =
    requestId === null ? null : request.isError ? (
      <LoadFailed
        what="The request's state"
        error={request.error}
        onRetry={() => void request.refetch()}
      />
    ) : outcome === undefined ? (
      <SendingBanner />
    ) : (
      <RequestOutcome request={outcome} />
    );
  const failed = file.isError ? (
    <p className="y-request" data-tone="bad" role="alert">
      <span className="y-request-dot" aria-hidden="true" />
      <span className="text-fg">{errorMessage(file.error)}</span>
    </p>
  ) : null;
  return { file, status, failed };
}

/**
 * Rename and forget a person (contract 2.43.0). Forgetting removes what their own deletion on the
 * talk page removes and nothing shared: the page says so plainly, and asks for their name typed.
 * The owner cannot be forgotten.
 */
export function PersonActions({
  personId,
  name,
  isOwner,
}: {
  personId: string;
  name: string;
  isOwner: boolean;
}) {
  const { file, status, failed } = usePersonRequest();
  const [mode, setMode] = useState<'idle' | 'rename' | 'forget'>('idle');
  const [next, setNext] = useState(name);
  const [typed, setTyped] = useState('');
  const renameId = useId();
  const typedId = useId();
  const problem = renameProblem(next, name);
  const rename = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (problem !== null || file.isPending) return;
    file.mutate({ path: '/admin/people/rename', body: { personId, name: next.trim() } });
    setMode('idle');
  };
  return (
    <section className="y-sec" aria-label="Change this person">
      <h3 className="y-h2">Change this person</h3>
      {status}
      {failed}
      {mode === 'rename' ? (
        <form className="y-card y-pad flex flex-col gap-3" onSubmit={rename}>
          <label className="y-lab" htmlFor={renameId}>
            The name she knows them by
            <input
              id={renameId}
              className="y-control px-3"
              maxLength={100}
              autoComplete="off"
              value={next}
              onChange={(e) => {
                setNext(e.target.value);
              }}
            />
          </label>
          <div className="y-line">
            <button
              type="submit"
              className="y-btn"
              data-variant="primary"
              disabled={problem !== null || file.isPending}
            >
              Save the name
            </button>
            <button
              type="button"
              className="y-btn"
              data-variant="ghost"
              onClick={() => {
                setMode('idle');
              }}
            >
              Cancel
            </button>
            {problem !== null && next.trim() !== name && (
              <span className="y-err text-[12.5px]">{problem}</span>
            )}
          </div>
        </form>
      ) : mode === 'forget' ? (
        <div
          className="y-card y-card-warn y-pad flex flex-col gap-3"
          role="alertdialog"
          aria-labelledby={`${typedId}-t`}
        >
          <p id={`${typedId}-t`} className="y-t">
            Forget {name} for good?
          </p>
          <p className="y-m">
            This removes what their own deletion on the talk page removes: their talk page
            conversation and pictures, the memories and mind nodes private to them alone, their talk
            sessions, and their request to talk or invitation.
          </p>
          <p className="y-m">
            It does not remove their Discord messages with her (DMs) or anything shared with other
            people: those stay. It cannot be undone.
          </p>
          <label className="y-lab" htmlFor={typedId}>
            Type their name to confirm: {name}
            <input
              id={typedId}
              className="y-control px-3"
              autoComplete="off"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
              }}
            />
          </label>
          <div className="y-line">
            <button
              type="button"
              className="y-btn"
              data-variant="danger-fill"
              disabled={!forgetConfirmed(typed, name) || file.isPending}
              onClick={() => {
                file.mutate({
                  path: '/admin/people/forget',
                  body: { personId, confirmName: typed.trim() },
                });
                setMode('idle');
                setTyped('');
              }}
            >
              Forget for good
            </button>
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                setMode('idle');
                setTyped('');
              }}
            >
              Keep
            </button>
          </div>
        </div>
      ) : (
        <div className="y-line">
          <button
            type="button"
            className="y-btn"
            disabled={file.isPending}
            onClick={() => {
              setNext(name);
              setMode('rename');
            }}
          >
            Rename
          </button>
          {!isOwner && (
            <button
              type="button"
              className="y-btn"
              data-variant="danger"
              disabled={file.isPending}
              onClick={() => {
                setMode('forget');
              }}
            >
              Forget this person
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** "Forget this" on one remembered item, with a small confirm (contract 2.43.0). */
export function ForgetMemory({
  id,
  onFile,
  busy,
}: {
  id: string;
  onFile: (path: string, body: unknown) => void;
  busy: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        className="y-btn"
        data-size="sm"
        data-variant="ghost"
        disabled={busy}
        onClick={() => {
          setAsking(true);
        }}
      >
        Forget this
      </button>
    );
  return (
    <span className="y-line" role="group" aria-label="Forget this memory?">
      <span className="y-d">She forgets it for good.</span>
      <button
        type="button"
        className="y-btn"
        data-size="sm"
        data-variant="danger-fill"
        disabled={busy}
        onClick={() => {
          onFile('/admin/memories/forget', { id });
          setAsking(false);
        }}
      >
        Forget
      </button>
      <button
        type="button"
        className="y-btn"
        data-size="sm"
        onClick={() => {
          setAsking(false);
        }}
      >
        Keep
      </button>
    </span>
  );
}
