import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { RequestOutcome, RequestsPanel, useAdminRequest } from '../components/admin-requests';
import { FileDiffView } from '../components/diff-view';
import { IconCheck } from '../components/icons';
import { Collapsible } from '../components/kit/details-block';
import { SendingBanner } from '../components/request-status';
import { SettingsForm } from '../components/settings-form';
import { SettingsHistory } from '../components/settings-history';
import { StepUpDialog } from '../components/step-up-dialog';
import { DetailDrawer } from '../components/kit/drawer';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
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
  { id: 'form', label: 'Settings' },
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
    <EmptyCard title="Not available">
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
    </EmptyCard>
  );
}

/** Why the live file does not load, and old keys it still uses. Every line is text. */
export function ConfigProblems({ view }: { view: Pick<ConfigView, 'problems' | 'deprecations'> }) {
  return (
    <>
      {view.problems.length > 0 && (
        <div role="alert" className="y-card y-fail">
          <p className="y-t">The live file does not load:</p>
          <ul className="list-disc pl-5 font-mono text-[12.5px]">
            {view.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <p className="y-m">The form needs a file that loads: fix it in the YAML tab.</p>
        </div>
      )}
      {view.deprecations.length > 0 && (
        <div className="y-card y-card-warn flex flex-col gap-1.5 px-4 py-3.5">
          <p className="y-t">Old keys still in use:</p>
          <ul className="list-disc pl-5 font-mono text-[12.5px]">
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
    <ul className="y-card" aria-label="Changes against the live config">
      {/* A removed list entry and a new one can share an index: the position keeps keys apart. */}
      {lines.map((l, i) => (
        <li key={`${String(i)}-${l.key}`} className="y-row">
          <p className="y-t font-mono text-[13px] break-all">{l.key}</p>
          <div className="y-diff" data-mono="true">
            <div data-op="del">
              <span aria-hidden="true">−</span>
              <span>
                <span className="sr-only">live: </span>
                {l.before}
              </span>
            </div>
            <div data-op="add">
              <span aria-hidden="true">+</span>
              <span>
                <span className="sr-only">new: </span>
                {l.after}
              </span>
            </div>
          </div>
          {l.problem !== null && <p className="y-err text-[12.5px]">{l.problem}</p>}
        </li>
      ))}
    </ul>
  );
}

/** The notice when the live file changed under the edits: reload, keeping or discarding them. */
function StaleNotice({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <div role="alert" className="y-card y-card-warn y-row">
      <p className="y-t">The config file changed on the server since you started editing</p>
      <p className="y-m">
        Reload it: keep your edits and review them against the new file, or discard them.
      </p>
      <div className="y-acts">
        <button type="button" className="y-btn" data-variant="primary" onClick={onKeep}>
          Reload, keep my edits
        </button>
        <button type="button" className="y-btn" data-variant="ghost" onClick={onDiscard}>
          Reload, discard
        </button>
      </div>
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
    <div className="y-lab">
      <label htmlFor={noteId}>Note (optional)</label>
      <input
        id={noteId}
        type="text"
        maxLength={CONFIG_MAX_NOTE}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
        placeholder="What changed and why"
        className="y-control px-3 font-normal"
      />
    </div>
  );

  const discardForm = (): void => {
    if (window.confirm('Discard every edit of the form?')) {
      setDraft({});
      setReviewing(false);
    }
  };
  const discardYaml = (): void => {
    setYaml(null);
    setReviewing(false);
  };
  /** What the review drawer shows: the form's edits, the edited file, or nothing. */
  const reviewKind: 'form' | 'yaml' | null = !reviewing
    ? null
    : tab === 'form' && formCount > 0
      ? 'form'
      : tab === 'yaml' && yamlDirty
        ? 'yaml'
        : null;
  const formBlocked =
    review.changes.length === 0 || review.problems.length > 0 || tooMany || open || send.isPending;
  const reviewTitle =
    reviewKind === 'form'
      ? `Review ${String(formCount)} ${formCount === 1 ? 'change' : 'changes'}`
      : 'Review the edited file';

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">Config</h1>
          <p className="y-sub">
            How {name} runs. Nothing changes until you review and apply it; every apply restarts{' '}
            {name}.
          </p>
          {live !== undefined && <p className="y-setkey mt-1">{live.file}</p>}
        </div>
      </div>

      {view.isPending ? (
        <section className="y-sec">
          <SkeletonRows rows={4} lines={2} label="Loading the config" />
        </section>
      ) : unsupported ? (
        <ConfigUnavailable error={view.error} />
      ) : live === undefined || basis === undefined ? (
        <LoadFailed what="The settings" error={view.error} onRetry={() => void view.refetch()} />
      ) : (
        <>
          {view.isError && (
            <LoadFailed
              what="The config"
              error={
                new Error(
                  `It could not be re-read (${errorMessage(view.error)}); ${name} may be restarting. Showing the last loaded file.`,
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
              {!open && (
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

          <div role="tablist" aria-label="Config" onKeyDown={onKey} className="y-tabs">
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
                className="y-tab"
              >
                {t.label}
                {t.id === 'form' && formCount > 0 && <i>{formCount}</i>}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`settings-panel-${tab}`}
            aria-labelledby={`settings-tab-${tab}`}
            className="flex min-w-0 flex-col gap-4"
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
              <>
                {yamlDirty && Object.keys(draft).length > 0 && (
                  <p className="y-lw text-[13px]">
                    The form has edits too. Applying the YAML sends the whole file as it is here;
                    the form&apos;s edits are not in it.
                  </p>
                )}
                <div className="y-card">
                  <div className="y-pad y-rt border-b border-line">
                    <label htmlFor="settings-yaml" className="y-t font-mono text-[13px]">
                      {basis.file}
                    </label>
                    <span className="y-d">
                      {yamlDirty ? 'edited, not applied yet' : 'no changes'}
                    </span>
                  </div>
                  <textarea
                    id="settings-yaml"
                    value={yaml ?? basis.text}
                    spellCheck={false}
                    disabled={open}
                    onChange={(e) => {
                      startEdit();
                      setYaml(e.target.value);
                    }}
                    className="block min-h-[60vh] w-full resize-y rounded-none border-0 bg-transparent px-4 py-3 font-mono text-[13px] leading-[1.75] focus:ring-0"
                  />
                </div>
                <p className="y-m">
                  Passwords and keys are not in this file: they live in the server&apos;s
                  environment.
                </p>
                {yamlDirty && (
                  <div className="y-stick">
                    <span>
                      <b>The file is edited</b> <span className="y-m">not applied yet</span>
                    </span>
                    <button
                      type="button"
                      className="y-btn"
                      data-variant="ghost"
                      onClick={discardYaml}
                    >
                      Undo all
                    </button>
                    <button
                      type="button"
                      className="y-btn"
                      data-variant="primary"
                      aria-expanded={reviewing}
                      onClick={() => {
                        setReviewing(true);
                      }}
                    >
                      Review and apply
                    </button>
                  </div>
                )}
              </>
            ) : basis.config === null ? (
              <EmptyCard title="The form cannot show the values">
                The live file does not load, so the form cannot show its values. Fix it in the YAML
                tab.
              </EmptyCard>
            ) : (
              <>
                <SettingsForm
                  view={basis}
                  config={basis.config}
                  fields={fields}
                  draft={draft}
                  onChange={onChange}
                  onRevert={onRevert}
                  locked={open}
                />
                {formCount > 0 && (
                  <div className="y-stick">
                    <span>
                      <b className="tabular-nums">
                        {formCount} {formCount === 1 ? 'change' : 'changes'}
                      </b>{' '}
                      <span className="y-m">not applied yet</span>
                      {review.problems.length > 0 && (
                        <span className="y-err text-[13px]">
                          {' '}
                          · {review.problems.length} not valid
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="y-btn"
                      data-variant="ghost"
                      onClick={discardForm}
                    >
                      Undo all
                    </button>
                    <button
                      type="button"
                      className="y-btn"
                      data-variant="primary"
                      aria-expanded={reviewing}
                      onClick={() => {
                        setReviewing(true);
                      }}
                    >
                      Review and apply
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {!unsupported && (
        <Collapsible title="Config requests" note="what this page asked the server">
          <RequestsPanel actions={CONFIG_ACTIONS} />
        </Collapsible>
      )}

      {reviewKind !== null && basis !== undefined && (
        <DetailDrawer
          overlay
          copyLink={false}
          label={reviewTitle}
          crumb={reviewTitle}
          onClose={() => {
            setReviewing(false);
          }}
        >
          <header className="y-dh">
            <div>
              <h2 className="y-h1">{reviewTitle}</h2>
              <div className="y-line">
                <span className="y-badge" data-tone="warn">
                  not applied yet
                </span>
                <span className="y-d">nothing has changed yet</span>
              </div>
            </div>
          </header>
          <div className="y-db">
            <section className="y-sec" aria-label="What changes">
              <h3 className="y-h2">What changes</h3>
              {reviewKind === 'form' ? (
                <>
                  <ReviewTable lines={review.lines} />
                  {review.rules.length > 0 && (
                    <ul
                      role="alert"
                      className="y-err list-disc pl-5 text-[13px]"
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
                    <p className="y-err text-[13px]" role="alert">
                      At most {CONFIG_MAX_CHANGES} keys per change.
                    </p>
                  )}
                </>
              ) : (
                <FileDiffView
                  name={basis.file}
                  before={basis.text}
                  after={yaml}
                  defaultLayout="inline"
                />
              )}
            </section>
            <section className="y-sec" aria-label="What happens when you apply">
              <h3 className="y-h2">What happens when you apply</h3>
              <p className="y-m">
                The server checks the config with the daemon&apos;s own loader, saves the current
                file, installs the new one and restarts {name}. If {name} does not come back within
                a minute, the previous config is restored automatically.
              </p>
            </section>
            {noteField}
          </div>
          <footer className="y-df" data-sticky="true">
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={reviewKind === 'form' ? formBlocked : open || send.isPending}
              onClick={() => {
                setDialogError(null);
                setPending({ kind: reviewKind });
              }}
            >
              <IconCheck className="size-4" />
              {reviewKind === 'form'
                ? `Apply ${String(formCount)} ${formCount === 1 ? 'change' : 'changes'}…`
                : 'Apply the file…'}
            </button>
            <button
              type="button"
              className="y-btn"
              onClick={() => {
                setReviewing(false);
              }}
            >
              Keep editing
            </button>
            <button
              type="button"
              className="y-btn"
              data-variant="ghost"
              onClick={reviewKind === 'form' ? discardForm : discardYaml}
            >
              Undo all
            </button>
          </footer>
        </DetailDrawer>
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
          <p className="mt-3">
            {name} restarts with the new config; if she does not come back within a minute, the
            previous config is restored.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
