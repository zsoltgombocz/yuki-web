import { useState } from 'react';
import { Link } from 'react-router';
import type { AttentionItem } from '../lib/attention';
import { IconAlert, IconChevron, IconClose, IconXCircle } from './icons';

/**
 * The thin strip under the top bar, shown only when something is wrong (daemon offline, budget
 * exceeded, backup failed, heartbeats unbalanced). One item at a time with "1 of 3" and a link to
 * its cause; dismissing hides it until the page is reloaded.
 */
export function AlertStrip({ items }: { items: readonly AttentionItem[] }) {
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const [index, setIndex] = useState(0);
  const shown = items.filter((i) => !dismissed.includes(i.key));
  if (shown.length === 0) return null;
  const at = Math.min(index, shown.length - 1);
  const item = shown[at];
  if (item === undefined) return null;
  return (
    <div className="y-alert-strip" data-tone={item.tone === 'bad' ? 'bad' : 'warn'} role="alert">
      {item.tone === 'bad' ? (
        <IconXCircle className="size-4 shrink-0 text-bad-fg" />
      ) : (
        <IconAlert className="size-4 shrink-0 text-warn-fg" />
      )}
      <span className="min-w-0 truncate">
        <span className="font-medium">{item.title}</span>
        <span className="text-muted"> — {item.detail}</span>
      </span>
      <Link
        to={item.to}
        className={`shrink-0 font-semibold whitespace-nowrap hover:underline ${item.tone === 'bad' ? 'text-bad-fg' : 'text-warn-fg'}`}
      >
        {item.action} →
      </Link>
      <span className="ml-auto flex shrink-0 items-center gap-1 text-[12px] text-muted">
        {shown.length > 1 && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-control-hover"
            aria-label="Next alert"
            onClick={() => {
              setIndex((at + 1) % shown.length);
            }}
          >
            {at + 1} of {shown.length}
            <IconChevron className="size-3" />
          </button>
        )}
        <button
          type="button"
          className="inline-flex size-6 items-center justify-center rounded hover:bg-control-hover"
          aria-label="Dismiss this alert"
          onClick={() => {
            setDismissed([...dismissed, item.key]);
          }}
        >
          <IconClose className="size-3.5" />
        </button>
      </span>
    </div>
  );
}
