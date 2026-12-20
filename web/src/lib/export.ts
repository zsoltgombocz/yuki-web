import { ApiError, withQuery } from './api';
import { errorBodySchema } from './schemas';
import { localDay } from './format';

/*
 * The Export page: a day or a range of local days from yuki-core's `GET /api/v1/export` (one gzip
 * JSON document), downloaded through the proxy with its progress shown. Nothing about earlier
 * downloads is kept: the browser's own download list is the history.
 */

/** The daemon's limit on one export (observability.api.export_max_days). */
export const EXPORT_MAX_DAYS = 31;

/** Days between two `YYYY-MM-DD` dates, inclusive (0 or less when `to` is before `from`). */
export function inclusiveDays(from: string, to: string): number {
  const a = Date.UTC(
    Number(from.slice(0, 4)),
    Number(from.slice(5, 7)) - 1,
    Number(from.slice(8, 10)),
  );
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000) + 1;
}

/** The quick picks of the Export page. */
export type ExportPreset = 'today' | 'yesterday' | '7d' | '31d' | 'custom';

export const EXPORT_PRESETS: readonly { value: ExportPreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '31d', label: 'Last 31 days' },
  { value: 'custom', label: 'Custom' },
];

function dayMinus(now: number, days: number): string {
  const d = new Date(now);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - days));
}

/** The first and last day of a preset (a custom range keeps what is set). */
export function exportPresetRange(
  preset: Exclude<ExportPreset, 'custom'>,
  now: number,
): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: dayMinus(now, 0), to: dayMinus(now, 0) };
    case 'yesterday':
      return { from: dayMinus(now, 1), to: dayMinus(now, 1) };
    case '7d':
      return { from: dayMinus(now, 6), to: dayMinus(now, 0) };
    case '31d':
      return { from: dayMinus(now, EXPORT_MAX_DAYS - 1), to: dayMinus(now, 0) };
  }
}

/** Which preset a range is, or `custom`. */
export function exportPresetOf(from: string, to: string, now: number): ExportPreset {
  for (const p of ['today', 'yesterday', '7d', '31d'] as const) {
    const r = exportPresetRange(p, now);
    if (r.from === from && r.to === to) return p;
  }
  return 'custom';
}

/** What is wrong with a range, or null when it can be exported. */
export function exportProblem(from: string, to: string, today: string): string | null {
  if (from === '') return 'Pick the first day.';
  if (to === '') return 'Pick the last day.';
  if (from > today || to > today) return 'The range ends after today.';
  const days = inclusiveDays(from, to);
  if (days < 1) return 'The last day is before the first day.';
  if (days > EXPORT_MAX_DAYS) return `At most ${EXPORT_MAX_DAYS} days per export.`;
  return null;
}

/** The proxy URL of an export. */
export function exportHref(from: string, to: string, traces: boolean): string {
  return withQuery('/api/v1/export', {
    from,
    to: to === from ? undefined : to,
    traces: traces ? 'true' : undefined,
  });
}

/** The file name the download is saved as: `yuki-export-2026-12-14_2026-12-20.json.gz`. */
export function exportFileName(from: string, to: string, traces: boolean): string {
  const span = to === '' || to === from ? from : `${from}_${to}`;
  return `yuki-export-${span}${traces ? '-traces' : ''}.json.gz`;
}

/** `812 B`, `14.2 kB`, `3.4 MB`. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Where a download is. */
export type ExportState =
  | { kind: 'idle' }
  | { kind: 'downloading'; received: number; total: number | null }
  | { kind: 'done'; bytes: number; fileName: string }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' };

/** What happens to a download. */
export type ExportEvent =
  | { type: 'start' }
  | { type: 'headers'; total: number | null }
  | { type: 'progress'; received: number }
  | { type: 'done'; bytes: number; fileName: string }
  | { type: 'fail'; message: string }
  | { type: 'cancel' }
  | { type: 'reset' };

/**
 * The download's state machine. Only a running download takes progress, a finished or failed one
 * stays as it is until a new start or a reset (the range or the toggle changed).
 */
export function exportReducer(state: ExportState, event: ExportEvent): ExportState {
  switch (event.type) {
    case 'start':
      return { kind: 'downloading', received: 0, total: null };
    case 'headers':
      return state.kind === 'downloading' ? { ...state, total: event.total } : state;
    case 'progress':
      return state.kind === 'downloading' ? { ...state, received: event.received } : state;
    case 'done':
      return state.kind === 'downloading'
        ? { kind: 'done', bytes: event.bytes, fileName: event.fileName }
        : state;
    case 'fail':
      return state.kind === 'downloading' ? { kind: 'failed', message: event.message } : state;
    case 'cancel':
      return state.kind === 'downloading' ? { kind: 'cancelled' } : state;
    case 'reset':
      return state.kind === 'downloading' ? state : { kind: 'idle' };
  }
}

/** The progress of a running download, 0–100, or null when its size is not known. */
export function exportPercent(state: ExportState): number | null {
  if (state.kind !== 'downloading' || state.total === null || state.total <= 0) return null;
  return Math.min(100, Math.floor((state.received / state.total) * 100));
}

/** The size from a `Content-Length` header, or null (absent, or compressed on the way). */
export function contentLength(headers: Headers): number | null {
  if (headers.get('content-encoding') !== null) return null;
  const v = headers.get('content-length');
  if (v === null || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Downloads an export through the proxy into memory, reporting the size first and the bytes as
 * they arrive. Throws {@link ApiError} for an error answer and the fetch's own error when it is
 * aborted.
 */
export async function fetchExport(
  href: string,
  opts: {
    signal: AbortSignal;
    onHeaders: (total: number | null) => void;
    onProgress: (received: number) => void;
  },
): Promise<Blob> {
  const res = await fetch(href, { credentials: 'same-origin', signal: opts.signal });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // not JSON
    }
    const parsed = errorBodySchema.safeParse(body);
    throw parsed.success
      ? new ApiError(res.status, parsed.data.error.code, parsed.data.error.message)
      : new ApiError(res.status, 'http_error', `${res.status} ${res.statusText}`);
  }
  opts.onHeaders(contentLength(res.headers));
  const type = res.headers.get('content-type') ?? 'application/gzip';
  if (res.body === null) return new Blob([], { type });
  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // A copy with its own ArrayBuffer (what a Blob takes); the chunk itself is released.
    chunks.push(new Uint8Array(value));
    received += value.byteLength;
    opts.onProgress(received);
  }
  return new Blob(chunks, { type });
}
