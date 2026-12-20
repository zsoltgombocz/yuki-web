import { formatInt, formatUsd } from '../../lib/format';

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
      {usd === 0 ? '$0.000' : formatUsd(usd)}
    </span>
  );
}
