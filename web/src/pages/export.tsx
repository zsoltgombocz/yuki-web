import { useEffect, useId, useState } from 'react';
import { IconCheck, IconExport, IconShield } from '../components/icons';
import { Segmented } from '../components/kit/controls';
import { browserClock } from '../lib/clock';
import {
  EXPORT_MAX_DAYS,
  EXPORT_PRESETS,
  exportFileName,
  exportHref,
  exportPresetOf,
  exportPresetRange,
  exportProblem,
  inclusiveDays,
  type ExportPreset,
} from '../lib/export';
import { localDay } from '../lib/format';
import { useStatus } from '../lib/persona-name';
import { ExportStatus, useDownload } from '../components/download';
import { MindExportPanel } from '../components/mind-export-panel';
import { AnalysisExportPanel } from '../components/analysis-export';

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
  const { state, busy, start, cancel, reset } = useDownload();
  const epochStart = useStatus().data?.persona?.epoch?.startedAt ?? null;
  const tracesId = useId();
  const tracesNoteId = useId();
  const { from, to } = range;
  const preset: ExportPreset = custom ? 'custom' : exportPresetOf(from, to, now);
  const problem = exportProblem(from, to, today);
  const days = problem === null ? inclusiveDays(from, to) : 0;

  // A changed range or toggle starts over (a finished download's line is about the old one).
  useEffect(() => {
    reset();
  }, [from, to, traces, reset]);

  const download = (): void => {
    if (busy || problem !== null) return;
    start(exportHref(from, to, traces), exportFileName(from, to, traces));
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
          <ExportStatus state={state} onCancel={cancel} />
          <p className="text-[12px] text-subtle">
            Earlier downloads are not listed here: they are in your browser’s downloads.
          </p>
        </section>

        <section className="y-card flex flex-col gap-3 p-4" aria-label="Mind">
          <header>
            <h2 className="y-card-title">Mind</h2>
            <p className="mt-0.5 text-[12px] text-muted">
              What her mind did between two days, as its own file
            </p>
          </header>
          <MindExportPanel epochStart={epochStart} />
        </section>

        <AnalysisExportPanel now={now} />
      </div>
    </div>
  );
}
