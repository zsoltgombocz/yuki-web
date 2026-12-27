import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatUsd } from '../lib/format';
import {
  areaPaths,
  changeSummary,
  changeValue,
  drawerText,
  formatScore,
  MIND_MIN_CORE,
  LEGEND_TYPES,
  MIND_NODE_TYPES,
  personName,
  relativeTime,
  revisionsOf,
  scoreHistory,
  seriesCoords,
  shortDate,
  shortDateTime,
  typeStyle,
  visibilityLabel,
  type MindNode,
  type MindNodeDetail,
  type NodeSortKey,
  type ScoreHistory,
  type Thought,
  type TypeGlyph as Glyph,
  type Visibility,
} from '../lib/mind';
import {
  builtinLabel,
  canUndoEvent,
  habitGroups,
  habitInfo,
  habitRhythm,
  HABIT_RUNS_SHOWN,
  ratingLabel,
  sparkInfo,
  sparkKindLabel,
  sparkOutcomeLabel,
  undoneEvents,
  type HabitInfo,
  type HabitRating,
} from '../lib/mind-habits';
import { opinionStatements, projectInfo } from '../lib/mind-timeline';
import { IconClose, IconLock } from './icons';
import { TextBlock } from './text';

/*
 * The Mind page's panels, on the always-dark stage. Every title, body, thought, mood and reason
 * is written by the model: it is rendered as React text only (escaped), never as HTML, and links
 * are built from ids.
 */

/** A type's small icon (circle, diamond, rounded square, triangle, star, square, or a ring). */
export function TypeGlyph({
  glyph,
  color,
  size = 10,
}: {
  glyph: Glyph | 'ring';
  color: string;
  size?: number;
}) {
  const shape = (() => {
    switch (glyph) {
      case 'circle':
        return <circle cx="6" cy="6" r="5" fill={color} />;
      case 'diamond':
        return <path d="M6 0.6 11.4 6 6 11.4 0.6 6z" fill={color} />;
      case 'rounded':
        return <rect x="1" y="1" width="10" height="10" rx="2.6" fill={color} />;
      case 'triangle':
        return <path d="M6 1 11.2 10.6H0.8z" fill={color} />;
      case 'star':
        return <path d="M6 0 7.4 4.6 12 6 7.4 7.4 6 12 4.6 7.4 0 6 4.6 4.6z" fill={color} />;
      case 'square':
        return <rect x="2.5" y="2.5" width="7" height="7" rx="1" fill={color} />;
      case 'ring':
        return <circle cx="6" cy="6" r="4.6" fill="none" stroke={color} strokeWidth="1.4" />;
    }
  })();
  return (
    <svg
      viewBox="0 0 12 12"
      width={size}
      height={size}
      className="inline-block shrink-0"
      aria-hidden="true"
    >
      {shape}
    </svg>
  );
}

/** Text colour classes per type (literal strings, so the stylesheet has them). */
const TYPE_TEXT: Record<string, string> = {
  curiosity: 'text-[#f5b83d]',
  opinion: 'text-[#9b8cff]',
  project: 'text-[#4fd1e8]',
  habit: 'text-[#4ade80]',
  spark: 'text-[#f472b6]',
  note: 'text-[#94a3b8]',
};

/** A type's text colour class; unknown types use the note colour. */
export function typeTextClass(type: string): string {
  return TYPE_TEXT[type] ?? TYPE_TEXT.note ?? '';
}

/**
 * A score (0–1) as a thin bar. Drawn as SVG with attributes, not inline styles, which the
 * Content-Security-Policy keeps out of the markup.
 */
export function ScoreBar({
  score,
  color,
  className,
  track = 'rgb(255 255 255 / 0.1)',
}: {
  score: number;
  color: string;
  className?: string;
  /** The colour of the empty part (the default suits the dark stage). */
  track?: string;
}) {
  const w = Math.max(0, Math.min(1, score)) * 100;
  return (
    <svg
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className={`h-1 shrink-0 overflow-hidden rounded-full ${className ?? ''}`}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="100" height="4" rx="2" fill={track} />
      <rect x="0" y="0" width={w.toFixed(1)} height="4" rx="2" fill={color} />
    </svg>
  );
}

/** A type's coloured icon. */
export function TypeDot({ type, size }: { type: string; size?: number }) {
  const s = typeStyle(type);
  return <TypeGlyph glyph={s.glyph} color={s.color} {...(size !== undefined ? { size } : {})} />;
}

/** A compartment pill: neutral for public, fuchsia with a lock for private. */
export function CompartmentBadge({
  visibility,
  people,
}: {
  visibility: Visibility;
  people: ReadonlyMap<string, string>;
}) {
  const label = visibilityLabel(visibility, people);
  const priv = visibility.kind === 'private';
  return (
    <span
      title={label}
      className={`inline-flex max-w-full min-w-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
        priv
          ? 'bg-fuchsia-500/10 text-fuchsia-300 ring-fuchsia-400/40'
          : 'bg-white/5 text-[#8a90a6] ring-white/10'
      }`}
    >
      {priv && <IconLock className="size-3 shrink-0" />}
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * A status pill: amber while open, green when answered or active, blue while paused, faint when
 * archived, dropped, ended or faded.
 */
export function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'open'
      ? 'bg-amber-400/10 text-amber-300 ring-amber-400/40'
      : status === 'answered' || status === 'active'
        ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/40'
        : status === 'paused'
          ? 'bg-sky-400/10 text-sky-300 ring-sky-400/40'
          : 'bg-white/5 text-[#8a90a6] ring-white/10';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${tone}`}
    >
      {status === '' ? '–' : status}
    </span>
  );
}

/** The type legend, which is also the type filter (an empty selection shows every type). */
export function MindLegend({
  selected,
  counts,
  people = 0,
  onToggle,
}: {
  selected: readonly string[];
  counts: ReadonlyMap<string, number>;
  /** How many person anchors are shown. */
  people?: number;
  onToggle: (type: string) => void;
}) {
  return (
    <div
      className="flex max-w-[19rem] flex-wrap items-center gap-1.5"
      role="group"
      aria-label="Node types"
    >
      {MIND_NODE_TYPES.filter(
        (t) => LEGEND_TYPES.includes(t) || (counts.get(t) ?? 0) > 0 || selected.includes(t),
      ).map((t) => {
        const on = selected.length === 0 || selected.includes(t);
        const style = typeStyle(t);
        return (
          <button
            key={t}
            type="button"
            aria-pressed={selected.includes(t)}
            onClick={() => {
              onToggle(t);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors duration-300 ${
              on
                ? 'border-white/10 bg-white/[0.06] text-[#e6e8f0] hover:bg-white/10'
                : 'border-white/5 bg-transparent text-[#8a90a6] opacity-50 hover:opacity-80'
            }`}
          >
            <TypeGlyph glyph={style.glyph} color={style.color} />
            {style.label}
            <span className="text-[#8a90a6] tabular-nums">{counts.get(t) ?? 0}</span>
          </button>
        );
      })}
      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-xs text-[#e6e8f0]">
        <TypeGlyph glyph="ring" color="#e6e8f0" />
        Person
        <span className="text-[#8a90a6] tabular-nums">{people}</span>
      </span>
      <details className="group w-full">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[11px] text-[#8a90a6] transition-colors duration-300 select-none hover:text-[#e6e8f0] [&::-webkit-details-marker]:hidden">
          <span
            className="inline-flex size-4 items-center justify-center rounded-full border border-white/15 text-[10px] leading-none"
            aria-hidden="true"
          >
            ?
          </span>
          <span className="group-open:hidden">What the marks mean</span>
          <span className="hidden group-open:inline">Hide the key</span>
        </summary>
        <div className="mt-2 border-t border-white/5 px-1 pt-2">
          <MindKey />
        </div>
      </details>
    </div>
  );
}

/** The colours the key draws its marks in (the same fixed stage colours the graph uses). */
const KEY = {
  curiosity: '#f5b83d',
  faint: '#5d4a22',
  private: 'rgb(232 121 249 / 0.6)',
  text: '#e6e8f0',
  stage: '#0b0d14',
} as const;

/** One line of {@link MindKey}: a small drawing of the mark and what it means. */
function KeyRow({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <svg viewBox="0 0 24 24" width={18} height={18} className="shrink-0" aria-hidden="true">
        {mark}
      </svg>
      <span>{children}</span>
    </li>
  );
}

/**
 * What the marks on the graph mean: colour, size and brightness, and the rings, glows and icons
 * drawn around nodes. Drawn as SVG attributes (no inline styles, which the Content-Security-Policy
 * keeps out of the markup).
 */
export function MindKey() {
  return (
    <ul className="space-y-1.5 text-[11px] leading-snug text-[#c4c8d8]" aria-label="Graph key">
      <KeyRow
        mark={
          <>
            <circle cx="5" cy="17" r="2.5" fill={KEY.faint} />
            <circle cx="15" cy="10" r="7" fill={KEY.curiosity} />
          </>
        }
      >
        Colour is the type.{' '}
        <strong className="font-medium text-[#e6e8f0]">Bigger and brighter</strong> = itchier
        (confidence for opinions, strength for habits and sparks); untouched nodes dim a little.
      </KeyRow>
      <KeyRow
        mark={
          <>
            <circle cx="12" cy="12" r="5" fill={KEY.curiosity} />
            <circle
              cx="12"
              cy="12"
              r="10"
              fill="none"
              stroke={KEY.private}
              strokeWidth="1.5"
              strokeDasharray="3 2.4"
            />
          </>
        }
      >
        Dashed pink ring: private to someone
      </KeyRow>
      <KeyRow
        mark={
          <>
            <circle
              cx="12"
              cy="12"
              r="8.5"
              fill="none"
              stroke={KEY.curiosity}
              strokeOpacity="0.35"
              strokeWidth="4"
            />
            <circle cx="12" cy="12" r="5" fill={KEY.curiosity} />
          </>
        }
      >
        Soft glow: touched in the last hour
      </KeyRow>
      <KeyRow
        mark={
          <>
            <circle cx="12" cy="12" r="5" fill={KEY.curiosity} />
            <circle cx="12" cy="12" r="9" fill="none" stroke="#f8cd77" strokeWidth="2" />
          </>
        }
      >
        Halo: being worked on right now
      </KeyRow>
      <KeyRow
        mark={
          <>
            <circle cx="12" cy="12" r="8" fill={KEY.curiosity} />
            <path
              d="M8 12.3l2.6 2.6L16 9.5"
              fill="none"
              stroke={KEY.stage}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        }
      >
        Check mark: answered
      </KeyRow>
      <KeyRow
        mark={
          <circle
            cx="12"
            cy="12"
            r="7"
            fill="none"
            stroke={KEY.curiosity}
            strokeOpacity="0.3"
            strokeWidth="1.5"
          />
        }
      >
        Faint and hollow: dropped or archived
      </KeyRow>
      <KeyRow
        mark={
          <>
            <circle cx="12" cy="12" r="8.5" fill="none" stroke={KEY.text} strokeWidth="1.5" />
            {/* An initial "A", drawn as a path (no text element on the stage's key). */}
            <path
              d="M9 16 12 8l3 8M10.1 13.2h3.8"
              fill="none"
              stroke={KEY.text}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        }
      >
        White ring with an initial: a person
      </KeyRow>
      <KeyRow mark={<path d="M12 4 20 18.5H4z" fill="#4ade80" />}>
        Green triangle: a habit, a routine of hers (bigger = stronger)
      </KeyRow>
      <KeyRow mark={<path d="M12 3 14 10 21 12 14 14 12 21 10 14 3 12 10 10z" fill="#f472b6" />}>
        Pink star: a spark, something that did not fit the usual
      </KeyRow>
      <li className="pt-0.5 text-[#8a90a6]">
        The three itchiest open curiosities always show their name; other names appear as you zoom
        in.
      </li>
    </ul>
  );
}

/** Shown on a core without the mind API. */
export function MindUnsupported() {
  return (
    <div className="mind-stage rounded-xl px-6 py-10 text-center">
      <p className="text-base font-medium text-[#e6e8f0]">Her mind is not visible on this core.</p>
      <p className="mt-2 text-[#8a90a6]">
        The Mind page needs {MIND_MIN_CORE}. Update yuki-core to see her curiosities, opinions,
        projects and thoughts here; every other page keeps working.
      </p>
    </div>
  );
}

/** Shown while her mind has no nodes yet: a breathing dot and when to come back. */
export function MindEmptyExplanation({ name }: { name: string }) {
  return (
    <div className="flex max-w-md flex-col items-center gap-6 text-center">
      <div className="mind-breathe" aria-hidden="true" />
      <div>
        <p className="text-base leading-relaxed text-[#e6e8f0]">
          Her mind fills as she thinks — a thought every 20 minutes outside quiet hours. Come back
          in a little while.
        </p>
        <p className="mt-2 text-xs text-[#8a90a6]">
          {name}’s curiosities, opinions, projects and sparks appear here live, research answers the
          itchy questions, and conversations leave notes about people.
        </p>
      </div>
    </div>
  );
}

/** One thought of the stream of consciousness: italic text, its time and its node's colour. */
export function ThoughtItem({
  thought,
  people,
  titles,
  types,
  now,
  onSelectNode,
}: {
  thought: Thought;
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  /** Node id → type, for the dot's colour. */
  types?: ReadonlyMap<string, string>;
  now?: number;
  onSelectNode?: (id: string) => void;
}) {
  const first = thought.nodeIds[0];
  const type = first === undefined ? undefined : types?.get(first);
  return (
    <li className="flex gap-2.5 py-3">
      <span className="mt-1.5">
        {type !== undefined ? (
          <TypeDot type={type} size={8} />
        ) : (
          <TypeGlyph glyph="circle" color="#8a90a6" size={8} />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-[#e6e8f0] italic">
          {thought.text}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8a90a6]">
          <time dateTime={thought.ts} title={shortDateTime(thought.ts)}>
            {now === undefined ? shortDateTime(thought.ts) : relativeTime(thought.ts, now)}
          </time>
          {thought.mood !== null && thought.mood !== '' && (
            <span className="rounded-full bg-white/5 px-1.5 py-0.5 text-[#c4c8d8]">
              {thought.mood}
            </span>
          )}
          <CompartmentBadge visibility={thought.visibility} people={people} />
        </div>
        {thought.nodeIds.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {thought.nodeIds.map((id) => (
              <button
                key={id}
                type="button"
                className="max-w-full truncate rounded-md border border-white/10 px-1.5 py-0.5 text-left text-[11px] text-[#8a90a6] transition-colors hover:border-white/20 hover:text-[#e6e8f0]"
                onClick={() => onSelectNode?.(id)}
              >
                {titles.get(id) ?? 'a node no longer here'}
              </button>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

/** The stream of consciousness, newest first. */
export function ThoughtList({
  thoughts,
  people,
  titles,
  types,
  now,
  onSelectNode,
}: {
  thoughts: readonly Thought[];
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  types?: ReadonlyMap<string, string>;
  now?: number;
  onSelectNode?: (id: string) => void;
}) {
  if (thoughts.length === 0)
    return <p className="py-6 text-center text-xs text-[#8a90a6]">No thoughts yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-white/5">
      {thoughts.map((t) => (
        <ThoughtItem
          key={t.id}
          thought={t}
          people={people}
          titles={titles}
          {...(types !== undefined ? { types } : {})}
          {...(now !== undefined ? { now } : {})}
          {...(onSelectNode !== undefined ? { onSelectNode } : {})}
        />
      ))}
    </ul>
  );
}

const CHART_W = 300;
const CHART_H = 56;

/**
 * The score over time as a filled line with dots where research ran, the first date and "now"
 * under it. A single value is one dot with "No history yet".
 */
export function ScoreChart({
  history,
  color,
  label,
}: {
  history: ScoreHistory;
  color: string;
  label: string;
}) {
  const { points, research, hasHistory } = history;
  if (points.length === 0) return <p className="text-xs text-[#8a90a6]">No score yet.</p>;
  const first = points[0]?.t ?? 0;
  const last = points[points.length - 1]?.t ?? first;
  const coords = seriesCoords(points, CHART_W, CHART_H);
  const dots = seriesCoords(research, CHART_W, CHART_H, { first, last });
  const { line, area } = areaPaths(coords, CHART_H);
  const single = coords[0];
  return (
    <div className="flex flex-col gap-1.5">
      <svg
        viewBox={`-4 -4 ${CHART_W + 8} ${CHART_H + 8}`}
        className="h-16 w-full"
        role="img"
        aria-label={label}
        preserveAspectRatio="none"
      >
        <line
          x1="0"
          x2={CHART_W}
          y1={CHART_H}
          y2={CHART_H}
          stroke="rgb(255 255 255 / 0.08)"
          vectorEffect="non-scaling-stroke"
        />
        {hasHistory ? (
          <>
            <path d={area} fill={color} fillOpacity={0.14} />
            <path
              d={line}
              fill="none"
              stroke={color}
              strokeWidth={1.6}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {dots.map((d, i) => (
              <circle
                key={i}
                cx={d.x}
                cy={d.y}
                r={3}
                fill={color}
                stroke="#0b0d14"
                strokeWidth={1.2}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </>
        ) : (
          single !== undefined && <circle cx={single.x} cy={single.y} r={3.5} fill={color} />
        )}
      </svg>
      <div className="flex items-center justify-between text-[11px] text-[#8a90a6]">
        {hasHistory ? (
          <>
            <span>{shortDate(first)}</span>
            {research.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <TypeGlyph glyph="circle" color={color} size={7} />
                research run
              </span>
            )}
            <span>now</span>
          </>
        ) : (
          <span className="w-full text-center">No history yet</span>
        )}
      </div>
    </div>
  );
}

/** A run link, built from the id only. */
function RunLink({ runId }: { runId: string }) {
  return (
    <Link
      to={`/runs/${encodeURIComponent(runId)}`}
      className="font-mono text-[11px] text-[#a99dfa] hover:underline"
    >
      {runId}
    </Link>
  );
}

/** A section heading in the details panel. */
function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h4 className="text-[11px] font-semibold tracking-[0.08em] text-[#8a90a6] uppercase">
      {children}
    </h4>
  );
}

/** Rating badge colours on the dark stage (literal strings, so the stylesheet has them). */
const RATING_TONE: Record<HabitRating | 'none', string> = {
  enjoyed: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/40',
  learned: 'bg-sky-400/10 text-sky-300 ring-sky-400/40',
  dull: 'bg-white/5 text-[#8a90a6] ring-white/15',
  none: 'bg-transparent text-[#5d6378] ring-white/10',
};

/** A small badge for one habit run: how it felt to her, with its time on hover. */
export function RunBadge({ at, rating }: { at: string; rating: HabitRating | null }) {
  return (
    <span
      title={shortDateTime(at)}
      className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ring-1 ring-inset ${
        RATING_TONE[rating ?? 'none']
      }`}
    >
      {ratingLabel(rating)}
    </span>
  );
}

/** Whether a habit is a built-in (and which) or one of her own. */
export function HabitOrigin({ info }: { info: Pick<HabitInfo, 'builtin'> }) {
  return info.builtin !== null ? (
    <span className="text-[#e6e8f0]">
      Built in <span className="text-[#8a90a6]">· {builtinLabel(info.builtin)}</span>
    </span>
  ) : (
    <span className="text-[#e6e8f0]">Her own</span>
  );
}

/** A habit's task, rhythm, tools, why and last runs. */
function HabitSection({ info }: { info: HabitInfo }) {
  const runs = info.runs.slice(0, HABIT_RUNS_SHOWN);
  return (
    <section className="flex flex-col gap-2 border-t border-white/5 pt-4" aria-label="Habit">
      <SectionTitle>Habit</SectionTitle>
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-[13px]">
        <dt className="text-[#8a90a6]">Kind</dt>
        <dd>
          <HabitOrigin info={info} />
        </dd>
        <dt className="text-[#8a90a6]">Task</dt>
        <dd className="break-words whitespace-pre-wrap text-[#e6e8f0]">
          {info.task === '' ? '–' : info.task}
        </dd>
        <dt className="text-[#8a90a6]">Rhythm</dt>
        <dd className="text-[#e6e8f0]">{habitRhythm(info)}</dd>
        <dt className="text-[#8a90a6]">Tools</dt>
        <dd className="flex flex-wrap gap-1">
          {info.tools.length === 0 ? (
            <span className="text-[#8a90a6]">none</span>
          ) : (
            info.tools.map((t) => (
              <span
                key={t}
                className="rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[11px] break-all text-[#c4c8d8]"
              >
                {t}
              </span>
            ))
          )}
        </dd>
        {info.why !== '' && (
          <>
            <dt className="text-[#8a90a6]">Why</dt>
            <dd className="break-words whitespace-pre-wrap text-[#c4c8d8] italic">{info.why}</dd>
          </>
        )}
        <dt className="text-[#8a90a6]">Last runs</dt>
        <dd className="flex flex-wrap gap-1">
          {runs.length === 0 ? (
            <span className="text-[#8a90a6]">Not run yet</span>
          ) : (
            runs.map((r, i) => (
              <RunBadge key={`${r.at}-${String(i)}`} at={r.at} rating={r.rating} />
            ))
          )}
        </dd>
      </dl>
    </section>
  );
}

/**
 * The detail of one node: its full text, what it is, its score over time, the changes with
 * their reasons (each with its event id, and Undo where root can undo it), links, thoughts and
 * runs.
 */
export function MindNodeDetailView({
  detail,
  people,
  titles,
  now,
  onSelectNode,
  onClose,
  undo,
}: {
  detail: MindNodeDetail;
  people: ReadonlyMap<string, string>;
  titles: ReadonlyMap<string, string>;
  now: number;
  onSelectNode?: (id: string) => void;
  onClose?: () => void;
  /** Undo of one change: without it the changes show no Undo buttons. */
  undo?: {
    /** Files the undo of one event (after the owner confirmed it). */
    onUndo: (eventId: number) => void;
    /** An undo is on its way or waits for the server: the buttons stay disabled. */
    busy: boolean;
    /** The status line of the last undo filed for this node. */
    status?: ReactNode;
  };
}) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const n = detail.node;
  const style = typeStyle(n.type);
  const text = drawerText(n);
  const history = scoreHistory(n, detail.events, now);
  const revisions = revisionsOf(detail.events);
  const totalCost = detail.runs.reduce((s, r) => s + r.costUsd, 0);
  const researchRuns = detail.events.filter((e) => e.type === 'research').length;
  const answer = detail.edges.find((e) => e.kind === 'answered_by' && e.from === n.id);
  const select = (id: string): void => {
    onSelectNode?.(id);
  };
  const score = n.score === null ? null : Math.max(0, Math.min(1, n.score));
  const statements = opinionStatements(n);
  const project = projectInfo(n);
  const habit = habitInfo(n);
  const spark = sparkInfo(n, detail.edges);
  const eventsById = new Map(detail.events.map((e) => [e.id, e] as const));
  const undone = undoneEvents(detail.events);
  return (
    <div className="flex flex-col gap-5 text-sm text-[#c4c8d8]">
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs">
            <TypeDot type={n.type} />
            <span className={`font-medium ${typeTextClass(n.type)}`}>{style.label}</span>
            <StatusPill status={n.status} />
            <CompartmentBadge visibility={n.visibility} people={people} />
          </div>
          {onClose !== undefined && (
            <button
              type="button"
              className="mind-icon-btn size-8 shrink-0"
              aria-label="Close the node details"
              onClick={onClose}
            >
              <IconClose className="size-4" />
            </button>
          )}
        </div>
        <h3 className="text-lg leading-snug font-semibold break-words whitespace-pre-wrap text-[#e6e8f0]">
          {text.heading}
        </h3>
        {text.body !== null && (
          <TextBlock
            text={text.body}
            maxChars={800}
            className="text-[#c4c8d8] [&_.pre]:font-sans [&_.pre]:text-sm"
          />
        )}
      </div>

      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-[13px]">
        <dt className="text-[#8a90a6]">
          <span className="capitalize">{style.scoreLabel}</span> now
        </dt>
        <dd className="flex items-center gap-3 text-[#e6e8f0] tabular-nums">
          {formatScore(n.score)}
          {score !== null && <ScoreBar score={score} color={style.color} className="w-24" />}
        </dd>
        <dt className="text-[#8a90a6]">Created</dt>
        <dd className="text-[#e6e8f0]">
          <time dateTime={n.createdAt}>{shortDateTime(n.createdAt)}</time>
        </dd>
        <dt className="text-[#8a90a6]">Last touched</dt>
        <dd className="text-[#e6e8f0]">
          <time dateTime={n.lastTouchedAt} title={shortDateTime(n.lastTouchedAt)}>
            {relativeTime(n.lastTouchedAt, now)}
          </time>
        </dd>
        <dt className="text-[#8a90a6]">Origin</dt>
        <dd className="break-words text-[#e6e8f0] first-letter:uppercase">
          {n.origin === '' ? '–' : n.origin}
        </dd>
        {n.personId !== null && (
          <>
            <dt className="text-[#8a90a6]">About</dt>
            <dd className="break-words text-[#e6e8f0]">{personName(people, n.personId)}</dd>
          </>
        )}
        <dt className="text-[#8a90a6]">Research runs</dt>
        <dd className="text-[#e6e8f0] tabular-nums">{researchRuns}</dd>
        {n.type === 'curiosity' && (
          <>
            <dt className="text-[#8a90a6]">Answer</dt>
            <dd className="break-words">
              {answer !== undefined ? (
                <button
                  type="button"
                  className="text-left text-[#e6e8f0] hover:underline"
                  onClick={() => {
                    select(answer.to);
                  }}
                >
                  {titles.get(answer.to) ?? 'Answered'}
                </button>
              ) : n.status === 'answered' ? (
                <span className="text-[#e6e8f0]">Answered</span>
              ) : (
                <span className="text-[#8a90a6]">Not answered yet</span>
              )}
            </dd>
          </>
        )}
      </dl>

      {statements.length > 0 && (
        <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
          <SectionTitle>What she has said ({statements.length})</SectionTitle>
          <ol className="flex flex-col gap-2.5 text-[13px]">
            {statements.map((st, i) => (
              <li key={`${st.at}-${String(i)}`} className="flex flex-col gap-0.5">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`min-w-0 flex-1 break-words whitespace-pre-wrap ${
                      i === 0 ? 'text-[#e6e8f0]' : 'text-[#c4c8d8]'
                    }`}
                  >
                    {st.statement}
                  </span>
                  <span className="shrink-0 text-[11px] text-[#8a90a6] tabular-nums">
                    {formatScore(st.confidence)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#8a90a6]">
                  <time dateTime={st.at} className="tabular-nums">
                    {shortDateTime(st.at)}
                  </time>
                  {typeof st.runId === 'string' && <RunLink runId={st.runId} />}
                </div>
                {typeof st.reason === 'string' && st.reason !== '' && (
                  <p className="text-xs break-words whitespace-pre-wrap text-[#8a90a6] italic">
                    {st.reason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {project !== null && (project.goal !== null || project.notes.length > 0) && (
        <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
          <SectionTitle>{project.video ? 'Video project' : 'Project'}</SectionTitle>
          {project.goal !== null && (
            <p className="text-[13px] break-words whitespace-pre-wrap text-[#e6e8f0]">
              <span className="mr-1.5 text-[#8a90a6]">Goal</span>
              {project.goal}
            </p>
          )}
          {project.notes.length > 0 && (
            <ol className="flex flex-col gap-1.5 text-xs">
              {project.notes.map((note, i) => (
                <li key={`${note.at}-${String(i)}`} className="flex gap-2">
                  <time dateTime={note.at} className="w-24 shrink-0 text-[#8a90a6] tabular-nums">
                    {shortDateTime(note.at)}
                  </time>
                  <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
                    {note.text}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {habit !== null && <HabitSection info={habit} />}

      {spark !== null && (
        <section className="flex flex-col gap-2 border-t border-white/5 pt-4" aria-label="Spark">
          <SectionTitle>Spark</SectionTitle>
          <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-[13px]">
            <dt className="text-[#8a90a6]">What</dt>
            <dd className="text-[#e6e8f0]">
              {spark.kind === null ? '–' : sparkKindLabel(spark.kind)}
            </dd>
            <dt className="text-[#8a90a6]">Strength</dt>
            <dd className="flex flex-wrap items-center gap-2 text-[#e6e8f0] tabular-nums">
              {formatScore(n.score)}
              {spark.strong ? (
                <span className="rounded-full bg-pink-400/10 px-2 py-0.5 text-[11px] font-medium text-pink-300 ring-1 ring-pink-400/40 ring-inset">
                  strong
                </span>
              ) : (
                <span className="text-[11px] text-[#8a90a6]">not strong</span>
              )}
            </dd>
            <dt className="text-[#8a90a6]">Status</dt>
            <dd>
              <StatusPill status={n.status} />
            </dd>
            <dt className="text-[#8a90a6]">Outcome</dt>
            <dd className="text-[#e6e8f0]">
              {spark.outcome !== null ? (
                sparkOutcomeLabel(spark.outcome)
              ) : (
                <span className="text-[#8a90a6]">
                  {n.status === 'faded' ? 'Faded unanswered' : 'Not answered yet'}
                </span>
              )}
            </dd>
            {spark.ledTo.length > 0 && (
              <>
                <dt className="text-[#8a90a6]">Led to</dt>
                <dd className="flex flex-col items-start gap-0.5">
                  {spark.ledTo.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="max-w-full truncate text-left text-[#e6e8f0] hover:underline"
                      onClick={() => {
                        select(id);
                      }}
                    >
                      {titles.get(id) ?? 'a node no longer here'}
                    </button>
                  ))}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}

      <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
        <SectionTitle>{style.scoreLabel} over time</SectionTitle>
        <ScoreChart history={history} color={style.color} label={`${style.scoreLabel} over time`} />
      </section>

      <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
        <SectionTitle>Changes</SectionTitle>
        {undo?.status}
        {revisions.length === 0 ? (
          <p className="text-xs text-[#8a90a6]">None.</p>
        ) : (
          <ol className="relative flex flex-col gap-3 before:absolute before:top-2 before:bottom-2 before:left-[3px] before:w-px before:bg-white/10">
            {revisions.map((r, i) => {
              const long = r.changes.filter((c) => c.field === 'body' || c.field === 'data');
              const event = eventsById.get(r.id);
              const undoneBy = undone.get(r.id);
              const undoable =
                undo !== undefined &&
                undoneBy === undefined &&
                event !== undefined &&
                canUndoEvent(event);
              return (
                <li key={r.id} className="relative flex gap-3">
                  <span className="relative mt-1.5 shrink-0">
                    <TypeGlyph glyph="circle" color={i === 0 ? style.color : '#4b5064'} size={7} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 break-words text-[#e6e8f0]">
                        {changeSummary(r, style.scoreLabel)}
                      </span>
                      <time
                        dateTime={r.ts}
                        title={shortDateTime(r.ts)}
                        className="shrink-0 text-[11px] text-[#8a90a6] tabular-nums"
                      >
                        {relativeTime(r.ts, now)}
                      </time>
                    </div>
                    {r.reason !== null && (
                      <p className="mt-0.5 text-xs break-words whitespace-pre-wrap text-[#8a90a6] italic">
                        {r.reason}
                      </p>
                    )}
                    {long.map((c) => (
                      <details key={c.field} className="mt-1 text-xs">
                        <summary className="cursor-pointer text-[#8a90a6]">
                          {c.field} before and after
                        </summary>
                        <div className="mt-1 grid gap-1">
                          <span className="text-[#8a90a6]">before</span>
                          <TextBlock text={changeValue(c.from)} maxChars={400} />
                          <span className="text-[#8a90a6]">after</span>
                          <TextBlock text={changeValue(c.to)} maxChars={400} />
                        </div>
                      </details>
                    ))}
                    {r.runId !== null && (
                      <div className="mt-0.5">
                        <RunLink runId={r.runId} />
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#5d6378]">
                      <span className="font-mono tabular-nums" title="The event id">
                        event {r.id}
                      </span>
                      {undoneBy !== undefined && (
                        <span className="text-[#8a90a6]">· undone by event {undoneBy}</span>
                      )}
                      {undoable &&
                        (confirming === r.id ? (
                          <span
                            className="inline-flex flex-wrap items-center gap-1.5"
                            role="group"
                            aria-label={`Undo event ${String(r.id)}?`}
                          >
                            <span className="text-[#e6e8f0]">
                              {r.type === 'created'
                                ? 'Undo this? It archives the node.'
                                : 'Undo this change?'}
                            </span>
                            <button
                              type="button"
                              className="rounded-md border border-red-400/40 bg-red-400/10 px-1.5 py-0.5 text-red-200 hover:bg-red-400/20 disabled:opacity-50"
                              disabled={undo.busy}
                              onClick={() => {
                                setConfirming(null);
                                undo.onUndo(r.id);
                              }}
                            >
                              Yes, undo
                            </button>
                            <button
                              type="button"
                              className="rounded-md border border-white/10 px-1.5 py-0.5 text-[#c4c8d8] hover:bg-white/5"
                              onClick={() => {
                                setConfirming(null);
                              }}
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="rounded-md border border-white/10 px-1.5 py-0.5 text-[#c4c8d8] hover:bg-white/5 hover:text-[#e6e8f0] disabled:opacity-50"
                            aria-label={`Undo event ${String(r.id)}`}
                            disabled={undo.busy}
                            onClick={() => {
                              setConfirming(r.id);
                            }}
                          >
                            Undo
                          </button>
                        ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {detail.edges.length > 0 && (
        <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
          <SectionTitle>Links ({detail.edges.length})</SectionTitle>
          <ul className="flex flex-col gap-1 text-xs">
            {detail.edges.map((e) => {
              const other = e.from === n.id ? e.to : e.from;
              return (
                <li key={e.id} className="flex items-center gap-1.5">
                  <span className="shrink-0 text-[#8a90a6]">{e.kind.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    className="min-w-0 truncate text-left text-[#e6e8f0] hover:underline"
                    onClick={() => {
                      select(other);
                    }}
                  >
                    {titles.get(other) ?? 'a node no longer here'}
                  </button>
                  <span className="ml-auto shrink-0 text-[#5d6378] tabular-nums">×{e.uses}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-1 border-t border-white/5 pt-4">
        <SectionTitle>Thoughts ({detail.thoughts.length})</SectionTitle>
        <ThoughtList
          thoughts={detail.thoughts}
          people={people}
          titles={titles}
          now={now}
          onSelectNode={select}
        />
      </section>

      <section className="flex flex-col gap-2 border-t border-white/5 pt-4">
        <SectionTitle>
          Runs ({detail.runs.length}
          {detail.runs.length > 0 ? `, ${formatUsd(totalCost)}` : ''})
        </SectionTitle>
        {detail.runs.length === 0 ? (
          <p className="text-xs text-[#8a90a6]">No run worked on it.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {detail.runs.map((r) => (
              <li key={r.runId} className="flex items-center gap-2">
                <RunLink runId={r.runId} />
                <time dateTime={r.at} className="text-[#8a90a6]">
                  {shortDateTime(r.at)}
                </time>
                <span className="ml-auto text-[#c4c8d8] tabular-nums">{formatUsd(r.costUsd)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const COLUMNS: { key: NodeSortKey; label: string; className?: string }[] = [
  { key: 'type', label: 'Type', className: 'w-32' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status', className: 'w-28' },
  { key: 'score', label: 'Score', className: 'w-36' },
  { key: 'visibility', label: 'Visibility', className: 'w-44' },
  { key: 'lastTouchedAt', label: 'Last touched', className: 'w-36' },
];

/** The list tab: a dense sortable table of the nodes. */
export function MindNodeTable({
  nodes,
  people,
  sort,
  onSort,
  onSelect,
  now,
}: {
  nodes: readonly MindNode[];
  people: ReadonlyMap<string, string>;
  sort: { key: NodeSortKey; dir: 'asc' | 'desc' };
  onSort: (key: NodeSortKey) => void;
  onSelect: (id: string) => void;
  now?: number;
}) {
  if (nodes.length === 0)
    return <p className="py-10 text-center text-[#8a90a6]">No nodes match the filters.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-white/5">
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                className={`px-3 py-2 text-[11px] font-semibold tracking-[0.06em] text-[#8a90a6] uppercase ${c.className ?? ''}`}
                aria-sort={
                  sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button
                  type="button"
                  className="inline-flex items-center gap-1 uppercase hover:text-[#e6e8f0]"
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
          {nodes.map((n) => {
            const style = typeStyle(n.type);
            const score = n.score === null ? null : Math.max(0, Math.min(1, n.score));
            return (
              <tr
                key={n.id}
                className="border-b border-white/[0.04] transition-colors hover:bg-white/[0.03]"
              >
                <td className="px-3 py-1.5">
                  <span className="inline-flex items-center gap-2 whitespace-nowrap text-[#c4c8d8]">
                    <TypeDot type={n.type} />
                    {style.label}
                  </span>
                </td>
                <td className="max-w-md px-3 py-1.5">
                  <button
                    type="button"
                    className="text-left break-words text-[#e6e8f0] hover:underline"
                    onClick={() => {
                      onSelect(n.id);
                    }}
                  >
                    {n.title === '' ? '(untitled)' : n.title}
                  </button>
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <StatusPill status={n.status} />
                </td>
                <td className="px-3 py-1.5">
                  <span className="inline-flex items-center gap-2 text-[#e6e8f0] tabular-nums">
                    <span className="w-8">{formatScore(n.score)}</span>
                    {score !== null && (
                      <ScoreBar score={score} color={style.color} className="w-16" />
                    )}
                  </span>
                </td>
                <td className="max-w-48 px-3 py-1.5">
                  <CompartmentBadge visibility={n.visibility} people={people} />
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap text-[#8a90a6]">
                  <time dateTime={n.lastTouchedAt} title={shortDateTime(n.lastTouchedAt)}>
                    {now === undefined
                      ? shortDateTime(n.lastTouchedAt)
                      : relativeTime(n.lastTouchedAt, now)}
                  </time>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One habit in the Habits list: name, built-in or own, strength, rhythm, last runs, status. */
function HabitRow({
  node,
  people,
  now,
  onSelect,
}: {
  node: MindNode;
  people: ReadonlyMap<string, string>;
  now?: number;
  onSelect: (id: string) => void;
}) {
  const info = habitInfo(node);
  if (info === null) return null;
  const score = node.score === null ? null : Math.max(0, Math.min(1, node.score));
  const runs = info.runs.slice(0, 5);
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <TypeDot type="habit" />
        <button
          type="button"
          className="min-w-0 text-left font-medium break-words text-[#e6e8f0] hover:underline"
          onClick={() => {
            onSelect(node.id);
          }}
        >
          {node.title === '' ? '(untitled)' : node.title}
        </button>
        <span className="text-[11px] text-[#8a90a6]">
          {info.builtin !== null ? `built in · ${builtinLabel(info.builtin)}` : 'her own'}
        </span>
        <StatusPill status={node.status} />
        {node.visibility.kind === 'private' && (
          <CompartmentBadge visibility={node.visibility} people={people} />
        )}
        <span className="ml-auto inline-flex items-center gap-2 text-[#e6e8f0] tabular-nums">
          <span className="sr-only">Strength</span>
          {formatScore(node.score)}
          {score !== null && (
            <ScoreBar score={score} color={typeStyle('habit').color} className="w-20" />
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 text-[11px] text-[#8a90a6]">
        <span>{habitRhythm(info)}</span>
        {info.task !== '' && (
          <span className="max-w-full min-w-0 truncate text-[#c4c8d8]" title={info.task}>
            {info.task}
          </span>
        )}
        <span className="inline-flex flex-wrap items-center gap-1">
          {runs.length === 0
            ? 'not run yet'
            : runs.map((r, i) => (
                <RunBadge key={`${r.at}-${String(i)}`} at={r.at} rating={r.rating} />
              ))}
        </span>
        {info.runs[0] !== undefined && now !== undefined && (
          <span>last run {relativeTime(info.runs[0].at, now)}</span>
        )}
      </div>
    </li>
  );
}

/**
 * The Habits tab: her active habits by strength, then the paused, ended and dropped ones folded
 * away. Habits run in her inner time; each run is rated by her alone (enjoyed, learned, dull),
 * which moves the strength.
 */
export function MindHabitsList({
  nodes,
  people,
  now,
  onSelect,
}: {
  nodes: Iterable<MindNode>;
  people: ReadonlyMap<string, string>;
  now?: number;
  onSelect: (id: string) => void;
}) {
  const { active, other } = habitGroups(nodes);
  const row = (n: MindNode) => (
    <HabitRow
      key={n.id}
      node={n}
      people={people}
      onSelect={onSelect}
      {...(now !== undefined ? { now } : {})}
    />
  );
  if (active.length === 0 && other.length === 0)
    return (
      <p className="py-10 text-center text-[#8a90a6]">
        No habits yet. Her built-in habits appear once her inner time has run on a core with habits
        (contract 2.24.0), and her own ones when she starts one.
      </p>
    );
  return (
    <div className="flex flex-col gap-2 text-sm text-[#c4c8d8]" aria-label="Habits">
      <h3 className="px-3 pt-1 text-[11px] font-semibold tracking-[0.08em] text-[#8a90a6] uppercase">
        Active ({active.length})
      </h3>
      {active.length === 0 ? (
        <p className="px-3 text-xs text-[#8a90a6]">None active right now.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-white/5">{active.map(row)}</ul>
      )}
      {other.length > 0 && (
        <details className="border-t border-white/5 pt-1">
          <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold tracking-[0.08em] text-[#8a90a6] uppercase select-none hover:text-[#e6e8f0]">
            Paused, ended and dropped ({other.length})
          </summary>
          <ul className="flex flex-col divide-y divide-white/5">{other.map(row)}</ul>
        </details>
      )}
    </div>
  );
}
