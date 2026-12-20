import { formatInt } from '../../lib/format';

/** A model cost with three decimals (four below a tenth of a cent): `$0.004`, `$0.032`, `$1.20`. */
export function costText(usd: number): string {
  if (usd === 0) return '$0.000';
  const a = Math.abs(usd);
  const digits = a >= 1 ? 2 : a >= 0.001 ? 3 : 4;
  return '$' + usd.toFixed(digits);
}

/**
 * A model cost (`$0.0042`), tabular, with a tooltip of the model and tokens when known. Zero reads
 * `$0.000` so a column of costs lines up; a missing cost is a dash.
 */
export function Cost({
  usd,
  model,
  inputTokens,
  outputTokens,
  className,
}: {
  usd: number | null;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  className?: string;
}) {
  if (usd === null) return <span className={`text-subtle ${className ?? ''}`}>—</span>;
  const parts: string[] = [];
  if (model !== undefined && model !== null && model !== '') parts.push(model);
  if (inputTokens !== undefined && outputTokens !== undefined)
    parts.push(`${formatInt(inputTokens)} in / ${formatInt(outputTokens)} out`);
  return (
    <span
      className={`tabular-nums ${parts.length > 0 ? 'cursor-help underline decoration-line-strong decoration-dotted underline-offset-4' : ''} ${className ?? ''}`}
      title={parts.length > 0 ? parts.join(' · ') : undefined}
    >
      {costText(usd)}
    </span>
  );
}
