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
import { IconCheck, IconEye } from './icons';
import { SendingBanner } from './request-status';
import { Badge, EmptyState } from './ui';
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
    <ol
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]"
      aria-label="Apply steps"
    >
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
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-fg"
    >
      <span>
        The live persona changed since you started editing. Reload the live files: your draft is
        kept, and the review then compares it with the new live files.
      </span>
      <button type="button" className="y-btn" data-size="sm" onClick={onReload} disabled={busy}>
        Reload live files
      </button>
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

  return (
    <div className="flex flex-col gap-4">
      {(stale || refusedStale || (dirty && liveChanged)) && (
        <StaleNotice onReload={() => void reload()} busy={reloading} />
      )}
      {live.skipped.length > 0 && (
        <p className="text-xs text-muted">
          Not editable here:{' '}
          {live.skipped.map((s) => `${s.name} (${SKIP_REASON[s.reason] ?? s.reason})`).join(', ')}.
        </p>
      )}
      {requestId !== null && (
        <div className="flex flex-col gap-2">
          {outcome === undefined ? <SendingBanner /> : <RequestOutcome request={outcome} />}
          {outcome !== undefined && outcome.status !== 'pending' && (
            <button
              type="button"
              className="y-btn self-start"
              data-size="sm"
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

      <div className="flex flex-wrap items-center gap-3">
        <ApplySteps
          stage={applyStage({
            changes: changes.length,
            reviewing: view === 'review',
            dialogOpen,
            request: outcome,
            filed: requestId !== null,
          })}
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] text-muted">
            {changes.length === 0
              ? 'No unsaved changes'
              : `${changes.length} ${changes.length === 1 ? 'file' : 'files'} edited, not live yet`}
          </span>
          {dirty && (
            <button
              type="button"
              className="y-btn"
              data-variant="ghost"
              onClick={() => {
                if (window.confirm('Discard every unsaved change?')) {
                  personaDraft.clear();
                  setMode('edit');
                }
              }}
            >
              Discard edits
            </button>
          )}
          {view === 'review' ? (
            <>
              <button
                type="button"
                className="y-btn"
                onClick={() => {
                  setMode('edit');
                }}
              >
                Back to editing
              </button>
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
                Apply…
              </button>
            </>
          ) : (
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={changes.length === 0 || pending}
              onClick={() => {
                setMode('review');
              }}
            >
              <IconEye className="size-4" />
              Review &amp; apply
            </button>
          )}
        </div>
      </div>
      {problems.length > 0 ? (
        <ul role="alert" className="flex flex-col gap-1.5">
          {problems.map((p) => (
            <li key={p} className="y-request" data-tone="bad">
              <span className="y-request-dot" aria-hidden="true" />
              <span className="text-fg">{p}</span>
            </li>
          ))}
        </ul>
      ) : (
        changes.length > 0 && (
          <p className="text-[12px] text-ok-fg">
            ✓ Within the size limits · {changes.length} of at most {PERSONA_MAX_FILES} files · the
            server checks the files again before installing them
          </p>
        )
      )}

      {view === 'review' ? (
        <section aria-labelledby={`${editorId}-review`} className="flex flex-col gap-3">
          <h2 id={`${editorId}-review`} className="y-card-title">
            Changes against the live persona
          </h2>
          {changes.length === 0 ? (
            <EmptyState>No changes.</EmptyState>
          ) : (
            changes.map((c) => (
              <FileDiffView key={c.name} name={c.name} before={c.before} after={c.after} />
            ))
          )}
        </section>
      ) : (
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
          <p className="mt-3 text-muted">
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
