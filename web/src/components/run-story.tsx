import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { personPagePath } from '../lib/people';
import { usePersonaName } from '../lib/persona-name';
import {
  contentFilterHitLabel,
  filteredDraft,
  kindInfo,
  personLabel,
  runPersonLabel,
  runChecks,
  runHeadline,
  runSteps,
  whyItRan,
  wordLabel,
  type People,
  type RunSection,
  type RunStep,
} from '../lib/runs';
import type { ActivityEntry, LogEvent, RunDetail, Trace } from '../lib/schemas';
import { clockTime, exactTime, relativeTime } from '../lib/time';
import { formatDuration, formatInt } from '../lib/format';
import { ActivityList } from './activity';
import {
  IconChip,
  IconFile,
  IconGlobe,
  IconLogs,
  IconSearch,
  IconSend,
  IconSparkle,
  IconWrench,
} from './icons';
import { RunExport } from './run-export';
import { Avatar, LaneChip, PersonChip } from './kit/chips';
import { Cost } from './kit/cost';
import { Collapsible, CopyButton, jsonText, RawBlock, sizeLabel } from './kit/details-block';
import { KindIcon } from './kit/kind-icon';
import { StatusBadge } from './kit/status-badge';
import { Timeline, TimelineItem } from './kit/timeline';
import { LogList } from './log-list';
import { ArgsBlock, TextBlock } from './text';
import { TraceView } from './trace-view';

/*
 * One run told in the designed order: the summary first (what happened, to whom, how long, how
 * much), then the conversation moment, why it ran, its steps, the checks, and the technical layer
 * last, collapsed. The drawer and the full page render this same component. Messages, replies,
 * tool output and the model's rationale are untrusted text: rendered as React text only.
 */

/** What the story is told from. */
export interface RunStoryData {
  detail: RunDetail;
  trace: Trace | undefined;
  /** The trace request's state, for the sections that need it. */
  traceState: 'none' | 'loading' | 'error' | 'ready';
  logs?: LogEvent[] | undefined;
  activity?: ActivityEntry[] | undefined;
}

function Section({ id, title, children }: { id: RunSection; title?: string; children: ReactNode }) {
  return (
    <section
      data-section={id}
      aria-label={title}
      className="border-t border-line py-4 first:border-t-0 first:pt-0"
    >
      {title !== undefined && <h3 className="y-section-label mb-2.5">{title}</h3>}
      {children}
    </section>
  );
}

function when(iso: string, now: number): string {
  const rel = relativeTime(iso, now);
  return rel.endsWith('ago') || rel === 'just now' ? `${rel} · ${clockTime(iso)}` : rel;
}

/** The summary header: kind and outcome, the headline, the numbers, the lane and person. */
function Summary({
  d,
  people,
  now,
  variant,
}: {
  d: RunDetail;
  people: People;
  now: number;
  variant: 'drawer' | 'page';
}) {
  const r = d.run;
  const k = kindInfo(r.kind);
  return (
    <Section id="summary">
      <div className="flex flex-wrap items-center gap-2">
        <span className="y-cat-icon size-7" data-cat="reply" aria-hidden="true">
          <KindIcon icon={k.icon} className="size-3.5" />
        </span>
        <span className="text-[13px] font-medium">{k.label}</span>
        <StatusBadge word={r.outcome} />
        {r.fallback && <StatusBadge tone="warn" label="fallback model" />}
        {d.visibility.kind === 'private' && <StatusBadge tone="quiet" label="private" />}
      </div>
      <h2
        className={`mt-2 font-semibold tracking-tight ${variant === 'page' ? 'text-[22px]' : 'text-[19px]'}`}
      >
        {runHeadline(r, people)}
      </h2>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-muted">
        <time dateTime={r.startedAt} title={exactTime(r.startedAt)}>
          {when(r.startedAt, now)}
        </time>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{formatDuration(r.latencyMs)}</span>
        <span aria-hidden="true">·</span>
        <Cost
          usd={r.costUsd}
          model={r.models.join(', ')}
          inputTokens={r.inputTokens}
          outputTokens={r.outputTokens}
        />
        {r.models.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>{r.models.join(', ')}</span>
          </>
        )}
        <LaneChip lane={r.lane} laneName={r.laneName} />
        {r.person !== null && (
          <PersonChip id={r.person} name={runPersonLabel(r.person, r, people)} />
        )}
      </div>
      {r.error !== null && (
        <p className="mt-2 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-bad-fg">
          {r.error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CopyButton text={r.runId} label="Copy id" />
        <span className="font-mono text-[11.5px] text-subtle" title={r.runId}>
          {r.runId}
        </span>
        <Link
          to={`/logs?run_id=${encodeURIComponent(r.runId)}`}
          className="y-btn ml-auto"
          data-size="sm"
          data-variant="ghost"
        >
          <IconLogs className="size-3.5" />
          Logs
        </Link>
      </div>
    </Section>
  );
}

/** The conversation moment as chat bubbles, her mood and expression under her reply. */
function Moment({ data, people }: { data: RunStoryData; people: People }) {
  const name = usePersonaName();
  const { detail: d, trace } = data;
  const mood = [trace?.mood?.value ?? null, trace?.expression?.value ?? null].filter(
    (x): x is string => x !== null && x !== '',
  );
  const draft = trace?.delivery?.text;
  const undelivered = trace?.delivery !== undefined && d.run.reply === null;
  const filtered = filteredDraft(trace);
  if (d.messages.length === 0 && (draft === undefined || !undelivered)) {
    return (
      <Section id="moment" title="The moment">
        <p className="text-[13px] text-muted">No messages in this run.</p>
      </Section>
    );
  }
  return (
    <Section
      id="moment"
      title={d.messages.length === 0 ? 'What she would have said' : 'The moment'}
    >
      <ol className="flex flex-col gap-3">
        {d.messages.map((m, i) => {
          const isYuki = m.role === 'yuki';
          const who = isYuki
            ? name
            : m.personId !== null
              ? m.personId === d.run.person
                ? runPersonLabel(m.personId, d.run, people)
                : personLabel(m.personId, people, d.run.laneName)
              : 'Someone';
          const lastYuki = isYuki && !d.messages.slice(i + 1).some((x) => x.role === 'yuki');
          return (
            <li key={m.id} className={`flex items-end gap-2 ${isYuki ? 'flex-row-reverse' : ''}`}>
              <Avatar name={who} size="md" />
              <div
                className={`flex max-w-[85%] min-w-0 flex-col gap-1 ${isYuki ? 'items-end' : 'items-start'}`}
              >
                <div className="y-bubble" data-role={isYuki ? 'yuki' : 'user'}>
                  <TextBlock text={m.text} maxChars={2000} prose />
                </div>
                <div className="text-[11.5px] text-muted">
                  {isYuki && lastYuki && mood.length > 0 && (
                    <span className="mr-1.5 text-[#f472b6]">
                      <IconSparkle className="mr-1 inline size-3" />
                      {mood.join(' · ')}
                    </span>
                  )}
                  {who} ·{' '}
                  <time dateTime={m.time} title={exactTime(m.time)}>
                    {clockTime(m.time)}
                  </time>
                </div>
              </div>
            </li>
          );
        })}
        {filtered !== undefined && (
          <li className="flex flex-row-reverse items-end gap-2">
            <div className="size-8 shrink-0" aria-hidden="true" />
            <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-1">
              <div className="rounded-lg border border-dashed border-warn px-3 py-2 text-[13px]">
                <div className="mb-1 text-[11.5px] text-muted">
                  Content filter: {filtered.hits.map(contentFilterHitLabel).join(' · ')}. Her draft
                  before the filter:
                </div>
                {filtered.draft !== null ? (
                  <TextBlock text={filtered.draft} maxChars={2000} prose />
                ) : (
                  <span className="text-muted">(no draft in the trace)</span>
                )}
              </div>
            </div>
          </li>
        )}
        {d.messages.length === 0 && draft !== undefined && (
          <li className="flex flex-row-reverse items-end gap-2">
            <Avatar name={name} size="md" />
            <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-1">
              <div className="y-bubble opacity-80" data-role="yuki">
                <TextBlock text={draft} maxChars={2000} prose />
              </div>
              <div className="text-[11.5px] text-muted">
                {mood.length > 0 ? `${mood.join(' · ')} · ` : ''}
                {name} · draft, not sent
              </div>
            </div>
          </li>
        )}
      </ol>
    </Section>
  );
}

function Why({ data, people }: { data: RunStoryData; people: People }) {
  const w = whyItRan(data.detail.run, data.trace, people);
  return (
    <Section id="why" title="Why it ran">
      <p className="text-[13.5px] leading-relaxed">{w.text}</p>
      {w.chain.length > 0 && (
        <ol className="mt-2.5 flex flex-col gap-1.5" aria-label="Decision chain">
          {w.chain.map((c, i) => (
            <li key={`${i}-${c}`} className="flex items-start gap-2 text-[13px]">
              <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-line text-[10.5px] text-muted">
                {i + 1}
              </span>
              <span className="min-w-0 break-words">{c}</span>
            </li>
          ))}
        </ol>
      )}
      {data.traceState === 'loading' && (
        <p className="mt-1 text-[12px] text-subtle">Reading the trace…</p>
      )}
    </Section>
  );
}

function stepIcon(s: RunStep): ReactNode {
  if (s.type === 'model') return <IconChip className="size-3.5" />;
  if (s.type === 'delivery') return <IconSend className="size-3.5" />;
  const t = s.title.toLowerCase();
  if (t.includes('search')) return <IconSearch className="size-3.5" />;
  if (t.includes('fetch') || t.includes('web')) return <IconGlobe className="size-3.5" />;
  if (t.includes('note') || t.includes('file')) return <IconFile className="size-3.5" />;
  return <IconWrench className="size-3.5" />;
}

function StepDetails({ s }: { s: RunStep }) {
  if (s.type === 'model') {
    const c = s.call;
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-sunken p-3 text-[12.5px]">
        <div>
          <span className="text-muted">Purpose</span> {wordLabel(c.purpose)} ·{' '}
          <span className="text-muted">role</span> {c.role} ·{' '}
          <span className="text-muted">model</span> {c.model}
        </div>
        <div className="tabular-nums">
          {formatInt(c.inputTokens)} in ({formatInt(c.cachedTokens)} cached) ·{' '}
          {formatInt(c.outputTokens)} out · {formatDuration(c.latencyMs)} · <Cost usd={c.costUsd} />
        </div>
        {c.error !== null && <div className="text-bad-fg">{c.error}</div>}
        <div className="text-[12px] text-subtle">
          The full request and raw response are under Details.
        </div>
      </div>
    );
  }
  if (s.type === 'tool') {
    const c = s.call;
    return (
      <div className="flex flex-col gap-2 text-[12.5px]">
        <ArgsBlock text={c.arguments} />
        {c.resultSummary !== null && (
          <TextBlock
            text={c.resultSummary}
            className="rounded-lg border border-line bg-sunken p-2.5 text-muted"
          />
        )}
      </div>
    );
  }
  return s.text !== null ? (
    <TextBlock
      text={s.text}
      className="rounded-lg border border-line bg-sunken p-2.5 text-[12.5px]"
    />
  ) : null;
}

function Steps({ data }: { data: RunStoryData }) {
  const steps = runSteps(data.detail, data.trace);
  return (
    <Section id="steps" title="Steps">
      {steps.length === 0 ? (
        <p className="text-[13px] text-muted">No model or tool calls were recorded.</p>
      ) : (
        <Timeline label="Steps">
          {steps.map((s) => {
            const details =
              s.type === 'delivery' && s.text === null ? undefined : <StepDetails s={s} />;
            return (
              <TimelineItem
                key={s.key}
                icon={stepIcon(s)}
                {...(s.tone === 'bad' ? { tone: 'bad' as const } : {})}
                title={s.title}
                subtitle={s.subtitle}
                aside={
                  <>
                    <span className="w-14 text-right">
                      {s.durationMs !== null ? formatDuration(s.durationMs) : '—'}
                    </span>
                    <span className="w-14 text-right">
                      <Cost usd={s.costUsd} />
                    </span>
                    <StatusBadge tone={s.tone} label={s.status} />
                  </>
                }
                {...(s.tone === 'bad' ? { defaultOpen: true } : {})}
              >
                {details}
              </TimelineItem>
            );
          })}
        </Timeline>
      )}
    </Section>
  );
}

function Checks({ data }: { data: RunStoryData }) {
  const checks = runChecks(data.trace);
  const fired = checks.filter((c) => c.fired);
  return (
    <Section id="checks" title="Checks">
      {data.traceState === 'none' ? (
        <p className="text-[13px] text-muted">
          No trace for this run (traces off, or expired), so its checks are not known.
        </p>
      ) : data.traceState === 'loading' ? (
        <p className="text-[13px] text-muted">Reading the trace…</p>
      ) : data.traceState === 'error' ? (
        <p className="text-[13px] text-muted">The trace could not be read.</p>
      ) : checks.length === 0 ? (
        <p className="text-[13px] text-muted">No checks were recorded for this run.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {checks.map((c) => (
              <StatusBadge
                key={c.key}
                tone={c.tone}
                label={c.fired ? `${c.label} · fired` : c.label}
              />
            ))}
          </div>
          {fired.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-muted">Nothing fired.</p>
          ) : (
            <ul className="mt-2.5 flex flex-col gap-1.5">
              {fired.map((c) => (
                <li
                  key={c.key}
                  className={`rounded-lg border px-3 py-2 text-[12.5px] ${c.tone === 'bad' ? 'border-bad/30 bg-bad/10' : 'border-warn/30 bg-warn/10'}`}
                >
                  <span className="font-semibold">{c.label}:</span> {c.reason}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

const LAYER_FILLS = ['y-layer-0', 'y-layer-1', 'y-layer-2', 'y-layer-3', 'y-layer-4', 'y-layer-5'];

/** The context layers as token bars. */
export function ContextLayers({ trace }: { trace: Trace }) {
  const ctx = trace.context;
  if (ctx === undefined) return <p className="text-[13px] text-muted">No context recorded.</p>;
  const max = Math.max(1, ...ctx.layers.map((l) => l.tokens));
  return (
    <ul className="flex flex-col gap-1.5">
      {ctx.layers.map((l, i) => (
        <li
          key={l.layer}
          className="grid grid-cols-[minmax(7rem,10rem)_1fr_4rem] items-center gap-3 text-[12.5px]"
        >
          <span className="truncate text-muted" title={l.layer}>
            {l.layer}
            {l.dropped !== undefined && l.dropped > 0 ? ` (−${l.dropped})` : ''}
          </span>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="h-1.5 w-full"
            role="img"
            aria-label={`${l.layer}: ${l.tokens} tokens`}
          >
            <rect className="y-bar-track" x="0" y="0" width="100" height="4" rx="2" />
            <rect
              className={LAYER_FILLS[i % LAYER_FILLS.length]}
              x="0"
              y="0"
              width={(l.tokens / max) * 100}
              height="4"
              rx="2"
            />
          </svg>
          <span className="text-right tabular-nums">{formatInt(l.tokens)}</span>
        </li>
      ))}
    </ul>
  );
}

function Details({ data }: { data: RunStoryData }) {
  const { detail: d, trace } = data;
  const raw = jsonText(trace === undefined ? d : { detail: d, trace });
  const ctx = trace?.context;
  return (
    <Section id="details" title="Details">
      <div>
        {trace !== undefined && (
          <Collapsible
            title="Context layers"
            {...(ctx !== undefined
              ? { note: `${ctx.layers.length} layers · ${formatInt(ctx.totalTokens)} tokens` }
              : {})}
          >
            <ContextLayers trace={trace} />
          </Collapsible>
        )}
        {trace !== undefined && (
          <Collapsible
            title="Full prompts and raw responses"
            note={`${trace.llm.length} ${trace.llm.length === 1 ? 'call' : 'calls'}`}
          >
            <TraceView trace={trace} />
          </Collapsible>
        )}
        {trace?.rationale !== undefined && (
          <Collapsible title="Rationale" note="unverified">
            <div className="rounded-lg border border-warn/30 bg-warn/10 p-3">
              <p className="mb-1.5 text-[12px] font-semibold text-warn-fg">
                The model’s own explanation, not verified. Label: {trace.rationale.label}
              </p>
              <TextBlock text={trace.rationale.text} />
            </div>
          </Collapsible>
        )}
        {data.logs !== undefined && (
          <Collapsible title="Log lines" note={String(data.logs.length)}>
            {data.logs.length === 0 ? (
              <p className="text-[13px] text-muted">No log lines.</p>
            ) : (
              <LogList items={data.logs} />
            )}
          </Collapsible>
        )}
        {data.activity !== undefined && (
          <Collapsible title="Activity lines" note={String(data.activity.length)}>
            {data.activity.length === 0 ? (
              <p className="text-[13px] text-muted">No activity lines.</p>
            ) : (
              <ActivityList items={data.activity} />
            )}
          </Collapsible>
        )}
        <Collapsible title="Raw JSON" note={sizeLabel(raw)}>
          <RawBlock text={raw} />
        </Collapsible>
      </div>
      {data.traceState === 'error' && (
        <p className="mt-2 text-[12px] text-muted">The trace could not be read.</p>
      )}
    </Section>
  );
}

/** A run told in the designed order (summary, moment, why, steps, checks, details). */
export function RunStory({
  data,
  people,
  now,
  variant,
}: {
  data: RunStoryData;
  people: People;
  now: number;
  variant: 'drawer' | 'page';
}) {
  return (
    <div className="flex flex-col">
      <Summary d={data.detail} people={people} now={now} variant={variant} />
      <Moment data={data} people={people} />
      <Why data={data} people={people} />
      <Steps data={data} />
      <Checks data={data} />
      <Details data={data} />
      <RunExport runId={data.detail.run.runId} />
    </div>
  );
}

/** The full page's side column: related entities, the cost breakdown and the ids. */
export function RunSide({ data, people }: { data: RunStoryData; people: People }) {
  const d = data.detail;
  const r = d.run;
  const byModel = new Map<string, number>();
  for (const c of d.llmCalls) byModel.set(c.model, (byModel.get(c.model) ?? 0) + c.costUsd);
  return (
    <div className="flex flex-col gap-4">
      <section className="y-card p-4" aria-label="Related">
        <h3 className="y-card-title mb-3">Related</h3>
        <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-4 gap-y-2.5 text-[12.5px]">
          <dt className="text-muted">Lane</dt>
          <dd className="min-w-0 justify-self-end">
            <LaneChip lane={r.lane} laneName={r.laneName} />
          </dd>
          {r.person !== null && (
            <>
              <dt className="text-muted">Person</dt>
              <dd className="min-w-0 justify-self-end">
                <PersonChip
                  id={r.person}
                  name={runPersonLabel(r.person, r, people)}
                  to={personPagePath(r.person)}
                />
              </dd>
            </>
          )}
          <dt className="text-muted">Activity</dt>
          <dd className="justify-self-end">
            <Link className="y-link" to={`/activity?run_id=${encodeURIComponent(r.runId)}`}>
              {data.activity !== undefined ? `${data.activity.length} items →` : 'Open →'}
            </Link>
          </dd>
          <dt className="text-muted">Logs</dt>
          <dd className="justify-self-end">
            <Link className="y-link" to={`/logs?run_id=${encodeURIComponent(r.runId)}`}>
              {data.logs !== undefined ? `${data.logs.length} lines →` : 'Open →'}
            </Link>
          </dd>
        </dl>
      </section>
      <section className="y-card p-4" aria-label="Cost">
        <h3 className="y-card-title mb-3">Cost</h3>
        <dl className="grid grid-cols-[1fr_max-content] gap-x-4 gap-y-2 text-[12.5px]">
          {[...byModel].map(([model, usd]) => (
            <div key={model} className="contents">
              <dt className="truncate text-muted" title={model}>
                {model}
              </dt>
              <dd className="text-right">
                <Cost usd={usd} />
              </dd>
            </div>
          ))}
          <dt className="font-medium">Total</dt>
          <dd className="text-right font-medium">
            <Cost usd={r.costUsd} />
          </dd>
          <dt className="text-muted">Tokens</dt>
          <dd className="text-right tabular-nums">
            {formatInt(r.inputTokens)} in · {formatInt(r.outputTokens)} out
          </dd>
        </dl>
      </section>
      <section className="y-card p-4" aria-label="Ids">
        <h3 className="y-card-title mb-3">Ids</h3>
        <ul className="flex flex-col gap-1 font-mono text-[11.5px] break-all text-muted">
          <li>run {r.runId}</li>
          {r.replyMessageId !== null && <li>message {r.replyMessageId}</li>}
          {r.replyPlatformMessageId !== null && (
            <li>platform message {r.replyPlatformMessageId}</li>
          )}
          {data.trace !== undefined && <li>trace v{data.trace.schemaVersion}</li>}
        </ul>
      </section>
    </div>
  );
}
