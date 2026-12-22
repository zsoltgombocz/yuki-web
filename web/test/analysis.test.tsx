import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AnalysisView, AnalysisWarnings, MindInReplies } from '../src/components/analysis-view';
import { ApiError } from '../src/lib/api';
import {
  ANALYSIS_NEEDS_CORE,
  analysisErrorMessage,
  analysisHref,
  analysisPresets,
  analysisProblem,
  analysisSchema,
  analysisTotals,
  IMPACT_NOT_MEASURED,
  innerLifeTone,
  inwardShare,
  isAnalysisUnsupported,
  percent,
  similarity,
  similarityBuckets,
  slotTone,
  warningNumbers,
  warningTitle,
  warningTone,
  type Analysis,
  type AnalysisDay,
  type MindImpact,
} from '../src/lib/analysis';
import { navPages } from '../src/lib/nav';

const day = (over: Partial<AnalysisDay> = {}): AnalysisDay => ({
  day: '2026-12-14',
  complete: true,
  thoughts: { total: 5, outward: 1, inward: 4, inferred: 1 },
  ticks: 6,
  researchRuns: 3,
  discoveryRuns: 1,
  webSlots: { used: 1, interrupted: 1, cap: 10 },
  readyCuriosities: 2,
  heartbeats: { promise: 3, roam: 2, inner: 1, rest: 0, total: 6 },
  innerLifeUsd: 0.6,
  innerLifeCapUsd: 0.5,
  spendUsd: 0.8,
  ...over,
});

const analysis = (over: Partial<Analysis> = {}): Analysis => ({
  contractVersion: '2.20.0',
  timezone: 'Europe/Budapest',
  from: '2026-12-14',
  to: '2026-12-15',
  generatedAt: '2026-12-15T12:00:00.000Z',
  coverage: {
    heartbeatsFrom: null,
    webSlotsFrom: '2026-12-14T09:00:00.000Z',
    thoughtsKeptDays: 90,
  },
  warnings: [
    {
      code: 'topic_dominates',
      text: '"How do volcanoes form?" took 75% of the research (3 of 4 runs); the limit is 40%.',
      days: [],
      numbers: { runs: 3, researchRuns: 4, share: 0.75, maxTopicShare: 0.4 },
    },
    {
      code: 'interrupted_runs',
      text: '1 run was left interrupted (the process stopped while it ran).',
      days: [],
      numbers: { runs: 1, webSlots: 0 },
    },
  ],
  days: [day(), day({ day: '2026-12-15', complete: false, webSlots: null, heartbeats: null })],
  topics: {
    researchRuns: 4,
    selfRuns: 1,
    selfShare: 0.25,
    maxTopicShare: 0.4,
    top: [
      {
        topic: 'n1',
        title: 'How do volcanoes form?',
        runs: 3,
        share: 0.75,
        about: 'world',
        visibility: { kind: 'public' },
      },
    ],
  },
  repetition: {
    thoughts: 7,
    repeating: 3,
    share: 0.429,
    longestRun: 3,
    longestRunAt: '2026-12-14T13:30:00.000Z',
    window: 6,
    clusters: [
      {
        size: 2,
        thoughts: [
          {
            id: 't1',
            ts: '2026-12-14T13:00:00.000Z',
            excerpt: 'tide pools again',
            visibility: { kind: 'public' },
          },
          {
            id: 't2',
            ts: '2026-12-14T13:30:00.000Z',
            excerpt: "Morgan's song again",
            visibility: { kind: 'private', audience: ['discord:1'] },
          },
        ],
      },
    ],
  },
  curiosities: {
    openAtStart: 1,
    openAtEnd: 2,
    created: 3,
    answered: 1,
    dropped: { bored: 1, crowdedOut: 0, other: 0 },
    merged: 1,
    selfShareAtEnd: 0.5,
    selfShareCap: 0.2,
    relatedLinksCreated: 1,
    nodesCreated: 3,
  },
  promises: {
    created: 2,
    closed: 1,
    dropped: 1,
    openAtEnd: 2,
    waitingOnOther: 1,
    heartbeats: 3,
    heartbeatShare: 0.5,
  },
  ...over,
});

const noSimilarity = {
  measured: 0,
  median: null,
  under30: 0,
  under40: 0,
  under50: 0,
  atLeast50: 0,
};

const impact = (over: Partial<MindImpact> = {}): MindImpact => ({
  replies: 6,
  withThought: 5,
  withFinding: 2,
  distinctThoughts: 3,
  thought: { measured: 5, median: 0.412, under30: 1, under40: 1, under50: 2, atLeast50: 1 },
  finding: { measured: 2, median: 0.35, under30: 0, under40: 2, under50: 0, atLeast50: 0 },
  closest: [
    {
      runId: 'run-7',
      ts: '2026-12-14T15:00:00.000Z',
      lane: 'general',
      kind: 'thought',
      similarity: 0.583,
      excerpt: 'Tide pools hold whole worlds',
      visibility: { kind: 'public' },
    },
    {
      runId: 'run/8',
      ts: '2026-12-14T16:00:00.000Z',
      lane: 'DM Taylor',
      kind: 'finding',
      similarity: 0.41,
      excerpt: null,
      visibility: { kind: 'private', audience: ['discord:2'] },
    },
  ],
  ...over,
});

describe('analysis helpers', () => {
  it('parses the core document and ignores fields a newer core adds', () => {
    expect(analysisSchema.safeParse({ ...analysis(), later: 1 }).success).toBe(true);
    expect(analysisSchema.safeParse({ ...analysis(), days: [{ day: 'x' }] }).success).toBe(false);
  });

  it('parses the impact of a newer core and still parses an older core without it', () => {
    const parsed = analysisSchema.safeParse({ ...analysis(), impact: impact() });
    expect(parsed.success && parsed.data.impact?.closest).toHaveLength(2);
    expect(analysisSchema.safeParse(analysis()).success).toBe(true);
    expect(
      analysisSchema.safeParse({ ...analysis(), impact: { ...impact(), thought: null } }).success,
    ).toBe(false);
  });

  it('writes similarities as .42 and lists the buckets in order', () => {
    expect(similarity(0.412)).toBe('.41');
    expect(similarity(1)).toBe('1.00');
    expect(similarity(-0.05)).toBe('-.05');
    expect(similarity(null)).toBe('–');
    expect(similarityBuckets(impact().thought).map((b) => `${b.label} ${b.value}`)).toEqual([
      '<.30 1',
      '.30–.40 1',
      '.40–.50 2',
      '.50+ 1',
    ]);
  });

  it('builds the proxy path and checks the range like the exports', () => {
    expect(analysisHref('2026-12-14', '2026-12-20')).toBe(
      '/api/v1/analysis?from=2026-12-14&to=2026-12-20',
    );
    expect(analysisHref('2026-12-14', '2026-12-14')).toBe('/api/v1/analysis?from=2026-12-14');
    expect(analysisProblem('2026-12-14', '2026-12-20', '2026-12-21')).toBeNull();
    expect(analysisProblem('2026-11-01', '2026-12-20', '2026-12-21')).toBe(
      'At most 31 days per analysis.',
    );
    expect(analysisProblem('2026-12-20', '2026-12-14', '2026-12-21')).toBe(
      'The last day is before the first day.',
    );
    expect(analysisPresets(null).map((p) => p.value)).toEqual(['7d', 'custom']);
    expect(analysisPresets('2026-12-05T09:00:00.000Z').map((p) => p.value)).toEqual([
      '7d',
      'epoch',
      'custom',
    ]);
  });

  it('says to update the core when the route is missing', () => {
    const old = new ApiError(404, 'not_found', 'not found');
    expect(isAnalysisUnsupported(old)).toBe(true);
    expect(analysisErrorMessage(old)).toBe(ANALYSIS_NEEDS_CORE);
    expect(ANALYSIS_NEEDS_CORE).toContain('update yuki-core');
    expect(isAnalysisUnsupported(new ApiError(400, 'bad_request', 'x'))).toBe(false);
  });

  it('titles, tones and numbers of warnings', () => {
    expect(warningTitle('topic_dominates')).toBe('One topic takes over');
    expect(warningTitle('something_new')).toBe('something new');
    expect(warningTone('interrupted_runs')).toBe('bad');
    expect(warningTone('inward_days')).toBe('warn');
    expect(warningNumbers({ runs: 3, share: 0.75, maxTopicShare: 0.4, capUsd: 0.5 })).toBe(
      'runs 3 · share 75% · max topic share 40% · cap $0.50',
    );
  });

  it('reads a day: inward share, web slot and inner-life tones, and totals', () => {
    expect(inwardShare(day())).toBe(0.8);
    expect(inwardShare(day({ thoughts: { total: 0, outward: 0, inward: 0, inferred: 0 } }))).toBe(
      null,
    );
    expect(slotTone(day())).toBe('warn');
    expect(slotTone(day({ webSlots: { used: 5, interrupted: 0, cap: 10 } }))).toBe('ok');
    expect(slotTone(day({ webSlots: { used: 10, interrupted: 0, cap: 10 } }))).toBe('warn');
    expect(slotTone(day({ readyCuriosities: 0 }))).toBe('ok');
    expect(slotTone(day({ webSlots: null }))).toBeNull();
    expect(innerLifeTone(day())).toBe('bad');
    expect(innerLifeTone(day({ innerLifeUsd: 0.45 }))).toBe('warn');
    expect(innerLifeTone(day({ innerLifeCapUsd: null }))).toBe('ok');
    expect(percent(null)).toBe('–');
    expect(analysisTotals(analysis())).toMatchObject({
      thoughts: 10,
      inward: 8,
      research: 6,
      discovery: 2,
      slotsUsed: 1,
    });
  });

  it('is a page of the navigation, after Mind and Productions', () => {
    const pages = navPages().map((p) => p.to);
    expect(pages).toContain('/analysis');
    expect(pages.indexOf('/productions')).toBe(pages.indexOf('/mind') + 1);
    expect(pages.indexOf('/analysis')).toBe(pages.indexOf('/productions') + 1);
  });
});

describe('analysis view', () => {
  const render = (a: Analysis): string =>
    renderToStaticMarkup(
      <MemoryRouter>
        <AnalysisView analysis={a} />
      </MemoryRouter>,
    );

  it('shows the warnings first, then the days, topics, repetition, curiosities and promises', () => {
    const html = render(analysis());
    const warn = html.indexOf('One topic takes over');
    expect(warn).toBeGreaterThan(-1);
    expect(html.indexOf('Runs interrupted')).toBeGreaterThan(warn);
    expect(html.indexOf('Day by day')).toBeGreaterThan(warn);
    expect(html).toContain('took 75% of the research');
    expect(html).toContain('2026-12-15<span class="ml-1 text-[11px] text-subtle">(so far)</span>');
    expect(html).toContain('not in the log');
    expect(html).toContain('+1 broke off');
    expect(html).toContain('How do volcanoes form?');
    expect(html).toContain('Morgan&#x27;s song again');
    expect(html).toContain('>private<');
    expect(html).toContain('2 alike');
    expect(html).toContain('Open at the start → end');
    expect(html).toContain('(1 waiting on someone)');
    expect(html).toContain('The web slot log reaches back to');
  });

  it('says nothing stands out when there is no warning', () => {
    const html = renderToStaticMarkup(<AnalysisWarnings warnings={[]} />);
    expect(html).toContain('Nothing stands out');
    expect(render(analysis({ warnings: [] }))).toContain('Nothing stands out');
  });

  it('shows the mind in replies: counts, spreads and the closest replies linked to their traces', () => {
    const html = render(analysis({ impact: impact() }));
    expect(html).toContain('Mind in replies');
    expect(html).toContain('A reply can use a thought in other words, or not at all.');
    expect(html).toContain('Replies built with the inner state');
    expect(html).toContain('(3 different thoughts)');
    expect(html).toContain('median <span class="tabular-nums">.41</span>');
    expect(html).toContain('&lt;.30 1 · .30–.40 1 · .40–.50 2 · .50+ 1');
    expect(html).toContain('href="/runs/run-7"');
    expect(html).toContain('href="/runs/run%2F8"');
    expect(html).toContain('.58');
    expect(html).toContain('Tide pools hold whole worlds');
    expect(html).toContain('DM Taylor');
    expect(html).toContain('no longer kept');
    expect(html).toContain('>private<');
    // Mind influence comes right after the overview, before the other sections.
    expect(html.indexOf('Mind in replies')).toBeLessThan(html.indexOf('Promises'));
    expect(html.indexOf('Mind in replies')).toBeGreaterThan(html.indexOf('Day by day'));
    expect(html).not.toContain(IMPACT_NOT_MEASURED);
  });

  it('says no similarity was measured without semantic recall, and shows nothing on an older core', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MindInReplies
          impact={impact({ thought: noSimilarity, finding: noSimilarity, closest: [] })}
        />
      </MemoryRouter>,
    );
    expect(html).toContain(IMPACT_NOT_MEASURED);
    expect(IMPACT_NOT_MEASURED).toContain('semantic recall off or no replies yet');
    expect(html).toContain('Carried a finding');
    expect(html).not.toContain('median');
    expect(render(analysis())).not.toContain('Mind in replies');
  });
});
