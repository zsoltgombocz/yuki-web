import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Meter, Sparkline } from '../components/kit/charts';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { Segmented } from '../components/kit/controls';
import { Cost, costText } from '../components/kit/cost';
import { DataTable, TableMessage, type Column } from '../components/kit/data-table';
import { FilterBar, type FilterField } from '../components/kit/filter-bar';
import { KindIcon } from '../components/kit/kind-icon';
import { StatTile } from '../components/kit/stat-tile';
import { RunDrawer } from '../components/run-drawer';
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
import {
  COST_KIND_LABEL,
  COST_KIND_NOTE,
  costByKind,
  monthSoFar,
  purposeLabel,
  type CostKindRow,
} from '../lib/cost-kinds';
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
type Span = '7' | '30' | 'month';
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
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
        {series.map((s) => (
          <li key={s.role} className="y-key">
            <span
              className={`size-2.5 rounded-[3px] y-cost-swatch-${s.layer}`}
              aria-hidden="true"
            />
            <span className="text-fg">{s.role}</span>
            <span className="tabular-nums">{s.percent} %</span>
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
          <div className="mt-1 flex text-[12px] text-subtle tabular-nums">
            {days.map((d, i) => (
              <span key={d.day} className="flex-1 text-center whitespace-nowrap">
                {d.today ? 'today' : (n - 1 - i) % every === 0 ? d.label : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
      {budget !== null && budget > 0 && (
        <p className="y-d mt-2">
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
/**
 * Cost by kind (contract 2.43.0): the range's spend per kind (talking, thinking, research, posts
 * and pictures, upkeep, other), each with its share and the purposes in it folded underneath.
 */
export function CostByKind({ kinds }: { kinds: readonly CostKindRow[] }) {
  return (
    <div className="y-card">
      {kinds.map((k) => (
        <details key={k.kind} className="y-row y-fold y-kind" data-tight="true">
          <summary>
            <span className="y-kind-t">{COST_KIND_LABEL[k.kind]}</span>
            <svg
              viewBox="0 0 100 6"
              preserveAspectRatio="none"
              className="y-kind-bar"
              role="img"
              aria-label={`${String(Math.round(k.share * 100))} % of the spend`}
            >
              <rect className="y-share-track" x="0" y="0" width="100" height="6" rx="3" />
              <rect
                className="y-share-value"
                x="0"
                y="0"
                width={Math.max(1, k.share * 100)}
                height="6"
                rx="3"
              />
            </svg>
            <span className="y-kind-n">
              <b>{costText(k.costUsd)}</b> · {Math.round(k.share * 100)} %
            </span>
          </summary>
          <p className="y-d">
            {COST_KIND_NOTE[k.kind]} · {formatInt(k.calls)} {k.calls === 1 ? 'call' : 'calls'}
            {k.failedCalls > 0 ? ` · ${formatInt(k.failedCalls)} failed` : ''}
          </p>
          <ul className="y-kind-list">
            {k.purposes.map((p) => (
              <li key={p.purpose}>
                <span className="font-mono text-[12px]">{purposeLabel(p.purpose)}</span>
                <span className="y-d tabular-nums">
                  {formatInt(p.calls)} {p.calls === 1 ? 'call' : 'calls'}
                  {p.failedCalls > 0 ? `, ${formatInt(p.failedCalls)} failed` : ''}
                </span>
                <span className="tabular-nums">{costText(p.costUsd)}</span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export function ModelTable({
  models,
  fallbackBy,
}: {
  models: readonly ModelTotal[];
  fallbackBy: ReadonlyMap<string, number>;
}) {
  return (
    <div className="y-card overflow-x-auto">
      <table className="y-tbl" data-stack="true">
        <caption className="sr-only">Cost by model</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col" className="y-num-c">
              Calls
            </th>
            <th scope="col" className="y-num-c">
              Tokens
            </th>
            <th scope="col" className="y-num-c">
              Cost
            </th>
            <th scope="col" className="max-2xl:hidden">
              Share
            </th>
            <th scope="col" className="y-num-c">
              Fallbacks
            </th>
          </tr>
        </thead>
        <tbody>
          {models.map((m) => (
            <tr key={m.model}>
              <th scope="row" className="font-mono text-[12.5px] [overflow-wrap:anywhere]">
                {m.model}
              </th>
              <td className="y-num-c" data-l="Calls">
                {formatInt(m.calls)}
                {m.failed > 0 && (
                  <span className="text-bad-fg" title="Failed calls">
                    {' '}
                    ({formatInt(m.failed)} failed)
                  </span>
                )}
              </td>
              <td className="y-num-c whitespace-nowrap" data-l="Tokens">
                {tokensText(m.tokens)}
              </td>
              <td className="y-num-c" data-l="Cost">
                {costText(m.usd)}
              </td>
              <td className="w-24 max-2xl:hidden">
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
              <td className="y-num-c" data-l="Fallbacks">
                {fallbackBy.get(m.model) ?? 0}
              </td>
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
  const spanParam = params.get('span');
  const span: Span = spanParam === '7' ? '7' : spanParam === 'month' ? 'month' : '30';
  const wantBy: StackBy = params.get('by') === 'origin' ? 'origin' : 'role';
  const days = span === 'month' ? monthSoFar(now).days : Number(span);
  const rangeName = span === 'month' ? 'This month' : `Last ${String(days)} days`;
  const { filters, setFilters } = useUrlFilters(KEYS);
  // At least 30 days back (the whole month on its 31st), so this week, last week and the range
  // come from one answer.
  const since = daysAgoStartIso(now, Math.max(29, days - 1));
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
  // Cost by kind for exactly the range (a core with contract 2.43.0 sends it with every answer).
  const kindsQuery = useQuery({
    queryKey: ['costs', 'kinds', rangeSince],
    queryFn: ({ signal }) =>
      getJson('/api/v1/costs', costSummarySchema, { since: rangeSince, limit: 1 }, signal),
    refetchInterval: 5 * 60_000,
  });
  const purposes = kindsQuery.data?.byPurpose;
  const kinds = purposes === undefined ? null : costByKind(purposes);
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

  const stackSwitch =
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
    ) : null;

  return (
    <div
      className={`grid gap-5 ${drawer.openId !== null ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,540px)]' : ''}`}
    >
      <div className="y-page min-w-0">
        <div className="y-head">
          <div>
            <h1 className="y-h1">Costs</h1>
            <p className="y-sub">Where the money goes.</p>
          </div>
          <div className="y-tools">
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
                { value: '7', label: 'Last 7 days' },
                { value: '30', label: 'Last 30 days' },
                { value: 'month', label: 'This month' },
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

        {budget !== undefined ? (
          <div className="y-card y-pad flex flex-col gap-2" aria-label="Today vs budget">
            <p>
              <b className="y-big">{formatUsd(budget.spentUsd)}</b>{' '}
              <span className="y-m">
                spent today, {Math.round(ratio * 100)} % of the daily budget of{' '}
                {formatUsd(budget.dailyUsd)}
                {budget.level !== 'ok' ? ` (${budget.level})` : ''}.
              </span>
            </p>
            <Meter
              fill={ratio}
              tone={ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok'}
              label="Today's spend against the budget"
            />
            <div className="y-axis">
              <span>$0</span>
              <span>{formatUsd(budget.dailyUsd)}</span>
            </div>
          </div>
        ) : status.isError ? (
          <LoadFailed what="Today's budget" error={status.error} />
        ) : (
          <SkeletonRows rows={1} lines={2} label="Loading today's budget" />
        )}

        <div
          className={`grid grid-cols-2 gap-3 ${innerLife !== null ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}
        >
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
            label={rangeName}
            value={costs.data !== undefined ? formatUsd(rangeTotal) : '—'}
            sub={costs.data !== undefined ? `avg ${formatUsd(rangeTotal / days)} / day` : undefined}
          />
          {innerLife !== null && <InnerLifeTile meter={innerLife} />}
          <StatTile
            label="Fallbacks"
            value={runsLoading ? '—' : formatInt(fb.total)}
            sub={`runs that switched model · ${rangeName.toLowerCase()}`}
          />
        </div>

        <section className="y-sec" aria-label="Daily spend">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="y-h2">
              Spent per day{' '}
              <span className="y-h2-n">
                {costs.data !== undefined ? `${formatUsd(rangeTotal)} in ${days} days` : ''}
              </span>
            </h2>
            {stackSwitch}
          </div>
          {costs.isPending ? (
            <SkeletonRows rows={3} lines={1} label="Loading the costs" />
          ) : costs.isError ? (
            <LoadFailed what="The costs" error={costs.error} onRetry={() => void costs.refetch()} />
          ) : (by === 'origin' ? originInRange : inRange).length === 0 ? (
            <EmptyCard title="Nothing spent in this range">
              The first costs show up after she talks or thinks.
            </EmptyCard>
          ) : (
            <div className="y-card y-pad">
              {by === 'origin' ? (
                <StackedDays
                  days={oStacks}
                  series={oSeries}
                  budget={budget?.dailyUsd ?? null}
                  by="origin"
                />
              ) : (
                <StackedDays days={stacks} series={series} budget={budget?.dailyUsd ?? null} />
              )}
            </div>
          )}
          <p className="y-d">
            {by === 'origin'
              ? `Stacked by origin (every role and model) · today highlighted`
              : `Stacked by role · today highlighted${costs.data?.complete === false ? ' · more rows than shown' : ''}`}
          </p>
        </section>

        {kinds !== null && (
          <section className="y-sec" aria-label="Cost by kind">
            <h2 className="y-h2">
              By kind <span className="y-h2-n">{rangeName.toLowerCase()}</span>
            </h2>
            {kinds.length === 0 ? (
              <EmptyCard title="Nothing spent in this range" />
            ) : (
              <CostByKind kinds={kinds} />
            )}
            <p className="y-d">What each call was for, grouped. Open a kind for its parts.</p>
          </section>
        )}

        <div className="y-cols">
          <section className="y-sec" aria-label="Cost by model">
            <h2 className="y-h2">
              By model <span className="y-h2-n">{rangeName.toLowerCase()}</span>
            </h2>
            {costs.isPending ? (
              <SkeletonRows rows={3} lines={1} tight label="Loading the models" />
            ) : models.length === 0 ? (
              <EmptyCard title="No model calls in this range" />
            ) : (
              <ModelTable models={models} fallbackBy={fb.byModel} />
            )}
            <p className="y-d">Fallbacks: runs that switched to this model.</p>
          </section>
          <section className="y-sec" aria-label="Top runs by cost">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="y-h2">Most expensive things she did</h2>
              <Link to="/runs" className="y-link text-[13px]">
                All runs
              </Link>
            </div>
            <div className="y-card">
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
            <p className="y-d">
              {rangeName}
              {runsMore ? ' · of the latest 1 000 runs per kind' : ''}
            </p>
          </section>
        </div>
      </div>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
