import { useEffect, useReducer, useRef } from 'react';
import { ApiError, errorMessage, getJson } from '../lib/api';
import { browserClock, type Clock } from '../lib/clock';
import { formatDuration } from '../lib/format';
import { adminRequestSchema } from '../lib/persona';
import { healthSchema } from '../lib/releases';
import {
  initialProgress,
  nextStep,
  RESTART_SLOW_MS,
  updateReducer,
  webWasUpdated,
  type UpdateEvent,
  type UpdateProgress,
} from '../lib/update-progress';
import { RequestOutcome } from './admin-requests';
import { ErrorState } from './ui';
import { usePersonaName } from '../lib/persona-name';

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

/** The view of an {@link UpdateProgress} (no fetching; tested directly). */
export function UpdateProgressBody({ state: s, now }: { state: UpdateProgress; now: number }) {
  const name = usePersonaName();
  return (
    <div className="flex flex-col gap-3">
      {s.phase === 'restarting' && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200"
        >
          <span
            className="mt-0.5 size-4 shrink-0 animate-spin rounded-full border-2 border-sky-300 border-t-sky-600"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">The web is restarting…</p>
            <p>
              {name} and the web restart during the update, so the connection is gone for a while.
              This page reconnects by itself
              {s.lostAt !== null ? ` (offline for ${formatDuration(now - s.lostAt)})` : ''}.
            </p>
            {s.lostAt !== null && now - s.lostAt > RESTART_SLOW_MS && (
              <p className="mt-1">
                This takes longer than expected. Check the server: `systemctl status yuki-web
                yuki-core yuki-update`.
              </p>
            )}
          </div>
        </div>
      )}
      {s.phase === 'signed_out' && (
        <p role="status">
          The session ended during the restart. Log in again; the result is in the Requests list.
        </p>
      )}
      {s.phase === 'error' && <ErrorState error={new Error(s.error ?? 'Unknown error')} />}
      {s.request === null && s.phase === 'tracking' && (
        <p className="text-zinc-500" role="status">
          Reading the request…
        </p>
      )}
      {s.request !== null && <RequestOutcome request={s.request} />}
      {s.phase === 'done' && webWasUpdated(s) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent-200 bg-accent-50 px-3 py-2 dark:border-accent-900 dark:bg-accent-900/30">
          <span>
            The web console was updated to {s.webNow}. Reload the page to use the new version.
          </span>
          <button
            type="button"
            className="btn btn-primary"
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
