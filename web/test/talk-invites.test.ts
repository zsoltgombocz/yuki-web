import { describe, expect, it } from 'vitest';
import {
  inviteLink,
  inviteParams,
  inviteStateLabel,
  talkInvitesSchema,
} from '../src/lib/talk-invites';

describe('talk invites', () => {
  it('builds the link from the public URL, or none without one', () => {
    expect(inviteLink('https://talk.example.org/', 'abc_-1')).toBe(
      'https://talk.example.org/i/abc_-1',
    );
    expect(inviteLink(null, 'abc')).toBeNull();
    expect(inviteLink('  ', 'abc')).toBeNull();
  });

  it('checks the form before the authenticator code', () => {
    expect(inviteParams({ label: '  the   club ', personId: '', uses: '', days: '' })).toEqual({
      ok: true,
      value: { label: 'the club', uses: 1 },
    });
    expect(inviteParams({ label: 'Morgan', personId: 'discord:1', uses: '2', days: '3' })).toEqual({
      ok: true,
      value: { label: 'Morgan', personId: 'discord:1', uses: 2, days: 3 },
    });
    expect(inviteParams({ label: '', personId: '', uses: '1', days: '' }).ok).toBe(false);
    expect(inviteParams({ label: 'x', personId: '', uses: '0', days: '' }).ok).toBe(false);
    expect(inviteParams({ label: 'x', personId: '', uses: '1.5', days: '' }).ok).toBe(false);
    expect(inviteParams({ label: 'x', personId: '', uses: '1', days: '91' }).ok).toBe(false);
  });

  it('reads the list and names each state', () => {
    const d = talkInvitesSchema.parse({
      enabled: true,
      publicUrl: null,
      defaultDays: 7,
      invites: [
        {
          id: 'I1',
          personId: null,
          label: 'club',
          maxUses: 3,
          uses: 1,
          createdAt: 'a',
          expiresAt: 'b',
          lastUsedAt: null,
          revokedAt: null,
          state: 'open',
        },
      ],
      sessions: [
        {
          id: 'S1',
          inviteId: null,
          via: 'discord',
          personId: 'discord:1',
          personName: 'Morgan',
          createdAt: 'a',
          lastSeenAt: 'b',
          revokedAt: null,
        },
      ],
    });
    expect(d.sessions[0]).toMatchObject({ via: 'discord', inviteId: null });
    const i = d.invites[0];
    if (i === undefined) throw new Error('no invite');
    expect(inviteStateLabel(i)).toBe('open (1/3 used)');
    expect(inviteStateLabel({ ...i, state: 'used', uses: 3 })).toBe('used up (3)');
    expect(inviteStateLabel({ ...i, maxUses: 1, state: 'revoked' })).toBe('revoked');
  });
});
