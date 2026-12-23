import { describe, expect, it } from 'vitest';
import { sessionStateLabel, sortSessions, talkSessionsSchema } from '../src/lib/talk-sessions';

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
