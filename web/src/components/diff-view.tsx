import { unifiedDiff, type DiffLine } from '../lib/diff';
import { Badge } from './ui';

const ROW: Record<DiffLine['kind'], string> = {
  context: '',
  add: 'bg-ok/10 text-fg',
  remove: 'bg-bad/10 text-fg',
  note: 'text-muted italic',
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
    <section className="overflow-hidden rounded-lg border border-line">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-raised px-3 py-2">
        <h3 className="font-mono text-xs font-semibold">{name}</h3>
        <Badge tone={kind === 'new' ? 'good' : kind === 'removed' ? 'bad' : 'info'}>{kind}</Badge>
        <span className="ml-auto font-mono text-xs">
          <span className="text-ok-fg">+{diff.added}</span>{' '}
          <span className="text-bad-fg">−{diff.removed}</span>
        </span>
      </header>
      {diff.hunks.length === 0 ? (
        <p className="px-3 py-2 text-muted">No changes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-xs leading-relaxed">
            {diff.hunks.map((h, hi) => (
              <tbody key={hi}>
                <tr className="bg-brand-soft text-brand-fg">
                  <td colSpan={4} className="px-3 py-0.5">
                    {h.header}
                  </td>
                </tr>
                {h.lines.map((l, li) => (
                  <tr key={li} className={ROW[l.kind]}>
                    <td className="w-10 px-2 text-right text-muted select-none">{l.oldNo ?? ''}</td>
                    <td className="w-10 px-2 text-right text-muted select-none">{l.newNo ?? ''}</td>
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
