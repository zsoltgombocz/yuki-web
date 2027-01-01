import { describe, expect, it } from 'vitest';
import type { BackupStatus } from '../src/lib/backup';
import { homeWaits, waitOfAttention } from '../src/lib/home-waits';
import type { ServerAttentionItem } from '../src/lib/mind2';
import type { TalkApplicant } from '../src/lib/talk-sessions';

/*
 * Home › Waits for you: one line per decision, worded as the text rules say, with its action in
 * place; failures first; ideas and the analysis's notes left out.
 */

const NOW = Date.parse('2027-01-01T12:00:00.000Z');
const PUBLIC = { kind: 'public' } as const;

const att = (
  over: Partial<ServerAttentionItem> & Pick<ServerAttentionItem, 'kind'>,
): ServerAttentionItem => ({
  id: `${over.kind}:x`,
  severity: 'info',
  title: 'a title',
  detail: null,
  at: null,
  ref: { type: 'mind_node', id: 'n1' },
  visibility: PUBLIC,
  ...over,
});

const robin: TalkApplicant = {
  personId: 'discord:1000000000000000999',
  discordName: 'Robin',
  email: null,
  accountCreatedAt: '2023-01-01T00:00:00.000Z',
  adultConfirmedAt: '2027-01-01T00:00:00.000Z',
  status: 'pending',
  appliedAt: '2027-01-01T00:00:00.000Z',
  decidedAt: null,
  logins: 1,
};

const backup = (ok: boolean): BackupStatus => ({
  lastRunAt: '2027-01-01T03:15:00.000Z',
  local: null,
  jobs: [],
  targets: [
    {
      name: 'cloud',
      backup: ok
        ? { at: '2027-01-01T03:15:00.000Z', ok: true }
        : { at: '2027-01-01T03:15:00.000Z', ok: false, error: 'restic exited with null' },
      check: null,
      restoreTest: null,
      lastProblem: null,
    },
  ],
});

describe('a waiting line', () => {
  it('is worded as the text rules say, with the action it needs', () => {
    expect(
      waitOfAttention(
        att({ kind: 'content_review', title: 'first week on earth', detail: 'review' }),
      ),
    ).toMatchObject({
      lead: 'Approve post:',
      text: 'first week on earth',
      act: { kind: 'post', id: 'n1' },
    });
    expect(waitOfAttention(att({ kind: 'owner_ask', title: 'can she tell Juno?' }))).toMatchObject({
      lead: 'Answer Yuki:',
      act: { kind: 'question', askId: 'n1' },
    });
    expect(
      waitOfAttention(att({ kind: 'capability_request', title: 'image search' })),
    ).toMatchObject({
      lead: 'Allow image search?',
      act: { kind: 'capability', id: 'n1' },
    });
    expect(
      waitOfAttention(
        att({
          kind: 'stale_commitment',
          title: 'the storm article',
          ref: { type: 'promise', id: 'p1' },
        }),
      ),
    ).toMatchObject({ lead: 'Drop promise?', act: { kind: 'promise', id: 'p1' } });
    expect(waitOfAttention(att({ kind: 'stale_commitment', title: 'x' }))?.act).toEqual({
      kind: 'promise-node',
      nodeId: 'n1',
    });
    expect(waitOfAttention(att({ kind: 'merge', ref: { type: 'merge', id: 'm1' } }))).toMatchObject(
      {
        lead: 'Merge double memories?',
        act: { kind: 'merge', id: 'm1' },
      },
    );
    expect(
      waitOfAttention(att({ kind: 'update', title: 'update 0.40.1 → 0.41.0', ref: null })),
    ).toMatchObject({
      lead: 'Update to 0.41.0',
      act: { kind: 'link', to: '/update' },
    });
  });

  it('marks a failed post as something to fix, and leaves the analysis notes out', () => {
    expect(
      waitOfAttention(att({ kind: 'content_review', title: 'x', detail: 'failed' })),
    ).toMatchObject({
      lead: 'Fix post:',
      problem: true,
    });
    expect(waitOfAttention(att({ kind: 'analysis_warning', ref: null }))).toBeNull();
  });
});

describe('the list', () => {
  it('puts failures first, then posts, her questions, people and the rest', () => {
    const items = homeWaits({
      attention: {
        items: [
          att({ id: 'cap', kind: 'capability_request', title: 'image search' }),
          att({ id: 'ask', kind: 'owner_ask', title: 'q' }),
          att({ id: 'post', kind: 'content_review', title: 'p', detail: 'review' }),
          att({ id: 'backup:last', kind: 'backup', title: 'backup failed', ref: null }),
        ],
        counts: {},
      },
      client: [],
      backup: backup(false),
      applicants: [robin, { ...robin, personId: 'discord:2', status: 'approved' }],
      now: NOW,
    });
    expect(items.map((w) => w.lead)).toEqual([
      'Back up again:',
      'Approve post:',
      'Answer Yuki:',
      'Let in Robin?',
      'Allow image search?',
    ]);
    // The backup's own line per step replaces the server's one line.
    expect(items.filter((w) => w.act.kind === 'backup')).toHaveLength(1);
  });

  it('is empty when nothing waits, and a fixed backup is gone', () => {
    expect(
      homeWaits({
        attention: { items: [], counts: {} },
        client: [],
        backup: backup(true),
        applicants: [],
        now: NOW,
      }),
    ).toEqual([]);
  });
});

describe('what the server shows with an item (contract 2.44.0)', () => {
  it('lists a request to talk once, with the facts to decide by', () => {
    const items = homeWaits({
      attention: {
        items: [
          att({
            id: `talk_request:${robin.personId}`,
            kind: 'talk_request',
            title: 'Let in Robin?',
            ref: { type: 'talk_applicant', id: robin.personId },
            show: { facts: [{ label: 'Discord', value: 'Robin, 4 years' }] },
          }),
        ],
        counts: {},
      },
      client: [],
      backup: undefined,
      applicants: [robin],
      now: NOW,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      lead: 'Let in Robin?',
      act: { kind: 'person', personId: robin.personId, name: 'Robin' },
    });
    expect(items[0]?.act.kind === 'person' ? items[0].act.facts : []).toEqual([
      { label: 'Discord', value: 'Robin, 4 years' },
    ]);
  });

  it('carries her words and the post text', () => {
    expect(
      waitOfAttention(att({ kind: 'owner_ask', title: 'q', show: { said: 'juno keeps asking' } }))
        ?.said,
    ).toBe('juno keeps asking');
    expect(
      waitOfAttention(
        att({ kind: 'content_review', title: 'p', detail: 'review', show: { text: 'day one.' } }),
      )?.text2,
    ).toBe('day one.');
  });
});
