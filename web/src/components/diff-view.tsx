import { useState } from 'react';
import { sideBySide, unifiedDiff, type DiffLine } from '../lib/diff';
import { Segmented } from './kit/controls';
import { Badge } from './ui';

const ROW: Record<DiffLine['kind'], string> = {
  context: '',
  add: 'bg-ok/10 text-fg',
  remove: 'bg-bad/10 text-fg',
  note: 'text-muted italic',
};
const MARK: Record<DiffLine['kind'], string> = { context: ' ', add: '+', remove: '-', note: '\\' };

type Layout = 'split' | 'inline';

function LineText({ line }: { line: DiffLine }) {
  return (
    <>
      {line.kind === 'add' && <span className="sr-only">added: </span>}
      {line.kind === 'remove' && <span className="sr-only">removed: </span>}
      {line.text}
    </>
  );
}

/** One half of a side-by-side row (number, mark, text), or an empty cell. */
function Half({ line, side }: { line: DiffLine | null; side: 'old' | 'new' }) {
  if (line === null)
    return (
      <>
        <td className="bg-sunken" />
        <td className="bg-sunken" colSpan={2} />
      </>
    );
  const no = side === 'old' ? line.oldNo : line.newNo;
  return (
    <>
      <td className={`px-2 text-right text-muted select-none ${ROW[line.kind]}`}>{no ?? ''}</td>
      <td className={`select-none ${ROW[line.kind]}`} aria-hidden="true">
        {line.kind === 'context' ? ' ' : MARK[line.kind]}
      </td>
      <td className={`pr-3 break-all whitespace-pre-wrap ${ROW[line.kind]}`}>
        <LineText line={line} />
      </td>
    </>
  );
}

/**
 * The diff of one file, side by side (live on the left, the edit on the right) or inline, with
 * line numbers. `before` null is a new file, `after` null a removed one. Every line is rendered
 * as text (persona files may contain anything, including markup).
 */
export function FileDiffView({
  name,
  before,
  after,
  defaultLayout = 'split',
  labels = { before: 'Live', after: 'Your edit' },
}: {
  name: string;
  before: string | null;
  after: string | null;
  defaultLayout?: Layout;
  /** The headings of the two sides (a persona edit: live and yours; a memory: two versions). */
  labels?: { before: string; after: string };
}) {
  const [layout, setLayout] = useState<Layout>(defaultLayout);
  const diff = unifiedDiff(before ?? '', after ?? '');
  const kind = before === null ? 'new' : after === null ? 'removed' : 'changed';
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-raised px-3 py-2">
        <h3 className="font-mono text-[12.5px] font-semibold">{name}</h3>
        <Badge tone={kind === 'new' ? 'good' : kind === 'removed' ? 'bad' : 'info'}>{kind}</Badge>
        <span className="font-mono text-xs">
          <span className="text-ok-fg">+{diff.added}</span>{' '}
          <span className="text-bad-fg">−{diff.removed}</span>
        </span>
        {diff.hunks.length > 0 && (
          <span className="ml-auto">
            <Segmented<Layout>
              label={`Diff layout of ${name}`}
              value={layout}
              options={[
                { value: 'split', label: 'Side by side' },
                { value: 'inline', label: 'Inline' },
              ]}
              onChange={setLayout}
            />
          </span>
        )}
      </header>
      {diff.hunks.length === 0 ? (
        <p className="px-3 py-2 text-muted">No changes.</p>
      ) : layout === 'split' ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] table-fixed border-collapse font-mono text-xs leading-relaxed">
            <colgroup>
              <col className="w-10" />
              <col className="w-4" />
              <col />
              <col className="w-10" />
              <col className="w-4" />
              <col />
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] text-muted">
                <th scope="col" colSpan={3} className="border-b border-line px-3 py-1 font-normal">
                  {labels.before}
                </th>
                <th
                  scope="col"
                  colSpan={3}
                  className="border-b border-l border-line px-3 py-1 font-normal"
                >
                  {labels.after}
                </th>
              </tr>
            </thead>
            {diff.hunks.map((h, hi) => (
              <tbody key={hi}>
                <tr className="bg-brand-soft text-brand-fg">
                  <td colSpan={6} className="px-3 py-0.5">
                    {h.header}
                  </td>
                </tr>
                {sideBySide(h.lines).map((r, ri) => (
                  <tr key={ri}>
                    <Half line={r.left} side="old" />
                    <Half line={r.right} side="new" />
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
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
                      <LineText line={l} />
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
