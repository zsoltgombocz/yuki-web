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
import { DetailDrawer } from './kit/drawer';
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';
import { SendingBanner } from './request-status';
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
  if (q.isPending) return <SkeletonRows rows={2} lines={2} label="Loading the version" />;
  if (q.isError) return <LoadFailed what="The version" error={q.error} />;
  const changes = rollbackChanges(live.files, q.data.files);
  if (changes.length === 0)
    return <p className="y-m">This version is identical to the live files.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="y-d">
        What going back to this version would change (red: live now, green: the version).
      </p>
      {changes.map((c) => (
        <FileDiffView
          key={c.name}
          name={c.name}
          before={c.before}
          after={c.after}
          defaultLayout="inline"
        />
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

  const open = compare === null ? undefined : history.data?.versions.find((v) => v.id === compare);
  const openTitle = open !== undefined ? `Version of ${formatDateTime(open.createdAt)}` : 'Version';

  return (
    <section className="y-sec" aria-label="Saved versions">
      <p className="y-m">
        Every change saves the persona as it was before, so it can be restored. Going back restores
        a version <strong>exactly</strong>: files that are not in it are removed. The set before
        that is saved as a version too, so going back can be undone.
      </p>
      {requestId !== null && (
        <div className="flex flex-col gap-2" aria-label="Rollback request">
          {outcome === undefined ? <SendingBanner /> : <RequestOutcome request={outcome} />}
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
      {history.isPending ? (
        <SkeletonRows rows={4} lines={2} tight label="Loading the saved versions" />
      ) : history.isError ? (
        <LoadFailed
          what="The saved versions"
          error={history.error}
          onRetry={() => void history.refetch()}
        />
      ) : history.data.versions.length === 0 ? (
        <EmptyCard title="No saved versions yet">The first change you apply saves one.</EmptyCard>
      ) : (
        <ul className="y-card" aria-label="Versions">
          {history.data.versions.map((v) => (
            <li
              key={v.id}
              className="y-row"
              data-tight="true"
              aria-current={compare === v.id ? 'true' : undefined}
            >
              <div className="y-rt">
                <button
                  type="button"
                  className="y-t"
                  aria-expanded={compare === v.id}
                  onClick={() => {
                    setCompare(v.id);
                  }}
                >
                  Before: {actionLabel(v.action)}
                </button>
                <span className="y-d whitespace-nowrap">{formatDateTime(v.createdAt)}</span>
              </div>
              <p className="y-m">
                {v.files.length} {v.files.length === 1 ? 'file' : 'files'}:{' '}
                <span className="font-mono text-[12.5px]">
                  {v.files.map((f) => f.name).join(', ')}
                </span>
              </p>
              <p className="y-d y-dots flex flex-wrap gap-x-2">
                <span className="font-mono">{v.id}</span>
                <span className="font-mono" title={v.requestId}>
                  request {shortId(v.requestId)}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {open !== undefined && (
        <DetailDrawer
          overlay
          copyLink={false}
          label={openTitle}
          crumb={openTitle}
          onClose={() => {
            setCompare(null);
          }}
        >
          <header className="y-dh">
            <div>
              <h2 className="y-h1">{openTitle}</h2>
              <div className="y-line">
                <span className="y-d">saved before: {actionLabel(open.action)}</span>
              </div>
            </div>
          </header>
          <div className="y-db">
            <section className="y-sec" aria-label="Compared with the live files">
              <h3 className="y-h2">Compared with the live files</h3>
              <VersionDiff id={open.id} live={live} />
            </section>
            <details className="y-fold">
              <summary>Details</summary>
              <dl className="y-kv mt-2">
                <dt>Version</dt>
                <dd className="font-mono text-[12.5px]">{open.id}</dd>
                <dt>Request</dt>
                <dd className="font-mono text-[12.5px]">{open.requestId}</dd>
                <dt>Files</dt>
                <dd className="font-mono text-[12.5px]">
                  {open.files.map((f) => f.name).join(', ')}
                </dd>
              </dl>
            </details>
          </div>
          <footer className="y-df" data-sticky="true">
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={outcome?.status === 'pending'}
              onClick={() => {
                setDialogError(null);
                setTarget(open);
              }}
            >
              Go back to this version…
            </button>
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                setCompare(null);
              }}
            >
              Close
            </button>
          </footer>
        </DetailDrawer>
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
            <SkeletonRows rows={1} lines={2} card={false} label="Loading the version" />
          ) : targetFiles.isError ? (
            <LoadFailed what="The version" error={targetFiles.error} />
          ) : (
            <ChangeSummary changes={rollbackChanges(live.files, targetFiles.data.files)} />
          )}
          <p className="mt-3">
            The current persona is saved as a version first, so this can be undone. {name} restarts
            afterwards.
          </p>
        </StepUpDialog>
      )}
    </section>
  );
}
