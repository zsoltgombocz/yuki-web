import { useEffect, useId, useState } from 'react';
import { browserClock } from '../lib/clock';
import { localDay } from '../lib/format';
import { analysisExportUrl, analysisRangeProblem } from '../lib/mind2';
import { ExportStatus, useDownload } from './download';

/*
 * The AI-analysis export (`GET /api/v1/export/analysis`, contract 2.35.0): one gzip JSON bundle
 * of a range of local days with a README for an AI reader (settings, the mind at the start and
 * the end, every step, the State blocks as sent, conversations, commitments, capabilities, asks,
 * costs and KPIs). Anonymized by default: person ids, names and Discord ids become placeholders,
 * for sharing the bundle outside.
 */

/** The file name of an analysis bundle. */
export function analysisFileName(from: string, to: string, anonymize: boolean): string {
  const span = from === to ? from : `${from}_${to}`;
  return `yuki-analysis-${span}${anonymize ? '-anon' : ''}.json.gz`;
}

/** The "AI analysis export" panel: first and last day, anonymize (on), download. */
export function AnalysisExportPanel({ now = browserClock.now() }: { now?: number }) {
  const today = localDay(new Date(now));
  const yesterday = localDay(new Date(now - 86_400_000));
  const [from, setFrom] = useState(yesterday);
  const [to, setTo] = useState(today);
  const [anonymize, setAnonymize] = useState(true);
  const { state, busy, start, cancel, reset } = useDownload();
  const anonId = useId();
  const noteId = useId();
  const problem = analysisRangeProblem(from, to);
  useEffect(() => {
    reset();
  }, [from, to, anonymize, reset]);
  return (
    <section className="y-card flex flex-col gap-3 p-4" aria-label="AI analysis export">
      <header>
        <h2 className="y-card-title">AI analysis export</h2>
        <p className="mt-0.5 text-[12.5px] text-muted">
          One file for an AI to read: settings, her mind at the start and the end, every step, the
          State blocks as sent, conversations, commitments, capabilities, asks, costs and KPIs.
        </p>
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          First day
          <input
            type="date"
            className="y-control"
            value={from}
            max={today}
            onChange={(e) => {
              setFrom(e.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Last day
          <input
            type="date"
            className="y-control"
            value={to}
            max={today}
            onChange={(e) => {
              setTo(e.target.value);
            }}
          />
        </label>
      </div>
      <div className="flex items-start gap-2">
        <input
          id={anonId}
          type="checkbox"
          className="mt-0.5"
          checked={anonymize}
          aria-describedby={noteId}
          onChange={(e) => {
            setAnonymize(e.target.checked);
          }}
        />
        <div>
          <label htmlFor={anonId} className="text-[13px] font-medium">
            Anonymize
          </label>
          <p id={noteId} className="text-[12px] text-muted">
            For sharing outside: person ids, names and Discord ids become stable placeholders. Turn
            it off only for a file you keep to yourself; messages and private content are in it
            either way.
          </p>
        </div>
      </div>
      {problem !== null && <p className="text-[12px] text-bad-fg">{problem}</p>}
      <div>
        <button
          type="button"
          className="y-btn"
          data-variant="primary"
          disabled={busy || problem !== null}
          onClick={() => {
            start(
              analysisExportUrl({ from, to, anonymize }),
              analysisFileName(from, to, anonymize),
            );
          }}
        >
          Download the analysis
        </button>
      </div>
      <ExportStatus state={state} onCancel={cancel} />
    </section>
  );
}
