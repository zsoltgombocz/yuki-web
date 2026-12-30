import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ActivityList } from '../components/activity';
import { HeartbeatBalanceNotice } from '../components/heartbeat-balance';
import { IconAlert, IconClose, IconSend, IconXCircle } from '../components/icons';
import { LoadMore } from '../components/infinite';
import { BalanceBar } from '../components/kit/charts';
import { PersonChip, RunChip } from '../components/kit/chips';
import { Segmented } from '../components/kit/controls';
import { Cost } from '../components/kit/cost';
import { DataTable, TableMessage, type Column } from '../components/kit/data-table';
import { EmptyCard, LoadFailed, SkeletonRows } from '../components/kit/states';
import { StatusBadge } from '../components/kit/status-badge';
import { RunDrawer } from '../components/run-drawer';
import { getJson } from '../lib/api';
import { useDrawer, withDrawer } from '../lib/drawer';
import { toApiParams, useUrlFilters } from '../lib/filters';
import {
  beatsWithRuns,
  decisionLabel,
  decisionSummary,
  groupCounts,
  groupLabel,
  HEARTBEAT_GROUPS,
  heartbeatStateOf,
  hourStart,
  hourStrip,
  mostlyGroup,
  outreachKindLabel,
  parseHeartbeatState,
  weekRows,
  type Beat,
  type DayRow,
  type HeartbeatGroup,
  type HourCell,
  type Outreach,
} from '../lib/heartbeats';
import { heartbeatParts } from '../lib/overview';
import { usePagedList } from '../lib/paged';
import { usePersonaName, useStatus } from '../lib/persona-name';
import { firstLine, personLabel, type People } from '../lib/runs';
import {
  activityEntrySchema,
  jobSchema,
  pageSchema,
  turnSummarySchema,
  type TurnSummary,
} from '../lib/schemas';
import { useNow, usePeople } from '../lib/shell-data';
import { clockTime, daysAgoStartIso, daysBetween, relativeTime, shortDate } from '../lib/time';

const KEYS = ['q', 'from', 'to'] as const;
type View = '24h' | '7d';

const SWATCH: Record<HeartbeatGroup, string> = {
  promise: 'y-swatch-promise',
  roam: 'y-swatch-roam',
  inner: 'y-swatch-inner',
  rest: 'y-swatch-rest',
  other: 'y-swatch-other',
};

function Section({
  title,
  sub,
  aside,
  children,
}: {
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="y-sec" aria-label={title}>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="y-h2">{title}</h2>
          {sub !== undefined && <p className="y-m">{sub}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function MarkerIcon({ decision }: { decision: Outreach['decision'] }) {
  const d = decisionLabel(decision);
  return (
    <span className="y-hour-marker" data-tone={d.tone} title={d.label}>
      {decision === 'outreach' ? (
        <IconSend className="size-3" />
      ) : decision === 'rejected' ? (
        <IconXCircle className="size-3" />
      ) : (
        <IconClose className="size-3" />
      )}
    </span>
  );
}

function cellTitle(c: HourCell): string {
  const hh = `${String(c.hour).padStart(2, '0')}:00`;
  if (c.future) return `${hh} · not yet`;
  if (c.group === null) return `${hh} · no heartbeat`;
  const kinds = c.beats.map((b) => b.kind.replace(/_/g, ' ')).join(', ');
  const out = c.outreach !== null ? ` · ${decisionLabel(c.outreach.decision).label}` : '';
  return `${hh} · ${groupLabel(c.group)} (${kinds})${out}`;
}

/** Today hour by hour: one block per hour coloured by kind, outreach markers above. */
export function HourStrip({
  cells,
  onOpen,
}: {
  cells: HourCell[];
  onOpen: (runId: string) => void;
}) {
  return (
    <div className="overflow-x-auto pb-1">
      <ol className="grid min-w-[640px] grid-cols-24 gap-1" aria-label="Heartbeats today by hour">
        {cells.map((c) => {
          const run = c.outreach?.runId ?? null;
          const title = cellTitle(c);
          return (
            <li key={c.hour} className="flex flex-col items-stretch gap-1">
              <span className="flex h-5 justify-center">
                {c.outreach !== null && <MarkerIcon decision={c.outreach.decision} />}
              </span>
              {run !== null ? (
                <button
                  type="button"
                  className="y-hour cursor-pointer hover:opacity-85"
                  data-group={c.group ?? undefined}
                  data-current={c.current ? 'true' : undefined}
                  title={`${title} · open the run`}
                  aria-label={`${title}, open the run`}
                  onClick={() => {
                    onOpen(run);
                  }}
                />
              ) : (
                <span
                  className="y-hour"
                  data-group={c.group ?? undefined}
                  data-future={c.future ? 'true' : undefined}
                  data-current={c.current ? 'true' : undefined}
                  title={title}
                  role="img"
                  aria-label={title}
                />
              )}
              <span
                className={`text-center text-[10.5px] tabular-nums ${c.current ? 'font-semibold text-fg' : 'text-subtle'}`}
              >
                {String(c.hour).padStart(2, '0')}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Legend({ counts }: { counts?: Record<HeartbeatGroup, number> }) {
  const groups: HeartbeatGroup[] = [...HEARTBEAT_GROUPS];
  if (counts !== undefined && counts.other > 0) groups.push('other');
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
      {groups.map((g) => (
        <li key={g} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-[3px] ${SWATCH[g]}`} aria-hidden="true" />
          {groupLabel(g)}
          {counts !== undefined && <span className="text-muted tabular-nums">{counts[g]}</span>}
        </li>
      ))}
    </ul>
  );
}

function MarkerLegend() {
  const items: Outreach['decision'][] = ['outreach', 'none', 'rejected'];
  return (
    <ul className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
      {items.map((d) => (
        <li key={d} className="flex items-center gap-1.5">
          <MarkerIcon decision={d} />
          {decisionLabel(d).label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="y-hour h-3 w-4" data-future="true" aria-hidden="true" />
        not yet
      </li>
    </ul>
  );
}

/** The last 7 days, one row per day, with a warning for a day one kind took over. */
function WeekGrid({ rows }: { rows: DayRow[] }) {
  const warned = rows.filter((r) => r.dominant !== null);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-separate border-spacing-y-1 text-[12px]">
          <caption className="sr-only">Heartbeats of the last 7 days by hour</caption>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th
                  scope="row"
                  className={`w-16 pr-3 text-left font-medium whitespace-nowrap ${r.today ? 'text-fg' : 'text-muted'}`}
                >
                  {r.label}
                </th>
                <td>
                  <div className="grid grid-cols-24 gap-[3px]">
                    {r.cells.map((c) => (
                      <span
                        key={c.hour}
                        className="y-hour"
                        data-size="sm"
                        data-group={c.group ?? undefined}
                        data-future={c.future ? 'true' : undefined}
                        title={`${r.label} ${cellTitle(c)}`}
                      />
                    ))}
                  </div>
                </td>
                <td className="w-16 pl-3 text-right whitespace-nowrap text-muted tabular-nums">
                  {r.total}
                  {r.dominant !== null && (
                    <span title="One kind took over this day">
                      <IconAlert className="ml-1 inline size-3.5 text-warn-fg" />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warned.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {warned.map((r) =>
            r.dominant === null ? null : (
              <li key={r.day} className="y-attention" data-tone="warn">
                <IconAlert className="mt-0.5 size-4 shrink-0 text-warn-fg" />
                <p className="text-[12.5px]">
                  <strong>{r.label}:</strong> {groupLabel(r.dominant.group).toLowerCase()} took{' '}
                  {r.dominant.count} of {r.total} heartbeats ({r.dominant.percent} %).
                </p>
              </li>
            ),
          )}
        </ul>
      )}
    </>
  );
}

function hourText(hour: string, now: number): string {
  const start = hourStart(hour);
  if (!Number.isFinite(start)) return hour;
  const hh = clockTime(new Date(start).toISOString());
  const days = daysBetween(start, now);
  if (days === 0) return hh;
  if (days === 1) return `yesterday ${hh}`;
  return `${shortDate(start)} ${hh}`;
}

export function OutreachTable({
  items,
  people,
  now,
  runHref,
}: {
  items: Outreach[];
  people: People;
  now: number;
  runHref: (runId: string) => string;
}) {
  return (
    <div className="y-card overflow-x-auto">
      <table className="y-tbl" data-stack="true">
        <caption className="sr-only">Outreach decisions</caption>
        <thead>
          <tr>
            <th scope="col">Hour</th>
            <th scope="col">Decision</th>
            <th scope="col">To</th>
            <th scope="col">Kind</th>
            <th scope="col">Her reason</th>
            <th scope="col">Run</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o, i) => {
            const d = decisionLabel(o.decision);
            return (
              <tr key={`${o.hour}-${o.runId ?? i}`}>
                <th scope="row" className="whitespace-nowrap tabular-nums">
                  {hourText(o.hour, now)}
                </th>
                <td className="whitespace-nowrap">
                  <StatusBadge
                    tone={d.tone}
                    label={d.label}
                    {...(o.rule !== null ? { title: `Rule: ${o.rule.replace(/_/g, ' ')}` } : {})}
                  />
                  {o.pooled && (
                    <span
                      className="ml-1.5 text-[11.5px] text-muted"
                      title="She kept something to share later"
                    >
                      + kept to share
                    </span>
                  )}
                </td>
                <td data-l="To">
                  {o.person !== null ? (
                    <PersonChip id={o.person} name={personLabel(o.person, people)} />
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </td>
                <td>
                  {o.kind !== null ? (
                    <span className="y-chip">{outreachKindLabel(o.kind)}</span>
                  ) : o.rule !== null ? (
                    <span className="text-[12px] text-muted">{o.rule.replace(/_/g, ' ')}</span>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </td>
                <td className="max-w-[28rem] md:min-w-[14rem]">
                  {o.reason !== null ? (
                    <p className="line-clamp-2 [overflow-wrap:anywhere]" title={o.reason}>
                      {o.reason}
                    </p>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </td>
                <td>
                  {o.runId !== null ? (
                    <RunChip runId={o.runId} kind="heartbeat" to={runHref(o.runId)} />
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function runColumns(beats: readonly Beat[], now: number): Column<TurnSummary>[] {
  const kindOf = (t: TurnSummary): string | null => {
    const at = Date.parse(t.startedAt);
    const b = beats.find((x) => x.kind !== 'heartbeat' && Math.abs(x.at - at) < 20 * 60_000);
    return b === undefined ? null : b.kind.replace(/_/g, ' ');
  };
  return [
    {
      key: 'when',
      header: 'When',
      cell: (t) => (
        <span className="whitespace-nowrap text-muted tabular-nums">
          {relativeTime(t.startedAt, now)}
        </span>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      cell: (t) => {
        const k = kindOf(t);
        return k === null ? (
          <span className="text-subtle">—</span>
        ) : (
          <span className="y-chip">{k}</span>
        );
      },
    },
    {
      key: 'what',
      header: 'What happened',
      className: 'max-w-[26rem]',
      cell: (t) => (
        <span className="line-clamp-2 break-words">
          {firstLine(t.question) ?? firstLine(t.reply) ?? firstLine(t.error) ?? '—'}
        </span>
      ),
    },
    { key: 'outcome', header: 'Outcome', cell: (t) => <StatusBadge word={t.outcome} /> },
    {
      key: 'cost',
      header: 'Cost',
      align: 'right',
      cell: (t) => (
        <Cost
          usd={t.costUsd}
          model={t.models[0] ?? null}
          inputTokens={t.inputTokens}
          outputTokens={t.outputTokens}
        />
      ),
    },
  ];
}

/**
 * Heartbeats: what her own background work went to. Today hour by hour (or the last 7 days),
 * coloured by what each hour went to, with her outreach decisions on top; the balance warning; the
 * decisions with her reasons; and the heartbeat runs. A run opens in the drawer. With the unified
 * scheduler there is no hourly heartbeat (the thought tick starts habits and promise steps, and the
 * outreach decision runs on its own), so the page is titled Schedule; the route stays. A run
 * opens in a full-height drawer over the page.
 */
export function HeartbeatsPage() {
  const name = usePersonaName();
  const now = useNow();
  const people = usePeople();
  const status = useStatus();
  const drawer = useDrawer('run');
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === '7d' ? '7d' : '24h';
  const { filters } = useUrlFilters(KEYS);
  const base = toApiParams(filters, KEYS);
  const weekStart = daysAgoStartIso(now, 6);
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: ({ signal }) => getJson('/api/v1/jobs', pageSchema(jobSchema), { limit: 200 }, signal),
    refetchInterval: 60_000,
  });
  const weekRuns = useQuery({
    queryKey: ['/api/v1/turns', 'heartbeats-week', weekStart],
    queryFn: ({ signal }) =>
      getJson(
        '/api/v1/turns',
        pageSchema(turnSummarySchema),
        { kind: 'heartbeat', since: weekStart, limit: 1000 },
        signal,
      ),
    refetchInterval: 60_000,
  });
  const runs = usePagedList('/api/v1/turns', turnSummarySchema, { ...base, kind: 'heartbeat' });
  const decisions = usePagedList('/api/v1/activity-log', activityEntrySchema, {
    ...base,
    category: 'decision',
  });

  const parsed = parseHeartbeatState(heartbeatStateOf(jobs.data?.items));
  const hasLog = parsed.beats.length > 0 || parsed.outreach.length > 0;
  const beats = beatsWithRuns(parsed.beats, weekRuns.data?.items ?? []);
  const strip = hourStrip(beats, parsed.outreach, now);
  const todayBeats = strip.flatMap((c) => c.beats);
  const todayCounts = groupCounts(todayBeats);
  const mostly = mostlyGroup(todayCounts);
  const last = todayBeats.at(-1);
  const hb = status.data?.heartbeat;
  const dominant = hb?.dominant ?? null;
  const loading = jobs.isPending || weekRuns.isPending;
  const unified = status.data?.now?.scheduler === 'unified';
  const runHref = (runId: string): string =>
    `/heartbeats${withDrawer(params.toString(), 'run', runId)}`;

  const subtitle = [
    `${todayBeats.length} today${mostly !== null ? `, mostly ${groupLabel(mostly).toLowerCase()}` : ''}`,
    hb === undefined
      ? null
      : dominant === null
        ? 'balance OK'
        : `${dominant.kind} took ${dominant.percent} % of the last 24 h`,
    last !== undefined ? `last one ${relativeTime(new Date(last.at).toISOString(), now)}` : null,
  ]
    .filter((x) => x !== null)
    .join(' · ');

  return (
    <div className="y-page">
      <div className="y-head">
        <div>
          <h1 className="y-h1">{unified ? 'Schedule' : 'Heartbeats'}</h1>
          <p className="y-sub">{subtitle}</p>
        </div>
        <div className="y-tools">
          <Segmented<View>
            label="Time span"
            value={view}
            options={[
              { value: '24h', label: '24 h' },
              { value: '7d', label: '7 d' },
            ]}
            onChange={(v) => {
              setParams(
                (prev) => {
                  const next = new URLSearchParams(prev);
                  if (v === '24h') next.delete('view');
                  else next.set('view', v);
                  return next;
                },
                { replace: true },
              );
            }}
          />
        </div>
      </div>
      <div className="empty:hidden">
        <HeartbeatBalanceNotice status={status.data} />
      </div>

      {view === '24h' ? (
        <Section
          title="Today, hour by hour"
          {...(unified
            ? { sub: 'Habits, promise steps and outreach decisions by the hour they ran' }
            : {})}
          aside={<MarkerLegend />}
        >
          {loading ? (
            <SkeletonRows rows={1} lines={2} label="Loading the heartbeats" />
          ) : (
            <div className="y-card y-pad">
              <HourStrip cells={strip} onOpen={drawer.open} />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <Legend counts={todayCounts} />
                {hb !== undefined && (
                  <div className="flex items-center gap-3">
                    <div className="w-40">
                      <BalanceBar
                        parts={heartbeatParts(hb)}
                        label="Heartbeats of the last 24 hours by kind"
                      />
                    </div>
                    <StatusBadge
                      tone={dominant === null ? 'ok' : 'warn'}
                      label={
                        dominant === null
                          ? 'balanced · last 24 h'
                          : `${dominant.kind} ${dominant.percent} % · last 24 h`
                      }
                    />
                  </div>
                )}
              </div>
              {!hasLog && (
                <p className="y-d mt-3">
                  This core does not say what each heartbeat was spent on: hours with a heartbeat
                  run show as “other”.
                </p>
              )}
            </div>
          )}
        </Section>
      ) : (
        <Section title="Last 7 days" sub="One row per day, one block per hour" aside={<Legend />}>
          {loading ? (
            <SkeletonRows rows={3} lines={1} tight label="Loading the heartbeats" />
          ) : (
            <div className="y-card y-pad">
              <WeekGrid rows={weekRows(beats, parsed.outreach, now)} />
            </div>
          )}
        </Section>
      )}

      <Section
        title="Outreach decisions"
        sub={
          hasLog
            ? `${decisionSummary(parsed.outreach)} · whether ${name} wrote to someone, and why`
            : `Each outreach decision is whether ${name} writes to someone`
        }
        aside={
          <Link to="/activity?category=decision" className="y-link text-[12.5px]">
            All decisions →
          </Link>
        }
      >
        {jobs.isError ? (
          <LoadFailed
            what="The heartbeat log"
            error={jobs.error}
            onRetry={() => void jobs.refetch()}
          />
        ) : hasLog ? (
          parsed.outreach.length === 0 ? (
            <EmptyCard title="No outreach decisions yet" />
          ) : (
            <OutreachTable items={parsed.outreach} people={people} now={now} runHref={runHref} />
          )
        ) : decisions.isPending ? (
          <SkeletonRows rows={2} label="Loading the decisions" />
        ) : (
          <>
            {decisions.items.some((e) => e.type === 'outreach_decision') ? (
              <div className="y-card y-pad">
                <ActivityList
                  items={decisions.items.filter((e) => e.type === 'outreach_decision')}
                />
              </div>
            ) : (
              <EmptyCard title="No outreach decisions in this range" />
            )}
            <LoadMore
              hasMore={decisions.hasNextPage}
              loading={decisions.isFetchingNextPage}
              onLoad={() => void decisions.fetchNextPage()}
            />
          </>
        )}
      </Section>

      <Section
        title="Heartbeat runs"
        aside={
          <Link to="/runs?kind=heartbeat" className="y-link text-[12.5px]">
            All in Runs →
          </Link>
        }
      >
        <div className="y-card overflow-hidden">
          <DataTable
            rows={runs.items}
            columns={runColumns(beats, now)}
            rowKey={(t) => t.runId}
            rowLabel={(t) => `Heartbeat ${relativeTime(t.startedAt, now)}, ${t.outcome}`}
            onOpen={(t) => {
              drawer.open(t.runId);
            }}
            rowHref={(t) => `/runs/${encodeURIComponent(t.runId)}`}
            selectedKey={drawer.openId}
            timeOf={(t) => t.startedAt}
            now={now}
            density="dense"
            state={{
              loading: runs.isPending,
              error: runs.error,
              onRetry: () => void runs.refetch(),
            }}
            empty={<TableMessage icon="empty" title="No heartbeat runs in this range" />}
            caption="Heartbeat runs"
          />
          <LoadMore
            hasMore={runs.hasNextPage}
            loading={runs.isFetchingNextPage}
            onLoad={() => void runs.fetchNextPage()}
          />
        </div>
      </Section>
      {drawer.openId !== null && (
        <RunDrawer runId={drawer.openId} people={people} now={now} onClose={drawer.close} />
      )}
    </div>
  );
}
