import type { ReactNode } from 'react';
import { Link } from 'react-router';
import {
  analysisTotals,
  IMPACT_NOT_MEASURED,
  similarity,
  similarityBuckets,
  dayLabel,
  innerLifeTone,
  inwardShare,
  percent,
  slotTone,
  warningNumbers,
  warningTitle,
  warningTone,
  type Analysis,
  type AnalysisDay,
  type MindImpact,
  type MindImpactSimilarity,
} from '../lib/analysis';
import { formatDateTime, formatUsd } from '../lib/format';
import { IconCheck, IconSparkle } from './icons';
import { BalanceBar, Bars, Meter } from './kit/charts';
import { StatTile } from './kit/stat-tile';
import { StatusBadge } from './kit/status-badge';
import { runPath } from './turns';

/*
 * The analysis laid out: warnings first as cards, then the range in numbers, per-day charts and a
 * table, research topics, repeating thoughts and the curiosity and promise counts. Every number
 * comes from the core; text from the core (titles, thought excerpts) is rendered as React text.
 */

/** A visibility label as a small badge when it is not public. */
function Label({ kind }: { kind: string }) {
  if (kind === 'public') return null;
  return <StatusBadge tone="quiet" label={kind} />;
}

/** The warnings as cards, or one calm card when nothing stands out. */
export function AnalysisWarnings({ warnings }: { warnings: Analysis['warnings'] }) {
  if (warnings.length === 0)
    return (
      <section className="y-attention items-center p-4" data-tone="ok" aria-label="Warnings">
        <span
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-ok/15 text-ok-fg"
          aria-hidden="true"
        >
          <IconCheck className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Nothing stands out</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            No warning for this range: the numbers below are within the limits the core checks.
          </p>
        </div>
      </section>
    );
  return (
    <section aria-label="Warnings" className="grid gap-3 md:grid-cols-2">
      {warnings.map((w, i) => (
        <article key={i} className="y-attention p-4" data-tone={warningTone(w.code)}>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-semibold">{warningTitle(w.code)}</h2>
            <p className="mt-1 text-[13px]">{w.text}</p>
            {w.days.length > 0 && (
              <p className="mt-1 text-[12px] text-muted">
                {w.days.length === 1 ? 'Day' : 'Days'}: {w.days.join(', ')}
              </p>
            )}
            <p className="mt-1 font-mono text-[11.5px] text-subtle">{warningNumbers(w.numbers)}</p>
          </div>
        </article>
      ))}
    </section>
  );
}

/** A section card with a title and an optional line under it. */
function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="y-card p-4">
      <h2 className="y-card-title">{title}</h2>
      {note !== undefined && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** One `label value` row of a numbers list. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}

/** The per-day table: thoughts, ticks, web work, heartbeats and spend. */
function DayTable({ days }: { days: readonly AnalysisDay[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem] text-[12.5px]">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1.5 pr-3 font-medium">Day</th>
            <th className="py-1.5 pr-3 font-medium">Thoughts out / in</th>
            <th className="py-1.5 pr-3 text-right font-medium">Ticks</th>
            <th className="py-1.5 pr-3 text-right font-medium">Research / discovery</th>
            <th className="py-1.5 pr-3 font-medium">Web slots</th>
            <th className="py-1.5 pr-3 font-medium">Heartbeats</th>
            <th className="py-1.5 pr-3 font-medium">Inner life</th>
            <th className="py-1.5 text-right font-medium">Spend</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {days.map((d) => {
            const share = inwardShare(d);
            const tone = slotTone(d);
            return (
              <tr key={d.day} className="align-top">
                <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                  {d.day}
                  {!d.complete && <span className="ml-1 text-[11px] text-subtle">(so far)</span>}
                </td>
                <td className="w-40 py-2 pr-3">
                  <div className="tabular-nums">
                    {d.thoughts.outward} / {d.thoughts.inward}
                    {share !== null && (
                      <span
                        className={`ml-1 ${share > 0.5 && d.thoughts.total >= 4 ? 'text-warn-fg' : 'text-muted'}`}
                      >
                        ({percent(share)} in)
                      </span>
                    )}
                  </div>
                  <BalanceBar
                    label={`Thoughts on ${d.day}: ${d.thoughts.outward} outward, ${d.thoughts.inward} inward`}
                    parts={[
                      {
                        key: 'out',
                        value: d.thoughts.outward,
                        fill: 'y-fill-roam',
                        label: 'outward',
                      },
                      {
                        key: 'in',
                        value: d.thoughts.inward,
                        fill: 'y-fill-inner',
                        label: 'inward',
                      },
                    ]}
                  />
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">{d.ticks}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {d.researchRuns} / {d.discoveryRuns}
                </td>
                <td className="w-32 py-2 pr-3">
                  {d.webSlots === null ? (
                    <span className="text-subtle">not in the log</span>
                  ) : (
                    <>
                      <div className="tabular-nums">
                        {d.webSlots.used} of {d.webSlots.cap}
                        {d.webSlots.interrupted > 0 && (
                          <span className="ml-1 text-bad-fg">
                            +{d.webSlots.interrupted} broke off
                          </span>
                        )}
                      </div>
                      <Meter
                        fill={d.webSlots.cap > 0 ? d.webSlots.used / d.webSlots.cap : 0}
                        tone={tone === 'warn' ? 'warn' : 'ok'}
                        label={`Web slots on ${d.day}: ${d.webSlots.used} of ${d.webSlots.cap}`}
                      />
                    </>
                  )}
                </td>
                <td className="w-36 py-2 pr-3">
                  {d.heartbeats === null ? (
                    <span className="text-subtle">not in the log</span>
                  ) : (
                    <>
                      <div className="tabular-nums text-muted">
                        {d.heartbeats.promise}·{d.heartbeats.roam}·{d.heartbeats.inner}·
                        {d.heartbeats.rest}
                      </div>
                      <BalanceBar
                        label={`Heartbeats on ${d.day}: ${d.heartbeats.promise} promise, ${d.heartbeats.roam} roam, ${d.heartbeats.inner} inner, ${d.heartbeats.rest} rest`}
                        parts={[
                          {
                            key: 'promise',
                            value: d.heartbeats.promise,
                            fill: 'y-fill-promise',
                            label: 'promise',
                          },
                          {
                            key: 'roam',
                            value: d.heartbeats.roam,
                            fill: 'y-fill-roam',
                            label: 'roam',
                          },
                          {
                            key: 'inner',
                            value: d.heartbeats.inner,
                            fill: 'y-fill-inner',
                            label: 'inner',
                          },
                          {
                            key: 'rest',
                            value: d.heartbeats.rest,
                            fill: 'y-fill-rest',
                            label: 'rest',
                          },
                        ]}
                      />
                    </>
                  )}
                </td>
                <td className="w-32 py-2 pr-3">
                  <div className="tabular-nums">
                    {formatUsd(d.innerLifeUsd)}
                    {d.innerLifeCapUsd !== null && (
                      <span className="text-muted"> of {formatUsd(d.innerLifeCapUsd)}</span>
                    )}
                  </div>
                  {d.innerLifeCapUsd !== null && d.innerLifeCapUsd > 0 && (
                    <Meter
                      fill={d.innerLifeUsd / d.innerLifeCapUsd}
                      tone={innerLifeTone(d)}
                      label={`Inner-life spend on ${d.day}`}
                    />
                  )}
                </td>
                <td className="py-2 text-right tabular-nums">{formatUsd(d.spendUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-[11.5px] text-subtle">
        Heartbeats: promise · roam · inner · rest. Research counts runs on a curiosity; discovery
        counts roams that read something new.
      </p>
    </div>
  );
}

const BUCKET_FILL = ['y-fill-other', 'y-fill-rest', 'y-fill-inner', 'y-fill-roam'] as const;

/** One similarity summary: the median and the spread as a bar and counts. */
function SimilaritySpread({ title, s }: { title: string; s: MindImpactSimilarity }) {
  const buckets = similarityBuckets(s);
  return (
    <div>
      <p className="text-[13px]">
        {title}: median <span className="tabular-nums">{similarity(s.median)}</span>{' '}
        <span className="text-muted">({s.measured} measured)</span>
      </p>
      <BalanceBar
        label={`${title} similarity: ${buckets.map((b) => `${b.label} ${b.value}`).join(', ')}`}
        parts={buckets.map((b, i) => ({
          key: b.key,
          value: b.value,
          fill: BUCKET_FILL[i] ?? 'y-fill-other',
          label: b.label,
        }))}
      />
      <p className="mt-1 text-[11.5px] text-muted tabular-nums">
        {buckets.map((b) => `${b.label} ${b.value}`).join(' · ')}
      </p>
    </div>
  );
}

/** Whether her mind reaches her replies: counts, similarity spreads and the closest replies. */
export function MindInReplies({ impact: m }: { impact: MindImpact }) {
  const measured = m.thought.measured + m.finding.measured > 0;
  return (
    <Section
      title="Mind in replies"
      note="A rough measure: a reply can use a thought in other words, or not at all. Similarity needs semantic recall."
    >
      <dl className="divide-y divide-line">
        <Row label="Replies built with the inner state">{m.replies}</Row>
        <Row label="Carried a thought">
          {m.withThought}{' '}
          <span className="text-muted">
            ({m.distinctThoughts} different {m.distinctThoughts === 1 ? 'thought' : 'thoughts'})
          </span>
        </Row>
        <Row label="Carried a finding">{m.withFinding}</Row>
      </dl>
      {!measured ? (
        <p className="mt-3 text-[13px] text-muted">{IMPACT_NOT_MEASURED}</p>
      ) : (
        <>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <SimilaritySpread title="Thoughts" s={m.thought} />
            <SimilaritySpread title="Findings" s={m.finding} />
          </div>
          {m.closest.length > 0 && (
            <ul className="mt-4 flex flex-col gap-1.5 text-[13px]">
              {m.closest.map((x) => (
                <li key={`${x.runId}-${x.kind}`} className="flex items-baseline gap-2">
                  <Link
                    to={runPath(x.runId)}
                    className="shrink-0 font-mono text-[12px] text-brand-fg tabular-nums hover:underline"
                    title="Open the trace of this reply"
                  >
                    {similarity(x.similarity)}
                  </Link>
                  <StatusBadge tone="quiet" label={x.kind} />
                  <span className="shrink-0 text-[12px] text-muted">{x.lane}</span>
                  <span className="min-w-0 break-words">
                    {x.excerpt ?? <span className="text-subtle">no longer kept</span>}
                  </span>
                  <Label kind={x.visibility.kind} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

/** The whole analysis of a range. */
export function AnalysisView({ analysis: a }: { analysis: Analysis }) {
  const totals = analysisTotals(a);
  const r = a.repetition;
  const c = a.curiosities;
  const p = a.promises;
  const t = a.topics;
  const bars = (value: (d: AnalysisDay) => number, title: (d: AnalysisDay) => string) =>
    a.days.map((d) => ({
      key: d.day,
      value: value(d),
      label: a.days.length > 10 ? d.day.slice(8) : dayLabel(d.day),
      title: title(d),
      current: !d.complete,
    }));
  return (
    <div className="flex flex-col gap-4">
      <AnalysisWarnings warnings={a.warnings} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Thoughts"
          value={totals.thoughts}
          sub={`${percent(totals.thoughts > 0 ? totals.inward / totals.thoughts : null)} inward`}
        />
        <StatTile
          label="Research / discovery"
          value={`${totals.research} / ${totals.discovery}`}
          sub={`${percent(t.selfShare)} of research about herself`}
        />
        <StatTile
          label="Repeating thoughts"
          value={r.repeating}
          sub={`of ${r.thoughts} · longest run ${r.longestRun}`}
        />
        <StatTile
          label="Spend"
          value={formatUsd(totals.spendUsd)}
          sub={`${formatUsd(totals.innerLifeUsd)} on her inner life`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Thoughts per day">
          <Bars
            label="Thoughts per day"
            data={bars(
              (d) => d.thoughts.total,
              (d) => `${d.day}: ${d.thoughts.total} thoughts (${d.thoughts.inward} inward)`,
            )}
          />
        </Section>
        <Section title="Spend per day">
          <Bars
            label="Spend per day"
            data={bars(
              (d) => d.spendUsd,
              (d) => `${d.day}: ${formatUsd(d.spendUsd)} (inner life ${formatUsd(d.innerLifeUsd)})`,
            )}
          />
        </Section>
      </div>

      <Section
        title="Day by day"
        note="Local days. A day not over yet is counted but never judged by the warnings."
      >
        <DayTable days={a.days} />
      </Section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section
          title="Research topics"
          note={`${t.researchRuns} research runs; one topic should stay at or under ${percent(t.maxTopicShare)}.`}
        >
          {t.top.length === 0 ? (
            <p className="text-[13px] text-muted">No research in this range.</p>
          ) : (
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-line">
                {t.top.map((x) => (
                  <tr key={x.topic}>
                    <td className="py-1.5 pr-3">
                      <span className="break-words">{x.title}</span>{' '}
                      {x.about === 'self' && <StatusBadge tone="run" label="about herself" />}{' '}
                      <Label kind={x.visibility.kind} />
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums text-muted">{x.runs}</td>
                    <td
                      className={`py-1.5 text-right tabular-nums ${x.share > t.maxTopicShare && t.researchRuns >= 3 ? 'text-warn-fg' : ''}`}
                    >
                      {percent(x.share)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section
          title="Repeating thoughts"
          note={`${r.repeating} of ${r.thoughts} thoughts repeated one of the ${r.window} before them${
            r.longestRunAt !== null
              ? `; the longest run (${r.longestRun}) started ${formatDateTime(r.longestRunAt)}`
              : ''
          }.`}
        >
          {r.clusters.length === 0 ? (
            <p className="text-[13px] text-muted">No thoughts that repeat each other.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {r.clusters.map((cl, i) => (
                <div key={i} className="rounded-lg border border-line p-3">
                  <p className="mb-1 flex items-center gap-1.5 text-[12px] text-muted">
                    <IconSparkle className="size-3.5" /> {cl.size} alike
                  </p>
                  <ul className="flex flex-col gap-1 text-[13px]">
                    {cl.thoughts.map((th) => (
                      <li key={th.id} className="flex items-baseline gap-2">
                        <time
                          dateTime={th.ts}
                          className="shrink-0 text-[11.5px] text-subtle tabular-nums"
                        >
                          {formatDateTime(th.ts)}
                        </time>
                        <span className="min-w-0 break-words">{th.excerpt}</span>
                        <Label kind={th.visibility.kind} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Curiosities">
          <dl className="divide-y divide-line">
            <Row label="Open at the start → end">
              {c.openAtStart} → {c.openAtEnd}
            </Row>
            <Row label="Created">{c.created}</Row>
            <Row label="Answered">{c.answered}</Row>
            <Row label="Dropped (bored · crowded out · other)">
              {c.dropped.bored} · {c.dropped.crowdedOut} · {c.dropped.other}
            </Row>
            <Row label="Merged into an open one">{c.merged}</Row>
            <Row label="About herself at the end">
              <span
                className={
                  c.selfShareAtEnd !== null && c.selfShareAtEnd > c.selfShareCap
                    ? 'text-warn-fg'
                    : ''
                }
              >
                {percent(c.selfShareAtEnd)}
              </span>{' '}
              <span className="text-muted">(limit {percent(c.selfShareCap)})</span>
            </Row>
            <Row label="Related links for new nodes">
              {c.relatedLinksCreated} for {c.nodesCreated}
            </Row>
          </dl>
        </Section>

        <Section title="Promises">
          <dl className="divide-y divide-line">
            <Row label="Created">{p.created}</Row>
            <Row label="Closed">{p.closed}</Row>
            <Row label="Dropped">{p.dropped}</Row>
            <Row label="Open at the end">
              {p.openAtEnd}
              {p.waitingOnOther > 0 && (
                <span className="text-muted"> ({p.waitingOnOther} waiting on someone)</span>
              )}
            </Row>
            <Row label="Heartbeats on promises">
              {p.heartbeats}{' '}
              <span
                className={
                  p.heartbeatShare !== null && p.heartbeatShare >= 1 / 3
                    ? 'text-warn-fg'
                    : 'text-muted'
                }
              >
                ({percent(p.heartbeatShare)})
              </span>
            </Row>
          </dl>
        </Section>
      </div>

      {a.impact !== undefined && <MindInReplies impact={a.impact} />}

      {(a.coverage.heartbeatsFrom !== null ||
        a.coverage.webSlotsFrom !== null ||
        a.coverage.thoughtsKeptDays !== null) && (
        <p className="text-[12px] text-muted">
          {a.coverage.heartbeatsFrom !== null &&
            `The heartbeat log reaches back to ${formatDateTime(a.coverage.heartbeatsFrom)}. `}
          {a.coverage.webSlotsFrom !== null &&
            `The web slot log reaches back to ${formatDateTime(a.coverage.webSlotsFrom)}. `}
          {a.coverage.thoughtsKeptDays !== null &&
            `Thoughts older than ${a.coverage.thoughtsKeptDays} days are pruned and not counted.`}
        </p>
      )}
    </div>
  );
}
