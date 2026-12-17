import { Link } from 'react-router';
import { formatDateTime, formatUsd } from '../lib/format';
import { formatShare, type VoicelabResults, type VoicelabRun } from '../lib/voicelab';
import { RequestStatusBadge } from './admin-requests';
import { Badge } from './ui';

/**
 * The unblinded results of a fully rated run: per variant the average rank (1 = best), wins and
 * the reply metrics, then each situation's ranking with the variants. Every value is text.
 */
export function ResultsView({ results }: { results: VoicelabResults }) {
  return (
    <div className="flex flex-col gap-4">
      <div
        role="note"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
      >
        <Badge tone="warn">unblinded</Badge>
        <span>
          The variants behind the labels are shown now. Changing a ranking later changes these
          results.
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Variant</th>
              <th scope="col">Avg rank</th>
              <th scope="col">Wins</th>
              <th scope="col">Situations</th>
              <th scope="col">Avg chars</th>
              <th scope="col">Asks about you</th>
              <th scope="col">New topic</th>
            </tr>
          </thead>
          <tbody>
            {results.variants.map((v) => (
              <tr key={v.variant}>
                <td>
                  <div className="font-mono text-xs font-semibold">{v.variant}</div>
                  {v.model !== null && <div className="text-xs text-zinc-500">{v.model}</div>}
                </td>
                <td className="tabular-nums">{v.avgRank.toFixed(2)}</td>
                <td className="tabular-nums">{v.wins}</td>
                <td className="tabular-nums">{v.situations}</td>
                <td className="tabular-nums">
                  {v.avgChars === null ? '–' : Math.round(v.avgChars)}
                </td>
                <td className="tabular-nums">{formatShare(v.askShare)}</td>
                <td className="tabular-nums">{formatShare(v.newTopicShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">
        Avg rank: 1 is best. Wins: situations where one of its replies was ranked first. “Asks about
        you” and “new topic” are the share of its replies a classifier judged so.
      </p>
      <section className="flex flex-col gap-2" aria-label="Rankings per situation">
        <h3 className="text-sm font-semibold">Per situation</h3>
        <ol className="flex flex-col gap-2">
          {results.situations.map((s, i) => (
            <li key={s.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <span>Situation {i + 1}</span>
                {(s.date !== null || s.time !== null) && (
                  <span>{[s.date, s.time].filter((x) => x !== null).join(' ')}</span>
                )}
              </div>
              <p className="pre mb-2 font-sans text-sm">{s.turn}</p>
              <ol className="flex flex-wrap gap-2">
                {s.order.map((o) => (
                  <li key={o.label} className="flex items-center gap-1 text-xs">
                    <span className="font-semibold tabular-nums">{o.rank}.</span>
                    <Badge tone={o.rank === 1 ? 'good' : 'neutral'}>{o.label}</Badge>
                    <span className="font-mono">{o.variant}</span>
                    {o.sample > 0 && <span className="text-zinc-500">#{o.sample + 1}</span>}
                  </li>
                ))}
              </ol>
              {s.note !== null && (
                <p className="mt-2 text-zinc-600 dark:text-zinc-400">Note: {s.note}</p>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** Recent voicelab runs: status, span, variants, cost and how many situations are rated. */
export function VoicelabRunsTable({ items }: { items: VoicelabRun[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Started</th>
          <th scope="col">Span</th>
          <th scope="col">Variants</th>
          <th scope="col">Status</th>
          <th scope="col">Cost</th>
          <th scope="col">Rated</th>
          <th scope="col">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((r) => {
          const cost = r.result?.voicelab?.costUsd;
          const to = `/voicelab/runs/${encodeURIComponent(r.id)}`;
          return (
            <tr key={r.id}>
              <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
              <td className="whitespace-nowrap">
                {r.params === null ? '–' : `${r.params.from} – ${r.params.to.slice(11)}`}
              </td>
              <td>
                {r.params === null ? (
                  '–'
                ) : (
                  <span className="font-mono text-xs" title={r.params.variants.join(', ')}>
                    {r.params.variants.length} × {r.params.samples}
                    {r.params.personaFiles.length > 0 ? ' · edited persona' : ''}
                  </span>
                )}
              </td>
              <td>
                <RequestStatusBadge status={r.status} />
                {r.result !== null && r.status !== 'applied' && r.status !== 'running' && (
                  <div className="text-xs text-zinc-500">{r.result.message}</div>
                )}
                {r.hint !== null && (
                  <div className="text-xs text-amber-700 dark:text-amber-300">{r.hint}</div>
                )}
              </td>
              <td className="tabular-nums">
                {cost !== undefined ? formatUsd(cost) : '–'}
                {r.params !== null && (
                  <div className="text-xs text-zinc-500">cap {formatUsd(r.params.maxUsd)}</div>
                )}
              </td>
              <td className="tabular-nums">
                {r.report === null ? (
                  r.reportError !== null ? (
                    <span className="text-xs text-red-700 dark:text-red-300">
                      {r.reportError.message}
                    </span>
                  ) : (
                    '–'
                  )
                ) : (
                  `${String(r.rated)} / ${String(r.report.situations)}`
                )}
              </td>
              <td className="whitespace-nowrap text-right">
                {r.report !== null && (
                  <div className="flex justify-end gap-2">
                    <Link to={to} className="btn px-2 py-1 text-xs">
                      Rate
                    </Link>
                    {r.rated === r.report.situations && (
                      <Link to={`${to}?view=results`} className="btn px-2 py-1 text-xs">
                        Results
                      </Link>
                    )}
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
