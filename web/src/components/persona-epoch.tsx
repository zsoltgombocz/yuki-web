import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { confirmsName, epochAvailability, PERSONA_NAME_MAX, type ActiveEpoch } from '../lib/epoch';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
import { STATUS_KEY, useStatus } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { StepUpDialog } from './step-up-dialog';
import { Card, ErrorState, Spinner } from './ui';

/** What a clean start does, in plain words (shown before and in the confirm dialog). */
export function CleanStartExplanation({ name }: { name: string }) {
  return (
    <>
      <p>A clean start lets {name} begin her life again with this persona:</p>
      <ul className="mt-1 list-disc pl-5">
        <li>
          The old persona&apos;s own memories are archived: what she learned about herself, her
          journal, lessons, notes, lore, day log and her own curiosities.
        </li>
        <li>Unused items in her share pool and her notes folder are archived too.</li>
        <li>Nothing is deleted: everything archived can be brought back with a revert.</li>
        <li>
          What she knows about people stays: person facts, threads, promises and shared history.
        </li>
        <li>
          From then on her earlier messages reach the model only as summaries, never verbatim.
        </li>
      </ul>
    </>
  );
}

/** What a clean start archives and what it keeps, side by side. */
export function CleanStartColumns({ name }: { name: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-lg border border-warn/30 bg-warn/5 p-3">
        <h3 className="y-section-label text-warn-fg">Archived (can be brought back)</h3>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-[13px]">
          <li>
            {name}&apos;s own memories: what she learned about herself, her journal, lessons, notes,
            lore, day log and her own curiosities
          </li>
          <li>Unused items in her share pool</li>
          <li>Her notes folder</li>
        </ul>
      </div>
      <div className="rounded-lg border border-ok/30 bg-ok/5 p-3">
        <h3 className="y-section-label text-ok-fg">Kept</h3>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-[13px]">
          <li>What she knows about people: person facts, threads and shared history</li>
          <li>Promises</li>
          <li>The persona files themselves</li>
          <li>Earlier messages, which reach the model only as summaries from then on</li>
        </ul>
      </div>
      <p className="text-[12px] text-muted sm:col-span-2">
        Nothing is deleted: a revert brings back everything archived.
      </p>
    </div>
  );
}

/** What a revert does, in plain words. */
export function RevertExplanation() {
  return (
    <p>
      Reverting ends this clean start: the archived memories, share items and notes come back. Notes
      whose path is taken again by a newer note stay in the archive, and are listed in the result.
    </p>
  );
}

type Dialog = { kind: 'new'; name: string } | { kind: 'revert'; epoch: ActiveEpoch } | null;

/**
 * The persona's clean start: her name and the active clean start from the core's status, start
 * one (the owner types the name, then a TOTP code) or revert the active one (TOTP code), and the
 * request's progress until root has run it.
 */
export function PersonaEpochPanel() {
  const auth = useAuth();
  const qc = useQueryClient();
  const status = useStatus();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [typed, setTyped] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);
  const nameId = useId();
  const nameHelpId = useId();

  const outcome = request.data;
  const waiting = requestId !== null && (outcome === undefined || outcome.status === 'pending');
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [outcome, qc]);

  const send = useMutation({
    mutationFn: (input: { dialog: NonNullable<Dialog>; code: string }) =>
      input.dialog.kind === 'new'
        ? postJson(
            '/admin/persona/epoch',
            { name: input.dialog.name, totpCode: input.code },
            createdSchema,
            auth.csrfToken,
          )
        : postJson(
            '/admin/persona/epoch/revert',
            { epochId: input.dialog.epoch.id, totpCode: input.code },
            createdSchema,
            auth.csrfToken,
          ),
    onSuccess: ({ id }) => {
      setDialog(null);
      setRequestId(id);
      handled.current = null;
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      setDialogError(errorMessage(e));
    },
  });

  if (status.isPending) return <Spinner />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  const a = epochAvailability(status.data);
  if (a.kind === 'unsupported')
    return (
      <p className="max-w-3xl text-muted">
        This core does not report the persona&apos;s name or clean starts. Update yuki-core to a
        release with contract 2.9.0 or later to use them.
      </p>
    );

  const open = (d: NonNullable<Dialog>): void => {
    setDialogError(null);
    setTyped('');
    setDialog(d);
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card title="Clean start">
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">Persona</dt>
            <dd className="font-medium">{a.name}</dd>
            <dt className="text-muted">Clean start</dt>
            <dd>
              {a.epoch === null ? (
                'None'
              ) : (
                <>
                  Active since {formatDateTime(a.epoch.startedAt)}{' '}
                  <span className="font-mono text-xs text-muted">{a.epoch.id}</span>
                </>
              )}
            </dd>
          </dl>
          <div className="text-fg">
            <CleanStartColumns name={a.name} />
          </div>
          {a.kind === 'bad_name' && (
            <p className="text-warn-fg">
              The persona&apos;s name must be 1 to {PERSONA_NAME_MAX} characters to confirm a clean
              start. Change the title of character.md first.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary"
              disabled={a.kind !== 'ready' || waiting}
              onClick={() => {
                open({ kind: 'new', name: a.name });
              }}
            >
              Start a clean start for {a.name}…
            </button>
          </div>
        </div>
      </Card>

      {a.epoch !== null && (
        <Card title="Revert the clean start">
          <div className="flex flex-col gap-3">
            <div className="text-fg">
              <RevertExplanation />
            </div>
            <div>
              <button
                type="button"
                className="btn"
                disabled={waiting}
                onClick={() => {
                  if (a.epoch !== null) open({ kind: 'revert', epoch: a.epoch });
                }}
              >
                Revert…
              </button>
            </div>
          </div>
        </Card>
      )}

      {requestId !== null && (
        <Card
          title="Clean start request"
          actions={
            outcome !== undefined && outcome.status !== 'pending' ? (
              <button
                type="button"
                className="btn px-2 py-1 text-xs"
                onClick={() => {
                  setRequestId(null);
                }}
              >
                Dismiss
              </button>
            ) : undefined
          }
        >
          {request.isError ? (
            <ErrorState error={request.error} onRetry={() => void request.refetch()} />
          ) : outcome === undefined ? (
            <p className="text-muted">Sending…</p>
          ) : (
            <RequestOutcome request={outcome} />
          )}
        </Card>
      )}

      {dialog?.kind === 'new' && (
        <StepUpDialog
          title={`Clean start for ${dialog.name}`}
          confirmLabel="Start the clean start"
          busy={send.isPending}
          error={dialogError}
          confirmDisabled={!confirmsName(typed, dialog.name)}
          onClose={() => {
            setDialog(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            send.mutate({ dialog, code });
          }}
        >
          <div className="flex flex-col gap-3">
            <CleanStartExplanation name={dialog.name} />
            <div className="flex flex-col gap-1">
              <label htmlFor={nameId} className="label">
                Type the persona&apos;s name to confirm
              </label>
              <input
                id={nameId}
                type="text"
                autoComplete="off"
                autoFocus
                maxLength={PERSONA_NAME_MAX + 10}
                value={typed}
                aria-describedby={nameHelpId}
                onChange={(e) => {
                  setTyped(e.target.value);
                }}
              />
              <span id={nameHelpId} className="text-xs text-muted">
                Exactly <span className="font-medium">{dialog.name}</span>, as shown above.
              </span>
            </div>
          </div>
        </StepUpDialog>
      )}

      {dialog?.kind === 'revert' && (
        <StepUpDialog
          title="Revert the clean start"
          confirmLabel="Revert"
          busy={send.isPending}
          error={dialogError}
          onClose={() => {
            setDialog(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            send.mutate({ dialog, code });
          }}
        >
          <p className="mb-2">
            Revert the clean start of {formatDateTime(dialog.epoch.startedAt)}{' '}
            <span className="font-mono text-xs">{dialog.epoch.id}</span>.
          </p>
          <RevertExplanation />
        </StepUpDialog>
      )}
    </div>
  );
}
