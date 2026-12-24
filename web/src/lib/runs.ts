import type { LlmCall, RunDetail, ToolCall, Trace, TurnSummary } from './schemas';

/*
 * How a run is told to a person: its kind, a one-line headline ("Replied to Morgan in DM"), why it
 * ran, its steps in time order and the checks that ran on it. Pure functions over the API's data,
 * so the run drawer, the run page and the runs list say the same thing and are tested without a
 * browser. Everything returned is plain text; components render it as React text.
 */

/** The five status meanings used everywhere: ok, warning, failed, running, skipped/quiet. */
export type StatusTone = 'ok' | 'warn' | 'bad' | 'run' | 'quiet';

const OK = new Set([
  'ok',
  'replied',
  'sent',
  'delivered',
  'passed',
  'pass',
  'shared',
  'done',
  'success',
  'applied',
  'active',
]);
const RUNNING = new Set(['running', 'pending', 'started', 'in_progress']);
const WARN = new Set(['held', 'flagged', 'stale', 'warn', 'warning', 'soft', 'late', 'queued']);

/** The status meaning of an outcome or state word from the API. */
export function statusTone(word: string | null | undefined): StatusTone {
  const w = (word ?? '').trim().toLowerCase();
  if (w === '') return 'quiet';
  if (OK.has(w)) return 'ok';
  if (RUNNING.has(w)) return 'run';
  if (
    w.includes('error') ||
    w.includes('fail') ||
    w === 'fatal' ||
    w === 'crashed' ||
    w === 'exceeded' ||
    w.endsWith('_limit')
  )
    return 'bad';
  if (WARN.has(w)) return 'warn';
  return 'quiet';
}

/** An API word as a label: `no_reply` → `no reply`. */
export function wordLabel(word: string): string {
  return word.replace(/_/g, ' ');
}

/** Which icon a run kind gets. */
export type KindIcon =
  'chat' | 'send' | 'heart' | 'night' | 'globe' | 'clock' | 'sparkle' | 'chip' | 'database';

interface KindInfo {
  label: string;
  icon: KindIcon;
}

const KINDS: Record<string, KindInfo> = {
  chat: { label: 'Chat reply', icon: 'chat' },
  proactive: { label: 'Proactive', icon: 'send' },
  heartbeat: { label: 'Heartbeat', icon: 'heart' },
  nightly: { label: 'Nightly', icon: 'night' },
  weekly: { label: 'Weekly', icon: 'night' },
  research: { label: 'Research', icon: 'globe' },
  reminder: { label: 'Reminder', icon: 'clock' },
  mind: { label: 'Mind', icon: 'sparkle' },
  slow: { label: 'Background', icon: 'chip' },
  memory: { label: 'Memory', icon: 'database' },
};

/** A readable label and an icon for a run kind; unknown kinds keep their own word. */
export function kindInfo(kind: string): KindInfo {
  const known = KINDS[kind];
  if (known !== undefined) return known;
  const label = wordLabel(kind);
  return { label: label.charAt(0).toUpperCase() + label.slice(1), icon: 'chip' };
}

/** A lane name without its platform word: `discord DM with Morgan` → `DM with Morgan`. */
export function laneLabel(laneName: string): string {
  const s = laneName.trim().replace(/^(discord|twitch|web)\s+/i, '');
  return s === '' ? laneName : s;
}

/** The other person of a DM lane (`DM with Morgan` → `Morgan`), or null for a channel. */
export function dmPartner(laneName: string): string | null {
  const m = /\bDM with (.+)$/i.exec(laneLabel(laneName));
  const name = m?.[1]?.trim();
  return name === undefined || name === '' ? null : name;
}

/** Person ids to display names (from the mind graph's people and the promises list). */
export type People = ReadonlyMap<string, string>;

/**
 * A person's display name: their known name, else the name of a DM lane they talk in, else the id
 * without its platform prefix.
 */
export function personLabel(id: string, people: People, laneName?: string | null): string {
  const known = people.get(id)?.trim();
  if (known !== undefined && known !== '') return known;
  const partner = laneName === undefined || laneName === null ? null : dmPartner(laneName);
  if (partner !== null) return partner;
  const bare = id.replace(/^[a-z]+:/, '');
  return bare === '' ? id : bare;
}

/** The first non-empty line of a text, cut to `max` characters. */
export function firstLine(text: string | null | undefined, max = 140): string | null {
  if (text === null || text === undefined) return null;
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '');
  if (line === undefined) return null;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** A run's person as the core named them (contract 2.13.0), or null when it did not. */
function namedByCore(run: { personName?: string | null | undefined }): string | null {
  const n = run.personName?.trim();
  return n === undefined || n === '' ? null : n;
}

/**
 * The name on a run's person chip: the name the core reports with the run, else
 * {@link personLabel}'s guess (known people, the DM lane, the bare id).
 */
export function runPersonLabel(
  person: string,
  run: { laneName: string; personName?: string | null | undefined },
  people: People,
): string {
  return namedByCore(run) ?? personLabel(person, people, run.laneName);
}

/** The person a run was with, as a name, or null when it was with nobody in particular. */
export function runPersonName(
  run: Pick<TurnSummary, 'person' | 'laneName' | 'personName'>,
  people: People,
) {
  const named = namedByCore(run);
  if (named !== null) return named;
  if (run.person !== null) return personLabel(run.person, people, run.laneName);
  return dmPartner(run.laneName);
}

/**
 * The run in one line: `Replied to Morgan in DM`, `Stayed quiet in #general`, `Wrote to Morgan`,
 * `Heartbeat · Why do tide pools…`, `Nightly reflection`.
 */
export function runHeadline(
  run: Pick<
    TurnSummary,
    'kind' | 'outcome' | 'person' | 'laneName' | 'reply' | 'question' | 'error' | 'personName'
  >,
  people: People,
): string {
  const who = runPersonName(run, people);
  const lane = laneLabel(run.laneName);
  const dm = dmPartner(run.laneName) !== null;
  const where = dm ? 'in DM' : `in ${lane}`;
  const tone = statusTone(run.outcome);
  switch (run.kind) {
    case 'chat':
      if (run.reply !== null)
        return who !== null ? `Replied to ${who} ${where}` : `Replied ${where}`;
      if (tone === 'run') return `Replying ${where}…`;
      if (tone === 'bad') return `Couldn’t reply ${where}`;
      return `Stayed quiet ${where}`;
    case 'proactive':
      if (run.reply !== null) return who !== null ? `Wrote to ${who}` : `Wrote ${where}`;
      if (tone === 'run') return `Writing ${where}…`;
      return who !== null
        ? `Didn’t write to ${who} (${wordLabel(run.outcome)})`
        : `Didn’t write (${wordLabel(run.outcome)})`;
    case 'heartbeat': {
      const what = firstLine(run.question, 80) ?? firstLine(run.reply, 80);
      return what !== null ? `Heartbeat · ${what}` : 'Heartbeat';
    }
    case 'nightly':
      return 'Nightly reflection';
    default: {
      const what = firstLine(run.question, 80);
      const label = kindInfo(run.kind).label;
      return what !== null ? `${label} · ${what}` : `${label} run`;
    }
  }
}

/** The table's summary cell: the first line of what came in, and what came of it. */
export function runSummaryLines(run: Pick<TurnSummary, 'question' | 'reply' | 'error'>): {
  asked: string | null;
  answered: string | null;
  failed: boolean;
} {
  const asked = firstLine(run.question);
  if (run.reply !== null) return { asked, answered: firstLine(run.reply), failed: false };
  if (run.error !== null) return { asked, answered: firstLine(run.error), failed: true };
  return { asked, answered: null, failed: false };
}

/** Why a run ran, in a sentence, plus the decision chain of a proactive run. */
export interface WhyItRan {
  text: string;
  chain: string[];
}

/** Why a run ran, from the trace's turn when there is one, else from its kind. */
export function whyItRan(
  run: Pick<TurnSummary, 'kind' | 'person' | 'laneName' | 'personName'>,
  trace: Pick<Trace, 'turn'> | undefined,
  people: People,
): WhyItRan {
  const lane = laneLabel(run.laneName);
  const who = runPersonName(run, people);
  const turn = trace?.turn;
  if (turn?.proactive !== undefined) {
    const p = turn.proactive;
    const text = `She reached out on her own (${wordLabel(p.origin)}${p.late ? ', later than planned' : ''})${who !== null ? ` to ${who}` : ''}.`;
    return { text, chain: p.reasons.filter((r) => r.trim() !== '') };
  }
  if (turn !== undefined) {
    const n = turn.events;
    const what = n > 1 ? `${n} messages` : 'a message';
    const sender = who ?? 'Someone';
    const parts = [
      `${sender} sent ${what}${turn.addressed ? ' addressed to her' : ''} in ${lane}.`,
    ];
    if (turn.reason.trim() !== '') parts.push(`Reason: ${turn.reason.trim()}.`);
    if (turn.waitedMs >= 2000)
      parts.push(`It waited ${Math.round(turn.waitedMs / 1000)} s behind other work.`);
    return { text: parts.join(' '), chain: [] };
  }
  switch (run.kind) {
    case 'chat':
      return { text: `A message in ${lane} she answered or considered.`, chain: [] };
    case 'proactive':
      return { text: 'A message she decided to send on her own.', chain: [] };
    case 'heartbeat':
      return { text: 'The hourly heartbeat: she chose what to do with the hour.', chain: [] };
    case 'nightly':
      return { text: 'The nightly reflection that tidies her memory and notes.', chain: [] };
    default:
      return { text: `A ${kindInfo(run.kind).label.toLowerCase()} run.`, chain: [] };
  }
}

/** One row of a run's steps timeline. */
export type RunStep =
  | {
      key: string;
      type: 'model';
      time: string;
      title: string;
      subtitle: string;
      durationMs: number;
      costUsd: number;
      tone: StatusTone;
      status: string;
      call: LlmCall;
    }
  | {
      key: string;
      type: 'tool';
      time: string;
      title: string;
      subtitle: string;
      durationMs: number;
      costUsd: null;
      tone: StatusTone;
      status: string;
      call: ToolCall;
    }
  | {
      key: string;
      type: 'delivery';
      time: string | null;
      title: string;
      subtitle: string;
      durationMs: null;
      costUsd: null;
      tone: StatusTone;
      status: string;
      text: string | null;
    };

/** A short preview of tool arguments: the first string value of a JSON object, else the text. */
export function argsPreview(args: string, max = 80): string {
  let preview = args;
  try {
    const parsed = JSON.parse(args) as unknown;
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const values: unknown[] = Object.values(parsed);
      const first = values.find((v) => typeof v === 'string' && v.trim() !== '');
      if (typeof first === 'string') preview = `“${first}”`;
      else preview = Object.keys(parsed).join(', ');
    } else if (typeof parsed === 'string') preview = `“${parsed}”`;
  } catch {
    // not JSON: the raw text
  }
  const line = preview.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function fmtTokens(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/**
 * The run's steps in time order: every model call and tool call, then its delivery (from the
 * trace, or the delivered reply when there is no trace).
 */
export function runSteps(
  detail: Pick<RunDetail, 'llmCalls' | 'toolCalls' | 'run'>,
  trace: Pick<Trace, 'delivery'> | undefined,
): RunStep[] {
  const models = detail.llmCalls.length;
  let modelIndex = 0;
  const timed: RunStep[] = [];
  for (const c of [...detail.llmCalls].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
    modelIndex += 1;
    const purpose = c.purpose.trim() !== '' ? `${wordLabel(c.purpose)} · ` : '';
    timed.push({
      key: `llm-${c.id}`,
      type: 'model',
      time: c.time,
      title: models > 1 ? `Model call ${modelIndex}` : 'Model call',
      subtitle: `${purpose}${c.model} · ${fmtTokens(c.inputTokens)} in / ${fmtTokens(c.outputTokens)} out${c.attempt > 1 ? ` · attempt ${c.attempt}` : ''}`,
      durationMs: c.latencyMs,
      costUsd: c.costUsd,
      tone: c.error !== null ? 'bad' : statusTone(c.outcome),
      status: c.error !== null ? 'failed' : wordLabel(c.outcome),
      call: c,
    });
  }
  for (const c of detail.toolCalls) {
    timed.push({
      key: `tool-${c.id}`,
      type: 'tool',
      time: c.time,
      title: c.tool,
      subtitle: argsPreview(c.arguments),
      durationMs: c.durationMs,
      costUsd: null,
      tone: c.ok ? 'ok' : 'bad',
      status: c.ok ? 'ok' : 'failed',
      call: c,
    });
  }
  // Stable: equal times keep model calls before the tools they asked for.
  const ordered = timed
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const d = Date.parse(a.s.time ?? '') - Date.parse(b.s.time ?? '');
      return Number.isFinite(d) && d !== 0 ? d : a.i - b.i;
    })
    .map((x) => x.s);

  const d = trace?.delivery;
  if (d !== undefined) {
    ordered.push({
      key: 'delivery',
      type: 'delivery',
      time: d.at,
      title:
        statusTone(d.status) === 'ok'
          ? 'Delivered'
          : statusTone(d.status) === 'run'
            ? 'Delivering'
            : 'Not delivered',
      subtitle: [
        laneLabel(detail.run.laneName),
        d.platformMessageIds !== undefined && d.platformMessageIds.length > 0
          ? `message ${d.platformMessageIds.join(', ')}`
          : null,
        d.reason ?? null,
      ]
        .filter((x): x is string => x !== null && x !== '')
        .join(' · '),
      durationMs: null,
      costUsd: null,
      tone: statusTone(d.status),
      status: wordLabel(d.status),
      text: d.text ?? null,
    });
  } else if (detail.run.reply !== null) {
    ordered.push({
      key: 'delivery',
      type: 'delivery',
      time: detail.run.endedAt,
      title: 'Delivered',
      subtitle: [
        laneLabel(detail.run.laneName),
        detail.run.replyPlatformMessageId !== null
          ? `message ${detail.run.replyPlatformMessageId}`
          : null,
      ]
        .filter((x): x is string => x !== null)
        .join(' · '),
      durationMs: null,
      costUsd: null,
      tone: 'ok',
      status: 'ok',
      text: null,
    });
  }
  return ordered;
}

/** One check that ran on a reply: a badge, highlighted with its reason when it fired. */
export interface RunCheck {
  key: string;
  label: string;
  fired: boolean;
  tone: StatusTone;
  /** Why it fired (empty when it did not). */
  reason: string;
}

/** One content filter hit as a trace records it (never the matched words). */
export interface ContentFilterHit {
  layer: string;
  category: string;
  action: string;
}

/**
 * A content filter hit in plain words: `blocklist · slur → rewritten`, `topic check · politics →
 * held`. Unknown layers and actions a newer core adds are shown as words.
 */
export function contentFilterHitLabel(hit: ContentFilterHit): string {
  const layer = hit.layer === 'topic' ? 'topic check' : wordLabel(hit.layer);
  return `${layer} · ${wordLabel(hit.category)} → ${wordLabel(hit.action)}`;
}

/** LLM call purposes that write her reply (the first draft and its regenerations, not the filter's retry). */
const DRAFT_PURPOSES = new Set(['reply', 'reply_rephrase', 'proactive']);

/**
 * When the content filter changed or replaced her reply: the hits and the draft the filter
 * saw (the last reply-writing call's raw answer), so the run page can show what she wrote.
 */
export function filteredDraft(
  trace: Trace | undefined,
): { hits: ContentFilterHit[]; draft: string | null } | undefined {
  const hits = (trace?.contentFilter ?? []).filter((h) => h.action !== 'logged');
  if (trace === undefined || hits.length === 0) return undefined;
  const call = [...trace.llm].reverse().find((c) => DRAFT_PURPOSES.has(c.purpose));
  const text = call?.response?.content;
  return { hits, draft: text !== undefined && text.trim() !== '' ? text : null };
}

/** The checks the trace recorded, in a fixed order. Checks the trace does not mention are left out. */
export function runChecks(trace: Trace | undefined): RunCheck[] {
  if (trace === undefined) return [];
  const out: RunCheck[] = [];
  if (trace.guard !== undefined) {
    const passed = statusTone(trace.guard.decision) === 'ok';
    out.push({
      key: 'guard',
      label: passed ? 'guards' : `guards · ${wordLabel(trace.guard.decision)}`,
      fired: !passed,
      tone: passed ? 'ok' : 'warn',
      reason: passed ? '' : (trace.guard.reason ?? 'The visibility guard stepped in.'),
    });
  }
  if (trace.contentFilter !== undefined && trace.contentFilter.length > 0) {
    const hits = trace.contentFilter;
    // Held means nothing went out; every other action still sent a (changed) text.
    const held = hits.some((h) => h.action === 'held');
    out.push({
      key: 'content-filter',
      label: 'content filter',
      fired: true,
      tone: held ? 'bad' : 'warn',
      reason: `${hits.map(contentFilterHitLabel).join(' · ')}.`,
    });
  }
  if (trace.closing !== undefined) {
    const c = trace.closing;
    const failed = c.error !== undefined || statusTone(c.status) === 'bad';
    out.push({
      key: 'closing',
      label: c.leaving ? 'closing classifier · leaving' : 'closing classifier',
      fired: c.leaving || failed,
      tone: failed ? 'bad' : c.leaving ? 'warn' : 'ok',
      reason: failed
        ? (c.error ?? `The classifier answered ${wordLabel(c.status)}.`)
        : c.leaving
          ? `It thinks the person is leaving${c.activity !== undefined && c.activity !== null ? ` (${c.activity})` : ''}${c.confidence !== undefined ? `, confidence ${c.confidence.toFixed(2)}` : ''}.`
          : '',
    });
  }
  if (trace.promiseWithoutAction !== undefined) {
    const hits = trace.promiseWithoutAction;
    out.push({
      key: 'promise',
      label: 'promise check',
      fired: hits.length > 0,
      tone: hits.length > 0 ? 'warn' : 'ok',
      reason: hits
        .map((p) => `“${p.phrase}” promised without ${p.expected.join(' or ')} (${p.action}).`)
        .join(' '),
    });
  }
  if (trace.repetition !== undefined) {
    const r = trace.repetition;
    out.push({
      key: 'repetition',
      label: 'repetition',
      fired: r.regenerated,
      tone: r.regenerated ? 'warn' : 'ok',
      reason: r.regenerated
        ? `Too close to an earlier reply (similarity ${r.similarity.toFixed(2)}, limit ${r.threshold.toFixed(2)}), so it was rephrased.`
        : '',
    });
  }
  if (trace.toolLeaks !== undefined && trace.toolLeaks.length > 0) {
    out.push({
      key: 'tool-leak',
      label: 'tool leak',
      fired: true,
      tone: 'warn',
      reason: trace.toolLeaks.map((l) => `${l.model}: ${l.action}`).join(' · '),
    });
  }
  if (trace.context?.overBudget === true) {
    out.push({
      key: 'context',
      label: 'context budget',
      fired: true,
      tone: 'warn',
      reason: 'The context was over its token budget, so some of it was trimmed.',
    });
  }
  if (trace.delivery !== undefined && statusTone(trace.delivery.status) === 'bad') {
    out.push({
      key: 'delivery',
      label: 'delivery',
      fired: true,
      tone: 'bad',
      reason: trace.delivery.reason ?? `Delivery ${wordLabel(trace.delivery.status)}.`,
    });
  }
  return out;
}

/** The sections of a run's detail, in the order the drawer and the full page show them. */
export const RUN_SECTIONS = ['summary', 'moment', 'why', 'steps', 'checks', 'details'] as const;
export type RunSection = (typeof RUN_SECTIONS)[number];

/** A run's id shortened for a chip: `01MA9QX4…`. */
export function shortId(id: string, keep = 8): string {
  return id.length > keep + 1 ? `${id.slice(0, keep)}…` : id;
}

/** A path to a run's full page (the id is encoded; it never becomes a scheme or host). */
export function runPagePath(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}`;
}
