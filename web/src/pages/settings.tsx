import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { FileDiffView } from '../components/diff-view';
import { IconCheck, IconEye } from '../components/icons';
import { Collapsible } from '../components/kit/details-block';
import { SendingBanner } from '../components/request-status';
import { SettingsForm } from '../components/settings-form';
import { SettingsHistory } from '../components/settings-history';
import { StepUpDialog } from '../components/step-up-dialog';
import { EmptyState, ErrorState } from '../components/ui';
import { ApiError, errorMessage, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { createdSchema } from '../lib/persona';
import { usePersonaName } from '../lib/persona-name';
import { personaKeys } from '../lib/persona-queries';
import {
  buildChanges,
  CONFIG_ACTIONS,
  CONFIG_MAX_CHANGES,
  CONFIG_MAX_NOTE,
  flattenSchema,
  settingsKeys,
  type ConfigDraft,
  type ConfigVersion,
  type ConfigView,
  type DraftEntry,
  type ReviewLine,
} from '../lib/settings';
import { useConfigView } from '../lib/settings-queries';

const TABS = [
  { id: 'form', label: 'Form' },
  { id: 'yaml', label: 'YAML' },
  { id: 'history', label: 'History' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** What the step-up dialog is about to send. */
type Pending = { kind: 'form' } | { kind: 'yaml' } | { kind: 'rollback'; version: ConfigVersion };

/** The card shown when the core cannot show its config (an older release, or no file given). */
export function ConfigUnavailable({ error }: { error: unknown }) {
  const noFile = error instanceof ApiError && error.status === 503;
  return (
    <section className="y-card p-4">
      <h2 className="y-card-title">Not available</h2>
      <p className="mt-1 text-[13px] text-muted">
        {noFile ? (
          <>
            yuki-core was not started with its config file, so it cannot show it. Edit the config on
            the server instead.
          </>
        ) : (
          <>
            This core cannot show its config. Update yuki-core to a release with contract 2.17.0 or
            later to edit the config here; until then edit{' '}
            <code className="font-mono text-xs">/etc/yuki/config.yaml</code> on the server.
          </>
        )}
      </p>
    </section>
  );
}

/** Why the live file does not load, and old keys it still uses. Every line is text. */
export function ConfigProblems({ view }: { view: Pick<ConfigView, 'problems' | 'deprecations'> }) {
  return (
    <>
      {view.problems.length > 0 && (
        <div role="alert" className="rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 text-fg">
          <p className="font-medium">The live file does not load:</p>
          <ul className="mt-1 list-disc pl-5 font-mono text-xs">
            {view.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <p className="mt-1 text-[12.5px] text-muted">
            The form needs a file that loads: fix it in the YAML tab.
          </p>
        </div>
      )}
      {view.deprecations.length > 0 && (
        <div className="rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-fg">
          <p className="font-medium">Old keys still in use:</p>
          <ul className="mt-1 list-disc pl-5 font-mono text-xs">
            {view.deprecations.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** The review of the form's edits: key, old value → new value; invalid inputs marked. */
export function ReviewTable({ lines }: { lines: readonly ReviewLine[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="y-table" data-density="dense">
        <caption className="sr-only">Changes against the live config</caption>
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Live</th>
            <th scope="col">New</th>
          </tr>
        </thead>
        <tbody>
          {/* A removed list entry and a new one can share an index: the position keeps keys apart. */}
          {lines.map((l, i) => (
            <tr key={`${String(i)}-${l.key}`}>
              <td className="font-mono text-xs break-all">{l.key}</td>
              <td className="font-mono text-xs break-all text-bad-fg">{l.before}</td>
              <td className="font-mono text-xs break-all text-ok-fg">
                {l.after}
                {l.problem !== null && (
                  <span className="block font-sans text-bad-fg">{l.problem}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The notice when the live file changed under the edits: reload, keeping or discarding them. */
function StaleNotice({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-fg"
    >
      <span>
        The config file changed on the server since you started editing. Reload it: keep your edits
        and review them against the new file, or discard them.
      </span>
      <span className="flex gap-2">
        <button type="button" className="y-btn" data-size="sm" onClick={onKeep}>
          Reload, keep my edits
        </button>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          data-variant="ghost"
          onClick={onDiscard}
        >
          Reload, discard
        </button>
      </span>
    </div>
  );
}

/**
 * Settings: the daemon's config file as a form generated from its schema (each key with its
 * meaning, default and bounds) or as YAML, with a diff before every apply, the TOTP step-up, the
 * request followed to its end, and the saved versions with compare and rollback. Every apply
 * restarts the daemon; a config that keeps it down is rolled back by the server.
 */
export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: TabId = raw === 'yaml' || raw === 'history' ? raw : 'form';
  const name = usePersonaName();
  const auth = useAuth();
  const qc = useQueryClient();
  const view = useConfigView();
  const live = view.data;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const noteId = useId();

  const [draft, setDraft] = useState<ConfigDraft>({});
  const [yaml, setYaml] = useState<string | null>(null);
  /** The view the edits were started on (its base is what the apply is checked against). */
  const [started, setStarted] = useState<ConfigView | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const request = useAdminRequest(requestId);
  const handled = useRef<string | null>(null);

  const basis = started ?? live;
  const fields = useMemo(() => (basis !== undefined ? flattenSchema(basis) : []), [basis]);
  const review = buildChanges(fields, draft, basis?.config ?? null);
  const yamlDirty = yaml !== null && basis !== undefined && yaml !== basis.text;
  const dirty = Object.keys(draft).length > 0 || yamlDirty;
  const liveChanged = started !== null && live !== undefined && started.base !== live.base;

  const clearEdits = (): void => {
    setDraft({});
    setYaml(null);
    setStarted(null);
    setReviewing(false);
    setNote('');
  };

  // React once to the request's outcome: applied → start over from the new file (state is
  // adjusted while rendering; the queries are re-read in an effect).
  const outcome = request.data;
  const finished =
    outcome !== undefined && outcome.status !== 'pending' && outcome.status !== 'running';
  const [settled, setSettled] = useState<string | null>(null);
  if (finished && settled !== outcome.id) {
    setSettled(outcome.id);
    if (outcome.status === 'applied') clearEdits();
  }
  useEffect(() => {
    if (!finished || handled.current === outcome.id) return;
    handled.current = outcome.id;
    void qc.invalidateQueries({ queryKey: settingsKeys.all });
    void qc.invalidateQueries({ queryKey: personaKeys.requests });
  }, [finished, outcome, qc]);
  const refusedStale = outcome?.status === 'refused' && outcome.result?.code === 'stale';
  const open =
    requestId !== null &&
    (outcome === undefined || outcome.status === 'pending' || outcome.status === 'running');

  const send = useMutation({
    mutationFn: (input: { code: string; what: Pending }) => {
      if (basis === undefined) throw new Error('the config is not loaded');
      const n = note.trim();
      const body =
        input.what.kind === 'rollback'
          ? { historyId: input.what.version.id, base: live?.base ?? basis.base }
          : input.what.kind === 'yaml'
            ? { base: basis.base, yaml: yaml ?? basis.text, ...(n !== '' ? { note: n } : {}) }
            : { base: basis.base, changes: review.changes, ...(n !== '' ? { note: n } : {}) };
      return postJson(
        input.what.kind === 'rollback' ? '/admin/config/rollback' : '/admin/config/apply',
        { ...body, totpCode: input.code },
        createdSchema,
        auth.csrfToken,
      );
    },
    onSuccess: ({ id }) => {
      setPending(null);
      setRequestId(id);
      handled.current = null;
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      setDialogError(errorMessage(e));
    },
  });

  const reload = async (keep: boolean): Promise<void> => {
    const next = (await view.refetch()).data;
    if (next === undefined) return;
    if (keep) setStarted(next);
    else clearEdits();
    if (refusedStale) setRequestId(null);
  };

  const startEdit = (): void => {
    if (started === null && live !== undefined) setStarted(live);
  };
  const onChange = (key: string, v: DraftEntry): void => {
    startEdit();
    setDraft((d) => ({ ...d, [key]: v }));
  };
  const onRevert = (key: string): void => {
    setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key)));
  };

  const select = (id: TabId): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === 'form') next.delete('tab');
        else next.set('tab', id);
        return next;
      },
      { replace: true },
    );
    setReviewing(false);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + TABS.length) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[next];
    if (t === undefined) return;
    select(t.id);
    tabRefs.current[next]?.focus();
  };

  const unsupported =
    view.isError && view.error instanceof ApiError && [404, 503].includes(view.error.status);
  const formCount = review.lines.length;
  const tooMany = review.changes.length > CONFIG_MAX_CHANGES;

  const noteField = (
    <div className="flex flex-col gap-1">
      <label htmlFor={noteId} className="text-[12px] font-medium text-muted">
        Note (optional)
      </label>
      <input
        id={noteId}
        type="text"
        maxLength={CONFIG_MAX_NOTE}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
        placeholder="What changed and why"
        className="y-control max-w-xl px-3"
      />
    </div>
  );

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Settings</h1>
        <p className="mt-0.5 text-[13px] text-muted">
          {live !== undefined && <code className="font-mono text-xs">{live.file}</code>}
          {live !== undefined && ' · '}every apply restarts {name}
          {dirty ? ' · edits that are not live yet' : ''}
        </p>
      </div>

      {view.isPending ? (
        <div className="y-skeleton h-64 w-full" aria-label="Loading the config" />
      ) : unsupported ? (
        <ConfigUnavailable error={view.error} />
      ) : live === undefined || basis === undefined ? (
        <ErrorState error={view.error} onRetry={() => void view.refetch()} />
      ) : (
        <>
          {view.isError && (
            <ErrorState
              error={
                new Error(
                  `The config could not be re-read (${errorMessage(view.error)}); ${name} may be restarting. Showing the last loaded file.`,
                )
              }
              onRetry={() => void view.refetch()}
            />
          )}
          {(refusedStale || (dirty && liveChanged)) && (
            <StaleNotice onKeep={() => void reload(true)} onDiscard={() => void reload(false)} />
          )}
          <ConfigProblems view={live} />
          {requestId !== null && (
            <div className="flex flex-col gap-2">
              {request.isError ? (
                <ErrorState error={request.error} onRetry={() => void request.refetch()} />
              ) : outcome === undefined ? (
                <SendingBanner />
              ) : (
                <RequestOutcome request={outcome} />
              )}
              {!open && (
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

          <div
            role="tablist"
            aria-label="Settings"
            onKeyDown={onKey}
            className="flex gap-1 border-b border-line"
          >
            {TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`settings-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => {
                  select(t.id);
                }}
                className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors ${
                  tab === t.id
                    ? 'border-brand text-fg'
                    : 'border-transparent text-muted hover:text-fg'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`settings-panel-${tab}`}
            aria-labelledby={`settings-tab-${tab}`}
            className="min-w-0"
          >
            {tab === 'history' ? (
              <SettingsHistory
                live={live}
                busy={open || send.isPending}
                onRollback={(v) => {
                  setDialogError(null);
                  setPending({ kind: 'rollback', version: v });
                }}
              />
            ) : tab === 'yaml' ? (
              <div className="flex flex-col gap-3">
                {yamlDirty && Object.keys(draft).length > 0 && (
                  <p className="text-[12.5px] text-warn-fg">
                    The form has edits too. Applying the YAML sends the whole file as it is here;
                    the form&apos;s edits are not in it.
                  </p>
                )}
                <label htmlFor="settings-yaml" className="sr-only">
                  The config file
                </label>
                <textarea
                  id="settings-yaml"
                  value={yaml ?? basis.text}
                  spellCheck={false}
                  disabled={open}
                  onChange={(e) => {
                    startEdit();
                    setYaml(e.target.value);
                  }}
                  className="min-h-[60vh] w-full resize-y font-mono text-xs leading-relaxed"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] text-muted">
                    {yamlDirty ? 'The file is edited, not live yet' : 'No changes to the file'}
                  </span>
                  <span className="ml-auto flex gap-2">
                    {yamlDirty && (
                      <button
                        type="button"
                        className="y-btn"
                        data-variant="ghost"
                        onClick={() => {
                          setYaml(null);
                          setReviewing(false);
                        }}
                      >
                        Discard
                      </button>
                    )}
                    <button
                      type="button"
                      className="y-btn"
                      disabled={!yamlDirty}
                      aria-expanded={reviewing}
                      onClick={() => {
                        setReviewing(!reviewing);
                      }}
                    >
                      <IconEye className="size-4" />
                      {reviewing ? 'Hide diff' : 'Review diff'}
                    </button>
                  </span>
                </div>
                {reviewing && yamlDirty && (
                  <section className="flex flex-col gap-3" aria-label="Review">
                    <FileDiffView name={basis.file} before={basis.text} after={yaml} />
                    {noteField}
                    <button
                      type="button"
                      className="y-btn self-start"
                      data-variant="primary"
                      disabled={open || send.isPending}
                      onClick={() => {
                        setDialogError(null);
                        setPending({ kind: 'yaml' });
                      }}
                    >
                      <IconCheck className="size-4" />
                      Apply…
                    </button>
                  </section>
                )}
              </div>
            ) : basis.config === null ? (
              <EmptyState>
                The live file does not load, so the form cannot show its values. Fix it in the YAML
                tab.
              </EmptyState>
            ) : (
              <div className="flex flex-col gap-3">
                <SettingsForm
                  view={basis}
                  config={basis.config}
                  fields={fields}
                  draft={draft}
                  onChange={onChange}
                  onRevert={onRevert}
                  locked={open}
                />
                {(formCount > 0 || reviewing) && (
                  <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 shadow-lg">
                    {reviewing && formCount > 0 && (
                      <section className="flex flex-col gap-3" aria-label="Review">
                        <ReviewTable lines={review.lines} />
                        {review.rules.length > 0 && (
                          <ul
                            role="alert"
                            className="list-disc pl-5 text-[12.5px] text-bad-fg"
                            aria-label="Rules the edits break"
                          >
                            {review.rules.map((r) => (
                              <li key={r.key}>
                                <span className="font-mono text-xs">{r.key}</span>: {r.problem}
                              </li>
                            ))}
                          </ul>
                        )}
                        {tooMany && (
                          <p className="text-[12.5px] text-bad-fg" role="alert">
                            At most {CONFIG_MAX_CHANGES} keys per change.
                          </p>
                        )}
                        {noteField}
                      </section>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium tabular-nums">
                        {formCount} {formCount === 1 ? 'change' : 'changes'}
                      </span>
                      {review.problems.length > 0 && (
                        <span className="text-[12.5px] text-bad-fg">
                          {review.problems.length} not valid
                        </span>
                      )}
                      <span className="ml-auto flex gap-2">
                        <button
                          type="button"
                          className="y-btn"
                          data-variant="ghost"
                          onClick={() => {
                            if (window.confirm('Discard every edit of the form?')) {
                              setDraft({});
                              setReviewing(false);
                            }
                          }}
                        >
                          Discard
                        </button>
                        {reviewing ? (
                          <button
                            type="button"
                            className="y-btn"
                            data-variant="primary"
                            disabled={
                              review.changes.length === 0 ||
                              review.problems.length > 0 ||
                              tooMany ||
                              open ||
                              send.isPending
                            }
                            onClick={() => {
                              setDialogError(null);
                              setPending({ kind: 'form' });
                            }}
                          >
                            <IconCheck className="size-4" />
                            Apply…
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="y-btn"
                            data-variant="primary"
                            disabled={formCount === 0}
                            onClick={() => {
                              setReviewing(true);
                            }}
                          >
                            <IconEye className="size-4" />
                            Review
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {!unsupported && (
        <Collapsible title="Config requests" note="what this page asked the server">
          <RequestsPanel actions={CONFIG_ACTIONS} />
        </Collapsible>
      )}

      {pending !== null && live !== undefined && (
        <StepUpDialog
          title={pending.kind === 'rollback' ? 'Roll back the config' : 'Apply config changes'}
          confirmLabel={pending.kind === 'rollback' ? 'Roll back' : 'Apply'}
          busy={send.isPending}
          error={dialogError}
          onClose={() => {
            setPending(null);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            send.mutate({ code, what: pending });
          }}
        >
          {pending.kind === 'rollback' ? (
            <p>
              Restore version <span className="font-mono text-xs">{pending.version.id}</span> (saved{' '}
              {formatDateTime(pending.version.createdAt)}) exactly. The current file is saved as a
              version first, so this can be undone.
            </p>
          ) : pending.kind === 'yaml' ? (
            <p>Install the whole file as edited in the YAML tab.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {review.lines.map((l, i) => (
                <li key={`${String(i)}-${l.key}`} className="font-mono text-xs break-all">
                  {l.key}: {l.before} → {l.after}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-muted">
            The server checks the config with the daemon&apos;s own loader, saves the current file,
            installs the new one and restarts {name}. If {name} does not come back within a minute,
            the previous config is restored automatically.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
