// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisExportPanel, analysisFileName } from '../src/components/analysis-export';
import { HealthActivityView } from '../src/components/health-activity';
import { ModeControls, StimuliCard } from '../src/components/live-monitor';
import { AskAnswerForm, AttentionList } from '../src/components/needs-you';
import { PersonNowView } from '../src/components/person-now';
import { activityLine, liveLine, mergeTimeline, withMessages } from '../src/lib/live';
import { parseLiveSse } from '../src/lib/live-stream';
import { attentionTarget, serverNeedsYouItems } from '../src/lib/needs-you';
import { liveNodesText } from '../src/lib/people';
import type { ActivityEntry } from '../src/lib/schemas';
import { LivePage } from '../src/pages/live';
import {
  activity,
  client,
  fakeServer,
  H,
  iso,
  liveEvent,
  MORGAN,
  NOW,
  PUBLIC,
  personNow,
  REQ_ID,
  wrap,
} from './monitor-fixtures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const router = (el: React.ReactElement): string =>
  renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);

const stitched = (
  c: { lane: string; laneName: string; lastMessageAt: string },
  m: { key: string; at: string; from: 'them'; who: string; text: string; runId: string },
) => ({
  lane: c.lane,
  laneName: c.laneName,
  people: [],
  lastAt: c.lastMessageAt,
  lastRunId: 'r1',
  turns: 1,
  messages: [m],
});

describe('the live timeline', () => {
  it('parses only `live` events that match the contract', () => {
    const e = liveEvent();
    expect(parseLiveSse({ id: '1-0-0-0', event: 'live', data: JSON.stringify(e) })).toEqual(e);
    expect(parseLiveSse({ id: null, event: 'mind', data: JSON.stringify(e) })).toBeNull();
    expect(parseLiveSse({ id: null, event: 'live', data: '{oops' })).toBeNull();
    expect(parseLiveSse({ id: null, event: 'live', data: '{"source":"mind"}' })).toBeNull();
  });

  it('merges stream events with the activity read before, each once', () => {
    const entry: ActivityEntry = {
      id: 7,
      time: iso(NOW - 2 * 60_000),
      category: 'outreach',
      text: 'Wrote to Morgan',
      runId: null,
      lane: null,
    } as ActivityEntry;
    const fromStream = liveLine(
      liveEvent({ source: 'activity', id: '7', ts: entry.time, title: 'Wrote to Morgan' }),
    );
    const msg = liveLine(
      liveEvent({ source: 'message', id: '3', ts: iso(NOW - 30_000), title: 'message in DM' }),
    );
    const merged = mergeTimeline([[msg, fromStream], [activityLine(entry)]]);
    expect(merged.map((m) => m.key)).toEqual(['message:3', 'activity:7']);
  });

  it('puts the stitched messages on the server conversations by lane', () => {
    const c = {
      lane: 'discord:dm:111',
      laneName: 'DM Morgan',
      kind: 'dm',
      active: true,
      lastMessageAt: iso(NOW - 60_000),
      lastSpeaker: 'user',
      people: [{ id: MORGAN, name: 'Morgan' }],
      messages24h: 12,
      lastRunId: 'r1',
      lastMood: 'calm',
      visibility: PUBLIC,
    };
    const m = {
      key: 'r1:q',
      at: c.lastMessageAt,
      from: 'them' as const,
      who: 'Morgan',
      text: 'hi',
      runId: 'r1',
    };
    const out = withMessages(
      [c],
      [
        {
          lane: c.lane,
          laneName: c.laneName,
          people: [],
          lastAt: c.lastMessageAt,
          lastRunId: 'r1',
          turns: 1,
          messages: [m],
        },
      ],
    );
    expect(out[0]?.messages).toEqual([m]);
    expect(withMessages([{ ...c, lane: 'other' }], [])[0]?.messages).toEqual([]);
    // The core's recent messages win over the stitched ones (2.35.0).
    const recent = [
      { at: iso(NOW - 120_000), role: 'user', personId: MORGAN, text: 'are you there?' },
      { at: iso(NOW - 60_000), role: 'yuki', personId: null, text: 'always' },
    ];
    const withRecent = withMessages([{ ...c, recent }], [])[0]?.messages ?? [];
    expect(withRecent.map((x) => [x.from, x.who, x.text])).toEqual([
      ['them', 'Morgan', 'are you there?'],
      ['her', null, 'always'],
    ]);
    expect(withMessages([{ ...c, recent: [] }], [{ ...stitched(c, m) }])[0]?.messages).toEqual([]);
  });
});

describe('Needs you from the server', () => {
  const item = (over: object) => ({
    id: 'x',
    kind: 'budget',
    severity: 'info',
    title: 't',
    detail: null,
    at: null,
    ref: null,
    visibility: PUBLIC,
    ...over,
  });

  it('maps kinds to where they are decided, worst first, with asks answerable', () => {
    const items = serverNeedsYouItems(
      {
        items: [
          item({ id: 'update:v1', kind: 'update', severity: 'info', title: 'Update available' }),
          item({
            id: 'ask:a1',
            kind: 'owner_ask',
            severity: 'warn',
            title: 'Can I draw Taylor?',
            ref: { type: 'node', id: 'a1' },
          }),
          item({ id: 'budget', kind: 'budget', severity: 'alert', title: 'Budget exceeded' }),
          item({
            id: 'content:c1',
            kind: 'content_review',
            severity: 'warn',
            title: 'Post waits',
            ref: { type: 'content', id: 'c1' },
          }),
        ],
        counts: {},
      },
      {
        key: 'offline',
        tone: 'bad',
        title: 'yuki-core is not answering',
        detail: '',
        to: '/health',
        action: 'Open Health',
      },
    );
    expect(items.map((i) => i.key)).toEqual([
      'offline',
      'budget',
      'ask:a1',
      'content:c1',
      'update:v1',
    ]);
    expect(items[2]?.askId).toBe('a1');
    expect(items[3]?.to).toBe('/content?content=c1');
    expect(attentionTarget({ kind: 'capability_request', ref: null }).to).toBe(
      '/mind/capabilities',
    );
    expect(attentionTarget({ kind: 'stale_commitment', ref: null }).to).toBe('/mind/commitments');
    expect(attentionTarget({ kind: 'something_new', ref: { type: 'node', id: 'n1' } }).to).toBe(
      '/mind/explore?node=n1',
    );
  });

  it('renders an ask with Answer and Not needed (the answer box opens on Answer)', () => {
    const html = renderToStaticMarkup(
      wrap(
        <AttentionList
          items={[
            {
              key: 'ask:a1',
              tone: 'warn',
              title: 'Can I draw <b>Taylor</b>?',
              detail: '',
              to: '/mind/curiosities',
              action: 'Open',
              askId: 'a1',
            },
          ]}
        />,
        client(),
      ),
    );
    expect(html).toContain('Can I draw &lt;b&gt;Taylor&lt;/b&gt;?');
    expect(html).toMatch(/<button[^>]*>Answer<\/button>/);
    expect(html).toMatch(/<button[^>]*>Not needed<\/button>/);
    expect(html).not.toContain('aria-label="Your answer"');
  });
});

describe('People and Health', () => {
  it('says live node counts in words', () => {
    expect(liveNodesText(undefined)).toBe('—');
    expect(liveNodesText({ ask: 1, commitment: 2, fact: 0 })).toBe('2 commitments · 1 ask');
  });

  it("renders a person's Now card", () => {
    const html = router(<PersonNowView data={personNow()} now={NOW} />);
    expect(html).toContain('Send Morgan the tide table');
    expect(html).toContain('due in 2 h 53 min');
    expect(html).toContain('Exam on Monday');
    expect(html).toContain('Curious and kind');
    expect(html).toContain('last talked 3 h ago');
  });

  it('renders the activity per hour, the job history and the doctor', () => {
    const html = router(<HealthActivityView data={activity()} now={NOW} />);
    expect(html).toContain('Steps with a model');
    expect(html).toContain('Model errors');
    expect(html).toContain('backup');
    expect(html).toContain('disk_space');
    expect(html).toContain('automatic');
  });

  it('shows today’s steps when the core counts them, and nothing for an older core', () => {
    const html = router(
      <HealthActivityView
        data={{ ...activity(), today: { day: '2026-12-27', steps: 42, deferred: 3 } }}
        now={NOW}
      />,
    );
    expect(html).toContain('Today (2026-12-27)');
    expect(html).toContain('42 steps');
    expect(html).toContain('3 held back');
    expect(router(<HealthActivityView data={activity()} now={NOW} />)).not.toContain('Today (');
  });

  it('renders the stimulus queue and the next wake', () => {
    const html = router(
      <StimuliCard
        now={NOW}
        data={{
          available: true,
          pending: [
            {
              key: 'k',
              kind: 'job_result',
              priority: 1,
              dueAt: iso(NOW + 10 * 60_000),
              nodeId: 'n1',
              personId: null,
              summary: 'research done',
              visibility: PUBLIC,
            },
          ],
          running: null,
          nextWake: { at: iso(NOW + H), why: 'check the tide table' },
        }}
      />,
    );
    expect(html).toContain('job result');
    expect(html).toContain('research done');
    expect(html).toContain('Next wake in 1 h');
    expect(html).toContain('check the tide table');
  });

  it('names the analysis file', () => {
    expect(analysisFileName('2026-12-20', '2026-12-21', true)).toBe(
      'yuki-analysis-2026-12-20_2026-12-21-anon.json.gz',
    );
  });
});

describe('monitor actions and downloads in the browser', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });
  async function waitFor(check: () => void): Promise<void> {
    await act(async () => {
      await vi.waitFor(check);
    });
  }
  const button = (label: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  async function click(label: string): Promise<void> {
    await act(async () => {
      button(label)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
  }

  it('answers an ask with exactly { askId, text }', async () => {
    const s = fakeServer({});
    act(() => {
      root.render(wrap(<AskAnswerForm askId="a1" />, client()));
    });
    const area = container.querySelector('textarea');
    await act(async () => {
      if (area !== null) {
        // React tracks the value through the prototype's setter.
        Reflect.set(HTMLTextAreaElement.prototype, 'value', '  Yes, the blue one.  ', area);
        area.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await Promise.resolve();
    });
    await click('Send answer');
    await waitFor(() => {
      expect(s.posts).toHaveLength(1);
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/asks/answer',
      body: { askId: 'a1', text: 'Yes, the blue one.' },
      csrf: 'csrf-1',
    });
  });

  it('refuses an empty answer before sending', async () => {
    const s = fakeServer({});
    act(() => {
      root.render(wrap(<AskAnswerForm askId="a1" />, client()));
    });
    await click('Send answer');
    expect(container.textContent).toContain('Write an answer first.');
    expect(s.posts).toHaveLength(0);
  });

  it('pauses for an hour and goes quiet with exactly the mode params', async () => {
    const s = fakeServer({});
    act(() => {
      root.render(wrap(<ModeControls mode="private" now={NOW} />, client()));
    });
    await waitFor(() => {
      expect(button('Pause 1 h')).toBeDefined();
    });
    await click('Pause 1 h');
    await waitFor(() => {
      expect(s.posts).toHaveLength(1);
    });
    expect(s.posts[0]).toEqual({
      url: '/admin/mode',
      body: { paused: true, minutes: 60 },
      csrf: 'csrf-1',
    });
    expect(REQ_ID).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows the pause with its end and offers Resume only while paused', async () => {
    const s = fakeServer({});
    act(() => {
      root.render(
        wrap(
          <ModeControls
            mode="private"
            initiative={{ paused: true, until: iso(NOW + H), quiet: false }}
            now={NOW}
          />,
          client(),
        ),
      );
    });
    await waitFor(() => {
      expect(button('Resume')).toBeDefined();
    });
    expect(container.textContent).toMatch(/paused until \d\d:\d\d (today|tomorrow) \(in 1 h/);
    expect(button('Pause 1 h')).toBeUndefined();
    await click('Resume');
    await waitFor(() => {
      expect(s.posts).toHaveLength(1);
    });
    expect(s.posts[0]?.body).toEqual({ paused: false });
    act(() => {
      root.render(
        wrap(
          <ModeControls
            mode="private"
            initiative={{ paused: false, until: null, quiet: true }}
            now={NOW}
          />,
          client(),
        ),
      );
    });
    expect(button('Resume')).toBeUndefined();
    expect(button('Pause 1 h')).toBeDefined();
    expect(button('End quiet')).toBeDefined();
    expect(container.textContent).toContain('she is quiet');
  });

  it('downloads the analysis anonymized by default, and not when unticked', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (input: string) => {
      if (input === '/auth/session')
        return Promise.resolve(
          Response.json({ state: 'authenticated', csrfToken: 'c', sessionId: 's' }),
        );
      urls.push(input);
      return Promise.resolve(
        new Response(new Uint8Array([31, 139]), {
          headers: { 'content-type': 'application/gzip' },
        }),
      );
    });
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    const now = new Date(2026, 11, 27, 12).getTime();
    act(() => {
      root.render(wrap(<AnalysisExportPanel now={now} />, client()));
    });
    const box = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(box?.checked).toBe(true);
    expect(container.textContent).toContain('For sharing outside');
    await click('Download the analysis');
    await waitFor(() => {
      expect(urls).toHaveLength(1);
    });
    expect(urls[0]).toBe('/api/v1/export/analysis?from=2026-12-26&to=2026-12-27&anonymize=true');
    await act(async () => {
      box?.click();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(button('Download the analysis')?.disabled).toBe(false);
    });
    await click('Download the analysis');
    await waitFor(() => {
      expect(urls).toHaveLength(2);
    });
    expect(urls[1]).toBe('/api/v1/export/analysis?from=2026-12-26&to=2026-12-27&anonymize=false');
  });

  it('Live shows the fronts, the active conversations and the SSE timeline', async () => {
    const encoder = new TextEncoder();
    const ev = (e: object, id: string) =>
      encoder.encode(`id: ${id}\nevent: live\ndata: ${JSON.stringify(e)}\n\n`);
    const json: Record<string, unknown> = {
      '/api/v1/fronts': {
        items: [
          {
            source: 'discord_dm',
            name: null,
            connected: true,
            lastEventAt: iso(NOW - 60_000),
            backlog: 2,
            detail: null,
          },
          {
            source: 'voice',
            name: null,
            connected: false,
            lastEventAt: null,
            backlog: null,
            detail: 'reconnecting',
          },
        ],
        live: true,
      },
      '/api/v1/conversations': {
        items: [
          {
            lane: 'discord:dm:111',
            laneName: 'DM Morgan',
            kind: 'dm',
            active: true,
            lastMessageAt: iso(NOW - 60_000),
            lastSpeaker: 'yuki',
            people: [{ id: MORGAN, name: 'Morgan' }],
            messages24h: 12,
            lastRunId: 'r1',
            lastMood: 'calm',
            visibility: PUBLIC,
          },
        ],
      },
      '/api/v1/mind/stimuli': { available: true, pending: [], running: null, nextWake: null },
    };
    const gets: string[] = [];
    vi.stubGlobal('fetch', (input: string) => {
      gets.push(input);
      if (input === '/auth/session')
        return Promise.resolve(
          Response.json({ state: 'authenticated', csrfToken: 'c', sessionId: 's' }),
        );
      if (input === '/api/v1/live/stream')
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(
                  ev(
                    liveEvent({
                      id: '5',
                      ts: iso(NOW - 30_000),
                      title: 'commitment created: tide table',
                    }),
                    '5-0-0-0',
                  ),
                );
                controller.enqueue(
                  ev(
                    liveEvent({
                      source: 'step',
                      id: '2',
                      ts: iso(NOW - 20_000),
                      title: 'deadline step: 1 action',
                    }),
                    '5-2-0-0',
                  ),
                );
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          ),
        );
      const path = input.split('?')[0] ?? input;
      if (path in json) return Promise.resolve(Response.json(json[path]));
      return Promise.resolve(
        Response.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 }),
      );
    });
    act(() => {
      root.render(wrap(<LivePage />, client()));
    });
    await waitFor(() => {
      expect(container.textContent).toContain('Discord DMs');
      expect(container.textContent).toContain('commitment created: tide table');
      expect(container.textContent).toContain('deadline step: 1 action');
      expect(container.textContent).toContain('DM Morgan');
    });
    expect(container.textContent).toContain('disconnected');
    expect(container.textContent).toContain('reconnecting');
    expect(container.textContent).toContain('12 messages in the last day');
    expect(gets).toContain('/api/v1/conversations?active=true');
    // The merged stream replaces the old mind stream.
    expect(gets).not.toContain('/api/v1/mind/stream');
  });
});
