import { useState } from 'react';
import { Link } from 'react-router';
import { formatTime } from '../lib/format';
import type { LogEvent } from '../lib/schemas';
import { JsonBlock } from './text';
import { runPath } from './turns';

const LEVEL_CLASS: Record<LogEvent['level'], string> = {
  trace: 'text-zinc-400',
  debug: 'text-zinc-500',
  info: 'text-sky-600 dark:text-sky-400',
  warn: 'text-amber-600 dark:text-amber-400',
  error: 'text-red-600 dark:text-red-400',
  fatal: 'text-red-700 font-bold dark:text-red-300',
};

function LogLine({ e }: { e: LogEvent }) {
  const [open, setOpen] = useState(false);
  const hasFields = Object.keys(e.fields).length > 0;
  return (
    <li className="border-b border-zinc-100 font-mono text-xs dark:border-zinc-800/60">
      <div className="flex items-start gap-3 px-2 py-1">
        <time dateTime={e.time} className="shrink-0 text-zinc-500 tabular-nums">
          {formatTime(e.time)}
        </time>
        <span className={`w-10 shrink-0 uppercase ${LEVEL_CLASS[e.level]}`}>{e.level}</span>
        <span className="w-28 shrink-0 truncate text-zinc-500" title={e.module ?? ''}>
          {e.module ?? '–'}
        </span>
        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{e.msg}</span>
        {e.runId !== null && (
          <Link
            to={runPath(e.runId)}
            className="shrink-0 text-accent-700 hover:underline dark:text-accent-300"
          >
            run
          </Link>
        )}
        {hasFields && (
          <button
            type="button"
            aria-expanded={open}
            className="shrink-0 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            onClick={() => {
              setOpen(!open);
            }}
          >
            {open ? 'hide' : 'fields'}
          </button>
        )}
      </div>
      {open && (
        <div className="px-2 pb-2">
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
