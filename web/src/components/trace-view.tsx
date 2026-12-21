import type { ReactNode } from 'react';
import { formatDuration, formatInt, formatUsd } from '../lib/format';
import { contentFilterHitLabel } from '../lib/runs';
import type { Trace } from '../lib/schemas';
import { ArgsBlock, JsonBlock, TextBlock } from './text';
import { Badge, KeyValues, Meter, outcomeTone } from './ui';

function Section({
  id,
  title,
  children,
  badge,
}: {
  id: string;
  title: string;
  children: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="scroll-mt-20 border-t border-line pt-4 first:border-t-0 first:pt-0"
    >
      <h3 id={`${id}-h`} className="mb-3 flex items-center gap-2 text-sm font-semibold">
        {title}
        {badge}
      </h3>
      {children}
    </section>
  );
}

/** One request message: role and text when it has that shape, else the raw JSON. */
function RequestMessage({ m }: { m: unknown }) {
  if (m !== null && typeof m === 'object' && 'role' in m) {
    const { role, content, ...rest } = m as { role: unknown; content?: unknown };
    return (
      <div className="rounded-md border border-line">
        <div className="flex items-center gap-2 border-b border-line px-2 py-1">
          <Badge tone={role === 'system' ? 'info' : role === 'assistant' ? 'accent' : 'neutral'}>
            {String(role)}
          </Badge>
        </div>
        <div className="p-2">
          {typeof content === 'string' ? (
            <TextBlock text={content} maxChars={2000} />
          ) : content !== undefined ? (
            <JsonBlock value={content} />
          ) : null}
          {Object.keys(rest).length > 0 && <JsonBlock value={rest} />}
        </div>
      </div>
    );
  }
  return <JsonBlock value={m} />;
}

/**
 * A run trace, layer by layer. All content (requests, responses, tool output) was written by
 * the model, by people or by web pages, and is rendered as text.
 */
export function TraceView({ trace }: { trace: Trace }) {
  const ctx = trace.context;
  const maxLayer = ctx ? Math.max(1, ...ctx.layers.map((l) => l.tokens)) : 1;
  return (
    <div className="flex flex-col gap-5">
      <KeyValues
        items={[
          ['Purpose', trace.purpose],
          ['Kind', trace.kind],
          ['Lane', trace.lane],
          [
            'Visibility',
            trace.visibility.kind === 'public'
              ? 'public'
              : `private (${trace.visibility.audience.join(', ')})`,
          ],
          [
            'Outcome',
            trace.outcome !== undefined ? (
              <Badge tone={outcomeTone(trace.outcome)}>{trace.outcome}</Badge>
            ) : (
              '–'
            ),
          ],
          ...(trace.error !== undefined
            ? ([
                [
                  'Error',
                  <span key="e" className="text-bad-fg">
                    {trace.error}
                  </span>,
                ],
              ] as [string, ReactNode][])
            : []),
        ]}
      />

      {trace.turn !== undefined && (
        <Section id="trace-turn" title="Why it ran">
          <KeyValues
            items={[
              ['Reason', trace.turn.reason],
              ['Turn', `${trace.turn.kind} from ${trace.turn.source}`],
              ['Addressed', trace.turn.addressed ? 'yes' : 'no'],
              ['Events', String(trace.turn.events)],
              ['Priority', String(trace.turn.priority)],
              ['Waited', formatDuration(trace.turn.waitedMs)],
              ...(trace.turn.person !== undefined
                ? ([['Person', trace.turn.person]] as [string, ReactNode][])
                : []),
              ...(trace.turn.proactive !== undefined
                ? ([
                    [
                      'Proactive',
                      `${trace.turn.proactive.origin}${trace.turn.proactive.late ? ' (late)' : ''}: ${trace.turn.proactive.reasons.join(', ')}`,
                    ],
                  ] as [string, ReactNode][])
                : []),
            ]}
          />
        </Section>
      )}

      {ctx !== undefined && (
        <Section
          id="trace-context"
          title="Context layers"
          badge={
            <span className="text-xs font-normal text-muted">
              {formatInt(ctx.totalTokens)}
              {ctx.limitTokens !== undefined ? ` / ${formatInt(ctx.limitTokens)}` : ''} tokens
              {ctx.overBudget ? ' · over budget' : ''}
            </span>
          }
        >
          <ul className="flex flex-col gap-3">
            {ctx.layers.map((l) => (
              <li key={l.layer}>
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{l.layer}</span>
                  <span className="text-muted tabular-nums">
                    {formatInt(l.tokens)} tokens · {l.items.length} items
                    {l.dropped !== undefined && l.dropped > 0
                      ? ` · ${l.dropped} trimmed by the budget`
                      : ''}
                  </span>
                </div>
                <Meter value={l.tokens} max={maxLayer} label={`${l.layer}: ${l.tokens} tokens`} />
                {l.items.length > 0 && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-muted">Items</summary>
                    <ul className="mt-1 flex flex-wrap gap-1">
                      {l.items.map((it, i) => (
                        <li key={`${it.id}-${i}`}>
                          <Badge title={it.id}>
                            {it.kind}: {it.id}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {trace.llm.map((call, i) => (
        <Section
          key={i}
          id={`trace-llm-${i}`}
          title={`Model call ${i + 1}: ${call.purpose}`}
          badge={<Badge tone={call.error !== undefined ? 'bad' : 'neutral'}>{call.role}</Badge>}
        >
          <div className="flex flex-col gap-3">
            {call.toolNames.length > 0 && (
              <div className="text-xs text-muted">Tools offered: {call.toolNames.join(', ')}</div>
            )}
            {call.adjustments !== undefined && call.adjustments.length > 0 && (
              <div className="text-xs text-warn-fg">
                {call.adjustments.map((a, j) => (
                  <div key={j}>
                    {a.model}: {a.reason} (limit {formatInt(a.limitTokens)})
                  </div>
                ))}
              </div>
            )}
            <details>
              <summary className="cursor-pointer text-xs font-medium text-muted">
                Request as sent ({call.request.length} messages)
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {call.request.map((m, j) => (
                  <RequestMessage key={j} m={m} />
                ))}
              </div>
            </details>
            {call.response !== undefined && (
              <div className="rounded-md border border-line p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="font-medium text-fg">Raw response</span>
                  <span>{call.response.model}</span>
                  {call.response.provider !== undefined && (
                    <span>via {call.response.provider}</span>
                  )}
                  {call.response.fallback && <Badge tone="warn">fallback</Badge>}
                  <span className="tabular-nums">
                    {formatInt(call.response.inputTokens)} in (
                    {formatInt(call.response.cachedTokens)} cached) ·{' '}
                    {formatInt(call.response.outputTokens)} out · {formatUsd(call.response.costUsd)}{' '}
                    · {formatDuration(call.response.latencyMs)}
                  </span>
                </div>
                <TextBlock
                  text={call.response.content === '' ? '(empty)' : call.response.content}
                  maxChars={4000}
                />
                {call.response.toolCalls.length > 0 && (
                  <div className="mt-2 flex flex-col gap-2">
                    {call.response.toolCalls.map((tc, j) => (
                      <div key={j}>
                        <div className="text-xs font-medium">→ {tc.name}</div>
                        <ArgsBlock text={tc.arguments} />
                      </div>
                    ))}
                  </div>
                )}
                {call.response.reasoning !== undefined && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-muted">
                      Reasoning
                      {call.response.reasoningEffort !== undefined
                        ? ` (${call.response.reasoningEffort})`
                        : ''}
                    </summary>
                    <TextBlock text={call.response.reasoning} />
                  </details>
                )}
              </div>
            )}
            {call.error !== undefined && <div className="text-bad-fg">{call.error}</div>}
          </div>
        </Section>
      ))}

      {trace.tools.length > 0 && (
        <Section id="trace-tools" title="Tool calls and results">
          <ul className="flex flex-col gap-3">
            {trace.tools.map((t, i) => (
              <li key={i} className="rounded-md border border-line p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="font-medium">{t.name}</span>
                  <Badge tone={t.ok ? 'good' : 'bad'}>{t.ok ? 'ok' : 'failed'}</Badge>
                  {t.truncated && <Badge tone="warn">truncated</Badge>}
                </div>
                <div className="label mb-1">Arguments</div>
                <ArgsBlock text={t.arguments} />
                <div className="label mt-2 mb-1">Result</div>
                <TextBlock text={t.result} className="rounded-md bg-sunken p-2" />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(trace.mood !== undefined || trace.expression !== undefined) && (
        <Section id="trace-mood" title="Mood and expression">
          <KeyValues
            items={[
              ...(trace.mood !== undefined
                ? ([
                    [
                      'Mood',
                      `${trace.mood.value ?? '–'} (from ${trace.mood.source})${trace.mood.error !== undefined ? `, error: ${trace.mood.error}` : ''}`,
                    ],
                  ] as [string, ReactNode][])
                : []),
              ...(trace.expression !== undefined
                ? ([
                    [
                      'Expression',
                      `${trace.expression.value ?? '–'} at ${trace.expression.position}${trace.expression.stripped ? ', stripped' : ''}, ${trace.expression.skippedRecent} skipped as recent`,
                    ],
                  ] as [string, ReactNode][])
                : []),
            ]}
          />
        </Section>
      )}

      {trace.closing !== undefined && (
        <Section
          id="trace-closing"
          title="Closing classifier"
          badge={
            <Badge tone={trace.closing.status === 'ok' ? 'good' : 'warn'}>
              {trace.closing.status}
            </Badge>
          }
        >
          <KeyValues
            items={[
              ['Person leaving', trace.closing.leaving ? 'yes' : 'no'],
              ...(trace.closing.confidence !== undefined
                ? ([['Confidence', trace.closing.confidence.toFixed(2)]] as [string, ReactNode][])
                : []),
              ...(trace.closing.activity !== undefined && trace.closing.activity !== null
                ? ([['Activity', trace.closing.activity]] as [string, ReactNode][])
                : []),
              ...(trace.closing.latencyMs !== undefined
                ? ([['Latency', formatDuration(trace.closing.latencyMs)]] as [string, ReactNode][])
                : []),
              ...(trace.closing.error !== undefined
                ? ([['Error', trace.closing.error]] as [string, ReactNode][])
                : []),
            ]}
          />
        </Section>
      )}

      {(trace.repetition !== undefined ||
        trace.guard !== undefined ||
        (trace.contentFilter?.length ?? 0) > 0 ||
        (trace.toolLeaks?.length ?? 0) > 0 ||
        (trace.promiseWithoutAction?.length ?? 0) > 0) && (
        <Section id="trace-guards" title="Guards">
          <div className="flex flex-col gap-3">
            {trace.guard !== undefined && (
              <KeyValues
                items={[
                  [
                    'Visibility guard',
                    <span key="g">
                      <Badge tone={trace.guard.decision === 'passed' ? 'good' : 'warn'}>
                        {trace.guard.decision}
                      </Badge>{' '}
                      {trace.guard.reason ?? ''}
                    </span>,
                  ],
                ]}
              />
            )}
            {trace.contentFilter !== undefined && trace.contentFilter.length > 0 && (
              <KeyValues
                items={[
                  [
                    'Content filter',
                    <ul key="cf" className="flex flex-col gap-0.5">
                      {trace.contentFilter.map((h, i) => (
                        <li key={`cf-${i}`}>{contentFilterHitLabel(h)}</li>
                      ))}
                    </ul>,
                  ],
                ]}
              />
            )}
            {trace.repetition !== undefined && (
              <KeyValues
                items={[
                  [
                    'Repetition',
                    `similarity ${trace.repetition.similarity.toFixed(2)} (threshold ${trace.repetition.threshold.toFixed(2)})${trace.repetition.regenerated ? ', regenerated' : ''}`,
                  ],
                  ...(trace.repetition.rephraseOf !== undefined
                    ? ([['Rephrase of', trace.repetition.rephraseOf]] as [string, ReactNode][])
                    : []),
                ]}
              />
            )}
            {trace.toolLeaks?.map((l, i) => (
              <div key={`leak-${i}`} className="text-xs">
                <Badge tone="warn">tool leak</Badge> {l.model} → {l.action}:{' '}
                <span className="pre">{l.snippet}</span>
              </div>
            ))}
            {trace.promiseWithoutAction?.map((p, i) => (
              <div key={`pwa-${i}`} className="text-xs">
                <Badge tone="warn">promise without action</Badge> {p.model} → {p.action}: “
                {p.phrase}” (expected {p.expected.join(', ')})
              </div>
            ))}
          </div>
        </Section>
      )}

      {trace.delivery !== undefined && (
        <Section
          id="trace-delivery"
          title="Delivery"
          badge={<Badge tone={outcomeTone(trace.delivery.status)}>{trace.delivery.status}</Badge>}
        >
          <div className="flex flex-col gap-2">
            {trace.delivery.reason !== undefined && (
              <div className="text-muted">{trace.delivery.reason}</div>
            )}
            {trace.delivery.text !== undefined && (
              <TextBlock text={trace.delivery.text} className="rounded-md bg-sunken p-2" />
            )}
            {trace.delivery.platformMessageIds !== undefined &&
              trace.delivery.platformMessageIds.length > 0 && (
                <div className="text-xs text-muted">
                  Message ids: {trace.delivery.platformMessageIds.join(', ')}
                </div>
              )}
          </div>
        </Section>
      )}

      {trace.promise !== undefined && (
        <Section id="trace-promise" title="Promise">
          <JsonBlock value={trace.promise} />
        </Section>
      )}

      {trace.rationale !== undefined && (
        <Section id="trace-rationale" title="Rationale">
          <div className="rounded-md border border-warn/30 bg-warn/10 p-3">
            <p className="mb-2 text-xs font-semibold text-warn-fg">
              The model’s own explanation, not verified. Label: {trace.rationale.label}
            </p>
            <TextBlock text={trace.rationale.text} />
          </div>
        </Section>
      )}
    </div>
  );
}
