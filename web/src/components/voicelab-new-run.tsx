import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, errorMessage, getJson, postJson } from '../lib/api';
import { useAuth } from '../lib/auth';
import { browserClock } from '../lib/clock';
import { formatDateTime, formatUsd, localDay } from '../lib/format';
import {
  createdSchema,
  draftChanges,
  formatBytes,
  PERSONA_MAX_FILE_BYTES,
  PERSONA_MAX_FILES,
  utf8Bytes,
  type AdminRequest,
  type LivePersona,
} from '../lib/persona';
import { personaKeys, useLivePersona } from '../lib/persona-queries';
import {
  defaultVariants,
  localSpan,
  paramsKey,
  setTrackedVoicelabRun,
  spanProblem,
  trackedVoicelabRun,
  VOICELAB_DEFAULT_USD,
  VOICELAB_MAX_SAMPLES,
  VOICELAB_MAX_USD,
  VOICELAB_MAX_VARIANTS,
  voicelabKeys,
  voicelabVariantsSchema,
  type VoicelabParams,
} from '../lib/voicelab';
import { RequestOutcome, useAdminRequest } from './admin-requests';
import { PersonaFilesEditor } from './persona-files-editor';
import { StepUpDialog } from './step-up-dialog';
import { EmptyCard, LoadFailed, SkeletonRows } from './kit/states';
import { usePersonaName } from '../lib/persona-name';

/** What a run's progress card says for a request. Every value is rendered as text. */
export function RunProgressBody({ request }: { request: AdminRequest }) {
  const r = request.result;
  if (request.status === 'pending' && request.resultError === null)
    return (
      <div className="flex flex-col gap-1" aria-live="polite">
        <p>Waiting for the server to start the run…</p>
        {request.hint !== null && <p className="text-warn-fg">{request.hint}</p>}
      </div>
    );
  if (request.status === 'running' && r !== null)
    return (
      <div className="flex flex-col gap-1" aria-live="polite">
        <p className="y-request" data-tone="run">
          <span className="y-request-dot" data-pulse="true" aria-hidden="true" />
          Running since <time dateTime={r.processedAt}>{formatDateTime(r.processedAt)}</time>.
        </p>
        <p className="y-m">
          A run takes minutes, longer for a long span or many variants. You can leave this page: the
          run goes on, and this page picks it up again when you come back.
        </p>
        {request.hint !== null && <p className="text-warn-fg">{request.hint}</p>}
      </div>
    );
  if (request.status === 'applied')
    return (
      <div className="flex flex-col gap-2" aria-live="polite">
        <p className="text-ok-fg">
          The run finished
          {r?.voicelab?.costUsd !== undefined ? ` and spent ${formatUsd(r.voicelab.costUsd)}` : ''}.
        </p>
        <div>
          <Link
            to={`/voicelab/runs/${encodeURIComponent(request.id)}`}
            className="y-btn"
            data-variant="primary"
          >
            Rate this run
          </Link>
        </div>
      </div>
    );
  return <RequestOutcome request={request} />;
}

/** The progress of the followed run (its id survives a reload in this tab). */
function RunProgress({ id, onDismiss }: { id: string; onDismiss: () => void }) {
  const qc = useQueryClient();
  const q = useAdminRequest(id);
  const final = q.data !== undefined && q.data.status !== 'pending' && q.data.status !== 'running';
  const handled = useRef(false);
  useEffect(() => {
    if (!final || handled.current) return;
    handled.current = true;
    void qc.invalidateQueries({ queryKey: voicelabKeys.runs });
  }, [final, qc]);
  return (
    <section className="y-sec" aria-label="Run">
      <h2 className="y-h2">The run</h2>
      {q.isPending ? (
        <SkeletonRows rows={1} label="Loading the run" />
      ) : q.isError ? (
        <LoadFailed what="The run" error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="y-card y-pad flex flex-col gap-3">
          <RunProgressBody request={q.data} />
          {final && (
            <div>
              <button type="button" className="y-btn" data-variant="ghost" onClick={onDismiss}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}
      {q.isError && (
        <div>
          <button type="button" className="y-btn" data-variant="ghost" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}

/** The estimate of the current form: turns, calls, cost, models without a price. */
function EstimateView({
  request,
  maxUsd,
  stale,
}: {
  request: AdminRequest;
  maxUsd: number;
  stale: boolean;
}) {
  const est = request.result?.voicelab?.estimate;
  if (request.status !== 'applied' || est === undefined)
    return <RequestOutcome request={request} />;
  const turns = request.result?.voicelab?.turns;
  return (
    <div className="y-m flex flex-col gap-2" aria-live="polite">
      <p>
        {turns !== undefined && (
          <>
            <strong>{turns}</strong> {turns === 1 ? 'turn' : 'turns'},{' '}
          </>
        )}
        <strong>{est.calls}</strong> model calls, about <strong>{formatUsd(est.usd)}</strong>.
      </p>
      {turns === 0 && (
        <p className="text-warn-fg">
          You wrote nothing in this span, so there is nothing to replay.
        </p>
      )}
      {est.unpriced.length > 0 && (
        <p className="text-warn-fg">
          No price is known for {est.unpriced.join(', ')}, so the real cost can be higher. The spend
          cap still stops the run.
        </p>
      )}
      {est.usd > maxUsd && (
        <p role="alert" className="text-bad-fg">
          The estimate is above the spend cap ({formatUsd(maxUsd)}); the server would refuse the
          run. Raise the cap or choose a shorter span or fewer variants.
        </p>
      )}
      {stale && (
        <p className="text-warn-fg">
          The form changed since this estimate. Estimate again before starting.
        </p>
      )}
    </div>
  );
}

/** Edited copies of the persona files for one run: never applied, never kept after the page. */
function PersonaOverride({
  live,
  edits,
  setEdits,
}: {
  live: LivePersona;
  edits: Record<string, string>;
  setEdits: (next: Record<string, string>) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const changes = draftChanges(live.files, edits);
  const names = [...new Set([...live.files.map((f) => f.name), ...Object.keys(edits)])].sort();
  const liveContent = (name: string): string | null =>
    live.files.find((f) => f.name === name)?.content ?? null;
  const current = selected !== null && names.includes(selected) ? selected : (names[0] ?? null);
  return (
    <div className="flex flex-col gap-2">
      <p className="y-d">
        {changes.length === 0
          ? 'No file changed yet: the run would use the live persona.'
          : `${String(changes.length)} ${changes.length === 1 ? 'file' : 'files'} changed for this run: ${changes.map((c) => c.name).join(', ')}.`}{' '}
        These copies are used only by this run; the live persona is not touched.
      </p>
      <PersonaFilesEditor
        label="Persona files for this run"
        names={names}
        current={current}
        onSelect={setSelected}
        liveContent={liveContent}
        contentOf={(name) => edits[name] ?? liveContent(name) ?? ''}
        isChanged={(name) => changes.some((c) => c.name === name)}
        isEdited={(name) => edits[name] !== undefined}
        onChange={(name, content) => {
          setEdits({ ...edits, [name]: content });
        }}
        onRevert={(name) => {
          const { [name]: _dropped, ...rest } = edits;
          setEdits(rest);
        }}
        onAdd={(name, content) => {
          setEdits({ ...edits, [name]: content });
          setSelected(name);
        }}
        editorClassName="min-h-[40vh]"
      />
    </div>
  );
}

/** A readable message for a refused run request. */
function runErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.code === 'busy')
    return 'Another voicelab run is waiting or running. Wait for it to finish (Runs tab).';
  return errorMessage(e);
}

/**
 * A new run: the span (one local day), the variants, samples, the spend cap and the persona
 * (live, or edited copies for this run). Estimate first, then start with an authenticator code,
 * then follow the progress.
 */
export function NewRunPanel() {
  const auth = useAuth();
  const name = usePersonaName();
  const qc = useQueryClient();
  const variants = useQuery({
    queryKey: voicelabKeys.variants,
    queryFn: ({ signal }) =>
      getJson('/admin/voicelab/variants', voicelabVariantsSchema, {}, signal),
  });
  const [date, setDate] = useState(() => localDay(new Date(browserClock.now())));
  const [from, setFrom] = useState('00:00');
  const [to, setTo] = useState('23:59');
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [samples, setSamples] = useState(1);
  const [maxUsd, setMaxUsd] = useState(VOICELAB_DEFAULT_USD);
  const [personaMode, setPersonaMode] = useState<'live' | 'edited'>('live');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const live = useLivePersona();
  const [estimate, setEstimate] = useState<{ id: string; key: string } | null>(null);
  const estimateRequest = useAdminRequest(estimate?.id ?? null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [tracked, setTracked] = useState<string | null>(() => trackedVoicelabRun());
  const tracking = useAdminRequest(tracked);
  const ids = { date: useId(), from: useId(), to: useId(), samples: useId(), cap: useId() };

  const available = variants.data?.variants.map((v) => v.id) ?? [];
  const selected = (chosen ?? defaultVariants(available)).filter((v) => available.includes(v));
  const changes =
    personaMode === 'edited' && live.data !== undefined ? draftChanges(live.data.files, edits) : [];
  const personaProblems = [
    ...changes
      .filter((c) => utf8Bytes(c.after) > PERSONA_MAX_FILE_BYTES)
      .map((c) => `${c.name} is larger than ${formatBytes(PERSONA_MAX_FILE_BYTES)}.`),
    ...(changes.length > PERSONA_MAX_FILES
      ? [`At most ${String(PERSONA_MAX_FILES)} changed files per run.`]
      : []),
  ];
  const span = spanProblem(date, from, to);
  const capOk = Number.isFinite(maxUsd) && maxUsd > 0 && maxUsd <= VOICELAB_MAX_USD;
  const problems = [
    ...(span !== null ? [span] : []),
    ...(selected.length === 0 ? ['Choose at least one variant.'] : []),
    ...(!capOk
      ? [`The spend cap must be above 0 and at most ${String(VOICELAB_MAX_USD)} USD.`]
      : []),
    ...personaProblems,
  ];

  const params: VoicelabParams = {
    ...localSpan(date, from, to),
    variants: selected,
    samples,
    maxUsd,
    ...(changes.length > 0
      ? { persona: changes.map((c) => ({ name: c.name, content: c.after })) }
      : {}),
  };
  const key = paramsKey(params);
  const est = estimateRequest.data;
  const estimateDone = est?.status === 'applied' && est.result?.voicelab?.estimate !== undefined;
  const estimateUsd = est?.result?.voicelab?.estimate?.usd ?? 0;
  const stale = estimate !== null && estimate.key !== key;
  const runOpen =
    tracked !== null &&
    (tracking.data === undefined ||
      tracking.data.status === 'pending' ||
      tracking.data.status === 'running');
  const canStart =
    estimateDone && !stale && estimateUsd <= maxUsd && problems.length === 0 && !runOpen;

  const askEstimate = useMutation({
    mutationFn: (p: VoicelabParams) =>
      postJson('/admin/voicelab/estimate', p, createdSchema, auth.csrfToken),
    onSuccess: ({ id }, p) => {
      setEstimate({ id, key: paramsKey(p) });
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
  });

  const start = useMutation({
    mutationFn: (input: { p: VoicelabParams; code: string }) =>
      postJson(
        '/admin/voicelab/run',
        { ...input.p, totpCode: input.code },
        createdSchema,
        auth.csrfToken,
      ),
    onSuccess: ({ id }) => {
      setDialogOpen(false);
      setTrackedVoicelabRun(id);
      setTracked(id);
      void qc.invalidateQueries({ queryKey: voicelabKeys.runs });
      void qc.invalidateQueries({ queryKey: personaKeys.requests });
    },
    onError: (e) => {
      setDialogError(runErrorMessage(e));
    },
  });

  const toggle = (id: string): void => {
    const next = selected.includes(id) ? selected.filter((v) => v !== id) : [...selected, id];
    setChosen(next);
  };

  return (
    <div className="flex flex-col gap-7">
      {tracked !== null && (
        <RunProgress
          key={tracked}
          id={tracked}
          onDismiss={() => {
            setTrackedVoicelabRun(null);
            setTracked(null);
          }}
        />
      )}
      <section className="y-sec" aria-label="Which day">
        <h2 className="y-h2">Which day</h2>
        <div className="y-card y-pad flex flex-col gap-2.5">
          <div className="flex flex-wrap items-end gap-4">
            <label htmlFor={ids.date} className="y-lab">
              Day
              <input
                id={ids.date}
                type="date"
                value={date}
                max={localDay(new Date(browserClock.now()))}
                onChange={(e) => {
                  setDate(e.target.value);
                }}
              />
            </label>
            <label htmlFor={ids.from} className="y-lab">
              From
              <input
                id={ids.from}
                type="time"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
              />
            </label>
            <label htmlFor={ids.to} className="y-lab">
              To
              <input
                id={ids.to}
                type="time"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                }}
              />
            </label>
          </div>
          <p className="y-m">
            Server-local time. Every message you wrote to {name} in this span becomes a turn; each
            variant answers it with the real history and only the memories from before it.
          </p>
        </div>
      </section>

      <section className="y-sec" aria-label="Which models">
        <h2 className="y-h2">
          Which models <span className="y-h2-n">{selected.length}</span>
        </h2>
        {variants.isPending ? (
          <SkeletonRows rows={3} label="Loading the variants" />
        ) : variants.isError ? (
          <LoadFailed
            what="The variants"
            error={variants.error}
            onRetry={() => void variants.refetch()}
          />
        ) : variants.data.variants.length === 0 ? (
          <EmptyCard title="No variants yet">
            The server has not published a variant list yet (it does when the admin request
            processor runs).
          </EmptyCard>
        ) : (
          <fieldset className="y-card">
            <legend className="sr-only">Variants</legend>
            {variants.data.variants.map((v) => {
              const on = selected.includes(v.id);
              return (
                <label key={v.id} className="y-row y-opt gap-y-0.5">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && selected.length >= VOICELAB_MAX_VARIANTS}
                    onChange={() => {
                      toggle(v.id);
                    }}
                  />
                  <span className="font-mono text-[13px]">{v.id}</span>
                  <span className="y-d [overflow-wrap:anywhere]">{v.model}</span>
                </label>
              );
            })}
          </fieldset>
        )}
        <p className="y-m">
          Up to {VOICELAB_MAX_VARIANTS}. {selected.length} chosen.
        </p>
      </section>

      <section className="y-sec" aria-label="How much">
        <h2 className="y-h2">How much</h2>
        <div className="y-card y-pad flex flex-col gap-2.5">
          <div className="flex flex-wrap items-end gap-4">
            <label htmlFor={ids.samples} className="y-lab">
              Samples per turn
              <select
                id={ids.samples}
                className="y-control w-28 px-2.5"
                value={samples}
                onChange={(e) => {
                  setSamples(Number(e.target.value));
                }}
              >
                {Array.from({ length: VOICELAB_MAX_SAMPLES }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={ids.cap} className="y-lab">
              Spend cap (USD)
              <input
                id={ids.cap}
                type="number"
                min={0.5}
                max={VOICELAB_MAX_USD}
                step={0.5}
                value={Number.isFinite(maxUsd) ? maxUsd : ''}
                onChange={(e) => {
                  setMaxUsd(e.target.value === '' ? Number.NaN : Number(e.target.value));
                }}
                className="y-control w-28 px-2.5"
              />
            </label>
          </div>
          <p className="y-m">
            The cap is the run&apos;s own budget: the run stops when it is reached, and the server
            refuses a run whose estimate is above it.
          </p>
        </div>
      </section>

      <section className="y-sec" aria-label="Persona">
        <h2 className="y-h2">Persona</h2>
        <fieldset className="y-card">
          <legend className="sr-only">Persona for this run</legend>
          <label className="y-row y-opt gap-y-0.5">
            <input
              type="radio"
              name="voicelab-persona"
              checked={personaMode === 'live'}
              onChange={() => {
                setPersonaMode('live');
              }}
            />
            <span>The live persona</span>
          </label>
          <label className="y-row y-opt gap-y-0.5">
            <input
              type="radio"
              name="voicelab-persona"
              checked={personaMode === 'edited'}
              onChange={() => {
                setPersonaMode('edited');
              }}
            />
            <span>Edited copies for this run only</span>
            <span className="y-d">Used only by this run; the live persona is not touched.</span>
          </label>
        </fieldset>
        {personaMode === 'edited' &&
          (live.isPending ? (
            <SkeletonRows rows={2} label="Loading the persona" />
          ) : live.isError ? (
            <LoadFailed what="The persona" error={live.error} onRetry={() => void live.refetch()} />
          ) : (
            <PersonaOverride live={live.data} edits={edits} setEdits={setEdits} />
          ))}
      </section>

      <section className="y-sec" aria-label="Estimate and start">
        {problems.length > 0 && (
          <ul className="y-err list-disc pl-5 text-[13px]">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="y-line">
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            disabled={!canStart}
            onClick={() => {
              setDialogError(null);
              setDialogOpen(true);
            }}
          >
            Start run…
          </button>
          <button
            type="button"
            className="y-btn"
            aria-busy={askEstimate.isPending ? 'true' : undefined}
            disabled={problems.length > 0 || askEstimate.isPending}
            onClick={() => {
              askEstimate.mutate(params);
            }}
          >
            {askEstimate.isPending ? 'Asking…' : estimate === null ? 'Estimate' : 'Estimate again'}
          </button>
        </div>
        {askEstimate.isError && (
          <p role="alert" className="y-request" data-tone="bad">
            <span className="y-request-dot" aria-hidden="true" />
            <span className="text-fg">{errorMessage(askEstimate.error)}</span>
          </p>
        )}
        {estimate !== null &&
          (est === undefined ? (
            <p className="y-m" role="status">
              Estimating…
            </p>
          ) : (
            <EstimateView request={est} maxUsd={maxUsd} stale={stale} />
          ))}
        {runOpen && (
          <p className="y-m">A run is in progress; start the next one when it has finished.</p>
        )}
        <p className="y-d">
          The estimate counts the calls and spends nothing. The report of a run holds your private
          messages; it stays on this server and is shown only here.
        </p>
      </section>

      {dialogOpen && (
        <StepUpDialog
          title="Start voicelab run"
          confirmLabel="Start run"
          busy={start.isPending}
          error={dialogError}
          onClose={() => {
            setDialogOpen(false);
          }}
          onConfirm={(code) => {
            setDialogError(null);
            start.mutate({ p: params, code });
          }}
        >
          <ul className="flex flex-col gap-1">
            <li>
              Span: {params.from} – {params.to.slice(11)}
            </li>
            <li>
              Variants: <span className="font-mono text-xs">{selected.join(', ')}</span> × {samples}
            </li>
            <li>
              Estimated cost: about {formatUsd(estimateUsd)}; spend cap {formatUsd(maxUsd)}
            </li>
            <li>
              Persona: {changes.length === 0 ? 'live' : `${String(changes.length)} edited files`}
            </li>
          </ul>
          <p className="mt-3">
            The run calls the models for real and stops at the cap. It takes minutes; you can follow
            it here.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
