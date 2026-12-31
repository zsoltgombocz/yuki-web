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
    <section className="y-sec" aria-label="Export">
      <h2 className="y-h2">Download this run</h2>
      <div className="y-card">
        <div className="y-row" data-tight="true">
          <span className="text-[13px] font-medium">Always</span>
          <span className="y-d">The run and its activity log lines, as one gzip JSON file.</span>
        </div>
        <label className="y-row y-opt" htmlFor={conversationId}>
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
          <span className="text-[13px] font-medium">Include the conversation</span>
          <span className="y-d">The messages of its lane around the run.</span>
        </label>
        <label className="y-row y-opt" htmlFor={traceId}>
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
          <span className="text-[13px] font-medium">
            Include the trace (prompts and raw responses)
          </span>
          <span className="y-d">
            The full prompts, private messages included: keep the file private.
          </span>
        </label>
      </div>
      <div className="y-line">
        <button
          type="button"
          className="y-btn"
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
        <span className="y-d min-w-0 font-mono break-all">{runExportFileName(runId, opts)}</span>
      </div>
      <ExportStatus state={state} onCancel={cancel} />
    </section>
  );
}
