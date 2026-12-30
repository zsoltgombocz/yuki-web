import { useState } from 'react';
import { Link } from 'react-router';
import { formatTime } from '../lib/format';
import type { LogEvent } from '../lib/schemas';
import { JsonBlock } from './text';
import { runPath } from './turns';

const LEVEL_CLASS: Record<LogEvent['level'], string> = {
  trace: 'text-subtle',
  debug: 'text-subtle',
  info: 'text-muted',
  warn: 'y-lw',
  error: 'y-err',
  fatal: 'y-err font-bold',
};

/** The time of day of a line (`16:21:07`); the date is in its tooltip. */
function lineTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** One line: time, level, the part that wrote it, the message (with its run and its fields). */
function LogLine({ e }: { e: LogEvent }) {
  const [open, setOpen] = useState(false);
  const hasFields = Object.keys(e.fields).length > 0;
  return (
    <div role="listitem">
      <time dateTime={e.time} title={formatTime(e.time)} className="tabular-nums">
        {lineTime(e.time)}
      </time>
      <span className={LEVEL_CLASS[e.level]}>{e.level}</span>
      <span className="truncate" title={e.module ?? ''}>
        {e.module ?? '–'}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap max-md:col-span-full">
        {e.msg}
        {e.runId !== null && (
          <>
            {' '}
            <Link to={runPath(e.runId)} className="y-link" title={`Jump to run ${e.runId}`}>
              Open the run
            </Link>
          </>
        )}
        {hasFields && (
          <>
            {' '}
            <button
              type="button"
              aria-expanded={open}
              className="text-subtle underline-offset-2 hover:text-fg hover:underline"
              onClick={() => {
                setOpen(!open);
              }}
            >
              {open ? 'hide' : 'fields'}
            </button>
          </>
        )}
      </span>
      {open && (
        <div className="col-span-full pb-1">
          <JsonBlock value={{ lane: e.lane, eventId: e.eventId, ...e.fields }} />
        </div>
      )}
    </div>
  );
}

/** Log store events, one line each. Messages and fields are rendered as text. */
export function LogList({ items }: { items: LogEvent[] }) {
  return (
    <div className="y-log py-1.5" role="list">
      {items.map((e) => (
        <LogLine key={e.id} e={e} />
      ))}
    </div>
  );
}
