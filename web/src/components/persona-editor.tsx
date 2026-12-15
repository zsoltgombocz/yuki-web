import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { ApiError, errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { unifiedDiff } from '../lib/diff';
import {
  createdSchema,
  draftChanges,
  fileNameProblem,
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
import { StepUpDialog } from './step-up-dialog';
import { Badge, Card, EmptyState } from './ui';

const SKIP_REASON: Record<string, string> = {
  symlink: 'a symbolic link',
  not_regular: 'not a regular file',
  too_large: 'larger than 256 KiB',
  not_utf8: 'not UTF-8 text',
};

/** The stale-preview notice: reload the live files and keep the draft for comparison. */
function StaleNotice({ onReload, busy }: { onReload: () => void; busy: boolean }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
    >
      <span>
        The live persona changed since you started editing. Reload the live files: your draft is
        kept, and the review then compares it with the new live files.
      </span>
      <button type="button" className="btn" onClick={onReload} disabled={busy}>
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
  const [newName, setNewName] = useState('');
  const [newNameError, setNewNameError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);
  const editorId = useId();
  const newNameId = useId();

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

  const addFile = (e: SyntheticEvent): void => {
    e.preventDefault();
    const name = newName.trim();
    const problem = fileNameProblem(name, names);
    setNewNameError(problem);
    if (problem !== null) return;
    personaDraft.setFile(name, '');
    setSelected(name);
    setNewName('');
    setMode('edit');
  };

  const pending = outcome?.status === 'pending' || apply.isPending;

  return (
    <div className="flex flex-col gap-4">
      {(stale || refusedStale || (dirty && liveChanged)) && (
        <StaleNotice onReload={() => void reload()} busy={reloading} />
      )}
      {live.skipped.length > 0 && (
        <p className="text-xs text-zinc-500">
          Not editable here:{' '}
          {live.skipped.map((s) => `${s.name} (${SKIP_REASON[s.reason] ?? s.reason})`).join(', ')}.
        </p>
      )}
      {requestId !== null && (
        <Card
          title="Request"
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
          {outcome === undefined ? (
            <p className="text-zinc-500">Sending…</p>
          ) : (
            <RequestOutcome request={outcome} />
          )}
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-zinc-600 dark:text-zinc-400">
          {changes.length === 0
            ? 'No unsaved changes.'
            : `${changes.length} ${changes.length === 1 ? 'file' : 'files'} changed (not applied yet).`}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {dirty && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm('Discard every unsaved change?')) {
                  personaDraft.clear();
                  setMode('edit');
                }
              }}
            >
              Discard all
            </button>
          )}
          <button
            type="button"
            className="btn"
            aria-pressed={view === 'review'}
            disabled={changes.length === 0}
            onClick={() => {
              setMode(view === 'review' ? 'edit' : 'review');
            }}
          >
            {view === 'review' ? 'Back to editing' : 'Review changes'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={changes.length === 0 || problems.length > 0 || pending}
            onClick={() => {
              setDialogError(null);
              setDialogOpen(true);
            }}
          >
            Apply…
          </button>
        </div>
      </div>
      {problems.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-red-700 dark:text-red-300">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {view === 'review' ? (
        <section aria-labelledby={`${editorId}-review`} className="flex flex-col gap-3">
          <h2 id={`${editorId}-review`} className="text-sm font-semibold">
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
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <div className="flex flex-col gap-3">
            <nav aria-label="Persona files">
              <ul className="flex flex-col gap-0.5">
                {names.map((name) => {
                  const isNew = liveContent(name) === null;
                  const changed = changes.some((c) => c.name === name);
                  return (
                    <li key={name}>
                      <button
                        type="button"
                        aria-current={name === current ? 'true' : undefined}
                        onClick={() => {
                          setSelected(name);
                        }}
                        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${
                          name === current
                            ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/40 dark:text-accent-200'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <span className="truncate font-mono text-xs">{name}</span>
                        {isNew && <Badge tone="good">new</Badge>}
                        {changed && !isNew && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-amber-500"
                            title="Changed"
                          >
                            <span className="sr-only">(changed)</span>
                          </span>
                        )}
                        <span className="ml-auto shrink-0 text-xs text-zinc-500">
                          {formatBytes(utf8Bytes(contentOf(name)))}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <form onSubmit={addFile} className="flex flex-col gap-1" noValidate>
              <label htmlFor={newNameId} className="label">
                New file
              </label>
              <div className="flex gap-2">
                <input
                  id={newNameId}
                  type="text"
                  placeholder="notes.md"
                  value={newName}
                  aria-invalid={newNameError !== null}
                  aria-describedby={newNameError !== null ? `${newNameId}-error` : undefined}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setNewNameError(null);
                  }}
                  className="min-w-0 flex-1 font-mono text-xs"
                />
                <button type="submit" className="btn">
                  Add
                </button>
              </div>
              {newNameError !== null && (
                <p id={`${newNameId}-error`} className="text-xs text-red-600 dark:text-red-400">
                  {newNameError}
                </p>
              )}
            </form>
          </div>
          {current === null ? (
            <EmptyState>No persona files yet. Add one.</EmptyState>
          ) : (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={editorId} className="font-mono text-xs font-semibold">
                  {current}
                </label>
                <span
                  className={`text-xs ${utf8Bytes(contentOf(current)) > PERSONA_MAX_FILE_BYTES ? 'text-red-600' : 'text-zinc-500'}`}
                >
                  {formatBytes(utf8Bytes(contentOf(current)))} of{' '}
                  {formatBytes(PERSONA_MAX_FILE_BYTES)}
                </span>
                {draft.files[current] !== undefined && (
                  <button
                    type="button"
                    className="btn ml-auto px-2 py-1 text-xs"
                    onClick={() => {
                      personaDraft.revertFile(current);
                    }}
                  >
                    {liveContent(current) === null ? 'Remove new file' : 'Revert file'}
                  </button>
                )}
              </div>
              <textarea
                id={editorId}
                value={contentOf(current)}
                spellCheck={false}
                onChange={(e) => {
                  personaDraft.setFile(current, e.target.value);
                }}
                className="min-h-[60vh] w-full resize-y font-mono text-xs leading-relaxed"
              />
            </div>
          )}
        </div>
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
          <p className="mt-3 text-zinc-600 dark:text-zinc-400">
            The server checks the files again, saves the current persona as a version you can roll
            back to, installs the change and restarts Yuki.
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
              <span className="text-emerald-700 dark:text-emerald-400">+{d.added}</span>{' '}
              <span className="text-red-700 dark:text-red-400">−{d.removed}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
