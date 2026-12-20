import { useState, type ReactNode } from 'react';
import { IconCheck, IconChevron, IconCopy } from '../icons';

/** Pretty JSON text for any value (never throws). */
export function jsonText(value: unknown): string {
  try {
    const json = JSON.stringify(value, null, 2) as string | undefined;
    return json ?? 'undefined';
  } catch {
    return String(value);
  }
}

/** `4.8 kB` for a text's size. */
export function sizeLabel(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} kB`;
}

/** A copy-to-clipboard button. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="y-btn"
      data-size="sm"
      data-variant="ghost"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setDone(true);
          },
          () => {
            setDone(false);
          },
        );
      }}
      onBlur={() => {
        setDone(false);
      }}
    >
      {done ? <IconCheck className="size-3.5" /> : <IconCopy className="size-3.5" />}
      {done ? 'Copied' : label}
    </button>
  );
}

/**
 * A collapsible block for the technical layer (context, prompts, raw JSON): closed by default,
 * with a note on the right ("5 layers · 9 820 tokens", "11.4 kB").
 */
export function Collapsible({
  title,
  note,
  defaultOpen = false,
  children,
}: {
  title: string;
  note?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="group border-b border-line last:border-b-0" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-[13px] font-medium select-none [&::-webkit-details-marker]:hidden">
        <IconChevron className="size-3.5 text-muted transition-transform group-open:rotate-90" />
        {title}
        {note !== undefined && (
          <span className="ml-auto text-[12px] font-normal text-muted">{note}</span>
        )}
      </summary>
      <div className="pb-3 pl-5">{children}</div>
    </details>
  );
}

/** Raw text in mono with a copy button (JSON, traces). The text is rendered as text. */
export function RawBlock({ text, maxChars = 20_000 }: { text: string; maxChars?: number }) {
  const [all, setAll] = useState(false);
  const long = text.length > maxChars;
  return (
    <div className="relative rounded-lg border border-line bg-sunken">
      <div className="absolute top-1.5 right-1.5">
        <CopyButton text={text} />
      </div>
      <pre className="max-h-[32rem] overflow-auto p-3 pr-20 font-mono text-[12px] leading-relaxed break-words whitespace-pre-wrap">
        {long && !all ? `${text.slice(0, maxChars)}…` : text}
      </pre>
      {long && (
        <button
          type="button"
          className="y-link m-3 mt-0 text-[12px]"
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? 'Show less' : `Show all (${text.length.toLocaleString()} characters)`}
        </button>
      )}
    </div>
  );
}
