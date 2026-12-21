import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import {
  createdSchema,
  type LivePersona,
  type PersonaFile,
  type PersonaVersion,
} from '../lib/persona';
import { personaKeys, usePersonaHistory, usePersonaVersion } from '../lib/persona-queries';
import { actionLabel, RequestOutcome, shortId, useAdminRequest } from './admin-requests';
import { FileDiffView } from './diff-view';
import { ChangeSummary } from './persona-editor';
import { StepUpDialog } from './step-up-dialog';
import { Card, EmptyState, ErrorState, Spinner } from './ui';
import { usePersonaName } from '../lib/persona-name';

/** What restoring `version` would change in the live set: before = live, after = version. */
export function rollbackChanges(
  live: readonly PersonaFile[],
  version: readonly PersonaFile[],
): { name: string; before: string | null; after: string | null }[] {
  const l = new Map(live.map((f) => [f.name, f.content]));
  const v = new Map(version.map((f) => [f.name, f.content]));
  return [...new Set([...l.keys(), ...v.keys()])].sort().flatMap((name) => {
    const before = l.get(name) ?? null;
    const after = v.get(name) ?? null;
    return before === after ? [] : [{ name, before, after }];
  });
}

/** One version compared with the live files. */
function VersionDiff({ id, live }: { id: string; live: LivePersona }) {
  const q = usePersonaVersion(id);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} />;
  const changes = rollbackChanges(live.files, q.data.files);
  if (changes.length === 0)
    return <EmptyState>This version is identical to the live files.</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        What a rollback to this version would change (red: live now, green: the version).
      </p>
      {changes.map((c) => (
        <FileDiffView key={c.name} name={c.name} before={c.before} after={c.after} />
      ))}
    </div>
  );
}

/** Saved versions with compare and rollback (TOTP confirm and status polling). */
export function PersonaHistory({ live }: { live: LivePersona }) {
  const auth = useAuth();
  const name = usePersonaName();
  const qc = useQueryClient();
  const history = usePersonaHistory();
  const [compare, setCompare] = useState<string | null>(null);
  const [target, setTarget] = useState<PersonaVersion | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);
  const targetFiles = usePersonaVersion(target?.id ?? null);

  const outcome = request.data;
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: personaKeys.all });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [outcome, qc]);

  const rollback = useMutation({
    mutationFn: (input: { historyId: string; code: string }) =>
      postJson(
        '/admin/persona/rollback',
        { historyId: input.historyId, base: live.base, totpCode: input.code },
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      setTarget(null);
      setRequestId(id);
      handled.current = null;
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'stale') {
        void qc.invalidateQueries({ queryKey: personaKeys.live });
        setDialogError(
          'The live persona changed in the meantime and has been reloaded. Check the comparison and try again.',
        );
        return;
      }
      setDialogError(errorMessage(e));
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-muted">
        Every change saves the persona as it was before, so it can be restored. A rollback restores
        a version <strong>exactly</strong>: files that are not in it are removed. The set before the
        rollback is saved as a version too, so a rollback can be undone.
      </p>
      {requestId !== null && (
        <Card
          title="Rollback request"
          actions={
            outcome !== undefined && outcome.status !== 'pending' ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setRequestId(null);
                }}
              >
                Dismiss
              </button>
            ) : undefined
          }
        >
          {outcome === undefined ? (
            <p className="text-muted">Sending…</p>
          ) : (
            <RequestOutcome request={outcome} />
          )}
        </Card>
      )}
      {history.isPending ? (
        <Spinner />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.versions.length === 0 ? (
        <EmptyState>No saved versions yet. The first change saves one.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Saved</th>
                <th scope="col">Before</th>
                <th scope="col">Request</th>
                <th scope="col">Files</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {history.data.versions.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap">
                    <div>{formatDateTime(v.createdAt)}</div>
                    <div className="font-mono text-xs text-muted">{v.id}</div>
                  </td>
                  <td>{actionLabel(v.action)}</td>
                  <td className="font-mono text-xs" title={v.requestId}>
                    {shortId(v.requestId)}
                  </td>
                  <td className="max-w-xs">
                    <div className="text-xs">
                      {v.files.length} {v.files.length === 1 ? 'file' : 'files'}
                    </div>
                    <div
                      className="truncate font-mono text-xs text-muted"
                      title={v.files.map((f) => f.name).join(', ')}
                    >
                      {v.files.map((f) => f.name).join(', ')}
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-expanded={compare === v.id}
                        onClick={() => {
                          setCompare(compare === v.id ? null : v.id);
                        }}
                      >
                        {compare === v.id ? 'Hide comparison' : 'Compare with live'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={outcome?.status === 'pending'}
                        onClick={() => {
                          setDialogError(null);
                          setTarget(v);
                        }}
                      >
                        Roll back…
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {compare !== null && (
        <Card title={`Version ${compare} compared with the live files`}>
          <VersionDiff id={compare} live={live} />
        </Card>
      )}
      {target !== null && (
        <StepUpDialog
          title="Roll back the persona"
          confirmLabel="Roll back"
          busy={rollback.isPending}
          error={dialogError}
          onClose={() => {
            setTarget(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            rollback.mutate({ historyId: target.id, code });
          }}
        >
          <p className="mb-2">
            Restore version <span className="font-mono text-xs">{target.id}</span> (saved{' '}
            {formatDateTime(target.createdAt)}) exactly:
          </p>
          {targetFiles.isPending ? (
            <Spinner />
          ) : targetFiles.isError ? (
            <ErrorState error={targetFiles.error} />
          ) : (
            <ChangeSummary changes={rollbackChanges(live.files, targetFiles.data.files)} />
          )}
          <p className="mt-3 text-muted">
            The current persona is saved as a version first, so this can be undone. {name} restarts
            afterwards.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
