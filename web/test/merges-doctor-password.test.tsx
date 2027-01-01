import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RequestOutcome } from '../src/components/admin-requests';
import { ChangePasswordCard } from '../src/components/change-password';
import { DoctorChecks } from '../src/components/doctor-checks';
import { MergeCard } from '../src/components/merge-proposals';
import { ApiError } from '../src/lib/api';
import { navBadges, type AttentionInput } from '../src/lib/attention';
import { AuthProvider } from '../src/lib/auth';
import {
  doctorRunWaiting,
  doctorSummary,
  groupChecks,
  latestDoctorRun,
  type DoctorCheck,
} from '../src/lib/doctor';
import {
  filterMerges,
  mergeActionPhase,
  mergeKeys,
  mergeListSchema,
  mergeQueryStatus,
  similarityLabel,
  wordDiff,
  type MergeProposal,
} from '../src/lib/merges';
import { navPages, redirectOf } from '../src/lib/nav';
import {
  passwordChangedMessage,
  passwordChangeProblem,
  type PasswordChangeForm,
} from '../src/lib/password-change';
import type { AdminRequest } from '../src/lib/persona';
import { PersonaNameContext } from '../src/lib/persona-name';
import { requestBanner } from '../src/lib/step-up';
import { DoctorRunView } from '../src/pages/doctor';
import { MemoryPage } from '../src/pages/memory';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const XSS = '<img src=x onerror=alert(1)>';

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
}

function renderStatic(el: ReactElement, qc = client(), at = '/'): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <PersonaNameContext.Provider value="Yuki">
          <MemoryRouter initialEntries={[at]}>{el}</MemoryRouter>
        </PersonaNameContext.Provider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const proposal = (over: Partial<MergeProposal> = {}): MergeProposal => ({
  id: 'mp_01',
  createdAt: '2026-12-20T03:00:00.000Z',
  kind: 'person_fact',
  similarity: 0.934,
  status: 'open',
  decidedAt: null,
  visibility: { kind: 'private', audience: ['discord:1001'] },
  target: { id: 'mem_keep', content: 'Morgan likes tide pools at dawn', status: 'open' },
  source: { id: 'mem_merge', content: 'Morgan loves tide pools at dawn', status: 'open' },
  ...over,
});

const request = (over: Partial<AdminRequest> = {}): AdminRequest => ({
  id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
  action: 'doctor_run',
  createdAt: '2026-12-21T11:59:00.000Z',
  status: 'applied',
  summary: {},
  result: {
    id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
    action: 'doctor_run',
    status: 'applied',
    code: 'ok',
    message: '2 passed, 1 failed, 1 warning(s)',
    processedAt: '2026-12-21T11:59:20.000Z',
    checks: [
      { name: 'daemon running', ok: true },
      { name: 'backup recent', ok: true, warn: true, detail: 'last backup 3 days ago' },
      { name: 'api reachable', ok: false, detail: XSS },
    ],
    doctor: { passed: 2, failed: ['api reachable'] },
  },
  resultError: null,
  hint: null,
  ...over,
});

describe('merge proposals', () => {
  it('reads the contract list and picks open or decided ones', () => {
    const list = mergeListSchema.parse({
      items: [
        proposal(),
        proposal({ id: 'mp_02', status: 'applied', decidedAt: '2026-12-20T09:00:00.000Z' }),
        proposal({ id: 'mp_03', status: 'stale', source: null }),
      ],
    });
    expect(filterMerges(list.items, 'open').map((m) => m.id)).toEqual(['mp_01']);
    expect(filterMerges(list.items, 'decided').map((m) => m.id)).toEqual(['mp_02', 'mp_03']);
    expect(mergeQueryStatus('open')).toBe('open');
    expect(mergeQueryStatus('decided')).toBe('all');
    expect(mergeKeys.list('open')).toEqual(['merges', 'open']);
    expect(similarityLabel(0.934)).toBe('93% similar');
    expect(similarityLabel(1.2)).toBe('100% similar');
  });

  it('marks the words each side has that the other lacks', () => {
    const d = wordDiff('Morgan likes tide pools', 'Morgan loves tide pools');
    expect(d.kept.filter((p) => p.kind === 'only').map((p) => p.text)).toEqual(['likes']);
    expect(d.merged.filter((p) => p.kind === 'only').map((p) => p.text)).toEqual(['loves']);
    expect(d.kept.map((p) => p.text).join('')).toBe('Morgan likes tide pools');
    expect(d.merged.map((p) => p.text).join('')).toBe('Morgan loves tide pools');
  });

  it('follows a decision from sending to the server’s answer', () => {
    const r = (status: AdminRequest['status']) => ({ status, resultError: null });
    expect(mergeActionPhase({ sending: true, filed: false, request: null })).toBe('sending');
    expect(mergeActionPhase({ sending: false, filed: false, request: null })).toBe('idle');
    expect(mergeActionPhase({ sending: false, filed: true, request: undefined })).toBe('waiting');
    expect(mergeActionPhase({ sending: false, filed: true, request: r('pending') })).toBe(
      'waiting',
    );
    expect(mergeActionPhase({ sending: false, filed: true, request: r('applied') })).toBe('done');
    expect(mergeActionPhase({ sending: false, filed: true, request: r('refused') })).toBe(
      'refused',
    );
  });

  it('shows both memories side by side with the decisions, as text', () => {
    const html = renderStatic(
      <MergeCard
        proposal={proposal({
          source: { id: 'mem_merge', content: `Morgan ${XSS}`, status: 'open' },
        })}
        now={NOW}
        busy={false}
        sending={null}
        onDecide={() => undefined}
        onOpenMemory={() => undefined}
      />,
    );
    expect(html).toContain('Keep');
    expect(html).toContain('Merge into it');
    expect(html).toContain('Fact');
    expect(html).toContain('93% similar');
    expect(html).toContain('private · 1 person');
    expect(html).toContain('>Merge</button>');
    expect(html).toContain('Keep both');
    expect(html).toContain('not proposed again');
    expect(html).toContain('<mark class="y-mark">');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('cannot merge when a side is gone, and shows a decided one without buttons', () => {
    const gone = renderStatic(
      <MergeCard
        proposal={proposal({ source: null })}
        now={NOW}
        busy={false}
        sending={null}
        onDecide={() => undefined}
        onOpenMemory={() => undefined}
      />,
    );
    expect(gone).toContain('This memory is gone.');
    expect(gone).toMatch(/disabled=""[^>]*>Merge<\/button>/);
    const decided = renderStatic(
      <MergeCard
        proposal={proposal({ status: 'rejected', decidedAt: '2026-12-20T09:00:00.000Z' })}
        now={NOW}
        busy={false}
        sending={null}
        onDecide={() => undefined}
        onOpenMemory={() => undefined}
      />,
    );
    expect(decided).toContain('kept both');
    expect(decided).not.toContain('>Merge</button>');
  });

  it('labels the merge requests and their outcome', () => {
    const merged = requestBanner({
      action: 'merge_apply',
      status: 'applied',
      result: {
        id: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
        action: 'merge_apply',
        status: 'applied',
        code: 'ok',
        message: 'merged',
        processedAt: '2026-12-21T11:59:20.000Z',
      },
      resultError: null,
      hint: null,
    });
    expect(merged.title).toBe('Merged ✓');
    const waiting = requestBanner({
      action: 'merge_reject',
      status: 'pending',
      result: null,
      resultError: null,
      hint: null,
    });
    expect(waiting.detail).toBe('keeping both memories');
  });

  it('the Memory page has a Merges tab with the open count', () => {
    const qc = client();
    qc.setQueryData(mergeKeys.list('open'), { items: [proposal(), proposal({ id: 'mp_02' })] });
    const html = renderStatic(<MemoryPage />, qc, '/memory?tab=merges');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Merges');
    expect(html).toMatch(/data-tone="new"[^>]*>2</);
    expect(html).toContain('aria-label="Merge proposal mp_02"');
    expect(html).toContain('>likes</mark>');
  });

  it('the Memories tab asks to review open merges, and says nothing without them', () => {
    const qc = client();
    qc.setQueryData(mergeKeys.list('open'), { items: [proposal(), proposal({ id: 'mp_02' })] });
    const html = renderStatic(<MemoryPage />, qc, '/memory');
    expect(html).toContain('2 pairs of memories may be the same thing');
    expect(html).toContain('Review them');
    const none = client();
    none.setQueryData(mergeKeys.list('open'), { items: [] });
    expect(renderStatic(<MemoryPage />, none, '/memory')).not.toContain('Review them');
  });

  it('an older core without the route gets a short note', () => {
    const qc = client();
    const q = qc.getQueryCache().build(qc, { queryKey: [...mergeKeys.list('open')] });
    q.setState({ ...q.state, status: 'error', error: new ApiError(404, 'not_found', 'nope') });
    const html = renderStatic(<MemoryPage />, qc, '/memory?tab=merges');
    expect(html).toContain('Merge proposals need yuki-core with contract 2.19.0');
  });

  it('shows the open count on the Memory nav item', () => {
    const input: AttentionInput = {
      status: undefined,
      statusError: null,
      backup: undefined,
      promises: undefined,
      releases: undefined,
      merges: [proposal(), proposal({ id: 'mp_02', status: 'applied' })],
      now: NOW,
    };
    expect(navBadges(input)['/memory']).toEqual({
      tone: 'new',
      text: '1',
      title: '1 merge proposal to review',
    });
    expect(navBadges({ ...input, merges: undefined })['/memory']).toBeUndefined();
  });
});

describe('doctor', () => {
  const checks: DoctorCheck[] = [
    { name: 'a', ok: true },
    { name: 'b', ok: false, warn: true, detail: 'broken' },
    { name: 'c', ok: true, warn: true },
    { name: 'd', ok: false },
  ];

  it('groups failed first (even when it also warns), then warnings, then passed', () => {
    const g = groupChecks(checks);
    expect(g.failed.map((c) => c.name)).toEqual(['b', 'd']);
    expect(g.warnings.map((c) => c.name)).toEqual(['c']);
    expect(g.passed.map((c) => c.name)).toEqual(['a']);
    expect(groupChecks(undefined)).toEqual({ failed: [], warnings: [], passed: [] });
  });

  it('summarizes with root’s message, or from the checks', () => {
    expect(doctorSummary({ message: '3 passed, 0 failed, 0 warning(s)' })).toBe(
      '3 passed, 0 failed, 0 warning(s)',
    );
    expect(doctorSummary({ message: '', checks })).toBe('2 passed, 2 failed, 1 warning(s)');
  });

  it('finds the newest finished run with checks', () => {
    const pending = request({ id: 'p', status: 'pending', result: null });
    const done = request({ id: 'd' });
    const other = request({ id: 'o', action: 'backup_run' });
    expect(latestDoctorRun([pending, other, done])?.id).toBe('d');
    expect(latestDoctorRun([pending])).toBeNull();
  });

  it('a waiting run blocks a new one for 15 minutes, like the server', () => {
    const pending = request({ status: 'pending', result: null });
    const created = Date.parse(pending.createdAt);
    expect(doctorRunWaiting([pending], created + 60_000)).toBe(true);
    expect(doctorRunWaiting([pending], created + 15 * 60_000 + 1)).toBe(false);
    expect(doctorRunWaiting([request()], created + 60_000)).toBe(false);
  });

  it('shows the checks grouped, passed collapsed, every detail as text', () => {
    const html = renderStatic(<DoctorChecks checks={request().result?.checks ?? []} />);
    // What to fix first (the problem, then the warning), then what passed.
    expect(html).toContain('Fix this <span class="y-h2-n">2</span>');
    expect(html.indexOf('>problem<')).toBeLessThan(html.indexOf('>warning<'));
    expect(html.indexOf('>warning<')).toBeLessThan(
      html.indexOf('Passed <span class="y-h2-n">1</span>'),
    );
    expect(html).toContain('last backup 3 days ago');
    expect(html).not.toContain('<img');
    expect(html).toMatch(/<details class="[^"]*">/);
    expect(html).not.toMatch(/<details[^>]*open/);
  });

  it('shows the latest run with its summary and time', () => {
    const html = renderStatic(<DoctorRunView request={request()} now={NOW} />);
    expect(html).toContain('Latest checks');
    expect(html).toContain('2 passed, 1 failed, 1 warning(s)');
    expect(html).toContain('failing');
    expect(html).toContain('dateTime="2026-12-21T11:59:20.000Z"');
  });

  it('shows the checks in the request details too', () => {
    const html = renderStatic(<RequestOutcome request={request()} />);
    expect(html).toContain('Checks done ✓');
    expect(html).toContain('Fix this');
  });

  it('is a fold of Health now: its old address leads there', () => {
    expect(navPages().some((p) => p.to === '/doctor')).toBe(false);
    expect(redirectOf('/doctor')).toBe('/health');
  });
});

describe('change password', () => {
  const form = (over: Partial<PasswordChangeForm> = {}): PasswordChangeForm => ({
    currentPassword: 'correct horse battery',
    newPassword: 'Taylor keeps the lighthouse lit',
    repeat: 'Taylor keeps the lighthouse lit',
    code: '123456',
    ...over,
  });

  it('says what is missing or wrong before sending', () => {
    expect(passwordChangeProblem(form())).toBeNull();
    expect(passwordChangeProblem(form({ currentPassword: '' }))).toBe(
      'Enter your current password.',
    );
    expect(passwordChangeProblem(form({ newPassword: 'short', repeat: 'short' }))).toContain(
      'at least 12 characters',
    );
    expect(
      passwordChangeProblem(
        form({ newPassword: 'correct horse battery', repeat: 'correct horse battery' }),
      ),
    ).toBe('The new password is the same as the current one.');
    expect(passwordChangeProblem(form({ repeat: 'something else entirely' }))).toBe(
      'The two new passwords do not match.',
    );
    expect(passwordChangeProblem(form({ code: ' ' }))).toContain('authenticator');
  });

  it('says how many other sessions were signed out', () => {
    expect(passwordChangedMessage(0)).toContain('No other session');
    expect(passwordChangedMessage(1)).toContain('1 other session was signed out');
    expect(passwordChangedMessage(3)).toContain('3 other sessions were signed out');
  });

  it('renders the form with the right autocomplete hints', () => {
    const html = renderStatic(<ChangePasswordCard />);
    expect(html).toContain('Change password');
    expect(html).toContain('autoComplete="current-password"');
    expect(html.match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(html).toContain('autoComplete="one-time-code"');
  });
});
