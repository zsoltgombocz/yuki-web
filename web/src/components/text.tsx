import { useState } from 'react';

/*
 * Untrusted content (messages, traces, tool output, web text) is always rendered as React text
 * children, which React escapes. Nothing here uses dangerouslySetInnerHTML, builds links from
 * data, or interprets markdown.
 */

/** Pre-wrapped text, collapsed past `maxChars` with a toggle. `prose` uses the body font. */
export function TextBlock({
  text,
  maxChars = 1200,
  className,
  prose = false,
}: {
  text: string;
  maxChars?: number;
  className?: string;
  prose?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const long = text.length > maxChars;
  const shown = long && !open ? `${text.slice(0, maxChars)}…` : text;
  return (
    <div className={className}>
      <div className={prose ? 'break-words whitespace-pre-wrap' : 'pre'}>{shown}</div>
      {long && (
        <button
          type="button"
          className="mt-1 text-xs font-medium text-accent-600 hover:underline dark:text-accent-400"
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Show less' : `Show all (${text.length.toLocaleString()} characters)`}
        </button>
      )}
    </div>
  );
}

/** Any JSON value, pretty-printed as text. */
export function JsonBlock({ value, maxChars }: { value: unknown; maxChars?: number }) {
  let text: string;
  try {
    // JSON.stringify returns undefined for undefined and functions (the lib type omits it).
    const json = JSON.stringify(value, null, 2) as string | undefined;
    text = json ?? 'undefined';
  } catch {
    text = String(value);
  }
  return (
    <TextBlock
      text={text}
      {...(maxChars !== undefined ? { maxChars } : {})}
      className="rounded-md bg-zinc-50 p-2 dark:bg-zinc-950"
    />
  );
}

/** A tool argument string: pretty-printed when it is JSON, else shown as text. */
export function ArgsBlock({ text }: { text: string }) {
  let parsed: { value: unknown } | null = null;
  try {
    parsed = { value: JSON.parse(text) as unknown };
  } catch {
    parsed = null;
  }
  if (parsed !== null) return <JsonBlock value={parsed.value} />;
  return <TextBlock text={text} className="rounded-md bg-zinc-50 p-2 dark:bg-zinc-950" />;
}

/** A single-line preview of text. */
export function Preview({ text, className }: { text: string | null; className?: string }) {
  if (text === null || text === '') return <span className="text-zinc-400">–</span>;
  return (
    <span
      className={`line-clamp-2 break-words ${className ?? ''}`}
      title={text.length > 400 ? `${text.slice(0, 400)}…` : text}
    >
      {text}
    </span>
  );
}
