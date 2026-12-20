import { useCallback, useEffect, useReducer, useRef } from 'react';
import { IconClose } from './icons';
import { errorMessage } from '../lib/api';
import {
  exportPercent,
  exportReducer,
  fetchExport,
  formatBytes,
  type ExportState,
} from '../lib/export';

/*
 * The download shared by the Export page and the mind export: fetched through the proxy into
 * memory with its progress shown, cancellable, then saved through a temporary link.
 */

/** Saves a downloaded file through a temporary link (the bytes never leave the browser). */
export function saveBlob(blob: Blob, fileName: string): void {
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
export function ProgressBar({ percent }: { percent: number | null }) {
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

/** A download in progress: its state, start, cancel and reset. */
export function useDownload(messageOf: (e: unknown) => string = errorMessage) {
  const [state, dispatch] = useReducer(exportReducer, { kind: 'idle' });
  const abort = useRef<AbortController | null>(null);
  const busy = state.kind === 'downloading';
  // Leaving the page stops a running download.
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );
  const start = useCallback(
    (href: string, fileName: string): void => {
      if (abort.current !== null) return;
      const controller = new AbortController();
      abort.current = controller;
      dispatch({ type: 'start' });
      fetchExport(href, {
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
          else dispatch({ type: 'fail', message: messageOf(e) });
        })
        .finally(() => {
          if (abort.current === controller) abort.current = null;
        });
    },
    [messageOf],
  );
  const cancel = useCallback((): void => {
    abort.current?.abort();
  }, []);
  const reset = useCallback((): void => {
    dispatch({ type: 'reset' });
  }, []);
  return { state, busy, start, cancel, reset };
}
