import { useState } from 'react';
import { Link } from 'react-router';
import { formatTime } from '../lib/format';
import type { LogEvent } from '../lib/schemas';
import { JsonBlock } from './text';
import { runPath } from './turns';

const LEVEL_CLASS: Record<LogEvent['level'], string> = {
  trace: 'text-muted',
  debug: 'text-muted',
  info: 'text-brand-fg',
  warn: 'text-warn-fg',
  error: 'text-bad-fg',
  fatal: 'text-bad-fg font-bold ',
};

function LogLine({ e }: { e: LogEvent }) {
  const [open, setOpen] = useState(false);
  const hasFields = Object.keys(e.fields).length > 0;
  return (
    <li className="border-b border-line font-mono text-xs last:border-b-0 hover:bg-hover">
      <div className="flex items-start gap-3 px-4 py-1.5">
        <time dateTime={e.time} className="shrink-0 text-muted tabular-nums">
          {formatTime(e.time)}
        </time>
        <span className={`w-10 shrink-0 uppercase ${LEVEL_CLASS[e.level]}`}>{e.level}</span>
        <span className="w-28 shrink-0 truncate text-muted" title={e.module ?? ''}>
          {e.module ?? '–'}
        </span>
        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{e.msg}</span>
        {e.runId !== null && (
          <Link
            to={runPath(e.runId)}
            className="shrink-0 text-brand-fg hover:underline"
            title={`Jump to run ${e.runId}`}
          >
            run →
          </Link>
        )}
        {hasFields && (
          <button
            type="button"
            aria-expanded={open}
            className="shrink-0 text-muted hover:text-fg"
            onClick={() => {
              setOpen(!open);
            }}
          >
            {open ? 'hide' : 'fields'}
          </button>
        )}
      </div>
      {open && (
        <div className="px-4 pb-2">
          <JsonBlock value={{ lane: e.lane, eventId: e.eventId, ...e.fields }} />
        </div>
      )}
    </li>
  );
}

/** Log store events. Messages and fields are rendered as text. */
export function LogList({ items }: { items: LogEvent[] }) {
  return (
    <ol>
      {items.map((e) => (
        <LogLine key={e.id} e={e} />
      ))}
    </ol>
  );
}
