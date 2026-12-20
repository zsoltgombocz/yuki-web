import { Link } from 'react-router';
import { formatDateTime, formatTime, formatUsd } from '../lib/format';
import {
  changeValue,
  formatScore,
  MIND_MIN_CORE,
  MIND_NODE_TYPES,
  personName,
  revisionsOf,
  scoreSeries,
  sparklinePoints,
  typeStyle,
  visibilityLabel,
  type MindNode,
  type MindNodeDetail,
  type NodeSortKey,
  type Thought,
  type Visibility,
} from '../lib/mind';
import { TextBlock } from './text';

/*
 * The Mind page's panels. Every title, body, thought, mood and reason is written by the model:
 * it is rendered as React text only (escaped), never as HTML, and links are built from ids.
 */

/** Tailwind classes for a type's colour dot (the legend and the list). */
const DOT: Record<string, string> = {
  curiosity: 'bg-amber-400',
  opinion: 'bg-violet-400',
  project: 'bg-cyan-400',
  habit: 'bg-emerald-400',
  spark: 'bg-pink-400',
  note: 'bg-slate-400',
};

/** A type's colour dot. */
export function TypeDot({ type }: { type: string }) {
  return (
    <span
      className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[type] ?? DOT.note ?? ''}`}
      aria-hidden="true"
    />
  );
}

/** A small compartment badge for dark panels. */
export function CompartmentBadge({
  visibility,
  people,
}: {
  visibility: Visibility;
  people: ReadonlyMap<string, string>;
}) {
  const label = visibilityLabel(visibility, people);
  return (
    <span
      title={label}
      className={`inline-flex max-w-full items-center truncate rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
        visibility.kind === 'public'
          ? 'bg-zinc-800/70 text-zinc-300 ring-zinc-700'
          : 'bg-rose-950/60 text-rose-200 ring-rose-900'
      }`}
    >
      {label}
    </span>
  );
}

/** The type legend, which is also the type filter (an empty selection shows every type). */
export function MindLegend({
  selected,
  counts,
  onToggle,
}: {
  selected: readonly string[];
  counts: ReadonlyMap<string, number>;
  onToggle: (type: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Node types">
      {MIND_NODE_TYPES.map((t) => {
        const on = selected.length === 0 || selected.includes(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={selected.includes(t)}
            onClick={() => {
              onToggle(t);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
              on
                ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
                : 'border-zinc-800 bg-transparent text-zinc-500 opacity-60'
            }`}
          >
            <TypeDot type={t} />
            {typeStyle(t).label}
            <span className="text-zinc-500 tabular-nums">{counts.get(t) ?? 0}</span>
          </button>
        );
      })}
      <span className="ml-1 inline-flex items-center gap-1.5 text-xs text-zinc-500">
        <span className="inline-block size-2.5 rounded-full bg-zinc-50" aria-hidden="true" />
        Person
      </span>
    </div>
  );
}

/** Shown on a core without the mind API. */
export function MindUnsupported() {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-6 py-10 text-center text-zinc-300">
      <p className="text-base font-medium text-zinc-100">Her mind is not visible on this core.</p>
      <p className="mt-2">
        The Mind page needs {MIND_MIN_CORE}. Update yuki-core to see her curiosities, opinions,
        projects and thoughts here; every other page keeps working.
      </p>
    </div>
  );
}

/** Shown while her mind has no nodes yet. */
export function MindEmptyExplanation({ name }: { name: string }) {
  return (
    <div className="max-w-md rounded-xl border border-zinc-800 bg-zinc-950/80 px-6 py-6 text-center text-zinc-300 backdrop-blur">
      <p className="text-base font-medium text-zinc-100">Nothing here yet.</p>
      <p className="mt-2">
        {name}’s mind fills as she thinks: thought ticks every 20 minutes outside quiet hours bring
        up curiosities, opinions, projects and sparks, research answers the itchy questions, and
        conversations leave notes about people. New nodes appear here live.
      </p>
    </div>
  );
}

/** One thought of the stream of consciousness. */
export function ThoughtItem({
  thought,
  people,
  titles,
  onSelectNode,
}: {
  thought: Thought;
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  onSelectNode?: (id: string) => void;
}) {
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
        <time dateTime={thought.ts} title={formatDateTime(thought.ts)}>
          {formatTime(thought.ts)}
        </time>
        {thought.mood !== null && thought.mood !== '' && (
          <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-zinc-300">{thought.mood}</span>
        )}
        <CompartmentBadge visibility={thought.visibility} people={people} />
      </div>
      <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-zinc-200">
        {thought.text}
      </p>
      {thought.nodeIds.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {thought.nodeIds.map((id) => (
            <button
              key={id}
              type="button"
              className="max-w-full truncate rounded border border-zinc-800 px-1.5 py-0.5 text-left text-[11px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
              onClick={() => onSelectNode?.(id)}
            >
              {titles.get(id) ?? 'a node no longer here'}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** The stream of consciousness, newest first. */
export function ThoughtList({
  thoughts,
  people,
  titles,
  onSelectNode,
}: {
  thoughts: readonly Thought[];
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  onSelectNode?: (id: string) => void;
}) {
  if (thoughts.length === 0)
    return <p className="py-6 text-center text-xs text-zinc-500">No thoughts yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-zinc-800/80">
      {thoughts.map((t) => (
        <ThoughtItem
          key={t.id}
          thought={t}
          people={people}
          titles={titles}
          {...(onSelectNode !== undefined ? { onSelectNode } : {})}
        />
      ))}
    </ul>
  );
}

/** A score over time, as a small line. */
export function ScoreSparkline({ points, label }: { points: string; label: string }) {
  if (points === '') return null;
  return (
    <svg
      viewBox="-2 -2 164 40"
      className="h-10 w-full text-amber-300"
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <rect x="-2" y="-2" width="164" height="40" rx="4" className="fill-zinc-900" />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** A run link, built from the id only. */
function RunLink({ runId }: { runId: string }) {
  return (
    <Link
      to={`/runs/${encodeURIComponent(runId)}`}
      className="font-mono text-[11px] text-accent-400 hover:underline"
    >
      {runId}
    </Link>
  );
}

/** The detail of one node: what it is, its score over time, revisions, thoughts and runs. */
export function MindNodeDetailView({
  detail,
  people,
  titles,
  now,
  onSelectNode,
}: {
  detail: MindNodeDetail;
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  now: number;
  onSelectNode?: (id: string) => void;
}) {
  const n = detail.node;
  const style = typeStyle(n.type);
  const series = scoreSeries(n, detail.events, now);
  const revisions = revisionsOf(detail.events);
  const totalCost = detail.runs.reduce((s, r) => s + r.costUsd, 0);
  const select = (id: string): void => {
    onSelectNode?.(id);
  };
  return (
    <div className="flex flex-col gap-4 text-sm text-zinc-300">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <TypeDot type={n.type} />
          <span className="font-medium text-zinc-200">{style.label}</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">{n.status}</span>
          <CompartmentBadge visibility={n.visibility} people={people} />
        </div>
        <h3 className="text-base leading-snug font-semibold break-words text-zinc-50">{n.title}</h3>
        {n.personId !== null && (
          <p className="text-xs text-zinc-400">About {personName(people, n.personId)}</p>
        )}
        {n.body !== '' && (
          <TextBlock
            text={n.body}
            maxChars={600}
            className="text-zinc-300 [&_.pre]:font-sans [&_.pre]:text-sm"
          />
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-zinc-500">{style.scoreLabel} now</dt>
        <dd className="text-zinc-100 tabular-nums">{formatScore(n.score)}</dd>
        <dt className="text-zinc-500">Created</dt>
        <dd>
          <time dateTime={n.createdAt}>{formatDateTime(n.createdAt)}</time>
        </dd>
        <dt className="text-zinc-500">Last touched</dt>
        <dd>
          <time dateTime={n.lastTouchedAt}>{formatDateTime(n.lastTouchedAt)}</time>
        </dd>
        <dt className="text-zinc-500">Origin</dt>
        <dd className="break-words">{n.origin === '' ? '–' : n.origin}</dd>
      </dl>

      {series.length > 1 && (
        <section className="flex flex-col gap-1">
          <h4 className="label">{style.scoreLabel} over time</h4>
          <ScoreSparkline
            points={sparklinePoints(series, 160, 36)}
            label={`${style.scoreLabel} over time`}
          />
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <h4 className="label">Revisions ({revisions.length})</h4>
        {revisions.length === 0 ? (
          <p className="text-xs text-zinc-500">None.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {revisions.map((r) => (
              <li
                key={r.id}
                className="rounded-md border border-zinc-800 bg-zinc-900/60 px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                  <span className="font-medium text-zinc-300">{r.type}</span>
                  <time dateTime={r.ts}>{formatTime(r.ts)}</time>
                  {r.runId !== null && <RunLink runId={r.runId} />}
                </div>
                {r.changes.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-0.5 text-xs">
                    {r.changes.map((c) =>
                      c.field === 'body' || c.field === 'data' ? (
                        <li key={c.field}>
                          <details>
                            <summary className="cursor-pointer text-zinc-400">
                              {c.field} changed
                            </summary>
                            <div className="mt-1 grid gap-1">
                              <span className="text-zinc-500">before</span>
                              <TextBlock text={changeValue(c.from)} maxChars={400} />
                              <span className="text-zinc-500">after</span>
                              <TextBlock text={changeValue(c.to)} maxChars={400} />
                            </div>
                          </details>
                        </li>
                      ) : (
                        <li key={c.field} className="break-words">
                          <span className="text-zinc-500">{c.field}: </span>
                          {r.type !== 'created' && (
                            <>
                              <span className="text-zinc-400">{changeValue(c.from)}</span>
                              <span className="text-zinc-600"> → </span>
                            </>
                          )}
                          <span className="text-zinc-100">{changeValue(c.to)}</span>
                        </li>
                      ),
                    )}
                  </ul>
                )}
                {r.reason !== null && (
                  <p className="mt-1 text-xs break-words whitespace-pre-wrap text-zinc-400">
                    <span className="text-zinc-500">why: </span>
                    {r.reason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {detail.edges.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h4 className="label">Links ({detail.edges.length})</h4>
          <ul className="flex flex-col gap-1 text-xs">
            {detail.edges.map((e) => {
              const other = e.from === n.id ? e.to : e.from;
              return (
                <li key={e.id} className="flex items-center gap-1.5">
                  <span className="text-zinc-500">{e.kind.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    className="truncate text-left text-zinc-200 hover:underline"
                    onClick={() => {
                      select(other);
                    }}
                  >
                    {titles.get(other) ?? 'a node no longer here'}
                  </button>
                  <span className="ml-auto text-zinc-600 tabular-nums">×{e.uses}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <h4 className="label">Thoughts ({detail.thoughts.length})</h4>
        <ThoughtList
          thoughts={detail.thoughts}
          people={people}
          titles={titles}
          onSelectNode={select}
        />
      </section>

      <section className="flex flex-col gap-1.5">
        <h4 className="label">
          Runs ({detail.runs.length}
          {detail.runs.length > 0 ? `, ${formatUsd(totalCost)}` : ''})
        </h4>
        {detail.runs.length === 0 ? (
          <p className="text-xs text-zinc-500">No run worked on it.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {detail.runs.map((r) => (
              <li key={r.runId} className="flex items-center gap-2">
                <RunLink runId={r.runId} />
                <time dateTime={r.at} className="text-zinc-500">
                  {formatTime(r.at)}
                </time>
                <span className="ml-auto text-zinc-300 tabular-nums">{formatUsd(r.costUsd)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const COLUMNS: { key: NodeSortKey; label: string }[] = [
  { key: 'type', label: 'Type' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'score', label: 'Score' },
  { key: 'visibility', label: 'Visibility' },
  { key: 'lastTouchedAt', label: 'Last touched' },
];

/** The list tab: a plain sortable table of the nodes, for debugging. */
export function MindNodeTable({
  nodes,
  people,
  sort,
  onSort,
  onSelect,
}: {
  nodes: readonly MindNode[];
  people: ReadonlyMap<string, string>;
  sort: { key: NodeSortKey; dir: 'asc' | 'desc' };
  onSort: (key: NodeSortKey) => void;
  onSelect: (id: string) => void;
}) {
  if (nodes.length === 0)
    return <p className="py-8 text-center text-zinc-500">No nodes match the filters.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                aria-sort={
                  sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button
                  type="button"
                  className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                  onClick={() => {
                    onSort(c.key);
                  }}
                >
                  {c.label}
                  {sort.key === c.key && (
                    <span aria-hidden="true">{sort.dir === 'asc' ? '↑' : '↓'}</span>
                  )}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {nodes.map((n) => (
            <tr key={n.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
              <td>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <TypeDot type={n.type} />
                  {typeStyle(n.type).label}
                </span>
              </td>
              <td className="max-w-md">
                <button
                  type="button"
                  className="text-left break-words hover:underline"
                  onClick={() => {
                    onSelect(n.id);
                  }}
                >
                  {n.title === '' ? '(untitled)' : n.title}
                </button>
              </td>
              <td className="whitespace-nowrap">{n.status}</td>
              <td className="tabular-nums">{formatScore(n.score)}</td>
              <td className="max-w-48 truncate" title={visibilityLabel(n.visibility, people)}>
                {visibilityLabel(n.visibility, people)}
              </td>
              <td className="whitespace-nowrap">
                <time dateTime={n.lastTouchedAt}>{formatTime(n.lastTouchedAt)}</time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
