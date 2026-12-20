import { useEffect, useReducer, useRef } from 'react';
import { ApiError, errorMessage, getJson } from '../lib/api';
import { browserClock, type Clock } from '../lib/clock';
import { formatDuration } from '../lib/format';
import { adminRequestSchema } from '../lib/persona';
import { healthSchema } from '../lib/releases';
import {
  initialProgress,
  nextStep,
  progressSteps,
  RESTART_SLOW_MS,
  updateReducer,
  webWasUpdated,
  type ProgressStep,
  type UpdateEvent,
  type UpdateProgress,
} from '../lib/update-progress';
import { IconCheck, IconClose } from './icons';
import { Collapsible } from './kit/details-block';
import { RequestStatusBanner, SendingBanner } from './request-status';
import { RequestOutcome } from './admin-requests';
import { ErrorState } from './ui';

/** Where the tracked update request's id is kept, so a reload or a new login resumes it. */
const TRACKED_KEY = 'yuki-web.update-request';

/** The update request being followed (this tab only), or null. */
export function trackedUpdate(): string | null {
  try {
    return sessionStorage.getItem(TRACKED_KEY);
  } catch {
    return null;
  }
}

/** Starts or stops following an update request across reloads and logins. */
export function setTrackedUpdate(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(TRACKED_KEY);
    else sessionStorage.setItem(TRACKED_KEY, id);
  } catch {
    // Private mode without storage: the progress view still works until the tab closes.
  }
}

/** Reads `/healthz` without the session (it answers as soon as the web is up again). */
async function readHealth(signal: AbortSignal): Promise<UpdateEvent> {
  try {
    const res = await fetch('/healthz', {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal,
    });
    if (!res.ok) return { type: 'health', ok: false };
    const parsed = healthSchema.safeParse(await res.json());
    return parsed.success
      ? { type: 'health', ok: true, version: parsed.data.version }
      : { type: 'health', ok: false };
  } catch {
    return { type: 'health', ok: false };
  }
}

/** Reads the request; a lost connection or a 5xx is "restarting", not an error. */
async function readRequest(id: string, signal: AbortSignal, clock: Clock): Promise<UpdateEvent> {
  try {
    const request = await getJson(
      `/admin/requests/${encodeURIComponent(id)}`,
      adminRequestSchema,
      {},
      signal,
    );
    return { type: 'request', request };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 401) return { type: 'unauthorized' };
      if (e.status >= 500 || e.code === 'bad_response') return { type: 'lost', at: clock.now() };
      return { type: 'failed', message: e.message };
    }
    // fetch rejects with a TypeError when the server is not reachable.
    return { type: 'lost', at: clock.now() };
  }
}

/**
 * Follows an update request through the restart of yuki-core and yuki-web: polls the request,
 * switches to polling `/healthz` with backoff while the connection is gone, then reads the
 * request again. The steps come from the pure {@link updateReducer}.
 */
export function useUpdateProgress(id: string, clock: Clock = browserClock): UpdateProgress {
  const [state, dispatch] = useReducer(updateReducer, undefined, initialProgress);

  // The web version before the restart, to notice that the web itself was updated.
  useEffect(() => {
    const ctl = new AbortController();
    void readHealth(ctl.signal).then((e) => {
      if (e.type === 'health' && e.ok) dispatch(e);
    });
    return () => {
      ctl.abort();
    };
  }, [id]);

  useEffect(() => {
    const step = nextStep(state);
    if (step === null) return;
    const ctl = new AbortController();
    const cancel = clock.setTimer(() => {
      const read =
        step.action === 'request' ? readRequest(id, ctl.signal, clock) : readHealth(ctl.signal);
      void read.then((e) => {
        if (!ctl.signal.aborted) dispatch(e);
      });
    }, step.delayMs);
    return () => {
      cancel();
      ctl.abort();
    };
  }, [state, id, clock]);

  return state;
}

/** The live view of an update: waiting, running, the web restarting, then the outcome. */
export function UpdateProgressView({
  id,
  onFinal,
  clock = browserClock,
}: {
  id: string;
  /** Called once when the request has its final result (or cannot be followed further). */
  onFinal?: (state: UpdateProgress) => void;
  clock?: Clock;
}) {
  const s = useUpdateProgress(id, clock);
  const final = s.phase === 'done' || s.phase === 'error' || s.phase === 'signed_out';
  const reported = useRef(false);
  useEffect(() => {
    if (!final || reported.current) return;
    reported.current = true;
    onFinal?.(s);
  }, [final, s, onFinal]);
  return <UpdateProgressBody state={s} now={clock.now()} />;
}

function StepIcon({ state }: { state: ProgressStep['state'] }) {
  if (state === 'done')
    return (
      <span className="y-step-icon border-ok/50 bg-ok/15 text-ok-fg">
        <IconCheck className="size-3.5" />
      </span>
    );
  if (state === 'failed')
    return (
      <span className="y-step-icon" data-tone="bad">
        <IconClose className="size-3.5" />
      </span>
    );
  if (state === 'active')
    return (
      <span className="y-step-icon border-brand/60 bg-brand-soft">
        <span className="y-request-dot m-0 bg-brand" data-pulse="true" aria-hidden="true" />
      </span>
    );
  return <span className="y-step-icon" aria-hidden="true" />;
}

/** The update's steps as a vertical list: done, running, still to come, failed. */
export function ProgressSteps({ steps }: { steps: readonly ProgressStep[] }) {
  return (
    <ol className="y-timeline flex flex-col" aria-label="Update progress">
      {steps.map((st) => (
        <li key={st.key} className="flex gap-3 pb-4 last:pb-0">
          <StepIcon state={st.state} />
          <div className="min-w-0 pt-0.5">
            <p
              className={`text-[13px] font-medium ${st.state === 'pending' ? 'text-muted' : ''} ${st.state === 'failed' ? 'text-bad-fg' : ''}`}
            >
              {st.title}
              <span className="sr-only"> ({st.state})</span>
            </p>
            {st.detail !== '' && <p className="text-[12px] break-words text-muted">{st.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The view of an {@link UpdateProgress} (no fetching; tested directly). */
export function UpdateProgressBody({ state: s, now }: { state: UpdateProgress; now: number }) {
  return (
    <div className="flex flex-col gap-4">
      {s.phase === 'restarting' ? (
        <div className="y-request" data-tone="run" role="status">
          <span className="y-request-dot" aria-hidden="true" />
          <div className="min-w-0">
            <p>
              <span className="font-semibold text-[var(--c-fg)]">The web is restarting…</span>
              <span className="text-muted">
                {' '}
                · yuki-core and the web restart during the update; this page reconnects by itself
                {s.lostAt !== null ? ` (offline for ${formatDuration(now - s.lostAt)})` : ''}
              </span>
            </p>
            {s.lostAt !== null && now - s.lostAt > RESTART_SLOW_MS && (
              <p className="mt-1 text-muted">
                This takes longer than expected. Check the server: `systemctl status yuki-web
                yuki-core yuki-update`.
              </p>
            )}
          </div>
        </div>
      ) : s.request !== null ? (
        <RequestStatusBanner request={s.request} />
      ) : s.phase === 'tracking' ? (
        <SendingBanner text="Reading the request…" />
      ) : null}
      {s.phase === 'signed_out' && (
        <p role="status" className="text-[13px]">
          The session ended during the restart. Log in again; the result is in the Requests list.
        </p>
      )}
      {s.phase === 'error' && <ErrorState error={new Error(s.error ?? 'Unknown error')} />}
      <ProgressSteps steps={progressSteps(s)} />
      {s.request?.result !== null && s.request?.result !== undefined && (
        <Collapsible
          title="What the server reported"
          defaultOpen={s.request.result.rolledBack === true}
        >
          <RequestOutcome request={s.request} />
        </Collapsible>
      )}
      {s.phase === 'done' && webWasUpdated(s) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand/30 bg-brand-soft px-3 py-2">
          <span>
            The web console was updated to {s.webNow}. Reload the page to use the new version.
          </span>
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </button>
        </div>
      )}
    </div>
  );
}

/** A readable message for a failed update request (used by the page's dialog). */
export function updateErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.code === 'busy')
    return 'An update is already waiting or running. Follow it in the Requests list below.';
  return errorMessage(e);
}
