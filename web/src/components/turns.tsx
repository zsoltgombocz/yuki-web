import { Link } from 'react-router';
import { formatDuration, formatTime, formatUsd } from '../lib/format';
import type { TurnSummary } from '../lib/schemas';
import { Preview } from './text';
import { Badge, outcomeTone } from './ui';

/** A path to a run's detail page (the id is encoded; it never becomes a scheme or host). */
export function runPath(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}`;
}

/** The runs list. Every value is rendered as text. */
export function TurnsTable({ items }: { items: TurnSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Kind</th>
            <th scope="col">Lane / person</th>
            <th scope="col">Question → reply</th>
            <th scope="col">Outcome</th>
            <th scope="col" className="text-right">
              Latency
            </th>
            <th scope="col" className="text-right">
              Cost
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.runId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
              <td className="whitespace-nowrap">
                <Link
                  to={runPath(t.runId)}
                  className="font-medium text-accent-700 hover:underline dark:text-accent-300"
                >
                  {formatTime(t.startedAt)}
                </Link>
              </td>
              <td>
                <Badge tone={t.kind === 'chat' ? 'accent' : 'neutral'}>{t.kind}</Badge>
              </td>
              <td className="max-w-48">
                <div className="truncate" title={t.lane ?? ''}>
                  {t.laneName}
                </div>
                {t.person !== null && (
                  <div className="truncate text-xs text-zinc-500">{t.person}</div>
                )}
              </td>
              <td className="max-w-md min-w-64">
                <Preview text={t.question} className="text-zinc-600 dark:text-zinc-400" />
                {t.reply !== null && <Preview text={t.reply} />}
                {t.error !== null && (
                  <Preview text={t.error} className="text-red-600 dark:text-red-400" />
                )}
              </td>
              <td>
                <div className="flex flex-wrap gap-1">
                  <Badge tone={outcomeTone(t.outcome)}>{t.outcome}</Badge>
                  {t.fallback && <Badge tone="warn">fallback</Badge>}
                  {t.tools.filter((x) => !x.ok).length > 0 && <Badge tone="bad">tool failed</Badge>}
                </div>
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">
                {formatDuration(t.latencyMs)}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">{formatUsd(t.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
