import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ActivityList } from '../src/components/activity';
import { activityTypeLabel } from '../src/lib/activity-feed';
import { runnerClassLabel, runnerKindLabel } from '../src/lib/overview';
import { statusSchema, type RunnerJob, type Status } from '../src/lib/schemas';
import { RightNow, RunnerQueue } from '../src/components/right-now';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

const status = (now: Status['now']): Status => ({
  contractVersion: '2.26.0',
  version: '0.16.0',
  startedAt: '2026-12-21T08:00:00.000Z',
  uptimeSeconds: 100,
  mode: 'private',
  lanes: [],
  queued: 0,
  running: 0,
  pendingProactive: 0,
  outboxPending: 0,
  budget: { day: '2026-12-21', spentUsd: 0.84, dailyUsd: 2.5, level: 'ok' },
  logStore: true,
  traces: true,
  ...(now !== undefined ? { now } : {}),
});

const job = (over: Partial<RunnerJob>): RunnerJob => ({
  key: 'outreach_check',
  kind: 'outreach_check',
  class: 'deadline',
  state: 'waiting',
  submittedAt: '2026-12-21T11:55:00.000Z',
  attempts: 0,
  ...over,
});

const baseNow = { running: [], lanes: [], jobRunning: null, research: null };

const render = (s: Status): string =>
  renderToStaticMarkup(
    <MemoryRouter>
      <RightNow status={s} now={NOW} />
    </MemoryRouter>,
  );

describe('the runner queue on the Overview', () => {
  it('names kinds and classes in words', () => {
    expect(runnerKindLabel('outreach_check')).toBe('outreach decision');
    expect(runnerKindLabel('promise_step')).toBe('promise step');
    expect(runnerKindLabel('project')).toBe('project step');
    expect(runnerKindLabel('something_new')).toBe('something new');
    expect(runnerClassLabel('inner')).toBe('inner life');
  });

  it('shows the running job first, then the waiting ones, with kind, class and age', () => {
    const html = renderToStaticMarkup(
      <RunnerQueue
        scheduler="unified"
        now={NOW}
        queue={[
          job({
            key: 'promise:p1',
            kind: 'promise_step',
            state: 'running',
            submittedAt: '2026-12-21T11:50:00.000Z',
            attempts: 1,
          }),
          job({ key: 'habit:h1', kind: 'habit', class: 'inner' }),
        ]}
      />,
    );
    expect(html).toContain('promise step');
    expect(html).toContain('habit');
    expect(html).toContain('deadline');
    expect(html).toContain('inner life');
    expect(html).toContain('queued 10 min ago');
    expect(html).toContain('queued 5 min ago');
    // Conversations never interrupt a job: no restart count is shown.
    expect(html).not.toContain('restarted');
    expect(html.indexOf('promise step')).toBeLessThan(html.indexOf('>habit<'));
    expect(html.indexOf('>running<')).toBeLessThan(html.indexOf('>waiting<'));
    expect(html).not.toContain('nothing queued');
  });

  it('says nothing queued when the queue is empty, and shows the scheduler', () => {
    const html = render(status({ ...baseNow, scheduler: 'unified', queue: [] }));
    expect(html).toContain('nothing queued');
    expect(html).toContain('scheduler: unified');
  });

  it('says there is no queue with the hourly heartbeat', () => {
    const html = render(status({ ...baseNow, scheduler: 'heartbeat', queue: [] }));
    expect(html).toContain('scheduler: hourly heartbeat');
    expect(html).toContain('No runner queue');
    expect(html).not.toContain('nothing queued');
  });

  it('renders the queue inside Right now', () => {
    const html = render(
      status({ ...baseNow, scheduler: 'unified', queue: [job({ state: 'running' })] }),
    );
    expect(html).toContain('outreach decision');
    expect(html).toContain('aria-label="The runner&#x27;s queue"');
  });

  it('keeps an older core without scheduler and queue working', () => {
    const parsed = statusSchema.parse({ ...status(undefined), now: baseNow });
    expect(parsed.now?.queue).toBeUndefined();
    expect(parsed.now?.scheduler).toBeUndefined();
    const html = render(parsed);
    expect(html).toContain('Right now');
    expect(html).not.toContain('scheduler:');
    expect(html).not.toContain('nothing queued');
    expect(html).not.toContain('runner');
  });

  it('renders kinds as text', () => {
    const html = renderToStaticMarkup(
      <RunnerQueue scheduler="unified" now={NOW} queue={[job({ kind: '<b>odd</b>' })]} />,
    );
    expect(html).not.toContain('<b>odd</b>');
    expect(html).toContain('&lt;b&gt;odd&lt;/b&gt;');
  });
});

describe('the runner in the activity log', () => {
  it('labels job_preempted and job_dropped', () => {
    expect(activityTypeLabel('job_preempted')).toBe('job interrupted');
    expect(activityTypeLabel('job_dropped')).toBe('job dropped');
    expect(activityTypeLabel('outreach_decision')).toBe('outreach_decision');
  });

  it('labels the content filter entries in words', () => {
    expect(activityTypeLabel('content_filter')).toBe('content filter');
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ActivityList
          items={[
            {
              id: 1,
              time: '2026-12-21T12:00:00.000Z',
              category: 'decision',
              type: 'content_filter',
              lane: 'discord:dm:1',
              runId: '01RUN',
              text: '🧭 content filter · discord DM with Morgan · front discord_dm · layer blocklist · rule slur · action rewritten · run 01RUN',
              link: null,
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('content filter');
    expect(html).toContain(
      '🧭 content filter · discord DM with Morgan · front discord_dm · layer blocklist · rule slur · action rewritten · run 01RUN',
    );
  });
});
