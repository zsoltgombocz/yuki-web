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
    <div className="flex flex-col gap-7">
      <div role="note" className="y-request" data-tone="warn">
        <span className="y-request-dot" aria-hidden="true" />
        <Badge tone="warn">unblinded</Badge>
        <span className="text-fg">
          The variants behind the labels are shown now. Changing a ranking later changes these
          results.
        </span>
      </div>
      <section className="y-sec" aria-label="How each variant did">
        <h2 className="y-h2">How each variant did</h2>
        <div className="y-card overflow-x-auto">
          <table className="y-tbl" data-stack="true">
            <thead>
              <tr>
                <th scope="col">Variant</th>
                <th scope="col" className="y-num-c">
                  Avg rank
                </th>
                <th scope="col" className="y-num-c">
                  Wins
                </th>
                <th scope="col" className="y-num-c">
                  Situations
                </th>
                <th scope="col" className="y-num-c">
                  Avg chars
                </th>
                <th scope="col" className="y-num-c">
                  Asks about you
                </th>
                <th scope="col" className="y-num-c">
                  New topic
                </th>
              </tr>
            </thead>
            <tbody>
              {results.variants.map((v) => (
                <tr key={v.variant}>
                  <th scope="row">
                    <div className="font-mono text-[13px] font-semibold">{v.variant}</div>
                    {v.model !== null && <div className="y-d">{v.model}</div>}
                  </th>
                  <td className="y-num-c" data-l="Avg rank">
                    {v.avgRank.toFixed(2)}
                  </td>
                  <td className="y-num-c" data-l="Wins">
                    {v.wins}
                  </td>
                  <td className="y-num-c" data-l="Situations">
                    {v.situations}
                  </td>
                  <td className="y-num-c" data-l="Avg chars">
                    {v.avgChars === null ? '–' : Math.round(v.avgChars)}
                  </td>
                  <td className="y-num-c" data-l="Asks about you">
                    {formatShare(v.askShare)}
                  </td>
                  <td className="y-num-c" data-l="New topic">
                    {formatShare(v.newTopicShare)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="y-d">
          Avg rank: 1 is best. Wins: situations where one of its replies was ranked first. “Asks
          about you” and “new topic” are the share of its replies a classifier judged so.
        </p>
      </section>
      <section className="y-sec" aria-label="Rankings per situation">
        <h2 className="y-h2">
          Per situation <span className="y-h2-n">{results.situations.length}</span>
        </h2>
        <ol className="y-card">
          {results.situations.map((s, i) => (
            <li key={s.id} className="y-row">
              <div className="y-d flex flex-wrap items-center gap-2">
                <span>Situation {i + 1}</span>
                {(s.date !== null || s.time !== null) && (
                  <span>{[s.date, s.time].filter((x) => x !== null).join(' ')}</span>
                )}
              </div>
              <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{s.turn}</p>
              <ol className="y-line">
                {s.order.map((o) => (
                  <li key={o.label} className="flex items-center gap-1.5 text-[12.5px]">
                    <span className="font-semibold tabular-nums">{o.rank}.</span>
                    <Badge tone={o.rank === 1 ? 'good' : 'neutral'}>{o.label}</Badge>
                    <span className="font-mono">{o.variant}</span>
                    {o.sample > 0 && <span className="text-subtle">#{o.sample + 1}</span>}
                  </li>
                ))}
              </ol>
              {s.note !== null && <p className="y-m">Note: {s.note}</p>}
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
    <table className="y-tbl" data-stack="true">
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
              <th scope="row" className="whitespace-nowrap">
                {formatDateTime(r.createdAt)}
              </th>
              <td className="whitespace-nowrap" data-l="Span">
                {r.params === null ? '–' : `${r.params.from} – ${r.params.to.slice(11)}`}
              </td>
              <td data-l="Variants">
                {r.params === null ? (
                  '–'
                ) : (
                  <span className="font-mono text-[12.5px]" title={r.params.variants.join(', ')}>
                    {r.params.variants.length} × {r.params.samples}
                    {r.params.personaFiles.length > 0 ? ' · edited persona' : ''}
                  </span>
                )}
              </td>
              <td data-l="Status">
                <RequestStatusBadge status={r.status} />
                {r.result !== null && r.status !== 'applied' && r.status !== 'running' && (
                  <div className="y-d">{r.result.message}</div>
                )}
                {r.hint !== null && <div className="y-lw text-[12px]">{r.hint}</div>}
              </td>
              <td className="tabular-nums" data-l="Cost">
                {cost !== undefined ? formatUsd(cost) : '–'}
                {r.params !== null && <div className="y-d">cap {formatUsd(r.params.maxUsd)}</div>}
              </td>
              <td className="tabular-nums" data-l="Rated">
                {r.report === null ? (
                  r.reportError !== null ? (
                    <span className="y-err text-[12px]">{r.reportError.message}</span>
                  ) : (
                    '–'
                  )
                ) : (
                  `${String(r.rated)} / ${String(r.report.situations)}`
                )}
              </td>
              <td className="whitespace-nowrap md:text-right">
                {r.report !== null && (
                  <div className="flex gap-2 md:justify-end">
                    <Link to={to} className="y-btn" data-size="sm">
                      Rate
                    </Link>
                    {r.rated === r.report.situations && (
                      <Link to={`${to}?view=results`} className="y-btn" data-size="sm">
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

/** The three steps of the voicelab, the current one in bold and the ones before it done. */
export function VoicelabSteps({ step }: { step: 1 | 2 | 3 }) {
  const steps = ['1. Choose', '2. Rate', '3. See which did best'];
  return (
    <ol className="y-steps" aria-label="Steps">
      {steps.map((label, i) =>
        i + 1 === step ? (
          <li key={label} aria-current="step">
            <b>{label}</b>
          </li>
        ) : (
          <li key={label} data-done={i + 1 < step ? 'true' : undefined}>
            {label}
          </li>
        ),
      )}
    </ol>
  );
}
