import { useNow } from '../lib/shell-data';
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
import { PageHeader } from '../components/ui';
import { ExportStatus, useDownload } from '../components/download';
import { MindExportPanel } from '../components/mind-export-panel';
import { AnalysisExportPanel } from '../components/analysis-export';

/**
 * Export: a day or a range of local days as one gzip JSON file (activity log, runs, logs, outreach
 * decisions, messages, memories and costs), optionally with the run traces. The download shows
 * its progress and can be cancelled; earlier downloads are not tracked here.
 */
export function ExportPage() {
  const now = useNow();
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
    <div className="y-page">
      <PageHeader
        title="Export"
        description="Download what she knows and did: a day or a range of local days as one gzip JSON file."
      />

      <section className="y-sec" aria-label="Days">
        <h2 className="y-h2">Days</h2>
        <div className="y-card y-pad flex flex-col gap-3">
          <div className="y-seg-scroll">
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
              <span className="y-d tabular-nums">{days === 1 ? '1 day' : `${days} days`}</span>
            ) : (
              <span role="alert" className="y-err text-[12.5px]">
                {problem}
              </span>
            )}
          </div>
          <p className="y-d">Local days, both included · at most {EXPORT_MAX_DAYS} per export</p>
        </div>
      </section>

      <section className="y-sec" aria-label="What to include">
        <h2 className="y-h2">What to include</h2>
        <div className="y-card">
          <div className="y-row" data-tight="true">
            <span className="text-[13px] font-medium">Always</span>
            <span className="y-d">
              Activity log, runs, logs, outreach decisions, messages, memories and costs
            </span>
          </div>
          <label className="y-row y-opt" htmlFor={tracesId}>
            <input
              id={tracesId}
              type="checkbox"
              checked={traces}
              disabled={busy}
              aria-describedby={tracesNoteId}
              onChange={(e) => {
                setTraces(e.target.checked);
              }}
            />
            <span className="text-[13px] font-medium">Include run traces</span>
            <span id={tracesNoteId} className="y-d">
              Traces hold the full prompts and replies, private DMs included, and make the file much
              larger.
            </span>
          </label>
        </div>
        <p className="y-nt">
          <IconShield aria-hidden="true" className={traces ? 'text-warn-fg' : ''} />
          <span>
            {traces
              ? 'Keep this file private: anyone who has it can read every conversation in it.'
              : 'The file holds private messages from other people. Keep it somewhere safe.'}
          </span>
        </p>
        <div className="y-line">
          <button
            type="button"
            className="y-btn"
            data-variant="primary"
            aria-busy={busy ? 'true' : undefined}
            disabled={busy || problem !== null}
            onClick={download}
          >
            {!busy &&
              (state.kind === 'done' ? (
                <IconCheck className="size-4" />
              ) : (
                <IconExport className="size-4" />
              ))}
            {busy ? 'Downloading…' : state.kind === 'done' ? 'Download again' : 'Download'}
          </button>
          <span className="y-d min-w-0">
            {problem === null ? (
              <>
                <span className="font-mono break-all">{exportFileName(from, to, traces)}</span>
                {` · ${days === 1 ? '1 day' : `${days} days`}${traces ? ', with traces' : ''}`}
              </>
            ) : (
              'Pick the days to export.'
            )}
          </span>
        </div>
        <ExportStatus state={state} onCancel={cancel} />
        <p className="y-d">
          Earlier downloads are not listed here: they are in your browser’s downloads.
        </p>
      </section>

      <section className="y-sec" aria-label="Her mind">
        <h2 className="y-h2">Her mind</h2>
        <p className="y-m">What her mind did between two days, as its own file.</p>
        <div className="y-card y-pad">
          <MindExportPanel epochStart={epochStart} />
        </div>
      </section>

      <AnalysisExportPanel now={now} />
    </div>
  );
}
