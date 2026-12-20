import { useQueries, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Meter, Ring, Sparkline } from '../components/kit/charts';
import { Segmented } from '../components/kit/controls';
import { Cost, costText } from '../components/kit/cost';
import { DataTable, TableMessage, type Column } from '../components/kit/data-table';
import { FilterBar, type FilterField } from '../components/kit/filter-bar';
import { KindIcon } from '../components/kit/kind-icon';
import { StatTile } from '../components/kit/stat-tile';
import { RunDrawer } from '../components/run-drawer';
import { ErrorState } from '../components/ui';
import { getJson } from '../lib/api';
import {
  axisMax,
  dailyStacks,
  dayBefore,
  fallbacks,
  innerLifeMeter,
  modelTotals,
  originRows,
  originSeries,
  roleSeries,
  spendBetween,
  topRuns,
  type DayStack,
  type InnerLifeMeter,
  type ModelTotal,
  type RoleSeries,
} from '../lib/costs';
import { useDrawer } from '../lib/drawer';
import { useUrlFilters } from '../lib/filters';
import { formatInt, formatUsd } from '../lib/format';
import { useStatus } from '../lib/persona-name';
import { firstLine, kindInfo, runHeadline, runPagePath } from '../lib/runs';
import {
  costSummarySchema,
  pageSchema,
  turnSummarySchema,
  type CostItem,
  type CostSummary,
  type TurnSummary,
} from '../lib/schemas';
import { useNow, usePeople } from '../lib/shell-data';
import { daysAgoStartIso, relativeTime } from '../lib/time';

const KEYS = ['role', 'model'] as const;
type Span = '7' | '30';
/** What the daily chart stacks by. */
type StackBy = 'role' | 'origin';

/** The run kinds whose costs the top list reads (each kind is its own list in the API). */
const RUN_LISTS: readonly (string | undefined)[] = [
  undefined,
  'heartbeat',
  'nightly',
  'weekly',
  'research',
  'mind',
];

function Section({
  title,
  sub,
  aside,
  children,
  className,
}: {
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`y-card p-4 ${className ?? ''}`} aria-label={title}>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="y-card-title">{title}</h2>
          {sub !== undefined && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** Spend per day stacked by role (or by origin), with the daily budget as a dashed line. */
export function StackedDays({
  days,
  series,
  budget,
  by = 'role',
}: {
  days: readonly DayStack[];
  series: readonly RoleSeries[];
  budget: number | null;
  by?: StackBy;
}) {
  const peak = Math.max(0, ...days.map((d) => d.total), budget ?? 0);
  const top = axisMax(peak * 1.05);
  const n = Math.max(1, days.length);
  const W = n * 10;
  const H = 100;
  const y = (usd: number): number => H - (usd / top) * H;
  const every = n > 14 ? 5 : 1;
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
        {series.map((s) => (
          <li key={s.role} className="flex items-center gap-1.5">
            <span
              className={`size-2.5 rounded-[3px] y-cost-swatch-${s.layer}`}
              aria-hidden="true"
            />
            {s.role}
            <span className="text-muted tabular-nums">{s.percent} %</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <div className="flex h-56 flex-col justify-between py-0 text-right text-[10.5px] text-subtle tabular-nums">
          <span>{formatUsd(top)}</span>
          <span>{formatUsd(top / 2)}</span>
          <span>$0</span>
        </div>
        <div className="min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="h-56 w-full"
            role="img"
            aria-label={`Spend per day for the last ${n} days, stacked by ${by}`}
          >
            {[0, 0.5, 1].map((f) => (
              <line key={f} className="y-grid-line" x1="0" x2={W} y1={H * f} y2={H * f} />
            ))}
            {days.map((d, i) => {
              let acc = 0;
              return (
                <g key={d.day} className="y-stack" data-today={d.today ? 'true' : undefined}>
                  <title>{`${d.label}: ${formatUsd(d.total)}${d.parts
                    .filter((p) => p.usd > 0)
                    .map((p) => ` · ${p.role} ${formatUsd(p.usd)}`)
                    .join('')}`}</title>
                  {d.parts.map((p) => {
                    if (p.usd <= 0) return null;
                    const y0 = y(acc + p.usd);
                    const h = y(acc) - y0;
                    acc += p.usd;
                    return (
                      <rect
                        key={p.role}
                        className={`y-cost-${p.layer}`}
                        x={i * 10 + 1.6}
                        y={y0}
                        width={6.8}
                        height={Math.max(0.4, h)}
                      />
                    );
                  })}
                  {d.total === 0 && (
                    <rect
                      className="y-bar-track"
                      x={i * 10 + 1.6}
                      y={H - 0.8}
                      width={6.8}
                      height={0.8}
                    />
                  )}
                </g>
              );
            })}
            {budget !== null && budget > 0 && (
              <line className="y-budget-line" x1="0" x2={W} y1={y(budget)} y2={y(budget)}>
                <title>{`Daily budget ${formatUsd(budget)}`}</title>
              </line>
            )}
          </svg>
          <div className="mt-1 flex text-[10.5px] text-muted">
            {days.map((d, i) => (
              <span key={d.day} className="flex-1 text-center whitespace-nowrap">
                {d.today ? 'today' : (n - 1 - i) % every === 0 ? d.label : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
      {budget !== null && budget > 0 && (
        <p className="mt-2 text-[11.5px] text-muted">
          <span className="mr-1.5 inline-block w-4 border-t border-dashed border-bad align-middle" />
          daily budget {formatUsd(budget)}
        </p>
      )}
    </div>
  );
}

/** Today's inner-life spend against its cap: `$0.21 of $0.75 · 28 %` and a meter. */
export function InnerLifeTile({ meter }: { meter: InnerLifeMeter }) {
  const share = meter.percent !== null ? ` · ${meter.percent} %` : '';
  return (
    <StatTile
      label="Inner life today"
      value={formatUsd(meter.spentUsd)}
      sub={
        <div className="flex flex-col gap-1.5">
          <Meter
            fill={meter.fill}
            tone={meter.tone}
            label={`Inner-life spend today: ${formatUsd(meter.spentUsd)} of ${formatUsd(meter.capUsd)}${share}`}
          />
          <span
            className={
              meter.tone === 'bad' ? 'text-bad-fg' : meter.tone === 'warn' ? 'text-warn-fg' : ''
            }
          >
            of {formatUsd(meter.capUsd)} cap{share}
            {meter.tone === 'bad' ? ' · reached' : ''}
          </span>
        </div>
      }
    />
  );
}

/** Spend per model with its share and how many runs switched to it. */
export function ModelTable({
  models,
  fallbackBy,
}: {
  models: readonly ModelTotal[];
  fallbackBy: ReadonlyMap<string, number>;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="y-table">
        <caption className="sr-only">Cost by model</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col" className="text-right">
              Calls
            </th>
            <th scope="col" className="text-right">
              Tokens
            </th>
            <th scope="col" className="text-right">
              Cost
            </th>
            <th scope="col">Share</th>
            <th scope="col" className="text-right">
              Fallbacks
            </th>
          </tr>
        </thead>
        <tbody>
          {models.map((m) => (
            <tr key={m.model}>
              <td className="font-mono text-[12px] break-all">{m.model}</td>
              <td className="text-right tabular-nums">
                {formatInt(m.calls)}
                {m.failed > 0 && (
                  <span className="text-bad-fg" title="Failed calls">
                    {' '}
                    ({formatInt(m.failed)} failed)
                  </span>
                )}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">{tokensText(m.tokens)}</td>
              <td className="text-right tabular-nums">{costText(m.usd)}</td>
              <td className="w-24">
                <svg
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className="h-1.5 w-20"
                  role="img"
                  aria-label={`${Math.round(m.share * 100)} % of the spend`}
                >
                  <rect className="y-share-track" x="0" y="0" width="100" height="6" rx="3" />
                  <rect
                    className="y-share-value"
                    x="0"
                    y="0"
                    width={Math.max(1, m.share * 100)}
                    height="6"
                    rx="3"
                  />
                </svg>
              </td>
              <td className="text-right tabular-nums">{fallbackBy.get(m.model) ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function tokensText(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
  if (n >= 10_000) return `${Math.round(n / 1000)} k`;
  return formatInt(n);
}

function topColumns(now: number, people: ReturnType<typeof usePeople>): Column<TurnSummary>[] {
  return [
    {
      key: 'when',
      header: 'When',
      cell: (t) => (
        <span className="whitespace-nowrap text-muted">{relativeTime(t.startedAt, now)}</span>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      cell: (t) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <KindIcon icon={kindInfo(t.kind).icon} className="size-3.5 text-muted" />
          {kindInfo(t.kind).label}
        </span>
      ),
    },
    {
      key: 'what',
      header: 'What',
      className: 'max-w-[24rem]',
      cell: (t) => (
        <span className="line-clamp-2 break-words">
          {firstLine(t.question) ?? runHeadline(t, people)}
        </span>
      ),
    },
    {
      key: 'cost',
      header: 'Cost',
      align: 'right',
      cell: (t) => (
        <Cost
          usd={t.costUsd}
          model={t.models.join(' → ')}
          inputTokens={t.inputTokens}
          outputTokens={t.outputTokens}
        />
      ),
    },
  ];
}

/**
 * Costs: where the money goes. Today against the budget, this week and the range, the daily spend
 * stacked by role with the budget line, the most expensive runs (opening in the drawer), the cost
 * per model and the runs that switched model.
 */
export function CostsPage() {
  const now = useNow(60_000);
  const people = usePeople();
  const status = useStatus();
  const drawer = useDrawer('run');
  const [params, setParams] = useSearchParams();
  const span: Span = params.get('span') === '7' ? '7' : '30';
  const wantBy: StackBy = params.get('by') === 'origin' ? 'origin' : 'role';
  const days = Number(span);
  const { filters, setFilters } = useUrlFilters(KEYS);
  // Always 30 days back, so this week, last week and the range come from one answer.
  const since = daysAgoStartIso(now, 29);
  const costs = useQuery({
    queryKey: ['costs', 'page', since, filters.role, filters.model],
    queryFn: async ({ signal }) => {
      const items: CostItem[] = [];
      let cursor: string | null = null;
      let first: CostSummary | null = null;
      // A month of rows per role and model fits in a page or two; stop after five.
      for (let i = 0; i < 5; i++) {
        const page: CostSummary = await getJson(
          '/api/v1/costs',
          costSummarySchema,
          { since, limit: 1000, cursor, role: filters.role, model: filters.model },
          signal,
        );
        first ??= page;
        items.push(...page.items);
        cursor = page.nextCursor;
        if (cursor === null) break;
      }
      return { first, items, complete: cursor === null };
    },
    refetchInterval: 5 * 60_000,
  });
  const rangeSince = daysAgoStartIso(now, days - 1);
  const runLists = useQueries({
    queries: RUN_LISTS.map((kind) => ({
      queryKey: ['/api/v1/turns', 'costs-top', kind ?? 'turns', rangeSince],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getJson(
          '/api/v1/turns',
          pageSchema(turnSummarySchema),
          { since: rangeSince, limit: 1000, kind },
          signal,
        ),
      staleTime: 60_000,
    })),
  });
  const runs = runLists.flatMap((q) => q.data?.items ?? []);
  const runsLoading = runLists.some((q) => q.isPending);
  const runsMore = runLists.some((q) => q.data?.nextCursor !== null && q.data !== undefined);

  const all = costs.data?.items ?? [];
  const from = dayBefore(now, days - 1);
  const today = dayBefore(now, 0);
  const inRange = all.filter((it) => it.day >= from);
  const series = roleSeries(inRange);
  const stacks = dailyStacks(inRange, series, now, days);
  // Spend by origin comes with the first page, for every role and model (an older core omits it).
  const origins = originRows(costs.data?.first?.byOrigin);
  const by: StackBy = wantBy === 'origin' && origins !== null ? 'origin' : 'role';
  const originInRange = (origins ?? []).filter((r) => r.day >= from);
  const oSeries = originSeries(originInRange);
  const oStacks = dailyStacks(originInRange, oSeries, now, days);
  const models = modelTotals(inRange);
  const fb = fallbacks(runs);
  const budget = costs.data?.first?.budget ?? status.data?.budget;
  const innerLife = innerLifeMeter(budget);
  const week = spendBetween(all, dayBefore(now, 6), today);
  const lastWeek = spendBetween(all, dayBefore(now, 13), dayBefore(now, 7));
  const rangeTotal = spendBetween(all, from, today);
  const weekDays = dailyStacks(all, series, now, 7).map((d) => d.total);
  const ratio = budget !== undefined && budget.dailyUsd > 0 ? budget.spentUsd / budget.dailyUsd : 0;
  const filterFields: FilterField[] = [
    {
      key: 'role',
      label: 'Role',
      options: [...new Set(all.map((i) => i.role))].sort().map((r) => ({ value: r, label: r })),
    },
    {
      key: 'model',
      label: 'Model',
      options: [...new Set(all.map((i) => i.model))].sort().map((m) => ({ value: m, label: m })),
    },
  ];
  if (filters.role !== '' && !filterFields[0]?.options?.some((o) => o.value === filters.role))
    filterFields[0] = { key: 'role', label: 'Role', placeholder: 'chat, background…' };

  return (
    <div
      className={`grid gap-5 ${drawer.openId !== null ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,540px)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">Costs</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {budget !== undefined
                ? `${formatUsd(budget.spentUsd)} today of ${formatUsd(budget.dailyUsd)} · ${formatUsd(week)} this week`
                : 'Spend per day, role and model'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterBar
              fields={filterFields}
              values={filters}
              onChange={(key, value) => {
                setFilters({ [key]: value });
              }}
            />
            <Segmented<Span>
              label="Range"
              value={span}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
              ]}
              onChange={(v) => {
                setParams(
                  (prev) => {
                    const next = new URLSearchParams(prev);
                    if (v === '30') next.delete('span');
                    else next.set('span', v);
                    return next;
                  },
                  { replace: true },
                );
              }}
            />
          </div>
        </div>

        <div
          className={`grid grid-cols-2 gap-3 ${innerLife !== null ? 'lg:grid-cols-3 2xl:grid-cols-5' : 'lg:grid-cols-4'}`}
        >
          <StatTile
            label="Today vs budget"
            value={budget !== undefined ? formatUsd(budget.spentUsd) : '—'}
            sub={
              budget !== undefined
                ? `of ${formatUsd(budget.dailyUsd)} · ${Math.round(ratio * 100)} % · ${budget.level}`
                : undefined
            }
            visual={
              budget !== undefined ? (
                <Ring
                  value={budget.spentUsd}
                  max={budget.dailyUsd}
                  label="Today's spend against the budget"
                />
              ) : undefined
            }
          />
          <StatTile
            label="This week"
            value={costs.data !== undefined ? formatUsd(week) : '—'}
            sub={
              costs.data !== undefined && lastWeek > 0 ? (
                <span className={week > lastWeek ? 'text-warn-fg' : 'text-ok-fg'}>
                  {week > lastWeek ? '+' : '−'}
                  {Math.abs(Math.round(((week - lastWeek) / lastWeek) * 100))} % vs last week
                </span>
              ) : (
                'last 7 days'
              )
            }
            visual={<Sparkline values={weekDays} label="Spend per day this week" />}
          />
          <StatTile
            label={`Last ${days} days`}
            value={costs.data !== undefined ? formatUsd(rangeTotal) : '—'}
            sub={costs.data !== undefined ? `avg ${formatUsd(rangeTotal / days)} / day` : undefined}
          />
          {innerLife !== null && <InnerLifeTile meter={innerLife} />}
          <StatTile
            label="Fallbacks"
            value={runsLoading ? '—' : formatInt(fb.total)}
            sub={`runs that switched model · last ${days} days`}
          />
        </div>

        <Section
          title="Daily spend"
          sub={
            by === 'origin'
              ? `${days} days · stacked by origin (every role and model) · today highlighted`
              : `${days} days · stacked by role · today highlighted${costs.data?.complete === false ? ' · more rows than shown' : ''}`
          }
          aside={
            origins !== null ? (
              <Segmented<StackBy>
                label="Stack by"
                value={by}
                options={[
                  { value: 'role', label: 'By role' },
                  { value: 'origin', label: 'By origin' },
                ]}
                onChange={(v) => {
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (v === 'role') next.delete('by');
                      else next.set('by', v);
                      return next;
                    },
                    { replace: true },
                  );
                }}
              />
            ) : undefined
          }
        >
          {costs.isPending ? (
            <div className="y-skeleton h-64 w-full" aria-label="Loading the costs" />
          ) : costs.isError ? (
            <ErrorState error={costs.error} onRetry={() => void costs.refetch()} />
          ) : (by === 'origin' ? originInRange : inRange).length === 0 ? (
            <TableMessage icon="empty" title="No spend in this range" />
          ) : by === 'origin' ? (
            <StackedDays
              days={oStacks}
              series={oSeries}
              budget={budget?.dailyUsd ?? null}
              by="origin"
            />
          ) : (
            <StackedDays days={stacks} series={series} budget={budget?.dailyUsd ?? null} />
          )}
        </Section>

        <div className="grid items-start gap-4 2xl:grid-cols-2">
          <Section
            title="Top runs by cost"
            sub={`Last ${days} days${runsMore ? ' · of the latest 1 000 runs per kind' : ''}`}
            aside={
              <Link to="/runs" className="y-link text-[12.5px]">
                All in Runs →
              </Link>
            }
          >
            <div className="overflow-hidden rounded-lg border border-line">
              <DataTable
                rows={topRuns(runs, 8)}
                columns={topColumns(now, people)}
                rowKey={(t) => t.runId}
                rowLabel={(t) => `${kindInfo(t.kind).label}, ${costText(t.costUsd)}`}
                onOpen={(t) => {
                  drawer.open(t.runId);
                }}
                rowHref={(t) => runPagePath(t.runId)}
                selectedKey={drawer.openId}
                now={now}
                density="dense"
                state={{
                  loading: runsLoading,
                  error: runLists.find((q) => q.isError)?.error ?? null,
                }}
                empty={<TableMessage icon="empty" title="No runs with a cost in this range" />}
                caption="Top runs by cost"
              />
            </div>
          </Section>
          <Section
            title="Cost by model"
            sub={`Last ${days} days · fallbacks = runs that switched to this model`}
          >
            {models.length === 0 ? (
              <p className="text-[13px] text-muted">No model calls in this range.</p>
            ) : (
              <ModelTable models={models} fallbackBy={fb.byModel} />
            )}
          </Section>
        </div>
      </div>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
