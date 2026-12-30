import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { unifiedDiff } from '../lib/diff';
import {
  APPLY_STEPS,
  applyStage,
  createdSchema,
  draftChanges,
  formatBytes,
  PERSONA_MAX_FILE_BYTES,
  PERSONA_MAX_FILES,
  utf8Bytes,
  type LivePersona,
} from '../lib/persona';
import { isDraftDirty, personaDraft, usePersonaDraft } from '../lib/persona-draft';
import { personaKeys, sameBase } from '../lib/persona-queries';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { FileDiffView } from './diff-view';
import { PersonaFilesEditor } from './persona-files-editor';
import { StepUpDialog } from './step-up-dialog';
import { IconCheck } from './icons';
import { DetailDrawer } from './kit/drawer';
import { SendingBanner } from './request-status';
import { Badge } from './ui';
import { usePersonaName } from '../lib/persona-name';

const SKIP_REASON: Record<string, string> = {
  symlink: 'a symbolic link',
  not_regular: 'not a regular file',
  too_large: 'larger than 256 KiB',
  not_utf8: 'not UTF-8 text',
};

/** The four steps of applying a change, with the current one marked. */
export function ApplySteps({ stage }: { stage: number }) {
  return (
    <ol className="y-steps items-center" aria-label="Apply steps">
      {APPLY_STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-2">
          {i > 0 && <span className="h-px w-6 bg-line-strong" aria-hidden="true" />}
          <span
            className={`inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold ${
              i < stage
                ? 'bg-ok/20 text-ok-fg'
                : i === stage
                  ? 'bg-brand text-white'
                  : 'bg-control-hover text-muted'
            }`}
            aria-hidden="true"
          >
            {i < stage ? '✓' : i + 1}
          </span>
          <span
            className={i === stage ? 'font-medium text-fg' : 'text-muted'}
            aria-current={i === stage ? 'step' : undefined}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The stale-preview notice: reload the live files and keep the draft for comparison. */
function StaleNotice({ onReload, busy }: { onReload: () => void; busy: boolean }) {
  return (
    <div role="alert" className="y-card y-card-warn y-row">
      <p className="y-t">The live persona changed since you started editing</p>
      <p className="y-m">
        Reload the live files: your draft is kept, and the review then compares it with the new live
        files.
      </p>
      <div className="y-acts">
        <button type="button" className="y-btn" onClick={onReload} disabled={busy}>
          Reload live files
        </button>
      </div>
    </div>
  );
}

/**
 * The persona editor: file list, a plain text editor, new files, a review of every change as a
 * unified diff, and Apply (confirm dialog with TOTP), then the request's outcome.
 */
export function PersonaEditor({
  live,
  reloadLive,
}: {
  live: LivePersona;
  /** Re-reads the live set; resolves to it (or undefined on error). */
  reloadLive: () => Promise<LivePersona | undefined>;
}) {
  const auth = useAuth();
  const name = usePersonaName();
  const qc = useQueryClient();
  const draft = usePersonaDraft();
  const started = draft.startedFrom ?? live;
  const dirty = isDraftDirty(draft);
  const changes = draftChanges(started.files, draft.files);
  const liveChanged = !sameBase(started.base, live.base);

  // Start the draft on the live set; follow the live set while there are no edits.
  useEffect(() => {
    if (draft.startedFrom === null || (!dirty && liveChanged)) personaDraft.setStartedFrom(live);
  }, [draft.startedFrom, dirty, liveChanged, live]);

  const names = [
    ...new Set([...started.files.map((f) => f.name), ...Object.keys(draft.files)]),
  ].sort();
  const liveContent = (name: string): string | null =>
    started.files.find((f) => f.name === name)?.content ?? null;
  const contentOf = (name: string): string => draft.files[name] ?? liveContent(name) ?? '';

  const [selected, setSelected] = useState<string | null>(null);
  const current = selected !== null && names.includes(selected) ? selected : (names[0] ?? null);
  const [mode, setMode] = useState<'edit' | 'review'>('edit');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);
  const editorId = useId();

  // React once to the request's outcome: applied → start over from the new live files.
  const outcome = request.data;
  useEffect(() => {
    if (outcome === undefined || outcome.status === 'pending') return;
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    if (outcome.status === 'applied') personaDraft.clear();
    void qc.invalidateQueries({ queryKey: personaKeys.all });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [outcome, qc]);
  const refusedStale = outcome?.status === 'refused' && outcome.result?.code === 'stale';
  const view = changes.length === 0 ? 'edit' : mode;

  const tooLarge = changes.filter((c) => utf8Bytes(c.after) > PERSONA_MAX_FILE_BYTES);
  const problems = [
    ...tooLarge.map((c) => `${c.name} is larger than ${formatBytes(PERSONA_MAX_FILE_BYTES)}.`),
    ...(changes.length > PERSONA_MAX_FILES
      ? [`At most ${PERSONA_MAX_FILES} files per change; this draft changes ${changes.length}.`]
      : []),
  ];

  const apply = useMutation({
    mutationFn: (input: { code: string; note: string }) =>
      postJson(
        '/admin/persona/apply',
        {
          files: changes.map((c) => ({ name: c.name, content: c.after })),
          base: started.base,
          ...(input.note !== '' ? { note: input.note } : {}),
          totpCode: input.code,
        },
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      setDialogOpen(false);
      setRequestId(id);
      handled.current = null;
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'stale') {
        setDialogOpen(false);
        setStale(true);
        return;
      }
      setDialogError(errorMessage(e));
    },
  });

  const reload = async (): Promise<void> => {
    setReloading(true);
    try {
      const next = await reloadLive();
      if (next !== undefined) {
        personaDraft.setStartedFrom(next);
        setStale(false);
        if (refusedStale) setRequestId(null);
      }
    } finally {
      setReloading(false);
    }
  };

  const pending = outcome?.status === 'pending' || apply.isPending;

  const discard = (): void => {
    if (window.confirm('Discard every unsaved change?')) {
      personaDraft.clear();
      setMode('edit');
    }
  };
  const stage = applyStage({
    changes: changes.length,
    reviewing: view === 'review',
    dialogOpen,
    request: outcome,
    filed: requestId !== null,
  });
  const changedNames = changes.map((c) => c.name).join(', ');
  const reviewTitle = `Review ${String(changes.length)} ${changes.length === 1 ? 'change' : 'changes'}`;

  return (
    <div className="flex flex-col gap-7">
      {(stale || refusedStale || (dirty && liveChanged)) && (
        <StaleNotice onReload={() => void reload()} busy={reloading} />
      )}
      {requestId !== null && (
        <div className="flex flex-col gap-2">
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

      {changes.length > 0 && (
        <section className="y-sec" aria-label="Not live yet">
          <h2 className="y-h2">
            Not live yet <span className="y-h2-n">{changes.length}</span>
          </h2>
          <div className="y-card">
            <article className="y-row">
              <div className="y-rt">
                <span className="y-t">
                  {changes.length === 1
                    ? 'One edited file is not live yet'
                    : `${String(changes.length)} edited files are not live yet`}
                </span>
                <span className="y-badge" data-tone="warn">
                  not applied
                </span>
              </div>
              <p className="y-m">
                <span className="font-mono text-[12.5px]">{changedNames}</span>. {name} still uses
                the live version.
              </p>
              <ApplySteps stage={stage} />
              <div className="y-acts">
                <button
                  type="button"
                  className="y-btn"
                  data-variant="primary"
                  disabled={pending}
                  onClick={() => {
                    setMode('review');
                  }}
                >
                  Review and apply
                </button>
                <button type="button" className="y-btn" data-variant="ghost" onClick={discard}>
                  Undo the edits
                </button>
              </div>
            </article>
          </div>
        </section>
      )}
      {changes.length === 0 && dirty && (
        <div className="y-line">
          <span className="y-m">No unsaved changes left.</span>
          <button type="button" className="y-btn" data-variant="ghost" onClick={discard}>
            Discard edits
          </button>
        </div>
      )}

      <section className="y-sec" aria-label="Files">
        {live.skipped.length > 0 && (
          <p className="y-d">
            Not editable here:{' '}
            {live.skipped.map((s) => `${s.name} (${SKIP_REASON[s.reason] ?? s.reason})`).join(', ')}
            .
          </p>
        )}
        <PersonaFilesEditor
          names={names}
          current={current}
          onSelect={setSelected}
          liveContent={liveContent}
          contentOf={contentOf}
          isChanged={(name) => changes.some((c) => c.name === name)}
          isEdited={(name) => draft.files[name] !== undefined}
          onChange={(name, content) => {
            personaDraft.setFile(name, content);
          }}
          onRevert={(name) => {
            personaDraft.revertFile(name);
          }}
          onAdd={(name, content) => {
            personaDraft.setFile(name, content);
            setSelected(name);
            setMode('edit');
          }}
        />
      </section>

      {view === 'review' && (
        <DetailDrawer
          overlay
          copyLink={false}
          label={reviewTitle}
          crumb={reviewTitle}
          onClose={() => {
            setMode('edit');
          }}
        >
          <header className="y-dh">
            <div>
              <h2 className="y-h1">{reviewTitle}</h2>
              <div className="y-line">
                <span className="y-badge" data-tone="warn">
                  not live yet
                </span>
                <span className="y-d font-mono">{changedNames}</span>
              </div>
            </div>
          </header>
          <div className="y-db">
            <section className="y-sec" aria-labelledby={`${editorId}-review`}>
              <h3 id={`${editorId}-review`} className="y-h2">
                What changes
              </h3>
              {changes.map((c) => (
                <FileDiffView
                  key={c.name}
                  name={c.name}
                  before={c.before}
                  after={c.after}
                  defaultLayout="inline"
                />
              ))}
            </section>
            <section className="y-sec" aria-label="What happens when you apply">
              <h3 className="y-h2">What happens when you apply</h3>
              <p className="y-m">
                The server checks the files again, saves the current persona as a version you can go
                back to, installs the change and restarts {name}.
              </p>
            </section>
            <section className="y-sec" aria-label="Checks">
              <h3 className="y-h2">Checks</h3>
              {problems.length > 0 ? (
                <ul role="alert" className="y-card">
                  {problems.map((p) => (
                    <li key={p} className="y-row" data-tight="true">
                      <div className="y-rt">
                        <span className="y-t">{p}</span>
                        <span className="y-badge" data-tone="bad">
                          failed
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="y-card">
                  <li className="y-row" data-tight="true">
                    <div className="y-rt">
                      <span className="y-t">
                        Within the size limits · {changes.length} of at most {PERSONA_MAX_FILES}{' '}
                        files
                      </span>
                      <span className="y-badge" data-tone="ok">
                        passed
                      </span>
                    </div>
                    <p className="y-d">The server checks the files again before installing them.</p>
                  </li>
                </ul>
              )}
            </section>
          </div>
          <footer className="y-df" data-sticky="true">
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={changes.length === 0 || problems.length > 0 || pending}
              onClick={() => {
                setDialogError(null);
                setDialogOpen(true);
              }}
            >
              <IconCheck className="size-4" />
              {changes.length === 1 ? 'Apply this change…' : 'Apply these changes…'}
            </button>
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                setMode('edit');
              }}
            >
              Keep editing
            </button>
            <button type="button" className="y-btn" data-variant="ghost" onClick={discard}>
              Undo the edits
            </button>
          </footer>
        </DetailDrawer>
      )}

      {dialogOpen && (
        <StepUpDialog
          title="Apply persona changes"
          confirmLabel="Apply"
          withNote
          busy={apply.isPending}
          error={dialogError}
          onClose={() => {
            setDialogOpen(false);
          }}
          onConfirm={(code, note) => {
            setDialogError(null);
            apply.mutate({ code, note });
          }}
        >
          <ChangeSummary changes={changes} />
          <p className="mt-3">
            The server checks the files again, saves the current persona as a version you can roll
            back to, installs the change and restarts {name}.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}

/** The confirm dialog's list of changed files. */
export function ChangeSummary({
  changes,
}: {
  changes: { name: string; before: string | null; after: string | null }[];
}) {
  return (
    <ul className="flex flex-col gap-1">
      {changes.map((c) => {
        const d = unifiedDiff(c.before ?? '', c.after ?? '');
        return (
          <li key={c.name} className="flex items-center gap-2">
            <span className="font-mono text-xs">{c.name}</span>
            <Badge tone={c.before === null ? 'good' : c.after === null ? 'bad' : 'info'}>
              {c.before === null ? 'new' : c.after === null ? 'removed' : 'changed'}
            </Badge>
            <span className="ml-auto font-mono text-xs">
              <span className="text-ok-fg">+{d.added}</span>{' '}
              <span className="text-bad-fg">−{d.removed}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
