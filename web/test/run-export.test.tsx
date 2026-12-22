// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunExport } from '../src/components/run-export';
import { ApiError } from '../src/lib/api';
import {
  RUN_EXPORT_NEEDS_CORE,
  runExportErrorMessage,
  runExportFileName,
  runExportHref,
} from '../src/lib/run-export';

describe('run export links', () => {
  it('asks only for what is switched on and names the file after it', () => {
    expect(runExportHref('R1', { trace: false, conversation: false })).toBe(
      '/api/v1/runs/R1/export',
    );
    expect(runExportHref('R1', { trace: true, conversation: true })).toBe(
      '/api/v1/runs/R1/export?trace=true&conversation=true',
    );
    expect(runExportFileName('R1', { trace: false, conversation: true })).toBe(
      'yuki-run-R1-conversation.json.gz',
    );
    expect(runExportFileName('R1', { trace: true, conversation: true })).toBe(
      'yuki-run-R1-conversation-trace.json.gz',
    );
  });

  it('an older core (404) is told which release it needs', () => {
    expect(runExportErrorMessage(new ApiError(404, 'not_found', 'unknown API route'))).toBe(
      RUN_EXPORT_NEEDS_CORE,
    );
    expect(runExportErrorMessage(new ApiError(413, 'too_large', 'leave the trace out'))).toContain(
      'leave the trace out',
    );
  });
});

describe('the run export panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('has the conversation on and the trace off, and downloads with what is switched on', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array(4), {
          status: 200,
          headers: { 'content-type': 'application/gzip', 'content-length': '4' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    act(() => {
      root.render(<RunExport runId="R1" />);
    });
    const switches = [...container.querySelectorAll<HTMLInputElement>('input[role="switch"]')];
    expect(switches.map((s) => s.checked)).toEqual([true, false]);
    expect(container.textContent).toContain('Include the conversation');
    expect(container.textContent).toContain('Include the trace (prompts and raw responses)');
    act(() => {
      switches[1]?.click();
    });
    const download = [...container.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Download'),
    );
    await act(async () => {
      download?.click();
      await vi.waitFor(() => {
        expect(container.textContent).not.toContain('Downloading…');
      });
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/runs/R1/export?trace=true&conversation=true',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
    expect(container.textContent).toContain('yuki-run-R1-conversation-trace.json.gz');
  });
});
