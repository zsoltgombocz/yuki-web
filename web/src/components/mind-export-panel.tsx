import { useNow } from '../lib/shell-data';
import { useEffect, useId, useRef, useState } from 'react';
import { ExportStatus, useDownload } from './download';
import { IconCheck, IconExport } from './icons';
import { Segmented } from './kit/controls';
import { browserClock } from '../lib/clock';
import { EXPORT_MAX_DAYS, inclusiveDays } from '../lib/export';
import { localDay } from '../lib/format';
import {
  mindExportErrorMessage,
  mindExportFileName,
  mindExportHref,
  mindExportPresetOf,
  mindExportPresets,
  mindExportProblem,
  mindExportRange,
  type MindExportPreset,
} from '../lib/mind-export';

/**
 * The mind export's range picker and download, used in the Mind page's toolbar and on the Export
 * page. `epochStart` is the active persona epoch's start (an ISO time) when there is one: it adds
 * the "This epoch" pick.
 */
export function MindExportPanel({ epochStart }: { epochStart: string | null }) {
  const now = useNow();
  const today = localDay(new Date(now));
  const [range, setRange] = useState(() => mindExportRange('7d', now));
  const [custom, setCustom] = useState(false);
  const { state, busy, start, cancel, reset } = useDownload(mindExportErrorMessage);
  const { from, to } = range;
  const preset: MindExportPreset = custom
    ? 'custom'
    : mindExportPresetOf(from, to, now, epochStart);
  const problem = mindExportProblem(from, to, today);
  const days = problem === null ? inclusiveDays(from, to) : 0;
  const fileName = mindExportFileName(from, to);

  // A changed range starts over (a finished download's line is about the old one).
  useEffect(() => {
    reset();
  }, [from, to, reset]);

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <Segmented<MindExportPreset>
          label="Days of her mind to export"
          value={preset}
          options={mindExportPresets(epochStart)}
          onChange={(v) => {
            if (v === 'custom') {
              setCustom(true);
              return;
            }
            setCustom(false);
            setRange(mindExportRange(v, browserClock.now(), epochStart));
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
      <p className="text-[12.5px] text-muted">
        One gzip JSON file for analysis: her mind’s graph at the start and at the end, every node’s
        history and itch over time, the events, thoughts, research runs with their cost, and the
        thought ticks per day. Local days, both included, at most {EXPORT_MAX_DAYS}. Private
        compartments are included with their labels: keep the file private.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 font-mono text-[12px] break-all text-fg">
          {problem === null ? fileName : ''}
        </p>
        <button
          type="button"
          className="y-btn"
          data-variant="primary"
          disabled={busy || problem !== null}
          onClick={() => {
            if (busy || problem !== null) return;
            start(mindExportHref(from, to), fileName);
          }}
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
    </div>
  );
}

/** The export panel's width in pixels (28rem). */
const PANEL_PX = 448;

/**
 * Which edge of the button the panel hangs from: its right edge when the panel fits to the left
 * of it, otherwise its left edge (a button at the start of a wrapped toolbar row would push the
 * panel under the sidebar).
 */
export function panelAlign(
  button: { left: number; right: number },
  viewport: number,
): 'left' | 'right' {
  if (button.right - PANEL_PX >= 16) return 'right';
  return button.left + PANEL_PX <= viewport - 16 ? 'left' : 'right';
}

/**
 * The Mind page's "Export" toolbar button with the panel under it. The panel stays mounted while
 * closed, so a running download goes on; a click outside or Escape closes it.
 */
export function MindExportButton({ epochStart }: { epochStart: string | null }) {
  const [open, setOpen] = useState(false);
  /** Which edge of the button the panel hangs from: the side with room for it. */
  const [align, setAlign] = useState<'left' | 'right'>('right');
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (box.current !== null && e.target instanceof Node && !box.current.contains(e.target))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={box} className={`relative ${open ? 'z-50' : ''}`}>
      <button
        type="button"
        className="y-btn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          const rect = box.current?.getBoundingClientRect();
          if (rect !== undefined) setAlign(panelAlign(rect, window.innerWidth));
          setOpen((o) => !o);
        }}
      >
        <IconExport className="size-4" />
        Export
      </button>
      <div
        id={panelId}
        role="dialog"
        aria-label="Export her mind"
        hidden={!open}
        className={`y-menu ${align === 'right' ? 'right-0' : 'left-0'} w-[min(28rem,calc(100vw-2rem))] p-4`}
      >
        <h2 className="y-card-title mb-3">Export her mind</h2>
        <MindExportPanel epochStart={epochStart} />
      </div>
    </div>
  );
}
