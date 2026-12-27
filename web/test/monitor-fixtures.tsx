import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { z } from 'zod';
import { AuthProvider } from '../src/lib/auth';
import type {
  CapabilityItem,
  GapItem,
  HealthActivity,
  LiveEvent,
  MindNodeItem,
  MindStep,
  PersonNow,
  StateBlockRecord,
} from '../src/lib/mind2';
import { PersonaNameContext } from '../src/lib/persona-name';

/*
 * Fixtures of the monitor documents (contract 2.35.0, shaped like the generated JSON Schemas in
 * contracts/), a fake yuki-web for fetch, and the render wrapper. People are invented (Morgan,
 * Taylor).
 */

export const NOW = Date.parse('2026-12-27T12:00:00.000Z');
export const REQ_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
export const MORGAN = 'discord:111';
export const TAYLOR = 'discord:222';
export const PUBLIC = { kind: 'public' as const };
export const PRIVATE_MORGAN = { kind: 'private' as const, audience: [MORGAN] };
export const iso = (ms: number): string => new Date(ms).toISOString();
export const H = 3_600_000;

/** A JSON Schema node, as much of it as the mirror tests read. */
export interface Node {
  type?: string | string[];
  properties?: Record<string, Node>;
  items?: Node;
  anyOf?: Node[];
  enum?: string[];
  'x-contract-version'?: string;
}

export function load(name: string): Node {
  // From the repository root (vitest's working directory): a jsdom test has no file: URL base.
  return JSON.parse(readFileSync(join(process.cwd(), 'contracts', name), 'utf8')) as Node;
}

export function prop(n: Node | undefined, key: string): Node {
  const p = n?.properties?.[key];
  if (p === undefined) throw new Error(`missing property ${key}`);
  return p;
}

/** The object branch of a node (an `anyOf [object, null]` or the node itself). */
export const objectOf = (n: Node): Node => n.anyOf?.find((b) => b.type === 'object') ?? n;
export const keysOf = (n: Node): string[] => Object.keys(n.properties ?? {}).sort();
export const zodKeys = (s: z.ZodObject): string[] => Object.keys(s.shape).sort();

export function node(over: Partial<MindNodeItem> = {}): MindNodeItem {
  return {
    id: 'n1',
    type: 'commitment',
    title: 'Send Morgan the tide table',
    status: 'open',
    phase: 'active',
    score: null,
    activation: 0.5,
    dueAt: iso(NOW + 2 * H + 53 * 60_000),
    endsAt: null,
    deliveredAt: null,
    groundId: null,
    people: [{ personId: MORGAN, role: 'owed_to' }],
    createdAt: iso(NOW - 5 * H),
    updatedAt: iso(NOW - H),
    visibility: PRIVATE_MORGAN,
    ...over,
  };
}

export function stateBlock(over: Partial<StateBlockRecord> = {}): StateBlockRecord {
  return {
    runId: '01RUNSTATE0000000000000001',
    at: iso(NOW - 10 * 60_000),
    kind: 'chat',
    lane: 'discord:dm:111',
    laneName: 'DM Morgan',
    personId: MORGAN,
    tokens: 812,
    text: 'With you: you asked for the tide table <b>today</b>.',
    items: [
      { id: 'n1', section: 'with_you', score: 0.92 },
      { id: 'n2', section: 'me', score: 0.4 },
    ],
    leftOut: [{ id: 'n9', score: 0.1 }],
    visibility: PRIVATE_MORGAN,
    ...over,
  };
}

export function step(over: Partial<MindStep> = {}): MindStep {
  return {
    id: 41,
    at: iso(NOW - 5 * 60_000),
    stimulus: {
      key: 'deadline:n1',
      kind: 'deadline',
      priority: 2,
      dueAt: iso(NOW - 5 * 60_000),
      nodeId: 'n1',
      personId: MORGAN,
    },
    thought: 'The tide table is due soon.',
    workingSet: { items: [{ id: 'n1', score: 0.9 }], leftOut: [] },
    actions: [
      {
        action: { kind: 'commitment_step', nodeId: 'n1' },
        accepted: true,
        reason: null,
        outcome: 'ran',
      },
      {
        action: { kind: 'reach_out', personId: MORGAN, reason: 'say it is coming' },
        accepted: false,
        reason: 'quiet_hours',
        outcome: null,
      },
    ],
    runId: '01RUNSTEP00000000000000001',
    costUsd: 0.0042,
    durationMs: 1800,
    visibility: PRIVATE_MORGAN,
    ...over,
  };
}

export function capability(over: Partial<CapabilityItem> = {}): CapabilityItem {
  return {
    id: 'cap_image',
    name: 'Image',
    status: 'available',
    purpose: 'Draw pictures',
    introduction: 'You can now draw with image_generate.',
    tools: ['image_generate'],
    version: '1.0.0',
    okCount: 7,
    failCount: 1,
    lastError: 'rate_limited',
    lastUsedAt: iso(NOW - H),
    visibility: PUBLIC,
    ...over,
  };
}

export function gap(over: Partial<GapItem> = {}): GapItem {
  return {
    id: 'gap_1',
    capability: 'video_render',
    detail: 'Could not render a short video',
    status: 'raised',
    count: 2,
    firstAt: iso(NOW - 48 * H),
    lastAt: iso(NOW - 2 * H),
    visibility: PUBLIC,
    ...over,
  };
}

export function personNow(over: Partial<PersonNow> = {}): PersonNow {
  return {
    personId: MORGAN,
    name: 'Morgan',
    commitments: [node()],
    deliverables: [
      node({ id: 'd1', type: 'deliverable', status: 'ready', title: 'Tide table draft' }),
    ],
    situations: [
      node({
        id: 's1',
        type: 'situation',
        status: 'upcoming',
        title: 'Exam on Monday',
        dueAt: iso(NOW + 48 * H),
      }),
    ],
    asks: [],
    facts: [node({ id: 'f1', type: 'fact', status: 'open', title: 'Likes sailing', dueAt: null })],
    impression: node({
      id: 'i1',
      type: 'impression',
      status: 'open',
      title: 'Curious and kind',
      dueAt: null,
    }),
    lastContactAt: iso(NOW - 3 * H),
    ...over,
  };
}

export function activity(): HealthActivity {
  return {
    hours: [0, 1, 2].map((i) => ({
      hour: iso(NOW - (3 - i) * H),
      steps: 4 + i,
      llmSteps: 2,
      llmCalls: 5,
      llmErrors: i === 2 ? 1 : 0,
      costUsd: 0.01,
    })),
    jobs: [
      { name: 'backup', runs: 7, failures: 1, lastRunAt: iso(NOW - 6 * H), lastOutcome: 'failed' },
      { name: 'embeddings', runs: 20, failures: 0, lastRunAt: iso(NOW - H), lastOutcome: 'ok' },
    ],
    doctor: { at: iso(NOW - 12 * H), passed: 14, failed: ['disk_space'], automatic: true },
  };
}

export function liveEvent(over: Partial<LiveEvent> = {}): LiveEvent {
  return {
    source: 'mind',
    id: '1',
    ts: iso(NOW - 60_000),
    title: 'commitment created: Send Morgan the tide table',
    runId: null,
    nodeId: 'n1',
    lane: null,
    visibility: PRIVATE_MORGAN,
    ...over,
  };
}

export function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

export function wrap(el: ReactElement, qc: QueryClient, entry = '/'): ReactElement {
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter initialEntries={[entry]}>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/** One POST the page sent. */
export interface Post {
  url: string;
  body: unknown;
  csrf: string | null;
}

/**
 * A fake yuki-web: the session, an admin request answered `pending`, and JSON per route (the
 * path without the query decides; the full URL is recorded). An unknown route answers 404.
 */
export function fakeServer(routes: Record<string, unknown>) {
  const posts: Post[] = [];
  const gets: string[] = [];
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (input === '/auth/session')
      return Promise.resolve(
        Response.json({ state: 'authenticated', csrfToken: 'csrf-1', sessionId: 's1' }),
      );
    if (init?.method === 'POST') {
      posts.push({
        url: input,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
        csrf: new Headers(init.headers).get('x-csrf-token'),
      });
      return Promise.resolve(Response.json({ id: REQ_ID }, { status: 202 }));
    }
    gets.push(input);
    if (input.startsWith('/admin/requests/'))
      return Promise.resolve(
        Response.json({
          id: REQ_ID,
          action: 'mind_transition',
          createdAt: iso(NOW),
          status: 'pending',
          summary: {},
          result: null,
          resultError: null,
          hint: null,
        }),
      );
    const path = input.split('?')[0] ?? input;
    if (path in routes) return Promise.resolve(Response.json(routes[path]));
    return Promise.resolve(
      Response.json({ error: { code: 'not_found', message: 'no route' } }, { status: 404 }),
    );
  });
  return { posts, gets };
}
