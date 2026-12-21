import type { ReactNode } from 'react';
import type { AdminRequest } from '../lib/persona';
import { requestBanner } from '../lib/step-up';

/**
 * The status line that follows an admin request to its end, the same under every action:
 * "Waiting for the server… · applying the persona" (violet, pulsing), "Applied ✓" (green),
 * "Refused: code expired" (red). Every part is rendered as text; it is announced politely.
 */
export function RequestStatusBanner({
  request,
  aside,
}: {
  request: Pick<AdminRequest, 'action' | 'status' | 'result' | 'resultError' | 'hint'>;
  /** Something on the right (a time, a request id). */
  aside?: ReactNode;
}) {
  const b = requestBanner(request);
  return (
    // In a narrow card the time on the right wraps under the text instead of squeezing the text
    // to a letter per line: the text keeps a minimum width, the row wraps.
    <div className="y-request flex-wrap" data-tone={b.tone} role="status" aria-live="polite">
      <span className="y-request-dot" aria-hidden="true" />
      <p className="min-w-[10rem] flex-1 break-words">
        <span className="font-semibold text-[var(--c-fg)]">{b.title}</span>
        {b.detail !== '' && <span className="text-muted"> · {b.detail}</span>}
      </p>
      {aside !== undefined && (
        <span className="ml-auto max-w-full text-[12px] text-subtle tabular-nums">{aside}</span>
      )}
    </div>
  );
}

/** The same line while a request is on its way to yuki-web (no id yet). */
export function SendingBanner({ text = 'Sending…' }: { text?: string }) {
  return (
    <div className="y-request" data-tone="run" role="status" aria-live="polite">
      <span className="y-request-dot" aria-hidden="true" />
      <p className="font-semibold text-[var(--c-fg)]">{text}</p>
    </div>
  );
}
