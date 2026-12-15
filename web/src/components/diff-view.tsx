import { unifiedDiff, type DiffLine } from '../lib/diff';
import { Badge } from './ui';

const ROW: Record<DiffLine['kind'], string> = {
  context: '',
  add: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200',
  remove: 'bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200',
  note: 'text-zinc-500 italic',
};
const MARK: Record<DiffLine['kind'], string> = { context: ' ', add: '+', remove: '-', note: '\\' };

/**
 * The unified diff of one file. `before` null is a new file, `after` null a removed one.
 * Every line is rendered as text (persona files may contain anything, including markup).
 */
export function FileDiffView({
  name,
  before,
  after,
}: {
  name: string;
  before: string | null;
  after: string | null;
}) {
  const diff = unifiedDiff(before ?? '', after ?? '');
  const kind = before === null ? 'new' : after === null ? 'removed' : 'changed';
  return (
    <section className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="font-mono text-xs font-semibold">{name}</h3>
        <Badge tone={kind === 'new' ? 'good' : kind === 'removed' ? 'bad' : 'info'}>{kind}</Badge>
        <span className="ml-auto font-mono text-xs">
          <span className="text-emerald-700 dark:text-emerald-400">+{diff.added}</span>{' '}
          <span className="text-red-700 dark:text-red-400">−{diff.removed}</span>
        </span>
      </header>
      {diff.hunks.length === 0 ? (
        <p className="px-3 py-2 text-zinc-500">No changes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-xs leading-relaxed">
            {diff.hunks.map((h, hi) => (
              <tbody key={hi}>
                <tr className="bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                  <td colSpan={4} className="px-3 py-0.5">
                    {h.header}
                  </td>
                </tr>
                {h.lines.map((l, li) => (
                  <tr key={li} className={ROW[l.kind]}>
                    <td className="w-10 px-2 text-right text-zinc-400 select-none">
                      {l.oldNo ?? ''}
                    </td>
                    <td className="w-10 px-2 text-right text-zinc-400 select-none">
                      {l.newNo ?? ''}
                    </td>
                    <td className="w-4 select-none" aria-hidden="true">
                      {MARK[l.kind]}
                    </td>
                    <td className="pr-3 break-all whitespace-pre-wrap">
                      {l.kind === 'add' && <span className="sr-only">added: </span>}
                      {l.kind === 'remove' && <span className="sr-only">removed: </span>}
                      {l.text}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}
