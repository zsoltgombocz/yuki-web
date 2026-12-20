import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { IconCheck, IconClose, IconExport, IconShield } from '../components/icons';
import { Segmented } from '../components/kit/controls';
import { errorMessage } from '../lib/api';
import { browserClock } from '../lib/clock';
import {
  EXPORT_MAX_DAYS,
  EXPORT_PRESETS,
  exportFileName,
  exportHref,
  exportPercent,
  exportPresetOf,
  exportPresetRange,
  exportProblem,
  exportReducer,
  fetchExport,
  formatBytes,
  inclusiveDays,
  type ExportPreset,
  type ExportState,
} from '../lib/export';
import { localDay } from '../lib/format';

/** Saves a downloaded file through a temporary link (the bytes never leave the browser). */
function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  // Give the browser a moment to start saving before the URL goes.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

/** A progress bar: the share when the size is known, a pulsing bar when it is not. */
function ProgressBar({ percent }: { percent: number | null }) {
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="y-progress h-1.5 w-full"
      data-indeterminate={percent === null ? 'true' : undefined}
      aria-hidden="true"
    >
      <rect className="y-share-track" x="0" y="0" width="100" height="6" rx="3" />
      <rect
        className="y-progress-value"
        x="0"
        y="0"
        width={percent === null ? 100 : Math.max(2, percent)}
        height="6"
        rx="3"
      />
    </svg>
  );
}

/** What the download is doing, under the button. */
export function ExportStatus({ state, onCancel }: { state: ExportState; onCancel: () => void }) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'downloading') {
    const percent = exportPercent(state);
    return (
      <div className="y-request flex-col items-stretch gap-2" data-tone="run" role="status">
        <div className="flex items-center gap-2">
          <span className="y-request-dot" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            <span className="font-semibold text-fg">
              {state.received === 0 ? 'Preparing the export…' : 'Downloading…'}
            </span>
            <span className="text-muted tabular-nums">
              {' · '}
              {state.total !== null
                ? `${formatBytes(state.received)} of ${formatBytes(state.total)} (${percent ?? 0} %)`
                : state.received > 0
                  ? formatBytes(state.received)
                  : 'yuki-core is collecting the days'}
            </span>
          </p>
          <button type="button" className="y-btn" data-size="sm" onClick={onCancel}>
            <IconClose className="size-3.5" />
            Cancel
          </button>
        </div>
        <ProgressBar percent={percent} />
      </div>
    );
  }
  if (state.kind === 'done')
    return (
      <p className="y-request" data-tone="ok" role="status">
        <span className="y-request-dot" aria-hidden="true" />
        <span>
          <span className="font-semibold text-fg">Downloaded ✓</span>
          <span className="text-muted">
            {` · ${state.fileName} · ${formatBytes(state.bytes)} · saved to your browser’s downloads`}
          </span>
        </span>
      </p>
    );
  if (state.kind === 'cancelled')
    return (
      <p className="y-request" data-tone="quiet" role="status">
        <span className="y-request-dot" aria-hidden="true" />
        <span className="text-muted">Cancelled. Nothing was saved.</span>
      </p>
    );
  return (
    <p className="y-request" data-tone="bad" role="alert">
      <span className="y-request-dot" aria-hidden="true" />
      <span>
        <span className="font-semibold text-fg">The export failed</span>
        <span className="text-muted"> · {state.message}</span>
      </span>
    </p>
  );
}

/**
 * Export: a day or a range of local days as one gzip JSON file (activity log, runs, logs, outreach
 * decisions, messages, memories and costs), optionally with the run traces. The download shows
 * its progress and can be cancelled; earlier downloads are not tracked here.
 */
export function ExportPage() {
  const now = browserClock.now();
  const today = localDay(new Date(now));
  const [range, setRange] = useState(() => exportPresetRange('today', now));
  const [custom, setCustom] = useState(false);
  const [traces, setTraces] = useState(false);
  const [state, dispatch] = useReducer(exportReducer, { kind: 'idle' });
  const abort = useRef<AbortController | null>(null);
  const tracesId = useId();
  const tracesNoteId = useId();
  const { from, to } = range;
  const preset: ExportPreset = custom ? 'custom' : exportPresetOf(from, to, now);
  const problem = exportProblem(from, to, today);
  const days = problem === null ? inclusiveDays(from, to) : 0;
  const busy = state.kind === 'downloading';

  // A changed range or toggle starts over (a finished download's line is about the old one).
  useEffect(() => {
    dispatch({ type: 'reset' });
  }, [from, to, traces]);
  // Leaving the page stops a running download.
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  const download = (): void => {
    if (busy || problem !== null) return;
    const controller = new AbortController();
    abort.current = controller;
    const fileName = exportFileName(from, to, traces);
    dispatch({ type: 'start' });
    fetchExport(exportHref(from, to, traces), {
      signal: controller.signal,
      onHeaders: (total) => {
        dispatch({ type: 'headers', total });
      },
      onProgress: (received) => {
        dispatch({ type: 'progress', received });
      },
    })
      .then((blob) => {
        saveBlob(blob, fileName);
        dispatch({ type: 'done', bytes: blob.size, fileName });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) dispatch({ type: 'cancel' });
        else dispatch({ type: 'fail', message: errorMessage(e) });
      })
      .finally(() => {
        if (abort.current === controller) abort.current = null;
      });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Export</h1>
        <p className="mt-0.5 text-[13px] text-muted">
          A day or a range of local days as one gzip JSON file: activity log, runs, logs, outreach
          decisions, messages, memories and costs.
        </p>
      </div>

      <div className="grid max-w-3xl gap-4">
        <section className="y-card flex flex-col gap-3 p-4" aria-label="Days">
          <header>
            <h2 className="y-card-title">Days</h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Local days, both included · at most {EXPORT_MAX_DAYS} per export
            </p>
          </header>
          <div className="overflow-x-auto">
            <Segmented<ExportPreset>
              label="Days to export"
              value={preset}
              options={EXPORT_PRESETS}
              onChange={(v) => {
                if (v === 'custom') {
                  setCustom(true);
                  return;
                }
                setCustom(false);
                setRange(exportPresetRange(v, browserClock.now()));
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="First day"
              className="y-control px-2"
              value={from}
              max={today}
              disabled={busy}
              onChange={(e) => {
                setCustom(true);
                setRange((r) => ({ ...r, from: e.target.value }));
              }}
            />
            <span className="text-subtle">–</span>
            <input
              type="date"
              aria-label="Last day"
              className="y-control px-2"
              value={to}
              max={today}
              disabled={busy}
              onChange={(e) => {
                setCustom(true);
                setRange((r) => ({ ...r, to: e.target.value }));
              }}
            />
            {problem === null ? (
              <span className="text-[12.5px] text-muted tabular-nums">
                {days === 1 ? '1 day' : `${days} days`}
              </span>
            ) : (
              <span role="alert" className="text-[12.5px] text-bad-fg">
                {problem}
              </span>
            )}
          </div>
        </section>

        <section className="y-card flex flex-col gap-3 p-4" aria-label="What to include">
          <div className="flex items-start gap-3">
            <input
              id={tracesId}
              type="checkbox"
              role="switch"
              className="y-switch mt-0.5"
              checked={traces}
              disabled={busy}
              aria-describedby={tracesNoteId}
              onChange={(e) => {
                setTraces(e.target.checked);
              }}
            />
            <div className="min-w-0">
              <label htmlFor={tracesId} className="text-[13.5px] font-medium">
                Include run traces
              </label>
              <p id={tracesNoteId} className="mt-0.5 text-[12.5px] text-muted">
                Traces hold the full prompts and replies, private DMs included, and make the file
                much larger.
              </p>
            </div>
          </div>
          {traces && (
            <p className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[12.5px]">
              <IconShield className="mt-0.5 size-3.5 shrink-0 text-warn-fg" />
              Keep this file private: anyone who has it can read every conversation in it.
            </p>
          )}
        </section>

        <section className="y-card flex flex-col gap-3 p-4" aria-label="Download">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-[13px] text-muted">
              {problem === null ? (
                <>
                  <span className="font-mono text-[12px] break-all text-fg">
                    {exportFileName(from, to, traces)}
                  </span>
                  {` · ${days === 1 ? '1 day' : `${days} days`}${traces ? ', with traces' : ''}`}
                </>
              ) : (
                'Pick the days to export.'
              )}
            </p>
            <button
              type="button"
              className="y-btn"
              data-variant="primary"
              disabled={busy || problem !== null}
              onClick={download}
            >
              {state.kind === 'done' ? (
                <IconCheck className="size-4" />
              ) : (
                <IconExport className="size-4" />
              )}
              {busy ? 'Downloading…' : state.kind === 'done' ? 'Download again' : 'Download'}
            </button>
          </div>
          <ExportStatus
            state={state}
            onCancel={() => {
              abort.current?.abort();
            }}
          />
          <p className="text-[12px] text-subtle">
            Earlier downloads are not listed here: they are in your browser’s downloads.
          </p>
        </section>
      </div>
    </div>
  );
}
