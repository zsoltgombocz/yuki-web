import { describe, expect, it } from 'vitest';
import {
  accountAge,
  applicantStatusLabel,
  sessionStateLabel,
  sortApplicants,
  sortSessions,
  talkDecideBody,
  talkSessionsSchema,
  youngAccount,
} from '../src/lib/talk-sessions';

const at = (h: number) => `2026-12-12T${String(h).padStart(2, '0')}:00:00.000Z`;
const session = (id: string, over: Partial<Record<string, unknown>> = {}) => ({
  id,
  personId: `discord:${id}`,
  personName: id,
  createdAt: at(9),
  lastSeenAt: at(10),
  revokedAt: null,
  allowed: true,
  ...over,
});

describe('talk sessions', () => {
  it('reads the list and names each state', () => {
    const data = talkSessionsSchema.parse({
      enabled: true,
      publicUrl: null,
      discordLogin: ['1000000000000000111'],
      sessions: [
        session('a'),
        session('b', { allowed: false }),
        session('c', { revokedAt: at(11) }),
      ],
    });
    expect(data.sessions.map(sessionStateLabel)).toEqual(['active', 'no longer allowed', 'ended']);
  });

  it('puts sessions that still talk first, then the most recently seen', () => {
    const list = talkSessionsSchema.shape.sessions.parse([
      session('old', { lastSeenAt: at(8) }),
      session('ended', { revokedAt: at(11), lastSeenAt: at(12) }),
      session('new', { lastSeenAt: at(11) }),
    ]);
    expect(sortSessions(list).map((s) => s.id)).toEqual(['new', 'old', 'ended']);
  });
});

describe('requests to talk', () => {
  const applicant = (id: string, over: Partial<Record<string, unknown>> = {}) => ({
    personId: `discord:${id}`,
    discordName: `<b>${id}</b>`,
    email: `${id}@example.com`,
    accountCreatedAt: '2020-01-01T00:00:00.000Z',
    adultConfirmedAt: at(9),
    status: 'pending',
    appliedAt: at(9),
    decidedAt: null,
    logins: 1,
    ...over,
  });

  it('reads them (absent from an older core) and keeps an unknown status as a word', () => {
    const base = { enabled: true, publicUrl: null, discordLogin: [], sessions: [] };
    expect(talkSessionsSchema.parse(base).applicants).toBeUndefined();
    const parsed = talkSessionsSchema.parse({
      ...base,
      applicants: [applicant('1'), applicant('2', { status: 'paused' })],
      freeMessagesPerDay: 20,
    });
    expect(parsed.applicants?.map((a) => applicantStatusLabel(a.status))).toEqual([
      'waiting for you',
      'paused',
    ]);
    expect(parsed.freeMessagesPerDay).toBe(20);
  });

  it('puts waiting ones first in the order they came, the answered ones newest first', () => {
    const list = talkSessionsSchema.parse({
      enabled: true,
      publicUrl: null,
      discordLogin: [],
      sessions: [],
      applicants: [
        applicant('late', { appliedAt: at(11) }),
        applicant('early', { appliedAt: at(8) }),
        applicant('old', { status: 'approved', decidedAt: at(5) }),
        applicant('new', { status: 'blocked', decidedAt: at(7) }),
      ],
    }).applicants;
    const { waiting, decided } = sortApplicants(list ?? []);
    expect(waiting.map((a) => a.personId)).toEqual(['discord:early', 'discord:late']);
    expect(decided.map((a) => a.personId)).toEqual(['discord:new', 'discord:old']);
  });

  it('says how old a Discord account is and flags a new one', () => {
    const now = Date.parse('2026-12-30T00:00:00.000Z');
    expect(accountAge('2020-01-01T00:00:00.000Z', now)).toBe('7 years');
    expect(accountAge('2026-06-01T00:00:00.000Z', now)).toBe('7 months');
    expect(accountAge('2026-12-29T00:00:00.000Z', now)).toBe('1 day');
    expect(youngAccount('2026-12-20T00:00:00.000Z', now)).toBe(true);
    expect(youngAccount('2026-10-01T00:00:00.000Z', now)).toBe(false);
    expect(talkDecideBody('discord:1', 'block')).toEqual({
      personId: 'discord:1',
      decision: 'block',
    });
  });
});
