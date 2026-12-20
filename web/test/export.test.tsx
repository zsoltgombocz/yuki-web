import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import {
  contentLength,
  EXPORT_MAX_DAYS,
  exportFileName,
  exportHref,
  exportPercent,
  exportPresetOf,
  exportPresetRange,
  exportProblem,
  exportReducer,
  fetchExport,
  formatBytes,
  type ExportState,
} from '../src/lib/export';
import { ExportStatus } from '../src/components/download';

const NOW = new Date(2026, 11, 20, 21, 40).getTime();
const noop = (): void => undefined;

describe('export range', () => {
  it('turns presets into local days and back', () => {
    expect(exportPresetRange('today', NOW)).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(exportPresetRange('yesterday', NOW)).toEqual({ from: '2026-12-19', to: '2026-12-19' });
    expect(exportPresetRange('7d', NOW)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(exportPresetRange('31d', NOW)).toEqual({ from: '2026-11-20', to: '2026-12-20' });
    expect(exportPresetOf('2026-12-14', '2026-12-20', NOW)).toBe('7d');
    expect(exportPresetOf('2026-12-19', '2026-12-19', NOW)).toBe('yesterday');
    expect(exportPresetOf('2026-12-10', '2026-12-12', NOW)).toBe('custom');
  });

  it('says what is wrong with a range', () => {
    const today = '2026-12-20';
    expect(exportProblem('', today, today)).toBe('Pick the first day.');
    expect(exportProblem(today, '', today)).toBe('Pick the last day.');
    expect(exportProblem('2026-12-21', '2026-12-21', today)).toBe('The range ends after today.');
    expect(exportProblem('2026-12-20', '2026-12-19', today)).toBe(
      'The last day is before the first day.',
    );
    expect(exportProblem('2026-11-19', today, today)).toBe(
      `At most ${EXPORT_MAX_DAYS} days per export.`,
    );
    expect(exportProblem('2026-11-20', today, today)).toBeNull();
  });

  it('builds the download URL and the file name', () => {
    expect(exportHref('2026-12-20', '2026-12-20', false)).toBe('/api/v1/export?from=2026-12-20');
    expect(exportHref('2026-12-14', '2026-12-20', true)).toBe(
      '/api/v1/export?from=2026-12-14&to=2026-12-20&traces=true',
    );
    expect(exportFileName('2026-12-20', '2026-12-20', false)).toBe(
      'yuki-export-2026-12-20.json.gz',
    );
    expect(exportFileName('2026-12-14', '2026-12-20', true)).toBe(
      'yuki-export-2026-12-14_2026-12-20-traces.json.gz',
    );
  });

  it('formats sizes', () => {
    expect(formatBytes(812)).toBe('812 B');
    expect(formatBytes(14_540)).toBe('14.2 kB');
    expect(formatBytes(3_565_158)).toBe('3.4 MB');
  });
});

describe('export download state', () => {
  const idle: ExportState = { kind: 'idle' };

  it('follows a download from start to done', () => {
    let s = exportReducer(idle, { type: 'start' });
    expect(s).toEqual({ kind: 'downloading', received: 0, total: null });
    expect(exportPercent(s)).toBeNull();
    s = exportReducer(s, { type: 'headers', total: 2000 });
    s = exportReducer(s, { type: 'progress', received: 500 });
    expect(exportPercent(s)).toBe(25);
    s = exportReducer(s, { type: 'progress', received: 2500 });
    expect(exportPercent(s)).toBe(100);
    s = exportReducer(s, { type: 'done', bytes: 2500, fileName: 'f.json.gz' });
    expect(s).toEqual({ kind: 'done', bytes: 2500, fileName: 'f.json.gz' });
    expect(exportPercent(s)).toBeNull();
  });

  it('fails, cancels and resets only from the right states', () => {
    const running = exportReducer(idle, { type: 'start' });
    expect(exportReducer(running, { type: 'fail', message: 'nope' })).toEqual({
      kind: 'failed',
      message: 'nope',
    });
    expect(exportReducer(running, { type: 'cancel' })).toEqual({ kind: 'cancelled' });
    // A reset (the range changed) does not stop a running download's state…
    expect(exportReducer(running, { type: 'reset' })).toBe(running);
    // …but clears a finished one.
    expect(exportReducer({ kind: 'failed', message: 'x' }, { type: 'reset' })).toEqual(idle);
    // Late events after the end change nothing.
    const done: ExportState = { kind: 'done', bytes: 1, fileName: 'f' };
    expect(exportReducer(done, { type: 'progress', received: 9 })).toBe(done);
    expect(exportReducer(done, { type: 'fail', message: 'late' })).toBe(done);
    expect(exportReducer(idle, { type: 'cancel' })).toBe(idle);
  });

  it('reads the size only when it is the real size', () => {
    expect(contentLength(new Headers({ 'content-length': '1234' }))).toBe(1234);
    expect(contentLength(new Headers())).toBeNull();
    expect(contentLength(new Headers({ 'content-length': 'abc' }))).toBeNull();
    expect(contentLength(new Headers({ 'content-length': '0' }))).toBeNull();
    expect(
      contentLength(new Headers({ 'content-length': '1234', 'content-encoding': 'gzip' })),
    ).toBeNull();
  });

  it('renders each state with the server’s message as text', () => {
    const html = (s: ExportState) =>
      renderToStaticMarkup(<ExportStatus state={s} onCancel={noop} />);
    expect(html(idle)).toBe('');
    expect(html({ kind: 'downloading', received: 0, total: null })).toContain(
      'Preparing the export…',
    );
    const progress = html({ kind: 'downloading', received: 1024, total: 4096 });
    expect(progress).toContain('1.0 kB of 4.0 kB (25 %)');
    expect(progress).toContain('Cancel');
    expect(html({ kind: 'downloading', received: 2048, total: null })).toContain('2.0 kB');
    expect(html({ kind: 'done', bytes: 2048, fileName: 'f.json.gz' })).toContain('Downloaded ✓');
    expect(html({ kind: 'cancelled' })).toContain('Nothing was saved');
    const failed = html({ kind: 'failed', message: '<img src=x onerror=alert(1)>' });
    expect(failed).toContain('The export failed');
    expect(failed).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(failed).not.toContain('<img');
  });
});

describe('fetchExport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports the size and the bytes as they arrive', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(3));
        c.enqueue(new Uint8Array(5));
        c.close();
      },
    });
    const fetchMock = vi.fn(
      async () =>
        new Response(body, {
          status: 200,
          headers: { 'content-length': '8', 'content-type': 'application/gzip' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const totals: (number | null)[] = [];
    const progress: number[] = [];
    const blob = await fetchExport('/api/v1/export?from=2026-12-20', {
      signal: new AbortController().signal,
      onHeaders: (t) => totals.push(t),
      onProgress: (r) => progress.push(r),
    });
    expect(blob.size).toBe(8);
    expect(totals).toEqual([8]);
    expect(progress).toEqual([3, 8]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/export?from=2026-12-20',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });

  it('turns an error answer into an ApiError with the server’s message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: 'bad_request', message: 'at most 31 days' } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );
    const p = fetchExport('/api/v1/export?from=x', {
      signal: new AbortController().signal,
      onHeaders: noop,
      onProgress: noop,
    });
    await expect(p).rejects.toBeInstanceOf(ApiError);
    await expect(p).rejects.toMatchObject({ status: 400, message: 'at most 31 days' });
  });

  it('says so when the core is too old or down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 502 })),
    );
    await expect(
      fetchExport('/api/v1/export?from=x', {
        signal: new AbortController().signal,
        onHeaders: noop,
        onProgress: noop,
      }),
    ).rejects.toMatchObject({ status: 502, code: 'http_error' });
  });
});
