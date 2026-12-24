import { describe, expect, it } from 'vitest';
import {
  argsPreview,
  dmPartner,
  firstLine,
  kindInfo,
  contentFilterHitLabel,
  filteredDraft,
  laneLabel,
  personLabel,
  RUN_SECTIONS,
  runChecks,
  runHeadline,
  runPagePath,
  runSteps,
  runSummaryLines,
  shortId,
  statusTone,
  whyItRan,
} from '../src/lib/runs';
import type { RunDetail, Trace, TurnSummary } from '../src/lib/schemas';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TraceView } from '../src/components/trace-view';

const people = new Map([['discord:1', 'Morgan']]);

const turn = (over: Partial<TurnSummary> = {}): TurnSummary => ({
  runId: '01MA9QX4ABC',
  startedAt: '2026-12-20T21:39:00.000Z',
  endedAt: '2026-12-20T21:39:02.000Z',
  kind: 'chat',
  lane: 'discord:dm:1',
  laneName: 'discord DM with Morgan',
  person: 'discord:1',
  outcome: 'replied',
  models: ['claude-sonnet-4'],
  fallback: false,
  tools: [],
  latencyMs: 2100,
  inputTokens: 2140,
  outputTokens: 96,
  cachedTokens: 0,
  costUsd: 0.004,
  error: null,
  question: 'how was your day?',
  reply: 'Honestly? I fell down a tide-pool rabbit hole.',
  replyMessageId: 'm1',
  replyPlatformMessageId: '1186',
  hasTrace: true,
  ...over,
});

const trace = (over: Partial<Trace> = {}): Trace => ({
  schemaVersion: 1,
  runId: '01MA9QX4ABC',
  createdAt: '2026-12-20T21:39:00.000Z',
  lane: 'discord:dm:1',
  kind: 'chat',
  purpose: 'reply',
  visibility: { kind: 'public' },
  llm: [],
  tools: [],
  ...over,
});

describe('status meanings', () => {
  it('maps API words onto the five meanings', () => {
    expect(statusTone('replied')).toBe('ok');
    expect(statusTone('ok')).toBe('ok');
    expect(statusTone('running')).toBe('run');
    expect(statusTone('llm_error')).toBe('bad');
    expect(statusTone('step_limit')).toBe('bad');
    expect(statusTone('crashed')).toBe('bad');
    expect(statusTone('held')).toBe('warn');
    expect(statusTone('no_reply')).toBe('quiet');
    expect(statusTone('refused')).toBe('quiet');
    expect(statusTone(null)).toBe('quiet');
  });
});

describe('labels', () => {
  it('names kinds and keeps unknown kinds readable', () => {
    expect(kindInfo('chat')).toEqual({ label: 'Chat reply', icon: 'chat' });
    expect(kindInfo('heartbeat').icon).toBe('heart');
    expect(kindInfo('mind_tick').label).toBe('Mind tick');
  });

  it('drops the platform word from lanes and finds the DM partner', () => {
    expect(laneLabel('discord #general')).toBe('#general');
    expect(laneLabel('discord DM with Morgan')).toBe('DM with Morgan');
    expect(dmPartner('discord DM with Morgan')).toBe('Morgan');
    expect(dmPartner('discord #general')).toBeNull();
  });

  it('names a person from the directory, a DM lane, or the bare id', () => {
    expect(personLabel('discord:1', people)).toBe('Morgan');
    expect(personLabel('discord:2', people, 'discord DM with Taylor')).toBe('Taylor');
    expect(personLabel('discord:3', people, 'discord #general')).toBe('3');
  });

  it('cuts text to its first line', () => {
    expect(firstLine('\n  hello\nworld')).toBe('hello');
    expect(firstLine('abcdef', 4)).toBe('abc…');
    expect(firstLine(null)).toBeNull();
  });

  it('shortens ids and encodes run paths', () => {
    expect(shortId('01MA9QX4ABCDEF')).toBe('01MA9QX4…');
    expect(shortId('short')).toBe('short');
    expect(runPagePath('a/b?c')).toBe('/runs/a%2Fb%3Fc');
  });

  it('previews tool arguments by their first string value', () => {
    expect(argsPreview('{"query":"tide pools","n":3}')).toBe('“tide pools”');
    expect(argsPreview('{"n":3}')).toBe('n');
    expect(argsPreview('plain text')).toBe('plain text');
  });
});

describe('run headline', () => {
  it('says what happened, to whom and where', () => {
    expect(runHeadline(turn(), people)).toBe('Replied to Morgan in DM');
    expect(runHeadline(turn({ laneName: 'discord #general', person: 'discord:1' }), people)).toBe(
      'Replied to Morgan in #general',
    );
    expect(runHeadline(turn({ reply: null, outcome: 'no_reply' }), people)).toBe(
      'Stayed quiet in DM',
    );
    expect(runHeadline(turn({ reply: null, outcome: 'llm_error' }), people)).toBe(
      'Couldn’t reply in DM',
    );
    expect(runHeadline(turn({ kind: 'proactive' }), people)).toBe('Wrote to Morgan');
    expect(runHeadline(turn({ kind: 'proactive', reply: null, outcome: 'held' }), people)).toBe(
      'Didn’t write to Morgan (held)',
    );
    expect(
      runHeadline(turn({ kind: 'heartbeat', question: 'Research: tide pools\nmore' }), people),
    ).toBe('Heartbeat · Research: tide pools');
    expect(runHeadline(turn({ kind: 'nightly' }), people)).toBe('Nightly reflection');
  });

  it('summarises the question and the reply, or the error', () => {
    expect(runSummaryLines(turn())).toEqual({
      asked: 'how was your day?',
      answered: 'Honestly? I fell down a tide-pool rabbit hole.',
      failed: false,
    });
    expect(runSummaryLines(turn({ reply: null, error: 'Discord 503' }))).toEqual({
      asked: 'how was your day?',
      answered: 'Discord 503',
      failed: true,
    });
  });
});

describe('why it ran', () => {
  it('tells the trigger from the trace', () => {
    const w = whyItRan(
      turn(),
      trace({
        turn: {
          id: 't',
          kind: 'chat',
          source: 'discord',
          addressed: true,
          priority: 1,
          events: 2,
          waitedMs: 4000,
          reason: 'direct message',
        },
      }),
      people,
    );
    expect(w.text).toBe(
      'Morgan sent 2 messages addressed to her in DM with Morgan. Reason: direct message. It waited 4 s behind other work.',
    );
    expect(w.chain).toEqual([]);
  });

  it('gives the decision chain of a proactive run', () => {
    const w = whyItRan(
      turn({ kind: 'proactive' }),
      trace({
        turn: {
          id: 't',
          kind: 'proactive',
          source: 'heartbeat',
          addressed: false,
          priority: 1,
          events: 1,
          waitedMs: 0,
          reason: '',
          proactive: { origin: 'heartbeat', reasons: ['follow-up on the trip', ' '], late: false },
        },
      }),
      people,
    );
    expect(w.text).toBe('She reached out on her own (heartbeat) to Morgan.');
    expect(w.chain).toEqual(['follow-up on the trip']);
  });

  it('falls back to the kind without a trace', () => {
    expect(whyItRan(turn({ kind: 'heartbeat' }), undefined, people).text).toMatch(/heartbeat/);
  });
});

describe('run steps and checks', () => {
  const detail = (over: Partial<RunDetail> = {}): RunDetail => ({
    run: turn(),
    visibility: { kind: 'public' },
    llmCalls: [
      {
        id: 'l2',
        time: '2026-12-20T21:39:01.500Z',
        role: 'chat',
        model: 'claude-sonnet-4',
        purpose: 'reply',
        attempt: 1,
        inputTokens: 2310,
        cachedTokens: 0,
        outputTokens: 58,
        costUsd: 0.001,
        latencyMs: 800,
        outcome: 'ok',
        error: null,
      },
      {
        id: 'l1',
        time: '2026-12-20T21:39:00.100Z',
        role: 'chat',
        model: 'claude-sonnet-4',
        purpose: 'reply',
        attempt: 1,
        inputTokens: 2140,
        cachedTokens: 0,
        outputTokens: 96,
        costUsd: 0.003,
        latencyMs: 1200,
        outcome: 'ok',
        error: null,
      },
    ],
    toolCalls: [
      {
        id: 't1',
        time: '2026-12-20T21:39:01.300Z',
        tool: 'notes_read',
        arguments: '{"file":"tides.md"}',
        resultSummary: '1.2 kB',
        ok: false,
        durationMs: 40,
      },
    ],
    messages: [],
    links: { trace: null, logs: '', activity_log: '' },
    ...over,
  });

  it('orders model and tool calls by time and ends with the delivery', () => {
    const steps = runSteps(detail(), undefined);
    expect(steps.map((s) => s.title)).toEqual([
      'Model call 1',
      'notes_read',
      'Model call 2',
      'Delivered',
    ]);
    expect(steps[1]?.tone).toBe('bad');
    expect(steps[1]?.subtitle).toBe('“tides.md”');
    expect(steps[0]?.subtitle).toBe('reply · claude-sonnet-4 · 2,140 in / 96 out');
    expect(steps[3]?.subtitle).toBe('DM with Morgan · message 1186');
  });

  it('takes the delivery from the trace when there is one', () => {
    const steps = runSteps(
      detail(),
      trace({ delivery: { status: 'failed', reason: 'Discord 503', at: '2026-12-20T21:39:03Z' } }),
    );
    const last = steps.at(-1);
    expect(last?.title).toBe('Not delivered');
    expect(last?.tone).toBe('bad');
  });

  it('says a held message was not delivered', () => {
    const steps = runSteps(
      detail({ run: turn({ reply: null }) }),
      trace({ delivery: { status: 'held', reason: 'quiet hours', at: '2026-12-20T21:39:03Z' } }),
    );
    expect(steps.at(-1)?.title).toBe('Not delivered');
    expect(steps.at(-1)?.tone).toBe('warn');
  });

  it('has no delivery step for a run that delivered nothing', () => {
    const steps = runSteps(detail({ run: turn({ reply: null }) }), undefined);
    expect(steps.some((s) => s.type === 'delivery')).toBe(false);
  });

  it('lists the checks and highlights only what fired', () => {
    const checks = runChecks(
      trace({
        guard: { decision: 'passed' },
        closing: { status: 'ok', leaving: false },
        repetition: { similarity: 0.93, threshold: 0.9, regenerated: true },
        promiseWithoutAction: [],
      }),
    );
    expect(checks.map((c) => [c.key, c.fired])).toEqual([
      ['guard', false],
      ['closing', false],
      ['promise', false],
      ['repetition', true],
    ]);
    expect(checks.find((c) => c.key === 'repetition')?.reason).toMatch(/rephrased/);
    expect(checks.filter((c) => !c.fired).every((c) => c.reason === '')).toBe(true);
  });

  it('shows content filter hits in plain words, never the matched text', () => {
    const checks = runChecks(
      trace({
        guard: { decision: 'passed' },
        contentFilter: [
          { layer: 'blocklist', category: 'slur', action: 'rewritten' },
          { layer: 'topic', category: 'politics', action: 'deflected' },
        ],
      }),
    );
    expect(checks.map((c) => [c.key, c.fired, c.tone])).toEqual([
      ['guard', false, 'ok'],
      ['content-filter', true, 'warn'],
    ]);
    expect(checks[1]?.reason).toBe(
      'blocklist · slur → rewritten · topic check · politics → deflected.',
    );
    expect(
      contentFilterHitLabel({ layer: 'blocklist', category: 'slur', action: 'rewritten' }),
    ).toBe('blocklist · slur → rewritten');
    // A held text never went out: the check is shown as bad.
    const held = runChecks(
      trace({ contentFilter: [{ layer: 'blocklist', category: 'profanity', action: 'held' }] }),
    );
    expect(held[0]?.tone).toBe('bad');
    // An empty list or an older core without the field adds no check.
    expect(runChecks(trace({ contentFilter: [] }))).toEqual([]);
    expect(runChecks(trace())).toEqual([]);
  });

  it('shows the content filter hits in the trace view as text', () => {
    const html = renderToStaticMarkup(
      createElement(TraceView, {
        trace: trace({
          contentFilter: [{ layer: 'topic', category: 'avoid_topic', action: 'held' }],
        }),
      }),
    );
    expect(html).toContain('Content filter');
    expect(html).toContain('topic check · avoid topic → held');
  });

  it('has no checks without a trace', () => {
    expect(runChecks(undefined)).toEqual([]);
  });

  it('keeps the detail sections in the designed order', () => {
    expect(RUN_SECTIONS).toEqual(['summary', 'moment', 'why', 'steps', 'checks', 'details']);
  });
});

describe('a reply the content filter changed', () => {
  const call = (purpose: string, content: string) =>
    ({
      purpose,
      role: 'chat',
      request: { model: 'm', messages: [] },
      response: {
        model: 'm',
        fallback: false,
        content,
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1,
        cachedTokens: 0,
        costUsd: 0,
        latencyMs: 1,
      },
    }) as unknown as Trace['llm'][number];

  it('shows the draft the filter saw, not the filter retry', () => {
    const t = trace({
      llm: [
        call('reply', 'nighty nighty. see you when you are awake.'),
        call('reply_filtered', 'sleep well.'),
      ],
      contentFilter: [{ layer: 'blocklist', category: 'hate', action: 'deflected' }],
    });
    expect(filteredDraft(t)).toEqual({
      hits: [{ layer: 'blocklist', category: 'hate', action: 'deflected' }],
      draft: 'nighty nighty. see you when you are awake.',
    });
  });

  it('nothing to show when the filter only logged or did not act', () => {
    expect(filteredDraft(trace({ llm: [call('reply', 'hi')] }))).toBeUndefined();
    expect(
      filteredDraft(
        trace({
          llm: [call('reply', 'hi')],
          contentFilter: [{ layer: 'topic', category: 'politics', action: 'logged' }],
        }),
      ),
    ).toBeUndefined();
  });
});
