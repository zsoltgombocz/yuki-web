import { statusTone, wordLabel, type StatusTone } from '../../lib/runs';

/**
 * The status badge used on every page: a dot and a word on a tinted pill, in one of five meanings
 * (ok, warning, failed, running with a pulse, skipped/quiet). Pass `word` to derive the meaning
 * from an API word, or `tone` and `label` directly. The label is rendered as text.
 */
export function StatusBadge({
  word,
  tone,
  label,
  title,
}: {
  word?: string | null;
  tone?: StatusTone;
  label?: string;
  title?: string;
}) {
  const t = tone ?? statusTone(word);
  const text = label ?? (word !== undefined && word !== null ? wordLabel(word) : t);
  return (
    <span className="y-badge" data-tone={t} title={title}>
      {text}
    </span>
  );
}
