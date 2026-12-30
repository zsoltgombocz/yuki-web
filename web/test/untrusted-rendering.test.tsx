import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

// sigma touches WebGL when it loads, which Node lacks; the graph's markup is all that is tested here.
vi.mock('sigma', () => ({ default: vi.fn(), DEFAULT_STYLES: { nodes: {}, edges: {} } }));
vi.mock('sigma/rendering', () => ({
  sdfCircle: () => ({}),
  sdfSquare: () => ({}),
  sdfTriangle: () => ({}),
  sdfDiamond: () => ({}),
}));
import { ActivityFeed } from '../src/components/activity-feed';
import { AlertStrip } from '../src/components/alert-strip';
import {
  LaneChip,
  NodeChip,
  PersonChip,
  PromiseChip,
  JobChip,
  RunChip,
} from '../src/components/kit/chips';
import { DataTable } from '../src/components/kit/data-table';
import { FilterBar } from '../src/components/kit/filter-bar';
import { StatusBadge } from '../src/components/kit/status-badge';
import { StatTile } from '../src/components/kit/stat-tile';
import { RunSide, RunStory } from '../src/components/run-story';
import { AuditTable, auditTone, SessionsTable } from '../src/components/account-view';
import { AccountSecurityCards } from '../src/pages/account';
import { ExportStatus } from '../src/components/download';
import { BackupStatusView, TargetCard } from '../src/components/backup-view';
import { AnalysisView } from '../src/components/analysis-view';
import type { Analysis } from '../src/lib/analysis';
import { RequestOutcome, RequestsTable } from '../src/components/admin-requests';
import { RequestStatusBanner } from '../src/components/request-status';
import { FileDiffView } from '../src/components/diff-view';
import { HeartbeatBalanceNotice } from '../src/components/heartbeat-balance';
import { PromiseRow } from '../src/components/promises-view';
import { RecentlyClosed } from '../src/pages/promises';
import { MindGraph } from '../src/components/mind-graph';
import {
  MindEmptyExplanation,
  MindHabitsList,
  MindLegend,
  MindNodeDetailView,
  MindNodeTable,
  MindUnsupported,
  ThoughtList,
} from '../src/components/mind-view';
import type { MindEvent, MindNode, MindNodeDetail, Thought } from '../src/lib/mind';
import { IdeaCard, TimelineEntry } from '../src/components/mind-timeline';
import {
  FormatMix,
  NewProductionForm,
  ProductionDetailView,
  ProductionRow,
} from '../src/components/productions-view';
import type { ProductionDetail } from '../src/lib/productions';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../src/lib/auth';
import { browserClock } from '../src/lib/clock';
import { ChangeSummary } from '../src/components/persona-editor';
import { ActivityList } from '../src/components/activity';
import { BudgetView, CostsByDay } from '../src/components/costs-view';
import { JobsTable, RemindersTable } from '../src/components/jobs-view';
import { LogList } from '../src/components/log-list';
import {
  LlmCallsTable,
  MessagesList,
  RunSummaryView,
  ToolCallsList,
} from '../src/components/run-view';
import { StatusView } from '../src/components/status-view';
import { ArgsBlock, JsonBlock, Preview, TextBlock } from '../src/components/text';
import { TraceView } from '../src/components/trace-view';
import { TurnsTable } from '../src/components/turns';
import { OutreachTable } from '../src/pages/heartbeats';
import { InnerLifeTile, ModelTable, StackedDays } from '../src/pages/costs';
import { dailyStacks, innerLifeMeter, originRows, originSeries } from '../src/lib/costs';
import { Badge, ErrorState, KeyValues } from '../src/components/ui';
import { UpdateProgressBody } from '../src/components/update-progress';
import { initialProgress } from '../src/lib/update-progress';
import { RunProgressBody } from '../src/components/voicelab-new-run';
import { RankingList, SituationView } from '../src/components/voicelab-rate';
import { ResultsView, VoicelabRunsTable } from '../src/components/voicelab-results';
import type { ReportSituation, VoicelabResults, VoicelabRun } from '../src/lib/voicelab';
import type { AdminRequest } from '../src/lib/persona';
import type { BackupStatus, BackupTarget } from '../src/lib/backup';
import type { ClosedPromise, OpenPromise } from '../src/lib/promises';
import { PersonaNameContext } from '../src/lib/persona-name';
import { PersonPagesCard } from '../src/components/person-page-card';
import { CleanStartColumns, CleanStartExplanation } from '../src/components/persona-epoch';
import type {
  ActivityEntry,
  AuditEntry,
  CostItem,
  Job,
  LogEvent,
  Reminder,
  RunDetail,
  SessionInfo,
  Status,
  Trace,
  TurnSummary,
} from '../src/lib/schemas';

/** Text written by strangers: script tags, event handlers, javascript: links, markdown/HTML mixes. */
const PAYLOADS = [
  '<script>alert("xss")</script>',
  '<img src=x onerror=alert(1)>',
  'javascript:alert(document.cookie)',
  '[click me](javascript:alert(1)) and **bold** <b onmouseover="alert(1)">hover</b>',
  '"><svg onload=alert(1)>',
  '<a href="javascript:alert(1)">link</a>',
  '<iframe src="https://evil.example/"></iframe>',
  '<style>body{display:none}</style>',
  "' onfocus='alert(1)' autofocus='",
  '![img](javascript:alert(1))\n<details open ontoggle=alert(1)>',
  '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
  'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
];

let n = 0;
/** The next payload (cycled, so every field gets a different one). */
const evil = (): string => PAYLOADS[n++ % PAYLOADS.length] ?? '';

function render(el: ReactElement): string {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

/** Elements the data components may emit. Anything else came from the data. */
const ALLOWED_ELEMENTS = new Set([
  'a',
  'article',
  'caption',
  'title',
  'button',
  'circle',
  'code',
  'col',
  'colgroup',
  'dd',
  'details',
  'div',
  'dl',
  'ellipse',
  'g',
  'dt',
  'h1',
  'h2',
  'h3',
  'h4',
  'header',
  'input',
  'label',
  'li',
  'line',
  'ol',
  'option',
  'p',
  'path',
  'polyline',
  'pre',
  'rect',
  'section',
  'select',
  'span',
  'strong',
  'summary',
  'svg',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'time',
  'tr',
  'ul',
]);

interface Tag {
  name: string;
  attrs: [string, string][];
}

/**
 * Tokenizes React's static markup: every tag with its attributes. React always writes
 * `name="value"` with `"`, `<`, `>` and `&` escaped inside values, so this split is exact.
 */
function parseTags(html: string): Tag[] {
  const tags: Tag[] = [];
  for (const m of html.matchAll(
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*\/?>/g,
  )) {
    const attrs: [string, string][] = [];
    for (const a of (m[2] ?? '').matchAll(/\s+([^\s"'>/=]+)(?:="([^"]*)")?/g))
      attrs.push([a[1] ?? '', a[2] ?? '']);
    tags.push({ name: (m[1] ?? '').toLowerCase(), attrs });
  }
  return tags;
}

/** The output must be inert: no element, attribute or URL from the data may become live. */
function expectInert(html: string): void {
  // Every "<" that starts a tag was parsed; data "<" are escaped as &lt;.
  const opening = (html.match(/<[a-zA-Z]/g) ?? []).length;
  const tags = parseTags(html);
  expect(tags.length).toBe(opening);
  for (const t of tags) {
    expect(ALLOWED_ELEMENTS.has(t.name), `unexpected element <${t.name}>`).toBe(true);
    for (const [name, value] of t.attrs) {
      expect(name.toLowerCase().startsWith('on'), `event handler ${name}`).toBe(false);
      expect(name.toLowerCase(), 'inline style').not.toBe('style');
      expect(name.toLowerCase(), 'srcdoc').not.toBe('srcdoc');
      if (['href', 'src', 'xlink:href', 'action', 'formaction'].includes(name.toLowerCase())) {
        expect(value, `unexpected URL ${value}`).toMatch(/^(\/(?!\/)|#)/);
      }
    }
  }
  // The payload is still visible to the owner, as escaped text.
  expect(html).toMatch(/&lt;|javascript:|\*\*|data:text|&#x27;/);
}

const turn = (): TurnSummary => ({
  runId: `01J${evil()}`,
  startedAt: '2026-12-15T10:00:00.000Z',
  endedAt: '2026-12-15T10:00:02.000Z',
  kind: evil(),
  lane: evil(),
  laneName: evil(),
  person: evil(),
  outcome: evil(),
  models: [evil()],
  fallback: true,
  tools: [{ name: evil(), ok: false }],
  latencyMs: 1200,
  inputTokens: 100,
  outputTokens: 20,
  cachedTokens: 10,
  costUsd: 0.0012,
  error: evil(),
  question: evil(),
  reply: evil(),
  replyMessageId: evil(),
  replyPlatformMessageId: evil(),
  hasTrace: true,
});

const activity = (): ActivityEntry => ({
  id: n,
  time: '2026-12-15T10:00:00.000Z',
  category: evil(),
  type: evil(),
  lane: evil(),
  runId: evil(),
  text: evil(),
  link: 'javascript:alert(1)',
});

const log = (): LogEvent => ({
  id: n,
  time: '2026-12-15T10:00:00.000Z',
  level: 'warn',
  module: evil(),
  lane: evil(),
  runId: evil(),
  eventId: evil(),
  msg: evil(),
  fields: { [evil()]: evil(), nested: { html: evil() } },
});

const detail = (): RunDetail => ({
  run: turn(),
  visibility: { kind: 'private', audience: [evil()] },
  llmCalls: [
    {
      id: evil(),
      time: '2026-12-15T10:00:00.000Z',
      role: evil(),
      model: evil(),
      purpose: evil(),
      attempt: 2,
      inputTokens: 1,
      cachedTokens: 0,
      outputTokens: 1,
      costUsd: 0,
      latencyMs: 5,
      outcome: evil(),
      error: evil(),
    },
  ],
  toolCalls: [
    {
      id: evil(),
      time: '2026-12-15T10:00:00.000Z',
      tool: evil(),
      arguments: JSON.stringify({ url: evil(), q: evil() }),
      resultSummary: evil(),
      ok: false,
      durationMs: 3,
    },
  ],
  messages: [
    {
      id: evil(),
      time: '2026-12-15T10:00:00.000Z',
      role: 'user',
      personId: evil(),
      channel: evil(),
      text: evil(),
      platformMessageId: evil(),
    },
    {
      id: evil(),
      time: '2026-12-15T10:00:01.000Z',
      role: 'yuki',
      personId: null,
      channel: evil(),
      text: evil(),
      platformMessageId: null,
    },
  ],
  links: { trace: 'javascript:alert(1)', logs: evil(), activity_log: evil() },
});

const trace = (): Trace => ({
  schemaVersion: 1,
  runId: evil(),
  createdAt: '2026-12-15T10:00:00.000Z',
  lane: evil(),
  kind: evil(),
  purpose: evil(),
  visibility: { kind: 'public' },
  outcome: evil(),
  error: evil(),
  turn: {
    id: evil(),
    kind: evil(),
    source: evil(),
    addressed: true,
    priority: 1,
    events: 2,
    waitedMs: 30,
    reason: evil(),
    person: evil(),
    proactive: { origin: evil(), reasons: [evil()], late: true },
  },
  context: {
    layers: [{ layer: evil(), tokens: 50, items: [{ id: evil(), kind: evil() }], dropped: 2 }],
    totalTokens: 50,
    limitTokens: 100,
    overBudget: false,
  },
  llm: [
    {
      purpose: evil(),
      role: evil(),
      request: [
        { role: 'system', content: evil() },
        { role: evil(), content: [{ type: 'text', text: evil() }] },
        evil(),
        { weird: evil() },
      ],
      toolNames: [evil()],
      adjustments: [{ model: evil(), reason: evil(), limitTokens: 10 }],
      response: {
        model: evil(),
        provider: evil(),
        fallback: true,
        content: evil(),
        toolCalls: [{ name: evil(), arguments: evil() }],
        inputTokens: 1,
        outputTokens: 1,
        cachedTokens: 0,
        costUsd: 0,
        latencyMs: 9,
        reasoning: evil(),
        reasoningEffort: evil(),
      },
      error: evil(),
    },
  ],
  tools: [{ name: evil(), arguments: evil(), ok: false, result: evil(), truncated: true }],
  promise: { text: evil() },
  mood: { source: evil(), value: evil(), error: evil() },
  expression: { mood: evil(), value: evil(), position: evil(), skippedRecent: 1, stripped: true },
  toolLeaks: [{ model: evil(), snippet: evil(), action: evil() }],
  promiseWithoutAction: [{ model: evil(), phrase: evil(), expected: [evil()], action: evil() }],
  rationale: { label: evil(), text: evil() },
  closing: {
    status: evil(),
    leaving: true,
    confidence: 0.9,
    activity: evil(),
    latencyMs: 12,
    error: evil(),
  },
  repetition: { similarity: 0.5, threshold: 0.9, regenerated: true, rephraseOf: evil() },
  guard: { decision: evil(), reason: evil() },
  contentFilter: [{ layer: evil(), category: evil(), action: evil() }],
  delivery: {
    status: evil(),
    text: evil(),
    platformMessageIds: [evil()],
    reason: evil(),
    at: evil(),
  },
});

const cost = (): CostItem => ({
  day: evil(),
  role: evil(),
  model: evil(),
  calls: 3,
  failedCalls: 1,
  inputTokens: 10,
  cachedTokens: 0,
  outputTokens: 5,
  costUsd: 0.5,
});
const budget = () => ({ day: evil(), spentUsd: 1, dailyUsd: 2, level: evil() });
const job = (): Job => ({
  name: evil(),
  lastRunAt: '2026-12-15T10:00:00.000Z',
  lastOutcome: evil(),
  state: { [evil()]: evil() },
});
const reminder = (): Reminder => ({
  id: evil(),
  dueAt: '2026-12-15T10:00:00.000Z',
  note: evil(),
  origin: evil(),
  requestedBy: evil(),
  personId: evil(),
  channel: evil(),
  status: evil(),
  createdRunId: evil(),
  deliveredAt: null,
  error: evil(),
});
const status = (): Status => ({
  contractVersion: evil(),
  startedAt: '2026-12-15T10:00:00.000Z',
  uptimeSeconds: 100,
  mode: evil(),
  lanes: [{ lane: evil(), laneName: evil(), state: evil(), queued: 1 }],
  queued: 1,
  running: 0,
  pendingProactive: 0,
  outboxPending: 0,
  budget: budget(),
  logStore: true,
  traces: true,
  persona: { name: evil(), epoch: { id: evil(), startedAt: '2026-12-15T09:00:00.000Z' } },
});
const audit = (): AuditEntry => ({
  id: n,
  time: 1,
  event: evil(),
  client: evil(),
  userAgent: evil(),
  detail: evil(),
});
const session = (): SessionInfo => ({
  id: evil(),
  createdAt: 1,
  lastSeenAt: 2,
  expiresAt: 3,
  client: evil(),
  userAgent: evil(),
});

const adminRequest = (status: AdminRequest['status']): AdminRequest => ({
  id: evil(),
  action: evil(),
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: { files: [evil(), evil()], note: evil(), historyId: evil() },
  result:
    status === 'pending'
      ? null
      : {
          id: evil(),
          action: evil(),
          status,
          code: evil(),
          message: evil(),
          processedAt: '2026-12-15T10:00:30.000Z',
          historyId: evil(),
          changed: [evil()],
          removed: [evil()],
          problems: [evil(), evil()],
          restarted: true,
        },
  resultError: status === 'pending' ? { code: evil(), message: evil() } : null,
  hint: evil(),
});

const epochRequest = (status: 'applied' | 'refused'): AdminRequest => ({
  id: evil(),
  action: 'persona_epoch_revert',
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: { epochId: evil(), name: evil() },
  result: {
    id: evil(),
    action: 'persona_epoch_revert',
    status,
    code: evil(),
    message: evil(),
    processedAt: '2026-12-15T10:00:30.000Z',
    epoch: {
      id: evil(),
      startedAt: '2026-12-14T10:00:00.000Z',
      name: evil(),
      memories: 12,
      shares: 1,
      notes: 2,
      kept: [evil(), evil()],
    },
  },
  resultError: null,
  hint: null,
});

const BACKUP_NOW = Date.parse('2026-12-15T12:00:00.000Z');

const backupTarget = (): BackupTarget => ({
  name: evil(),
  backup: {
    at: '2026-12-15T11:00:00.000Z',
    ok: false,
    snapshot: evil(),
    files: 1234,
    error: evil(),
  },
  check: { at: '2026-12-15T03:00:00.000Z', ok: false, error: evil() },
  restoreTest: { at: '2026-12-14T04:00:00.000Z', ok: true, snapshot: evil() },
  lastProblem: { at: '2026-12-15T10:00:00.000Z', step: evil(), code: evil(), message: evil() },
});

const evilAnalysis = (): Analysis => ({
  contractVersion: '2.20.0',
  timezone: evil(),
  from: '2026-12-14',
  to: '2026-12-15',
  generatedAt: '2026-12-15T12:00:00.000Z',
  coverage: { heartbeatsFrom: null, webSlotsFrom: null, thoughtsKeptDays: 90 },
  warnings: [{ code: evil(), text: evil(), days: [evil()], numbers: { [evil()]: 1 } }],
  days: [
    {
      day: '2026-12-14',
      complete: true,
      thoughts: { total: 3, outward: 1, inward: 2, inferred: 0 },
      ticks: 3,
      researchRuns: 1,
      discoveryRuns: 0,
      webSlots: { used: 1, interrupted: 1, cap: 10 },
      readyCuriosities: 1,
      heartbeats: { promise: 1, roam: 1, inner: 0, rest: 0, total: 2 },
      innerLifeUsd: 0.1,
      innerLifeCapUsd: 0.5,
      spendUsd: 0.2,
    },
  ],
  topics: {
    researchRuns: 1,
    selfRuns: 0,
    selfShare: 0,
    maxTopicShare: 0.4,
    top: [
      {
        topic: evil(),
        title: evil(),
        runs: 1,
        share: 1,
        about: evil(),
        visibility: { kind: evil() },
      },
    ],
  },
  repetition: {
    thoughts: 3,
    repeating: 1,
    share: 0.333,
    longestRun: 1,
    longestRunAt: '2026-12-14T10:00:00.000Z',
    window: 6,
    clusters: [
      {
        size: 2,
        thoughts: [
          {
            id: evil(),
            ts: '2026-12-14T10:00:00.000Z',
            excerpt: evil(),
            visibility: { kind: evil() },
          },
        ],
      },
    ],
  },
  curiosities: {
    openAtStart: 1,
    openAtEnd: 2,
    created: 1,
    answered: 0,
    dropped: { bored: 0, crowdedOut: 0, other: 0 },
    merged: 0,
    selfShareAtEnd: 0,
    selfShareCap: 0.2,
    relatedLinksCreated: 0,
    nodesCreated: 1,
  },
  promises: {
    created: 0,
    closed: 0,
    dropped: 0,
    openAtEnd: 0,
    waitingOnOther: 0,
    heartbeats: 1,
    heartbeatShare: 0.5,
  },
});

const backupStatus = (): BackupStatus => ({
  lastRunAt: '2026-12-15T11:00:00.000Z',
  local: { exportFiles: 3 },
  jobs: [
    { name: 'backup', lastRunAt: '2026-12-15T11:00:00.000Z', outcome: evil() },
    { name: evil(), lastRunAt: null, outcome: null },
  ],
  targets: [backupTarget(), { name: evil(), backup: null, check: null, restoreTest: null }],
});

const backupRequest = (status: 'applied' | 'refused' | 'failed'): AdminRequest => ({
  id: evil(),
  action: 'backup_run',
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: {},
  result: {
    id: evil(),
    action: 'backup_run',
    status,
    code: status === 'applied' ? 'ok' : status === 'refused' ? 'busy' : 'backup_failed',
    message: evil(),
    processedAt: '2026-12-15T10:00:30.000Z',
  },
  resultError: null,
  hint: null,
});

const openPromise = (over: Partial<OpenPromise> = {}): OpenPromise => ({
  id: evil(),
  content: evil(),
  person: { id: evil(), name: evil() },
  createdAt: '2026-12-01T10:00:00.000Z',
  status: 'waiting_on_other',
  dueAt: '2026-12-16T10:00:00.000Z',
  progressAt: '2026-12-05T10:00:00.000Z',
  heartbeatAt: null,
  stale: true,
  ...over,
});

const noop = (): void => undefined;

const closedPromise = (over: Partial<ClosedPromise> = {}): ClosedPromise => ({
  id: evil(),
  content: evil(),
  person: { id: evil(), name: evil() },
  status: 'done',
  closedAt: '2026-12-14T10:00:00.000Z',
  runId: evil(),
  ...over,
});

const runDrawerHref = (id: string): string => `/promises?run=${encodeURIComponent(id)}`;

const promiseRow = (promise: OpenPromise, state: 'idle' | 'confirm_drop' | 'busy') => (
  <PromiseRow
    promise={promise}
    now={BACKUP_NOW}
    state={state}
    runHref={runDrawerHref}
    onClose={noop}
    onDrop={noop}
    onConfirmDrop={noop}
    onCancelDrop={noop}
  />
);

const promiseRequest = (): AdminRequest => ({
  id: evil(),
  action: 'promise_drop',
  createdAt: '2026-12-15T10:00:00.000Z',
  status: 'refused',
  summary: {},
  result: {
    id: evil(),
    action: 'promise_drop',
    status: 'refused',
    code: 'unknown_promise',
    message: evil(),
    processedAt: '2026-12-15T10:00:30.000Z',
  },
  resultError: null,
  hint: null,
});

/** Renders with an untrusted persona name (the core reads it from character.md). */
const named = (el: ReactElement): ReactElement => (
  <PersonaNameContext.Provider value={evil()}>{el}</PersonaNameContext.Provider>
);

const updateRequest = (status: 'running' | 'failed'): AdminRequest => ({
  id: evil(),
  action: 'update',
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: { tag: evil() },
  result: {
    id: evil(),
    action: 'update',
    status,
    code: evil(),
    message: evil(),
    processedAt: '2026-12-15T10:00:30.000Z',
    from: evil(),
    to: evil(),
    steps: [
      { name: evil(), ok: true },
      { name: evil(), ok: false },
    ],
    doctor: { passed: 3, failed: [evil(), evil()] },
    rolledBack: status === 'failed',
  },
  resultError: null,
  hint: evil(),
});

const situation = (): ReportSituation => ({
  id: evil(),
  date: evil(),
  time: evil(),
  turn: evil(),
  lookFor: evil(),
  history: [
    { from: 'person', text: evil(), at: evil() },
    { from: 'yuki', text: evil(), at: null },
  ],
  reference: evil(),
  cells: [
    { label: evil(), reply: evil(), mood: evil(), expression: evil(), failed: false },
    { label: evil(), reply: evil(), mood: null, expression: null, failed: true },
  ],
});

const voicelabResult = (status: 'running' | 'applied' | 'failed'): AdminRequest => ({
  id: evil(),
  action: 'voicelab_run',
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  summary: { span: evil(), variants: [evil(), evil()] },
  result: {
    id: evil(),
    action: 'voicelab_run',
    status,
    code: evil(),
    message: evil(),
    processedAt: '2026-12-15T10:00:30.000Z',
    voicelab: {
      turns: 3,
      estimate: { calls: 9, usd: 0.4, unpriced: [evil(), evil()] },
      run: evil(),
      costUsd: 0.3,
    },
  },
  resultError: null,
  hint: evil(),
});

const voicelabRun = (status: VoicelabRun['status']): VoicelabRun => ({
  id: evil(),
  createdAt: '2026-12-15T10:00:00.000Z',
  status,
  params: {
    from: evil(),
    to: evil(),
    variants: [evil(), evil()],
    samples: 2,
    maxUsd: 2,
    personaFiles: [evil()],
  },
  result: voicelabResult(status === 'pending' ? 'running' : 'failed').result,
  resultError: { code: evil(), message: evil() },
  hint: evil(),
  report: status === 'applied' ? { situations: 2 } : null,
  reportError: status === 'failed' ? { code: evil(), message: evil() } : null,
  rated: 2,
});

const results = (): VoicelabResults => ({
  run: evil(),
  variants: [
    {
      variant: evil(),
      model: evil(),
      avgRank: 1.5,
      wins: 1,
      situations: 2,
      avgChars: 40,
      askShare: 0.25,
      newTopicShare: null,
    },
  ],
  situations: [
    {
      id: evil(),
      date: evil(),
      time: evil(),
      turn: evil(),
      note: evil(),
      order: [
        { rank: 1, label: evil(), variant: evil(), sample: 0 },
        { rank: 2, label: evil(), variant: evil(), sample: 1 },
      ],
    },
  ],
});

/** Every component that shows data from yuki-core, from the web or from a login attempt. */
const mindNode = (over: Partial<MindNode> = {}): MindNode => ({
  id: `01JNODE${n}`,
  type: 'curiosity',
  title: evil(),
  body: evil(),
  status: evil(),
  score: 0.42,
  data: { [evil()]: evil() },
  visibility: { kind: 'private', audience: ['discord:100', `discord:${evil()}`] },
  origin: evil(),
  personId: 'discord:100',
  createdAt: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T11:00:00.000Z',
  lastTouchedAt: '2026-12-15T11:00:00.000Z',
  ...over,
});

const mindThought = (): Thought => ({
  id: `t${n}`,
  ts: '2026-12-15T10:30:00.000Z',
  text: evil(),
  mood: evil(),
  nodeIds: ['01JNODE1', evil()],
  runId: evil(),
  visibility: { kind: 'public' },
});

const mindEvent = (over: Partial<MindEvent>): MindEvent => ({
  id: n,
  ts: '2026-12-15T10:00:00.000Z',
  nodeId: '01JNODE1',
  type: 'updated',
  data: {},
  runId: `01JRUN/${evil()}`,
  visibility: { kind: 'public' },
  ...over,
});

const mindDetail = (): MindNodeDetail => ({
  node: mindNode(),
  events: [
    mindEvent({ type: 'created', data: { title: evil(), status: evil(), score: 0.2 } }),
    mindEvent({ type: 'score', data: { score: 0.7, prev: { score: 0.2 }, reason: evil() } }),
    mindEvent({
      type: 'updated',
      data: {
        title: evil(),
        body: evil(),
        data: { x: evil() },
        prev: { title: evil(), body: evil() },
        reason: evil(),
      },
    }),
    mindEvent({ type: evil(), data: { status: evil(), prev: { status: evil() } } }),
  ],
  edges: [
    {
      id: evil(),
      from: '01JNODE1',
      to: evil(),
      kind: evil(),
      uses: 2,
      visibility: { kind: 'public' },
      createdAt: '2026-12-15T10:00:00.000Z',
      lastUsedAt: '2026-12-15T10:00:00.000Z',
    },
  ],
  thoughts: [mindThought(), mindThought()],
  runs: [{ runId: `01JRUN/${evil()}`, at: '2026-12-15T10:00:00.000Z', costUsd: 0.0031 }],
});

const mindPeople = (): Map<string, string> => new Map([['discord:100', evil()]]);
const mindTitles = (): Map<string, string> => new Map([['01JNODE1', evil()]]);

const RENDERERS: [string, () => ReactElement][] = [
  [
    'RunStory (drawer and page, with trace)',
    () => {
      const d = detail();
      const t = trace();
      const people = new Map([[evil(), evil()]]);
      const data = {
        detail: d,
        trace: {
          ...t,
          guard: { decision: evil(), reason: evil() },
          contentFilter: [{ layer: evil(), category: evil(), action: evil() }],
          closing: { status: evil(), leaving: true, activity: evil(), error: evil() },
          repetition: { similarity: 0.95, threshold: 0.9, regenerated: true },
          promiseWithoutAction: [
            { model: evil(), phrase: evil(), expected: [evil()], action: evil() },
          ],
          delivery: {
            status: 'failed',
            text: evil(),
            reason: evil(),
            platformMessageIds: [evil()],
            at: '2026-12-15T10:00:02.000Z',
          },
          mood: { source: evil(), value: evil() },
          expression: {
            mood: evil(),
            value: evil(),
            position: evil(),
            skippedRecent: 0,
            stripped: false,
          },
          rationale: { label: evil(), text: evil() },
        },
        traceState: 'ready' as const,
        logs: [log()],
        activity: [activity()],
      };
      return (
        <>
          <RunStory
            data={data}
            people={people}
            now={Date.parse('2026-12-15T12:00:00.000Z')}
            variant="drawer"
          />
          <RunStory
            data={{ ...data, detail: { ...d, messages: [] } }}
            people={people}
            now={0}
            variant="page"
          />
          <RunSide data={data} people={people} />
        </>
      );
    },
  ],
  [
    'RunStory (no trace)',
    () => (
      <RunStory
        data={{ detail: detail(), trace: undefined, traceState: 'none' }}
        people={new Map()}
        now={0}
        variant="page"
      />
    ),
  ],
  [
    'ActivityFeed',
    () => (
      <ActivityFeed
        items={[activity(), activity(), { ...activity(), runId: null, lane: null }]}
        now={Date.parse('2026-12-15T12:00:00.000Z')}
        laneNames={new Map([[evil(), evil()]])}
        runHref={(id) => `/activity?run=${encodeURIComponent(id)}`}
        onOpen={() => undefined}
      />
    ),
  ],
  [
    'Entity chips, badges and tiles',
    () => (
      <>
        <PersonChip id={evil()} name={evil()} preview={<span>{evil()}</span>} />
        <PersonChip id={null} name={evil()} />
        <RunChip runId={evil()} kind={evil()} to={`/runs?run=${encodeURIComponent(evil())}`} />
        <LaneChip lane={evil()} laneName={evil()} />
        <NodeChip title={evil()} type={evil()} />
        <PromiseChip text={evil()} />
        <JobChip name={evil()} />
        <StatusBadge word={evil()} />
        <StatTile label={evil()} value={evil()} sub={evil()} to="/runs" />
      </>
    ),
  ],
  [
    'DataTable and FilterBar',
    () => (
      <>
        <DataTable
          rows={[turn(), turn()]}
          columns={[
            { key: 'a', header: evil(), cell: (t) => t.question, sortValue: (t) => t.startedAt },
            { key: 'b', header: 'Reply', cell: (t) => t.reply },
          ]}
          rowKey={(t) => t.runId}
          rowLabel={(t) => t.laneName}
          onOpen={() => undefined}
          sort={{ key: 'a', dir: 'desc' }}
          onSort={() => undefined}
          timeOf={(t) => t.startedAt}
          timeSortKey="a"
          now={0}
          state={{ loading: false, error: null }}
          empty={evil()}
          caption={evil()}
        />
        <FilterBar
          fields={[
            { key: 'x', label: evil(), options: [{ value: 'v', label: evil() }] },
            { key: 'y', label: evil() },
          ]}
          values={{ x: 'v', y: evil() }}
          onChange={() => undefined}
        />
      </>
    ),
  ],
  [
    'AlertStrip',
    () => (
      <AlertStrip
        items={[
          {
            key: 'backup',
            tone: 'bad',
            title: evil(),
            detail: evil(),
            to: '/backup',
            action: 'Open',
          },
          {
            key: 'heartbeat',
            tone: 'warn',
            title: evil(),
            detail: evil(),
            to: '/heartbeats',
            action: 'Open',
          },
        ]}
      />
    ),
  ],
  ['TextBlock', () => <TextBlock text={PAYLOADS.join('\n')} maxChars={100_000} />],
  ['TextBlock (collapsed)', () => <TextBlock text={PAYLOADS.join('\n')} maxChars={20} />],
  ['JsonBlock', () => <JsonBlock value={{ a: PAYLOADS, [evil()]: evil() }} />],
  ['ArgsBlock (JSON)', () => <ArgsBlock text={JSON.stringify({ x: evil() })} />],
  ['ArgsBlock (text)', () => <ArgsBlock text={evil()} />],
  ['Preview', () => <Preview text={evil()} />],
  ['Badge', () => <Badge title={evil()}>{evil()}</Badge>],
  ['KeyValues', () => <KeyValues items={[[evil(), evil()]]} />],
  ['ErrorState', () => <ErrorState error={new Error(evil())} />],
  ['TurnsTable', () => <TurnsTable items={[turn(), turn(), turn()]} />],
  ['ActivityList', () => <ActivityList items={[activity(), activity(), activity()]} />],
  ['LogList', () => <LogList items={[log(), log(), log()]} />],
  ['RunSummaryView', () => <RunSummaryView detail={detail()} />],
  ['MessagesList', () => <MessagesList messages={detail().messages} />],
  ['LlmCallsTable', () => <LlmCallsTable calls={detail().llmCalls} />],
  ['ToolCallsList', () => <ToolCallsList calls={detail().toolCalls} />],
  ['TraceView', () => <TraceView trace={trace()} />],
  ['CostsByDay', () => <CostsByDay items={[cost(), cost(), cost()]} dailyUsd={1} />],
  ['BudgetView', () => <BudgetView budget={budget()} />],
  ['JobsTable', () => <JobsTable items={[job(), job()]} now={0} />],
  ['RemindersTable', () => <RemindersTable items={[reminder(), reminder()]} now={0} />],
  ['StatusView', () => <StatusView status={status()} />],
  ['AuditTable', () => <AuditTable items={[audit(), audit()]} />],
  [
    'FileDiffView (changed)',
    () => (
      <FileDiffView
        name={evil()}
        before={PAYLOADS.join('\n')}
        after={[...PAYLOADS].reverse().join('\n')}
      />
    ),
  ],
  ['FileDiffView (new)', () => <FileDiffView name={evil()} before={null} after={evil()} />],
  [
    'FileDiffView (inline)',
    () => (
      <FileDiffView
        name={evil()}
        before={PAYLOADS.join('\n')}
        after={[...PAYLOADS].reverse().join('\n')}
        defaultLayout="inline"
      />
    ),
  ],
  ['FileDiffView (removed)', () => <FileDiffView name={evil()} before={evil()} after={null} />],
  [
    'ChangeSummary',
    () => (
      <ChangeSummary
        changes={[
          { name: evil(), before: null, after: evil() },
          { name: evil(), before: evil(), after: evil() },
        ]}
      />
    ),
  ],
  ['RequestOutcome (applied)', () => <RequestOutcome request={adminRequest('applied')} />],
  ['RequestOutcome (refused)', () => <RequestOutcome request={adminRequest('refused')} />],
  ['RequestOutcome (pending)', () => <RequestOutcome request={adminRequest('pending')} />],
  ['RequestOutcome (update running)', () => <RequestOutcome request={updateRequest('running')} />],
  [
    'RequestOutcome (update rolled back)',
    () => <RequestOutcome request={updateRequest('failed')} />,
  ],
  [
    'UpdateProgressBody (restarting, then done with a new web)',
    () => (
      <>
        <UpdateProgressBody
          state={{
            ...initialProgress(),
            phase: 'restarting',
            request: updateRequest('running'),
            lostAt: 0,
          }}
          now={11 * 60_000}
        />
        <UpdateProgressBody
          state={{
            ...initialProgress(),
            phase: 'done',
            request: updateRequest('failed'),
            webBefore: evil(),
            webNow: evil(),
          }}
          now={0}
        />
        <UpdateProgressBody
          state={{ ...initialProgress(), phase: 'error', error: evil() }}
          now={0}
        />
      </>
    ),
  ],
  [
    'RequestsTable',
    () => (
      <RequestsTable
        items={[adminRequest('pending'), adminRequest('failed'), updateRequest('running')]}
        selected={null}
        onSelect={() => undefined}
      />
    ),
  ],
  [
    'SituationView (reference shown)',
    () => (
      <SituationView situation={situation()} showReference onToggleReference={() => undefined} />
    ),
  ],
  [
    'SituationView (reference folded)',
    () => (
      <SituationView
        situation={situation()}
        showReference={false}
        onToggleReference={() => undefined}
      />
    ),
  ],
  [
    'RankingList',
    () => {
      const s = situation();
      return (
        <RankingList
          cells={s.cells}
          order={s.cells.map((c) => c.label)}
          onAction={() => undefined}
        />
      );
    },
  ],
  ['ResultsView', () => <ResultsView results={results()} />],
  [
    'VoicelabRunsTable',
    () => (
      <VoicelabRunsTable
        items={[voicelabRun('applied'), voicelabRun('pending'), voicelabRun('failed')]}
      />
    ),
  ],
  [
    'RunProgressBody',
    () => (
      <>
        <RunProgressBody request={voicelabResult('running')} />
        <RunProgressBody request={voicelabResult('applied')} />
        <RunProgressBody request={voicelabResult('failed')} />
      </>
    ),
  ],
  ['RequestOutcome (voicelab)', () => <RequestOutcome request={voicelabResult('failed')} />],
  [
    'RequestOutcome (clean start revert)',
    () => <RequestOutcome request={epochRequest('applied')} />,
  ],
  [
    'RequestOutcome (persona name)',
    () => named(<RequestOutcome request={adminRequest('applied')} />),
  ],
  [
    'RequestsTable (clean start)',
    () => (
      <RequestsTable
        items={[epochRequest('applied'), epochRequest('refused')]}
        selected={null}
        onSelect={() => undefined}
      />
    ),
  ],
  ['MessagesList (persona name)', () => named(<MessagesList messages={detail().messages} />)],
  [
    'SituationView (persona name)',
    () =>
      named(
        <SituationView situation={situation()} showReference onToggleReference={() => undefined} />,
      ),
  ],
  ['CleanStartExplanation', () => <CleanStartExplanation name={evil()} />],
  ['CleanStartColumns', () => <CleanStartColumns name={evil()} />],
  ['BackupStatusView', () => <BackupStatusView status={backupStatus()} now={BACKUP_NOW} />],
  ['TargetCard', () => <TargetCard target={backupTarget()} now={BACKUP_NOW} />],
  ['AnalysisView', () => <AnalysisView analysis={evilAnalysis()} />],
  [
    'PromiseRow',
    () => (
      <ul>
        {promiseRow(openPromise(), 'idle')}
        {promiseRow(openPromise({ person: null, dueAt: null, stale: false }), 'confirm_drop')}
        {promiseRow(openPromise({ runId: evil() }), 'idle')}
      </ul>
    ),
  ],
  [
    'RecentlyClosed',
    () => (
      <RecentlyClosed
        items={[
          closedPromise(),
          closedPromise({ status: evil(), person: null, runId: null }),
          closedPromise({ status: 'dropped' }),
        ]}
        now={BACKUP_NOW}
        runHref={runDrawerHref}
      />
    ),
  ],
  ['RequestOutcome (promise)', () => <RequestOutcome request={promiseRequest()} />],
  [
    'HeartbeatBalanceNotice',
    () => (
      <HeartbeatBalanceNotice
        status={{
          heartbeat: {
            total: 14,
            counts: { promise: 12, roam: 1, inner: 1, rest: 0 },
            dominant: { kind: evil(), percent: 86 },
          },
        }}
      />
    ),
  ],
  [
    'RequestOutcome (backup)',
    () => (
      <>
        <RequestOutcome request={backupRequest('applied')} />
        <RequestOutcome request={backupRequest('refused')} />
        <RequestOutcome request={backupRequest('failed')} />
      </>
    ),
  ],
  [
    'ThoughtList',
    () => (
      <ThoughtList
        thoughts={[mindThought(), mindThought(), mindThought()]}
        people={mindPeople()}
        titles={mindTitles()}
      />
    ),
  ],
  [
    'MindNodeDetailView',
    () => (
      <MindNodeDetailView
        detail={mindDetail()}
        people={mindPeople()}
        titles={mindTitles()}
        now={Date.parse('2026-12-16T10:00:00.000Z')}
      />
    ),
  ],
  [
    'MindNodeTable',
    () => (
      <MindNodeTable
        nodes={[
          mindNode(),
          mindNode({ type: evil(), score: null, visibility: { kind: 'public' } }),
        ]}
        people={mindPeople()}
        sort={{ key: 'title', dir: 'asc' }}
        onSort={() => undefined}
        onSelect={() => undefined}
      />
    ),
  ],
  [
    'MindLegend and states',
    () => (
      <>
        <MindLegend
          selected={[evil()]}
          counts={new Map([['curiosity', 3]])}
          onToggle={() => undefined}
        />
        <MindUnsupported />
        <MindEmptyExplanation name={evil()} />
      </>
    ),
  ],
  [
    'MindGraph (floating thoughts)',
    () => (
      <MindGraph
        view={{ nodes: [mindNode()], edges: [], people: [{ id: 'discord:100', name: evil() }] }}
        now={0}
        selectedId={null}
        highlights={{ nodes: new Map(), edges: new Map() }}
        floating={[
          { key: 'f1', nodeId: '01JNODE1', text: evil() },
          { key: 'f2', nodeId: 'x', text: evil() },
        ]}
        onSelect={() => undefined}
        clock={browserClock}
      />
    ),
  ],
  [
    'SessionsTable',
    () => (
      <SessionsTable
        items={[session(), session()]}
        currentId="x"
        busy={false}
        onRevoke={() => undefined}
      />
    ),
  ],
  [
    'OutreachTable',
    () => (
      <OutreachTable
        items={[
          {
            hour: evil(),
            runId: 'javascript:alert(1)',
            decision: 'outreach',
            person: 'discord:1',
            kind: evil(),
            rule: null,
            reason: evil(),
            pooled: true,
          },
          {
            hour: '2026-12-20T10',
            runId: null,
            decision: 'rejected',
            person: null,
            kind: null,
            rule: evil(),
            reason: null,
            pooled: false,
          },
        ]}
        people={new Map([['discord:1', evil()]])}
        now={0}
        runHref={(id) => `/heartbeats?run=${encodeURIComponent(id)}`}
      />
    ),
  ],
  [
    'StackedDays and ModelTable',
    () => (
      <>
        <StackedDays
          days={[
            {
              day: '2026-12-20',
              label: evil(),
              today: true,
              total: 1,
              parts: [{ role: evil(), usd: 1, layer: 0 }],
            },
          ]}
          series={[{ role: evil(), usd: 1, percent: 100, layer: 0 }]}
          budget={2}
        />
        <ModelTable
          models={[{ model: evil(), calls: 1, failed: 1, tokens: 10, usd: 0.1, share: 1 }]}
          fallbackBy={new Map()}
        />
      </>
    ),
  ],
  [
    'StackedDays by origin (unknown origin names from the core)',
    () => {
      const rows =
        originRows([
          { day: '2026-12-20', origin: 'inner_life', calls: 2, costUsd: 0.2 },
          { day: '2026-12-20', origin: evil(), calls: 1, costUsd: 0.1 },
        ]) ?? [];
      const series = originSeries(rows);
      return (
        <StackedDays
          days={dailyStacks(rows, series, Date.parse('2026-12-20T12:00:00Z'), 3)}
          series={series}
          budget={2}
          by="origin"
        />
      );
    },
  ],
  [
    'ExportStatus (server message)',
    () => <ExportStatus state={{ kind: 'failed', message: evil() }} onCancel={noop} />,
  ],
  [
    'PersonPagesCard (her pages about a person)',
    () => (
      <PersonPagesCard
        now={Date.parse('2026-12-20T12:00:00Z')}
        pages={[
          { kind: 'public' as const },
          { kind: 'private' as const, audience: ['discord:1'] },
        ].map((visibility, i) => ({
          id: `pp${String(i)}`,
          kind: 'person_page',
          personId: 'discord:1',
          personName: evil(),
          title: evil(),
          section: null,
          content: [
            `Who they are to me: ${evil()}`,
            `${evil()}: ${evil()}`,
            'Running jokes:',
            `- ${evil()}`,
            `- ${evil()}`,
            evil(),
          ].join('\n'),
          status: 'open',
          visibility,
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
          revisions: 2,
          endsAt: null,
        }))}
      />
    ),
  ],
  [
    'TimelineEntry (a major change of her mind)',
    () => (
      <ol>
        {[{ kind: 'public' as const }, { kind: 'private' as const, audience: ['discord:1'] }].map(
          (visibility, i) => (
            <TimelineEntry
              key={i}
              item={{
                eventId: i,
                ts: '2026-12-21T09:30:00.000Z',
                nodeId: i === 0 ? `n${String(i)}` : null,
                nodeType: evil(),
                nodeTitle: evil(),
                kind: evil(),
                what: evil(),
                why: evil(),
                runId: evil(),
                visibility,
              }}
              people={new Map([['discord:1', evil()]])}
              onSelectNode={noop}
            />
          ),
        )}
      </ol>
    ),
  ],
  [
    'IdeaCard (her video idea)',
    () => (
      <ul>
        <IdeaCard
          idea={{
            nodeId: evil(),
            title: evil(),
            goal: evil(),
            pitch: evil(),
            status: 'proposed',
            proposedAt: '2026-12-20T18:00:00.000Z',
            decidedAt: '2026-12-21T08:00:00.000Z',
            projectStatus: evil(),
            notes: 3,
            visibility: { kind: 'private', audience: ['discord:1'] },
          }}
          people={new Map([['discord:1', evil()]])}
          busy={false}
          sending={null}
          onDecide={noop}
          onSelectNode={noop}
        />
      </ul>
    ),
  ],
  [
    'MindNodeDetailView (opinion statements)',
    () => {
      const d = mindDetail();
      d.node = mindNode({
        type: 'opinion',
        data: {
          statements: [
            { at: '2026-12-01T10:00:00.000Z', statement: evil(), confidence: 0.4 },
            {
              at: '2026-12-21T09:30:00.000Z',
              statement: evil(),
              confidence: 0.8,
              reason: evil(),
              runId: evil(),
            },
          ],
        },
      });
      return <MindNodeDetailView detail={d} people={new Map()} titles={new Map()} now={0} />;
    },
  ],
  [
    'MindNodeDetailView (project goal and notes)',
    () => {
      const d = mindDetail();
      d.node = mindNode({
        type: 'project',
        data: {
          goal: evil(),
          notes: [{ at: '2026-12-12T00:00:00.000Z', text: evil() }],
          video: { pitch: evil() },
        },
      });
      return <MindNodeDetailView detail={d} people={new Map()} titles={new Map()} now={0} />;
    },
  ],
  [
    'MindNodeDetailView of a hostile habit, with Undo',
    () => {
      const node = mindNode({
        id: '01JHABIT',
        type: 'habit',
        status: 'active',
        score: 0.6,
        data: {
          builtin: evil(),
          task: evil(),
          every_hours: 6,
          window: [9, 17],
          tools: [evil(), evil()],
          why: evil(),
          runs: [
            { at: '2026-12-15T10:00:00.000Z', rating: 'enjoyed' },
            { at: evil(), rating: evil() },
          ],
        },
      });
      return (
        <MindNodeDetailView
          detail={{
            ...mindDetail(),
            node,
            events: [
              mindEvent({ id: 3, nodeId: '01JHABIT', type: 'created', data: { title: evil() } }),
              mindEvent({
                id: 4,
                nodeId: '01JHABIT',
                type: 'habit_run',
                data: { data: { task: evil() }, prev: { data: { task: evil() } } },
              }),
              mindEvent({
                id: 5,
                nodeId: '01JHABIT',
                type: 'reverted',
                data: { reason: `the owner undid event 4 ${evil()}` },
              }),
            ],
          }}
          people={mindPeople()}
          titles={mindTitles()}
          now={Date.parse('2026-12-16T10:00:00.000Z')}
          undo={{ onUndo: () => undefined, busy: false, status: <p>{evil()}</p> }}
        />
      );
    },
  ],
  [
    'MindNodeDetailView of a hostile spark',
    () => {
      const node = mindNode({
        id: '01JSPARK',
        type: 'spark',
        status: evil(),
        score: 0.9,
        data: { kind: evil(), outcome: evil() },
      });
      return (
        <MindNodeDetailView
          detail={{
            ...mindDetail(),
            node,
            edges: [
              {
                id: 'e1',
                from: evil(),
                to: '01JSPARK',
                kind: 'triggered_by',
                uses: 1,
                visibility: { kind: 'public' },
                createdAt: '2026-12-15T10:00:00.000Z',
                lastUsedAt: '2026-12-15T10:00:00.000Z',
              },
            ],
          }}
          people={mindPeople()}
          titles={new Map([[evil(), evil()]])}
          now={Date.parse('2026-12-16T10:00:00.000Z')}
        />
      );
    },
  ],
  [
    'MindHabitsList',
    () => (
      <MindHabitsList
        nodes={[
          mindNode({
            type: 'habit',
            status: 'active',
            data: { task: evil(), why: evil(), tools: [evil()], runs: [{ at: evil() }] },
          }),
          mindNode({ type: 'habit', status: 'dropped', data: { builtin: evil(), task: evil() } }),
        ]}
        people={mindPeople()}
        now={Date.parse('2026-12-16T10:00:00.000Z')}
        onSelect={() => undefined}
      />
    ),
  ],
  // (end of renderers)
];

describe('untrusted content is rendered inert', () => {
  it.each(RENDERERS)('%s', (_name, make) => {
    for (const _payload of PAYLOADS) {
      expectInert(render(make()));
    }
  });

  it('shows a hostile habit task and spark text as escaped text, never markup', () => {
    const SCRIPT = '<script>alert(1)</script>';
    const habit = mindNode({
      id: 'h1',
      type: 'habit',
      title: SCRIPT,
      status: 'active',
      data: { task: `${SCRIPT} task`, why: '<img src=x onerror=alert(1)>', tools: [SCRIPT] },
    });
    const spark = mindNode({
      id: 's1',
      type: 'spark',
      title: `${SCRIPT} spark`,
      body: '<a href="javascript:alert(1)">spark</a>',
      status: 'open',
      data: { kind: SCRIPT },
    });
    const detail = (node: MindNode): MindNodeDetail => ({
      node,
      events: [],
      edges: [],
      thoughts: [],
      runs: [],
    });
    const html = render(
      <>
        <MindNodeDetailView detail={detail(habit)} people={new Map()} titles={new Map()} now={0} />
        <MindNodeDetailView detail={detail(spark)} people={new Map()} titles={new Map()} now={0} />
        <MindHabitsList nodes={[habit]} people={new Map()} onSelect={() => undefined} />
      </>,
    );
    expectInert(html);
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; task');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; spark');
    expect(html).toContain('&lt;a href=&quot;javascript:alert(1)&quot;&gt;spark&lt;/a&gt;');
  });

  it('builds run and person links in the new feed and chips from encoded ids only', () => {
    const html = render(
      <>
        <ActivityFeed
          items={[{ ...activity(), runId: 'javascript:alert(1)', link: 'javascript:alert(1)' }]}
          now={0}
          laneNames={new Map()}
          runHref={(id) => `/activity?run=${encodeURIComponent(id)}`}
        />
        <PersonChip id="javascript:alert(1)" name="x" />
      </>,
    );
    expect(html).toContain('href="/activity?run=javascript%3Aalert(1)"');
    expect(html).toContain('href="/runs?person=javascript%3Aalert(1)"');
    expect(html).not.toContain('href="javascript:');
  });

  it('labels the rationale in the run details as unverified', () => {
    const html = render(
      <RunStory
        data={{
          detail: detail(),
          trace: { ...trace(), rationale: { label: 'reply', text: 'because' } },
          traceState: 'ready',
        }}
        people={new Map()}
        now={0}
        variant="page"
      />,
    );
    expect(html).toContain('not verified');
  });

  it('tells a run in the designed order', () => {
    const html = render(
      <RunStory
        data={{ detail: detail(), trace: trace(), traceState: 'ready' }}
        people={new Map()}
        now={0}
        variant="drawer"
      />,
    );
    const order = [...html.matchAll(/data-section="([a-z]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['summary', 'moment', 'why', 'steps', 'checks', 'details']);
  });

  it('shows the payload text escaped, not as markup', () => {
    const html = render(<TextBlock text={'<script>alert("xss")</script>'} />);
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('keeps what she actually said folded until asked for', () => {
    const s = { ...situation(), reference: 'the real reply' };
    const folded = render(
      <SituationView situation={s} showReference={false} onToggleReference={() => undefined} />,
    );
    expect(folded).not.toContain('the real reply');
    expect(folded).toContain('aria-expanded="false"');
    const shown = render(
      <SituationView situation={s} showReference onToggleReference={() => undefined} />,
    );
    expect(shown).toContain('the real reply');
  });

  it('marks voicelab results as unblinded and links runs by encoded id only', () => {
    expect(render(<ResultsView results={results()} />)).toContain('unblinded');
    const html = render(
      <VoicelabRunsTable items={[{ ...voicelabRun('applied'), id: 'javascript:alert(1)' }]} />,
    );
    expect(html).toContain('href="/voicelab/runs/javascript%3Aalert(1)"');
    expect(html).not.toContain('href="javascript:');
  });

  it('builds run links from ids only, encoded', () => {
    const html = render(
      <ActivityList
        items={[{ ...activity(), runId: 'javascript:alert(1)', link: 'javascript:alert(1)' }]}
      />,
    );
    expect(html).toContain('href="/runs/javascript%3Aalert(1)"');
    expect(html).not.toContain('href="javascript:');
  });

  it('shows persona diff lines as text', () => {
    const html = render(
      <FileDiffView name="character.md" before={'a\n'} after={'<script>alert(1)</script>\n'} />,
    );
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('shows an update rollback prominently with the failed checks, and steps as ✓/✗', () => {
    const r = updateRequest('failed');
    const html = render(
      <RequestOutcome
        request={{
          ...r,
          result:
            r.result === null
              ? null
              : {
                  ...r.result,
                  from: '0.2.3',
                  to: 'v0.3.0',
                  steps: [
                    { name: 'install', ok: true },
                    { name: 'doctor', ok: false },
                  ],
                  doctor: { passed: 9, failed: ['api', 'discord'] },
                },
        }}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Rolled back to the previous release (0.2.3)');
    expect(html).toContain('api, discord');
    expect(html).toContain('0.2.3 → v0.3.0');
    expect(html).toContain('9 checks passed');
    expect(html).toMatch(/✓<\/span><span[^>]*>install/);
    expect(html).toMatch(/✗<\/span><span[^>]*>doctor/);
  });

  it('says the web is restarting instead of showing an error', () => {
    const html = render(
      <UpdateProgressBody
        state={{ ...initialProgress(), phase: 'restarting', lostAt: 0 }}
        now={5_000}
      />,
    );
    expect(html).toContain('The web is restarting');
    expect(html).not.toContain('role="alert"');
  });

  it('labels the persona’s messages with her name, and Yuki without one', () => {
    const messages = detail().messages;
    expect(render(<MessagesList messages={messages} />)).toContain('Yuki · ');
    const html = render(
      <PersonaNameContext.Provider value="Morgan">
        <MessagesList messages={messages} />
      </PersonaNameContext.Provider>,
    );
    expect(html).toContain('Morgan · ');
    expect(html).not.toContain('Yuki');
  });

  it('shows a clean start revert with its counts and the notes left in the archive', () => {
    const r = epochRequest('applied');
    const html = render(
      <RequestOutcome
        request={{
          ...r,
          result:
            r.result === null
              ? null
              : {
                  ...r.result,
                  epoch: {
                    id: 'ep-1',
                    startedAt: '2026-12-14T10:00:00.000Z',
                    name: 'Morgan',
                    memories: 1,
                    shares: 3,
                    notes: 2,
                    kept: ['notes/today.md'],
                  },
                },
        }}
      />,
    );
    expect(html).toContain('Restored: 1 memory, 3 share items, 2 notes.');
    expect(html).toContain('notes/today.md');
    expect(html).toContain('Clean start revert');
    // Not mistaken for a persona file change.
    expect(html).not.toContain('restarts to load the new persona');
  });

  it('shows backup targets with ok/failed states, never for missing steps, and errors as text', () => {
    const html = render(<BackupStatusView status={backupStatus()} now={BACKUP_NOW} />);
    expect(html).toContain('1 h ago');
    expect(html).toContain('3 export files');
    expect(html).toContain('1,234 files');
    expect(html).toContain('needs attention');
    expect(html).toContain('>failed<');
    expect(html).toContain('>ok<');
    expect(html).toContain('>never<');
    expect(html).toContain('Repository check');
    expect(html).toContain('Restore test');
    expect(html).not.toContain('No restic targets');
  });

  it('says when there are no targets (local backup only) and when nothing ran yet', () => {
    const html = render(
      <BackupStatusView
        status={{ lastRunAt: null, local: null, jobs: [], targets: [] }}
        now={BACKUP_NOW}
      />,
    );
    expect(html).toContain('No restic targets are configured');
    expect(html).toContain('never');
    expect(html).toContain('none yet');
  });

  it('shows a promise with its person, badges and buttons, and drop asks inline', () => {
    const p = openPromise({
      content: 'send Morgan the recipe',
      person: { id: 'p1', name: 'Morgan' },
    });
    const idle = render(<ul>{promiseRow(p, 'idle')}</ul>);
    expect(idle).toContain('Morgan');
    expect(idle).toContain('send Morgan the recipe');
    expect(idle).toContain('stale · 10 d');
    expect(idle).toContain('due in 22 h');
    expect(idle).toContain('Close · done');
    expect(idle).toContain('>Drop<');
    expect(idle).not.toContain('Drop it');

    const confirm = render(<ul>{promiseRow({ ...p, person: null }, 'confirm_drop')}</ul>);
    expect(confirm).toContain('nobody in particular');
    expect(confirm).toContain('archived (kept, not deleted)');
    expect(confirm).toContain('Drop it');
    expect(confirm).toContain('Keep it');
    expect(confirm).not.toContain('Close · done');

    const busy = render(<ul>{promiseRow(p, 'busy')}</ul>);
    expect(busy.match(/disabled=""/g)).toHaveLength(2);
  });

  it('lists this browser first and offers End only for the other sessions', () => {
    const at = Date.parse('2026-12-20T12:00:00.000Z');
    const html = render(
      <SessionsTable
        items={[
          { ...session(), id: 'other', client: 'Firefox on Linux', lastSeenAt: at - 60_000 },
          { ...session(), id: 'me', client: 'Safari on macOS', lastSeenAt: at - 3_600_000 },
        ]}
        currentId="me"
        busy={false}
        now={at}
        onRevoke={noop}
      />,
    );
    expect(html.indexOf('Safari on macOS')).toBeLessThan(html.indexOf('Firefox on Linux'));
    expect(html).toContain('this browser');
    expect(html.match(/>End</g)).toHaveLength(1);
    expect(html).toContain('aria-label="End the session of Firefox on Linux"');
    expect(html).toContain('1 min ago');
  });

  it('colours the login audit by event', () => {
    expect(auditTone('login')).toBe('ok');
    expect(auditTone('failure')).toBe('bad');
    expect(auditTone('totp_change')).toBe('warn');
    expect(auditTone('logout')).toBe('quiet');
    expect(auditTone('something_new')).toBe('quiet');
  });

  it('explains the password, the authenticator and the recovery codes', () => {
    const html = render(<AccountSecurityCards onChangeAuthenticator={noop} />);
    expect(html).toContain('sudo yukictl web reset-password');
    expect(html).toContain('Change authenticator');
    expect(html).toContain('Recovery codes');
    expect(html).toContain('Change it below with the current password');
  });

  it('shows the inner-life tile with its cap, share and tone', () => {
    const tile = (spentUsd: number, capUsd: number) => {
      const m = innerLifeMeter({ innerLife: { spentUsd, capUsd } });
      if (m === null) throw new Error('no meter');
      return render(<InnerLifeTile meter={m} />);
    };
    const fine = tile(0.21, 0.75);
    expect(fine).toContain('Inner life today');
    expect(fine).toContain('$0.21');
    expect(fine).toContain('of $0.75 cap · 28 %');
    expect(fine).toContain('data-tone="ok"');
    expect(tile(0.66, 0.75)).toContain('data-tone="warn"');
    const capped = tile(0.75, 0.75);
    expect(capped).toContain('data-tone="bad"');
    expect(capped).toContain('reached');
  });

  it('labels the origin chart and its legend', () => {
    const rows =
      originRows([
        { day: '2026-12-20', origin: 'chat', calls: 2, costUsd: 0.3 },
        { day: '2026-12-20', origin: 'inner_life', calls: 2, costUsd: 0.2 },
        { day: '2026-12-19', origin: 'upkeep', calls: 1, costUsd: 0.1 },
      ]) ?? [];
    const series = originSeries(rows);
    const html = render(
      <StackedDays
        days={dailyStacks(rows, series, new Date(2026, 11, 20, 12).getTime(), 7)}
        series={series}
        budget={null}
        by="origin"
      />,
    );
    expect(html).toContain('stacked by origin');
    expect(html).toContain('inner life');
    expect(html).toContain('upkeep');
  });

  it('shows the run that made a promise and when it last moved', () => {
    const p = openPromise({ runId: 'javascript:alert(1)', progressAt: '2026-12-13T09:00:00.000Z' });
    const html = render(<ul>{promiseRow(p, 'idle')}</ul>);
    expect(html).toContain('made in run');
    expect(html).toContain('href="/promises?run=javascript%3Aalert(1)"');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('last moved 2 d ago');
    // An older core sends no run: no chip, no dangling words.
    const old = render(<ul>{promiseRow(openPromise({ runId: undefined }), 'idle')}</ul>);
    expect(old).not.toContain('made in run');
    const none = render(<ul>{promiseRow(openPromise({ runId: null }), 'idle')}</ul>);
    expect(none).not.toContain('made in run');
  });

  it('lists the recently closed promises with their result, person and run', () => {
    const html = render(
      <RecentlyClosed
        items={[
          closedPromise({
            content: 'send Morgan the recipe',
            person: { id: 'p1', name: 'Morgan' },
            runId: '01MA3KDXYZ',
          }),
          closedPromise({ content: 'look up tides', status: 'dropped', person: null, runId: null }),
        ]}
        now={BACKUP_NOW}
        runHref={runDrawerHref}
      />,
    );
    expect(html).toContain('send Morgan the recipe');
    expect(html).toContain('Morgan');
    expect(html).toContain('>kept<');
    expect(html).toContain('>dropped<');
    expect(html).toContain('nobody in particular');
    expect(html).toContain('href="/promises?run=01MA3KDXYZ"');
    expect(html.match(/href="\/promises\?run=/g)).toHaveLength(1);
    const empty = render(<RecentlyClosed items={[]} now={BACKUP_NOW} runHref={runDrawerHref} />);
    expect(empty).toContain('Nothing kept or dropped in the last 7 days.');
  });

  it('warns about unbalanced heartbeats and links promises only when they are the cause', () => {
    const status = (kind: string) => ({
      heartbeat: {
        total: 14,
        counts: { promise: 12, roam: 1, inner: 1, rest: 0 },
        dominant: { kind, percent: 86 },
      },
    });
    const promise = render(<HeartbeatBalanceNotice status={status('promise')} />);
    expect(promise).toContain('Working on promises took 86% of the last 14 heartbeats in 24 h.');
    expect(promise).toContain('href="/promises"');
    const roam = render(<HeartbeatBalanceNotice status={status('roam')} />);
    expect(roam).toContain('Roaming the web took 86%');
    expect(roam).not.toContain('href="/promises"');
    expect(
      render(
        <HeartbeatBalanceNotice status={{ heartbeat: { total: 3, counts: {}, dominant: null } }} />,
      ),
    ).toBe('');
    expect(render(<HeartbeatBalanceNotice status={{}} />)).toBe('');
  });

  it('shows a started backup without persona restart texts', () => {
    const html = render(<RequestOutcome request={backupRequest('applied')} />);
    expect(html).toContain('Backup');
    expect(html).not.toContain('persona');
  });

  it('shows thoughts, titles and reasons as text and links runs by encoded id only', () => {
    const t: Thought = {
      id: 't1',
      ts: '2026-12-15T10:30:00.000Z',
      text: '<img src=x onerror=alert(1)> purring heals bones',
      mood: '<b>curious</b>',
      nodeIds: ['n1'],
      runId: null,
      visibility: { kind: 'private', audience: ['discord:100'] },
    };
    const list = render(
      <ThoughtList
        thoughts={[t]}
        people={new Map([['discord:100', 'Morgan']])}
        titles={new Map([['n1', '<script>x</script> Why do cats purr?']])}
      />,
    );
    expect(list).toContain('&lt;img src=x onerror=alert(1)&gt; purring heals bones');
    expect(list).toContain('&lt;b&gt;curious&lt;/b&gt;');
    expect(list).toContain('private · Morgan');
    expect(list).toContain('&lt;script&gt;x&lt;/script&gt; Why do cats purr?');

    const detail = mindDetail();
    detail.node = mindNode({ title: '<svg onload=alert(1)>Rain is cozy', personId: null });
    detail.runs = [{ runId: '01JRUN/../x', at: '2026-12-15T10:00:00.000Z', costUsd: 0.0031 }];
    const html = render(
      <MindNodeDetailView
        detail={detail}
        people={new Map()}
        titles={new Map()}
        now={Date.parse('2026-12-16T10:00:00.000Z')}
      />,
    );
    expect(html).toContain('&lt;svg onload=alert(1)&gt;Rain is cozy');
    expect(html).toContain('href="/runs/01JRUN%2F..%2Fx"');
    expect(html).toContain('$0.0031');
    expect(html).toContain('itch over time');
    // Two recorded scores: the line and its filled area are drawn.
    expect(html).toContain('<path d="M');
    expect(html).not.toContain('No history yet');
  });

  it('floats a thought near its node as text', () => {
    const html = render(
      <MindGraph
        view={{ nodes: [], edges: [], people: [] }}
        now={0}
        selectedId={null}
        highlights={{ nodes: new Map(), edges: new Map() }}
        floating={[{ key: 'f', nodeId: 'n1', text: '<script>alert(1)</script> rain' }]}
        onSelect={() => undefined}
        clock={browserClock}
      />,
    );
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; rain');
    expect(html).toContain('class="mind-thought"');
  });

  it('labels the rationale as the model’s own unverified explanation', () => {
    const html = render(<TraceView trace={trace()} />);
    expect(html).toContain('not verified');
  });
});

describe('untrusted productions', () => {
  const SCRIPT = '<script>alert(1)</script>';
  const production = (): ProductionDetail => ({
    production: {
      id: 'p_evil',
      projectId: SCRIPT,
      title: SCRIPT,
      pitch: `${SCRIPT} <img src=x onerror=alert(1)>`,
      format: SCRIPT,
      state: 'script_review',
      revision: 2,
      approvedRevision: null,
      failure: SCRIPT,
      costUsd: 0.01,
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-21T10:00:00.000Z',
      note: SCRIPT,
      research: SCRIPT,
      sources: [
        { id: SCRIPT, url: 'javascript:alert(1)', title: SCRIPT, accessedAt: null, note: SCRIPT },
      ],
      origin: { x: SCRIPT },
    },
    revisions: [1, 2].map((n) => ({
      revision: n,
      createdAt: '2026-12-21T10:00:00.000Z',
      runId: `01J${SCRIPT}`,
      package: {
        workingTitle: SCRIPT,
        format: SCRIPT,
        coreIdea: SCRIPT,
        takeaway: SCRIPT,
        lines: [
          { text: `${SCRIPT} line ${String(n)}`, mark: 'fact', sources: [SCRIPT, 'javascript:x'] },
          { text: '<a href="javascript:alert(1)">click</a>', mark: SCRIPT, sources: [] },
        ],
        scenes: [
          { lines: [0], performance: SCRIPT, visual: SCRIPT, assets: [SCRIPT], seconds: null },
        ],
        targetSeconds: null,
        onScreenText: [SCRIPT],
        captions: SCRIPT,
        sources: [
          {
            id: SCRIPT,
            url: 'javascript:alert(document.cookie)',
            title: SCRIPT,
            accessedAt: null,
            note: SCRIPT,
          },
          {
            id: 'data',
            url: 'data:text/html,<script>x</script>',
            title: '',
            accessedAt: null,
            note: '',
          },
        ],
        reviewNotes: SCRIPT,
      },
      check: { lines: [{ line: 0, verdict: SCRIPT, reason: SCRIPT }] },
      filter: { ok: false, hits: [{ layer: SCRIPT, category: SCRIPT }], unchecked: true },
    })),
    events: [
      {
        id: 1,
        ts: '2026-12-21T10:00:00.000Z',
        actor: SCRIPT,
        from: SCRIPT,
        to: SCRIPT,
        reason: SCRIPT,
        runId: `01J${SCRIPT}`,
      },
    ],
  });

  it('renders a hostile production as text, with javascript: sources as text, never links', () => {
    const d = production();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <MemoryRouter>
            <ProductionDetailView
              production={d.production}
              revisions={d.revisions}
              events={d.events}
            />
            <ul>
              <ProductionRow
                item={d.production}
                now={0}
                selected={false}
                onOpen={() => undefined}
              />
            </ul>
            <FormatMix formatMix={{ [SCRIPT]: 1 }} targetMix={{ [SCRIPT]: 0.5 }} />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );
    expectInert(html);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).not.toMatch(/href="data:/i);
    expect(html).toContain('javascript:alert(document.cookie)');
    expect(html).toContain('&lt;a href=&quot;javascript:alert(1)&quot;&gt;click&lt;/a&gt;');
    // Run links and source anchors carry the id encoded, never raw markup.
    expect(html).toContain('href="/runs/01J%3Cscript%3Ealert(1)%3C%2Fscript%3E"');
  });
  it('renders a hostile accepted idea waiting for Start and a new video result as text', () => {
    const d = production();
    const request: AdminRequest = {
      id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
      action: 'production_new',
      createdAt: '2026-12-21T11:59:00.000Z',
      status: 'applied',
      summary: { note: SCRIPT },
      result: {
        id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
        action: 'production_new',
        status: 'applied',
        code: 'ok',
        message: `production ${SCRIPT}: researching`,
        processedAt: '2026-12-21T11:59:20.000Z',
      },
      resultError: null,
      hint: null,
    };
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <MemoryRouter>
            <ProductionDetailView
              production={{ ...d.production, state: 'idea_accepted' }}
              revisions={[]}
              events={[]}
            />
            <NewProductionForm onOpen={() => undefined} />
            <RequestOutcome request={request} />
            <RequestStatusBanner request={request} aside={<span>{SCRIPT}</span>} />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );
    expectInert(html);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('>Start</button>');
    expect(html).toContain('>New video</button>');
  });
});
