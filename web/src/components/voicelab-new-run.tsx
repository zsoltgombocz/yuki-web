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
import { Card, EmptyState, ErrorState, Spinner } from './ui';
import { usePersonaName } from '../lib/persona-name';

/** What a run's progress card says for a request. Every value is rendered as text. */
export function RunProgressBody({ request }: { request: AdminRequest }) {
  const r = request.result;
  if (request.status === 'pending' && request.resultError === null)
    return (
      <div className="flex flex-col gap-1" aria-live="polite">
        <p>Waiting for the server to start the run…</p>
        {request.hint !== null && (
          <p className="text-amber-700 dark:text-amber-300">{request.hint}</p>
        )}
      </div>
    );
  if (request.status === 'running' && r !== null)
    return (
      <div className="flex flex-col gap-1" aria-live="polite">
        <p className="flex items-center gap-2">
          <span
            className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-accent-500"
            aria-hidden="true"
          />
          Running since <time dateTime={r.processedAt}>{formatDateTime(r.processedAt)}</time>.
        </p>
        <p className="text-zinc-600 dark:text-zinc-400">
          A run takes minutes, longer for a long span or many variants. You can leave this page: the
          run goes on, and this page picks it up again when you come back.
        </p>
        {request.hint !== null && (
          <p className="text-amber-700 dark:text-amber-300">{request.hint}</p>
        )}
      </div>
    );
  if (request.status === 'applied')
    return (
      <div className="flex flex-col gap-2" aria-live="polite">
        <p className="text-emerald-700 dark:text-emerald-300">
          The run finished
          {r?.voicelab?.costUsd !== undefined ? ` and spent ${formatUsd(r.voicelab.costUsd)}` : ''}.
        </p>
        <div>
          <Link to={`/voicelab/runs/${encodeURIComponent(request.id)}`} className="btn btn-primary">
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
    <Card
      title="Run"
      actions={
        final || q.isError ? (
          <button type="button" className="btn px-2 py-1 text-xs" onClick={onDismiss}>
            Dismiss
          </button>
        ) : undefined
      }
    >
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <RunProgressBody request={q.data} />
      )}
    </Card>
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
    <div className="flex flex-col gap-2" aria-live="polite">
      <p>
        {turns !== undefined && (
          <>
            <strong>{turns}</strong> {turns === 1 ? 'turn' : 'turns'},{' '}
          </>
        )}
        <strong>{est.calls}</strong> model calls, about <strong>{formatUsd(est.usd)}</strong>.
      </p>
      {turns === 0 && (
        <p className="text-amber-700 dark:text-amber-300">
          You wrote nothing in this span, so there is nothing to replay.
        </p>
      )}
      {est.unpriced.length > 0 && (
        <p className="text-amber-700 dark:text-amber-300">
          No price is known for {est.unpriced.join(', ')}, so the real cost can be higher. The spend
          cap still stops the run.
        </p>
      )}
      {est.usd > maxUsd && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          The estimate is above the spend cap ({formatUsd(maxUsd)}); the server would refuse the
          run. Raise the cap or choose a shorter span or fewer variants.
        </p>
      )}
      {stale && (
        <p className="text-amber-700 dark:text-amber-300">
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
      <p className="text-xs text-zinc-500">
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
        onAdd={(name) => {
          setEdits({ ...edits, [name]: '' });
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
    <div className="flex flex-col gap-4">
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
      <Card title="Span">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.date} className="label">
              Day
            </label>
            <input
              id={ids.date}
              type="date"
              value={date}
              max={localDay(new Date(browserClock.now()))}
              onChange={(e) => {
                setDate(e.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.from} className="label">
              From
            </label>
            <input
              id={ids.from}
              type="time"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.to} className="label">
              To
            </label>
            <input
              id={ids.to}
              type="time"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
              }}
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">
          Server-local time. Every message you wrote to {name} in this span becomes a turn; each
          variant answers it with the real history and only the memories from before it.
        </p>
      </Card>

      <Card title="Variants">
        {variants.isPending ? (
          <Spinner />
        ) : variants.isError ? (
          <ErrorState error={variants.error} onRetry={() => void variants.refetch()} />
        ) : variants.data.variants.length === 0 ? (
          <EmptyState>
            The server has not published a variant list yet (it does when the admin request
            processor runs).
          </EmptyState>
        ) : (
          <fieldset className="flex flex-col gap-3">
            <legend className="sr-only">Variants</legend>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {variants.data.variants.map((v) => {
                const on = selected.includes(v.id);
                return (
                  <li key={v.id}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!on && selected.length >= VOICELAB_MAX_VARIANTS}
                        onChange={() => {
                          toggle(v.id);
                        }}
                      />
                      <span className="font-mono text-xs">{v.id}</span>
                      <span className="truncate text-xs text-zinc-500">{v.model}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-zinc-500">
              Up to {VOICELAB_MAX_VARIANTS}. {selected.length} chosen.
            </p>
          </fieldset>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.samples} className="label">
              Samples per turn
            </label>
            <select
              id={ids.samples}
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
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.cap} className="label">
              Spend cap (USD)
            </label>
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
              className="w-28"
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">
          The cap is the run&apos;s own budget: the run stops when it is reached, and the server
          refuses a run whose estimate is above it.
        </p>
      </Card>

      <Card title="Persona">
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Persona for this run</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="voicelab-persona"
              checked={personaMode === 'live'}
              onChange={() => {
                setPersonaMode('live');
              }}
            />
            The live persona
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="voicelab-persona"
              checked={personaMode === 'edited'}
              onChange={() => {
                setPersonaMode('edited');
              }}
            />
            Edited copies for this run only
          </label>
        </fieldset>
        {personaMode === 'edited' && (
          <div className="mt-3">
            {live.isPending ? (
              <Spinner />
            ) : live.isError ? (
              <ErrorState error={live.error} onRetry={() => void live.refetch()} />
            ) : (
              <PersonaOverride live={live.data} edits={edits} setEdits={setEdits} />
            )}
          </div>
        )}
      </Card>

      <Card title="Estimate and start">
        <div className="flex flex-col gap-3">
          {problems.length > 0 && (
            <ul className="list-disc pl-5 text-red-700 dark:text-red-300">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              disabled={problems.length > 0 || askEstimate.isPending}
              onClick={() => {
                askEstimate.mutate(params);
              }}
            >
              {askEstimate.isPending
                ? 'Asking…'
                : estimate === null
                  ? 'Estimate'
                  : 'Estimate again'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canStart}
              onClick={() => {
                setDialogError(null);
                setDialogOpen(true);
              }}
            >
              Start run…
            </button>
          </div>
          {askEstimate.isError && <ErrorState error={askEstimate.error} />}
          {estimate !== null &&
            (est === undefined ? (
              <Spinner label="Estimating" />
            ) : (
              <EstimateView request={est} maxUsd={maxUsd} stale={stale} />
            ))}
          {runOpen && (
            <p className="text-zinc-600 dark:text-zinc-400">
              A run is in progress; start the next one when it has finished.
            </p>
          )}
          <p className="text-xs text-zinc-500">
            The estimate counts the calls and spends nothing. The report of a run holds your private
            messages; it stays on this server and is shown only here.
          </p>
        </div>
      </Card>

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
          <p className="mt-3 text-zinc-600 dark:text-zinc-400">
            The run calls the models for real and stops at the cap. It takes minutes; you can follow
            it here.
          </p>
        </StepUpDialog>
      )}
    </div>
  );
}
