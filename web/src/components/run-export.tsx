import { useEffect, useId, useState } from 'react';
import { ExportStatus, useDownload } from './download';
import { IconCheck, IconExport } from './icons';
import { runExportErrorMessage, runExportFileName, runExportHref } from '../lib/run-export';

/**
 * Export this one run as a file: the run, its activity log lines, and (switches) the conversation
 * of its lane around it and its full trace. For looking at one reply without a day's export.
 */
export function RunExport({ runId }: { runId: string }) {
  const [conversation, setConversation] = useState(true);
  const [trace, setTrace] = useState(false);
  const { state, busy, start, cancel, reset } = useDownload(runExportErrorMessage);
  const conversationId = useId();
  const traceId = useId();
  // A finished download stays shown until the options or the run change.
  useEffect(() => {
    reset();
  }, [runId, conversation, trace, reset]);
  const opts = { trace, conversation };
  return (
    <section className="mt-5 flex flex-col gap-3 border-t border-line pt-4" aria-label="Export">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="y-card-title">Export this run</h3>
        <button
          type="button"
          className="y-btn"
          data-size="sm"
          disabled={busy}
          onClick={() => {
            start(runExportHref(runId, opts), runExportFileName(runId, opts));
          }}
        >
          {state.kind === 'done' ? (
            <IconCheck className="size-3.5" />
          ) : (
            <IconExport className="size-3.5" />
          )}
          {busy ? 'Downloading…' : state.kind === 'done' ? 'Download again' : 'Download'}
        </button>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <input
            id={conversationId}
            type="checkbox"
            role="switch"
            className="y-switch"
            checked={conversation}
            disabled={busy}
            onChange={(e) => {
              setConversation(e.target.checked);
            }}
          />
          <label htmlFor={conversationId} className="text-[13px]">
            Include the conversation
          </label>
        </div>
        <div className="flex items-center gap-2">
          <input
            id={traceId}
            type="checkbox"
            role="switch"
            className="y-switch"
            checked={trace}
            disabled={busy}
            onChange={(e) => {
              setTrace(e.target.checked);
            }}
          />
          <label htmlFor={traceId} className="text-[13px]">
            Include the trace (prompts and raw responses)
          </label>
        </div>
      </div>
      <ExportStatus state={state} onCancel={cancel} />
    </section>
  );
}
