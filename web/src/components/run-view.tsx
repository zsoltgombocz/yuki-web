import type { ReactNode } from 'react';
import { formatDateTime, formatDuration, formatInt, formatTime, formatUsd } from '../lib/format';
import type { LlmCall, RunDetail, RunMessage, ToolCall } from '../lib/schemas';
import { ArgsBlock, TextBlock } from './text';
import { Badge, KeyValues, outcomeTone } from './ui';
import { usePersonaName } from '../lib/persona-name';

/** The run's summary. */
export function RunSummaryView({ detail }: { detail: RunDetail }) {
  const r = detail.run;
  return (
    <KeyValues
      items={[
        [
          'Run',
          <span key="id" className="font-mono text-xs">
            {r.runId}
          </span>,
        ],
        [
          'Kind',
          <Badge key="k" tone="accent">
            {r.kind}
          </Badge>,
        ],
        [
          'Outcome',
          <span key="o" className="flex flex-wrap gap-1">
            <Badge tone={outcomeTone(r.outcome)}>{r.outcome}</Badge>
            {r.fallback && <Badge tone="warn">fallback</Badge>}
          </span>,
        ],
        ['Started', formatDateTime(r.startedAt)],
        ['Ended', r.endedAt !== null ? formatDateTime(r.endedAt) : 'running'],
        ['Lane', `${r.laneName}${r.lane !== null && r.lane !== r.laneName ? ` (${r.lane})` : ''}`],
        ['Person', r.person ?? '–'],
        [
          'Visibility',
          detail.visibility.kind === 'public'
            ? 'public'
            : `private (${detail.visibility.audience.join(', ')})`,
        ],
        ['Models', r.models.length > 0 ? r.models.join(', ') : '–'],
        ['Latency', formatDuration(r.latencyMs)],
        [
          'Tokens',
          `${formatInt(r.inputTokens)} in (${formatInt(r.cachedTokens)} cached) · ${formatInt(r.outputTokens)} out`,
        ],
        ['Cost', formatUsd(r.costUsd)],
        ...(r.error !== null
          ? ([
              [
                'Error',
                <span key="e" className="text-red-600 dark:text-red-400">
                  {r.error}
                </span>,
              ],
            ] as [string, ReactNode][])
          : []),
      ]}
    />
  );
}

/** The messages of a run, as a conversation. */
export function MessagesList({ messages }: { messages: RunMessage[] }) {
  const name = usePersonaName();
  if (messages.length === 0) return <p className="text-zinc-500">No messages.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {messages.map((m) => (
        <li key={m.id} className={`flex ${m.role === 'yuki' ? 'justify-end' : 'justify-start'}`}>
          <div
            className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${m.role === 'yuki' ? 'bg-accent-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800'}`}
          >
            <div
              className={`mb-1 text-xs ${m.role === 'yuki' ? 'text-accent-100' : 'text-zinc-500'}`}
            >
              {m.role === 'yuki' ? name : (m.personId ?? 'user')} · {formatTime(m.time)}
              {m.platformMessageId !== null ? ` · ${m.platformMessageId}` : ''}
            </div>
            <TextBlock text={m.text} maxChars={3000} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The model calls recorded for a run (cost and latency). */
export function LlmCallsTable({ calls }: { calls: LlmCall[] }) {
  if (calls.length === 0) return <p className="text-zinc-500">No model calls.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Purpose</th>
            <th scope="col">Role / model</th>
            <th scope="col">Outcome</th>
            <th scope="col" className="text-right">
              Tokens
            </th>
            <th scope="col" className="text-right">
              Latency
            </th>
            <th scope="col" className="text-right">
              Cost
            </th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id}>
              <td className="whitespace-nowrap">{formatTime(c.time)}</td>
              <td>
                {c.purpose}
                {c.attempt > 1 ? ` (attempt ${c.attempt})` : ''}
              </td>
              <td>
                <div>{c.role}</div>
                <div className="text-xs text-zinc-500">{c.model}</div>
              </td>
              <td>
                <Badge tone={outcomeTone(c.outcome)}>{c.outcome}</Badge>
                {c.error !== null && (
                  <div className="mt-1 text-xs text-red-600 dark:text-red-400">{c.error}</div>
                )}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">
                {formatInt(c.inputTokens)} / {formatInt(c.outputTokens)}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">
                {formatDuration(c.latencyMs)}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">{formatUsd(c.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The tool calls recorded for a run. */
export function ToolCallsList({ calls }: { calls: ToolCall[] }) {
  if (calls.length === 0) return <p className="text-zinc-500">No tool calls.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {calls.map((c) => (
        <li key={c.id} className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="font-medium">{c.tool}</span>
            <Badge tone={c.ok ? 'good' : 'bad'}>{c.ok ? 'ok' : 'failed'}</Badge>
            <span className="text-xs text-zinc-500">
              {formatTime(c.time)} · {formatDuration(c.durationMs)}
            </span>
          </div>
          <ArgsBlock text={c.arguments} />
          {c.resultSummary !== null && (
            <TextBlock text={c.resultSummary} className="mt-2 text-zinc-600 dark:text-zinc-400" />
          )}
        </li>
      ))}
    </ul>
  );
}
