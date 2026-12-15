import type { ReactNode } from 'react';
import { errorMessage } from '../lib/api';

/** Colour of a {@link Badge}. */
export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'accent';

const TONES: Record<Tone, string> = {
  neutral:
    'bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700',
  good: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900',
  warn: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900',
  bad: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-950 dark:text-red-300 dark:ring-red-900',
  info: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:ring-sky-900',
  accent:
    'bg-accent-50 text-accent-700 ring-accent-200 dark:bg-accent-900/40 dark:text-accent-200 dark:ring-accent-900',
};

/** A small label. Its content is rendered as text. */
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
    <span
      title={title}
      className={`inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}
    >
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
    <section className={`card ${className ?? ''}`}>
      {(title !== undefined || actions !== undefined) && (
        <header className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

/** The page heading. */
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
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description !== undefined && (
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">{description}</p>
        )}
      </div>
      {actions}
    </div>
  );
}

/** A loading indicator. */
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-6 text-zinc-500">
      <span
        className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-accent-500"
        aria-hidden="true"
      />
      <span>{label}…</span>
    </div>
  );
}

/** Shown when a list is empty. */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-10 text-center text-zinc-500 dark:border-zinc-700">
      {children}
    </div>
  );
}

/** Shows an error; the message is rendered as text. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
    >
      <span>{errorMessage(error)}</span>
      {onRetry !== undefined && (
        <button type="button" className="btn" onClick={onRetry}>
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
          <dt className="text-zinc-500 dark:text-zinc-400">{k}</dt>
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
  const fill =
    tone === 'bad' ? 'fill-red-500' : tone === 'warn' ? 'fill-amber-500' : 'fill-accent-500';
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="h-2 w-full"
      role="img"
      aria-label={label}
    >
      <rect
        x="0"
        y="0"
        width="100"
        height="6"
        rx="3"
        className="fill-zinc-200 dark:fill-zinc-800"
      />
      <rect x="0" y="0" width={ratio * 100} height="6" rx="3" className={fill} />
    </svg>
  );
}
