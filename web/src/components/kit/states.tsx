import type { ReactNode } from 'react';
import { errorMessage } from '../../lib/api';

/*
 * The states every list shares, after the design: grey bars while it loads, a card that says
 * what did not load (with Try again), and an empty card with what it means and what to do.
 */

/** Widths of the grey bars, in turn (a short line, a long one, a middle one). */
const WIDTHS = ['1', '2', '3'] as const;

/**
 * Rows of grey bars in a card while a list loads. Screen readers hear "Loading …" once (the
 * `label`), not every bar.
 */
export function SkeletonRows({
  rows = 3,
  lines = 2,
  tight = false,
  label,
  card = true,
}: {
  rows?: number;
  /** Bars per row. */
  lines?: number;
  tight?: boolean;
  /** What loads, for screen readers ("Loading the commitments"). */
  label: string;
  /** In a card of its own (false: inside a card the caller draws). */
  card?: boolean;
}) {
  const body = Array.from({ length: rows }, (_, r) => (
    <div key={r} className="y-row y-skr" data-tight={tight ? 'true' : undefined}>
      {Array.from({ length: lines }, (_, l) => (
        <span key={l} className="y-sk" data-w={WIDTHS[(r + l) % WIDTHS.length]} />
      ))}
    </div>
  ));
  return (
    <div className={card ? 'y-card' : undefined} role="status" aria-label={label}>
      {body}
    </div>
  );
}

/**
 * A part of the page that did not load: what it was, why (the error's message), and Try again.
 */
export function LoadFailed({
  what,
  error,
  onRetry,
}: {
  /** What did not load, as the title says it ("Her mind", "The posts"). */
  what: string;
  error: unknown;
  onRetry?: () => void;
}) {
  return (
    <div className="y-card y-fail" role="alert">
      <p className="y-t">{what} did not load</p>
      <p className="y-m">{errorMessage(error)}</p>
      {onRetry !== undefined && (
        <button type="button" className="y-btn" data-variant="primary" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** An empty list: an icon, what it means and what to do (optional), in a card. */
export function EmptyCard({
  title,
  children,
  icon,
  action,
}: {
  title: string;
  children?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="y-card y-empty">
      {icon !== undefined && <span className="text-subtle">{icon}</span>}
      <p className="y-t">{title}</p>
      {children !== undefined && <p className="y-m">{children}</p>}
      {action}
    </div>
  );
}

/** "Itch 4 of 5": five bars, the first `level` lit. */
export function Itch({ level, of = 5 }: { level: number; of?: number }) {
  const on = Math.max(0, Math.min(of, Math.round(level)));
  return (
    <span className="y-itch" role="img" aria-label={`Itch ${String(on)} of ${String(of)}`}>
      {Array.from({ length: of }, (_, i) => (
        <u key={i} data-on={i < on ? 'true' : undefined} />
      ))}
    </span>
  );
}
