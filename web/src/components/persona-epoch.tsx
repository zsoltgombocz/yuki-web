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
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';
import { SendingBanner } from './request-status';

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
    <div className="flex flex-col gap-2">
      <div className="y-cols">
        <section className="y-sec" aria-label="She keeps">
          <h2 className="y-h2">She keeps</h2>
          <ul className="y-card">
            <li className="y-row" data-tight="true">
              What she knows about people: person facts, threads and shared history
            </li>
            <li className="y-row" data-tight="true">
              Promises
            </li>
            <li className="y-row" data-tight="true">
              The persona files themselves
            </li>
            <li className="y-row" data-tight="true">
              Earlier messages, which reach the model only as summaries from then on
            </li>
          </ul>
        </section>
        <section className="y-sec" aria-label="She puts into the archive">
          <h2 className="y-h2">She puts into the archive</h2>
          <ul className="y-card">
            <li className="y-row" data-tight="true">
              {name}&apos;s own memories: what she learned about herself, her journal, lessons,
              notes, lore, day log and her own curiosities
            </li>
            <li className="y-row" data-tight="true">
              Unused items in her share pool
            </li>
            <li className="y-row" data-tight="true">
              Her notes folder
            </li>
          </ul>
        </section>
      </div>
      <p className="y-m">Nothing is deleted: a revert brings back everything archived.</p>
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

  if (status.isPending) return <SkeletonRows rows={3} lines={2} label="Loading the clean start" />;
  if (status.isError)
    return (
      <LoadFailed
        what="The clean start"
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  const a = epochAvailability(status.data);
  if (a.kind === 'unsupported')
    return (
      <EmptyCard title="Clean starts need a newer yuki-core">
        This core does not report the persona&apos;s name or clean starts. Update yuki-core to a
        release with contract 2.9.0 or later to use them.
      </EmptyCard>
    );

  const open = (d: NonNullable<Dialog>): void => {
    setDialogError(null);
    setTyped('');
    setDialog(d);
  };

  return (
    <div className="flex flex-col gap-7">
      <div>
        <h2 className="y-big">Clean start</h2>
        <p className="y-m">
          {a.name} begins again with the same character. What she lived through goes into an
          archive, and you can bring it back.
        </p>
      </div>
      <CleanStartColumns name={a.name} />

      {requestId !== null && (
        <div className="flex flex-col gap-2" aria-label="Clean start request">
          {request.isError ? (
            <LoadFailed
              what="The request"
              error={request.error}
              onRetry={() => void request.refetch()}
            />
          ) : outcome === undefined ? (
            <SendingBanner />
          ) : (
            <RequestOutcome request={outcome} />
          )}
          {outcome !== undefined && outcome.status !== 'pending' && (
            <button
              type="button"
              className="y-btn self-start"
              data-variant="ghost"
              onClick={() => {
                setRequestId(null);
              }}
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <div className="y-card y-pad flex flex-col gap-3">
        <dl className="y-kv">
          <dt>Persona</dt>
          <dd className="font-medium">{a.name}</dd>
          <dt>Clean start</dt>
          <dd>
            {a.epoch === null ? (
              'None yet'
            ) : (
              <>
                Active since {formatDateTime(a.epoch.startedAt)}{' '}
                <span className="font-mono text-xs text-muted">{a.epoch.id}</span>
              </>
            )}
          </dd>
        </dl>
        {a.kind === 'bad_name' && (
          <p className="y-lw text-[13px]">
            The persona&apos;s name must be 1 to {PERSONA_NAME_MAX} characters to confirm a clean
            start. Change the title of character.md first.
          </p>
        )}
        <p className="y-d">
          You type her name and the code from your authenticator in the next step.
        </p>
        <div className="y-line">
          <button
            type="button"
            className="y-btn"
            data-variant="danger-fill"
            disabled={a.kind !== 'ready' || waiting}
            onClick={() => {
              open({ kind: 'new', name: a.name });
            }}
          >
            Start clean…
          </button>
        </div>
      </div>

      {a.epoch !== null && (
        <section className="y-sec" aria-label="The active clean start">
          <h2 className="y-h2">The active clean start</h2>
          <div className="y-card">
            <article className="y-row" data-tight="true">
              <div className="y-rt">
                <span className="y-t">Since {formatDateTime(a.epoch.startedAt)}</span>
                <span className="y-d font-mono">{a.epoch.id}</span>
              </div>
              <div className="y-m">
                <RevertExplanation />
              </div>
              <div className="y-acts">
                <button
                  type="button"
                  className="y-btn"
                  disabled={waiting}
                  onClick={() => {
                    if (a.epoch !== null) open({ kind: 'revert', epoch: a.epoch });
                  }}
                >
                  Bring it back…
                </button>
              </div>
            </article>
          </div>
        </section>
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
              <label htmlFor={nameId} className="text-[13px] font-medium text-fg">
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
                className="y-control px-3"
              />
              <span id={nameHelpId} className="y-d">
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
