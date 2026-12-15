import { formatInt, formatUsd } from '../lib/format';
import type { Budget, CostItem } from '../lib/schemas';
import { Badge, Meter } from './ui';

/** Today's spend against the daily budget. */
export function BudgetView({ budget }: { budget: Budget }) {
  const ratio = budget.dailyUsd > 0 ? budget.spentUsd / budget.dailyUsd : 0;
  const tone = ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'accent';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tabular-nums">{formatUsd(budget.spentUsd)}</span>
        <span className="text-zinc-500">
          of {formatUsd(budget.dailyUsd)} today ({budget.day})
        </span>
      </div>
      <Meter
        value={budget.spentUsd}
        max={budget.dailyUsd}
        tone={tone}
        label={`Spent ${Math.round(ratio * 100)}% of the daily budget`}
      />
      <div>
        <Badge tone={budget.level === 'ok' || budget.level === 'normal' ? 'good' : 'warn'}>
          budget level: {budget.level}
        </Badge>
      </div>
    </div>
  );
}

interface DayGroup {
  day: string;
  total: number;
  calls: number;
  roles: {
    role: string;
    costUsd: number;
    calls: number;
    failed: number;
    tokens: number;
    models: string[];
  }[];
}

/** Groups cost rows by day and role (models merged under their role). */
export function groupCosts(items: CostItem[]): DayGroup[] {
  const days = new Map<string, DayGroup>();
  for (const it of items) {
    let g = days.get(it.day);
    if (g === undefined) {
      g = { day: it.day, total: 0, calls: 0, roles: [] };
      days.set(it.day, g);
    }
    g.total += it.costUsd;
    g.calls += it.calls;
    let r = g.roles.find((x) => x.role === it.role);
    if (r === undefined) {
      r = { role: it.role, costUsd: 0, calls: 0, failed: 0, tokens: 0, models: [] };
      g.roles.push(r);
    }
    r.costUsd += it.costUsd;
    r.calls += it.calls;
    r.failed += it.failedCalls;
    r.tokens += it.inputTokens + it.outputTokens;
    if (!r.models.includes(it.model)) r.models.push(it.model);
  }
  const out = [...days.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  for (const g of out) g.roles.sort((a, b) => b.costUsd - a.costUsd);
  return out;
}

/** Spend per day and role, each day against the daily budget. */
export function CostsByDay({ items, dailyUsd }: { items: CostItem[]; dailyUsd: number }) {
  const groups = groupCosts(items);
  return (
    <ol className="flex flex-col gap-4">
      {groups.map((g) => (
        <li key={g.day} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="font-medium">{g.day}</span>
            <span className="tabular-nums">
              {formatUsd(g.total)}{' '}
              <span className="text-zinc-500">· {formatInt(g.calls)} calls</span>
            </span>
          </div>
          <Meter
            value={g.total}
            max={dailyUsd}
            tone={g.total >= dailyUsd ? 'bad' : g.total >= dailyUsd * 0.8 ? 'warn' : 'accent'}
            label={`${g.day}: ${formatUsd(g.total)} of ${formatUsd(dailyUsd)}`}
          />
          <table className="table mt-2">
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Models</th>
                <th scope="col" className="text-right">
                  Calls
                </th>
                <th scope="col" className="text-right">
                  Tokens
                </th>
                <th scope="col" className="text-right">
                  Cost
                </th>
              </tr>
            </thead>
            <tbody>
              {g.roles.map((r) => (
                <tr key={r.role}>
                  <td>{r.role}</td>
                  <td className="text-xs text-zinc-500">{r.models.join(', ')}</td>
                  <td className="text-right tabular-nums">
                    {formatInt(r.calls)}
                    {r.failed > 0 && <span className="text-red-600"> ({r.failed} failed)</span>}
                  </td>
                  <td className="text-right tabular-nums">{formatInt(r.tokens)}</td>
                  <td className="text-right tabular-nums">{formatUsd(r.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </li>
      ))}
    </ol>
  );
}
