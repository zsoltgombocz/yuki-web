import type { ReactNode } from 'react';
import { errorMessage } from '../lib/api';

/** Colour of a {@link Badge}. */
export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'accent';

/** The status meaning a legacy tone maps to (the same badge as everywhere else). */
const BADGE_TONE: Record<Tone, string> = {
  neutral: 'quiet',
  good: 'ok',
  warn: 'warn',
  bad: 'bad',
  info: 'accent',
  accent: 'accent',
};

/** A small label in the shared badge look. Its content is rendered as text. */
export function Badge({
  tone = 'neutral',
  children,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span title={title} className="y-badge" data-tone={BADGE_TONE[tone]}>
      {children}
    </span>
  );
}

/** A tone for a run outcome or status word. */
export function outcomeTone(outcome: string | null | undefined): Tone {
  const o = (outcome ?? '').toLowerCase();
  if (['ok', 'replied', 'sent', 'delivered', 'passed', 'shared', 'done', 'success'].includes(o))
    return 'good';
  if (o.includes('error') || o.includes('fail') || o === 'fatal') return 'bad';
  if (['held', 'skipped', 'timeout', 'warn', 'queued', 'not_sent', 'cancelled'].includes(o))
    return 'warn';
  if (o === 'running' || o === 'pending') return 'info';
  return 'neutral';
}

/** A titled section card. */
export function Card({
  title,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`y-card ${className ?? ''}`}>
      {(title !== undefined || actions !== undefined) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="y-card-title">{title}</h2>
          {actions}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

/** The page heading, after the design: the title, one line under it, the page's tools right. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="y-head">
      <div>
        <h1 className="y-h1">{title}</h1>
        {description !== undefined && <p className="y-sub">{description}</p>}
      </div>
      {actions !== undefined && <div className="y-tools">{actions}</div>}
    </div>
  );
}

/** A loading indicator. */
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-6 text-muted">
      <span
        className="size-4 animate-spin rounded-full border-2 border-line-strong border-t-brand"
        aria-hidden="true"
      />
      <span>{label}…</span>
    </div>
  );
}

/** Shown when a list is empty. */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong px-4 py-10 text-center text-[13px] text-muted">
      {children}
    </div>
  );
}

/** Shows an error; the message is rendered as text. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-lg border border-bad/30 bg-bad/10 px-4 py-3 text-[13px] text-fg"
    >
      <span>{errorMessage(error)}</span>
      {onRetry !== undefined && (
        <button type="button" className="y-btn" data-size="sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/** A labelled form field. */
export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1 ${className ?? ''}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** A key/value grid. Values are rendered as text. */
export function KeyValues({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A horizontal meter drawn with SVG attributes (no inline styles: CSP style-src 'self'). */
export function Meter({
  value,
  max,
  tone = 'accent',
  label,
}: {
  value: number;
  max: number;
  tone?: 'accent' | 'warn' | 'bad';
  label: string;
}) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const fill = tone === 'bad' ? 'fill-bad' : tone === 'warn' ? 'fill-warn' : 'fill-brand';
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="h-2 w-full"
      role="img"
      aria-label={label}
    >
      <rect x="0" y="0" width="100" height="6" rx="3" className="y-bar-track" />
      <rect x="0" y="0" width={ratio * 100} height="6" rx="3" className={fill} />
    </svg>
  );
}
