import { describe, expect, it } from 'vitest';
import { mindTabCounts } from '../src/components/monitor-kit';
import {
  actionSentence,
  refusalWords,
  stepBadge,
  stepMeta,
  stepTitle,
  wokeWords,
} from '../src/lib/decisions';
import type { StepAction } from '../src/lib/mind2';

const act = (action: Record<string, unknown>, over: Partial<StepAction> = {}): StepAction => ({
  action,
  accepted: true,
  reason: null,
  outcome: null,
  ...over,
});

describe('decisions in short sentences', () => {
  it('says each action plainly, by the titles and names the step carries', () => {
    const names = (id: string): string => (id === 'p1' ? 'Juno' : id);
    expect(
      actionSentence(
        act(
          { kind: 'research', nodeId: 'n1' },
          { nodes: [{ id: 'n1', type: 'curiosity', title: 'why tides turn' }] },
        ),
      ),
    ).toBe('Read about why tides turn');
    expect(actionSentence(act({ kind: 'reach_out', personId: 'p1', reason: 'x' }), names)).toBe(
      'Write to Juno',
    );
    expect(actionSentence(act({ kind: 'rest' }))).toBe('Rest');
    expect(actionSentence(act({ kind: 'wake_at', minutes: 30, why: 'later' }))).toBe(
      'Look again in 30 min',
    );
    expect(actionSentence(act({ kind: 'write', brief: 'a poem about rain' }))).toBe(
      'Write: a poem about rain',
    );
    // A node the step names without a title, and a kind this page does not know.
    expect(actionSentence(act({ kind: 'habit', nodeId: 'gone' }))).toBe('Keep a habit: something');
    expect(actionSentence(act({ kind: 'sing_loudly' }))).toBe('Sing loudly');
  });

  it('titles a step by what she chose, and badges it by what the code let through', () => {
    const rest = { actions: [act({ kind: 'rest' })] };
    expect(stepTitle(rest)).toBe('Rest');
    expect(stepBadge(rest)).toEqual({ word: 'chose to rest', tone: 'quiet' });
    const refused = {
      actions: [
        act({ kind: 'reach_out', personId: 'p1' }, { accepted: false, reason: 'quiet_hours' }),
      ],
    };
    expect(stepBadge(refused)).toEqual({ word: 'refused', tone: 'bad' });
    const mixed = { actions: [act({ kind: 'rest' }), ...refused.actions] };
    expect(stepTitle(mixed)).toBe('Rest and 1 more');
    expect(stepBadge(mixed)).toEqual({ word: 'partly refused', tone: 'warn' });
    expect(stepTitle({ actions: [] })).toBe('Looked around and did nothing');
    expect(stepBadge({ actions: [] }).word).toBe('did nothing');
  });

  it('says what woke her and why the code said no', () => {
    expect(wokeWords('day_closed')).toBe('the day ended');
    expect(wokeWords('new_kind')).toBe('new kind');
    expect(refusalWords('quiet_hours')).toBe('it is quiet time for them');
    expect(refusalWords('some_new_code')).toBe('some new code');
    expect(
      stepMeta({
        stimulus: {
          key: 'k',
          kind: 'wake',
          priority: 2,
          dueAt: null,
          nodeId: null,
          personId: null,
        },
        actions: [act({ kind: 'reach_out' }, { accepted: false, reason: 'budget' })],
      }),
    ).toBe(
      'woke up because it was time to look again · Not allowed: the budget for today is used up',
    );
  });
});

describe('the Mind tabs', () => {
  it('count what waits on each tab, by the page each item opens on', () => {
    expect(
      mindTabCounts([
        { to: '/mind/commitments?node=a' },
        { to: '/mind/commitments?node=b' },
        { to: '/mind/capabilities?node=c' },
        { to: '/mind/explore?node=d' },
        { to: '/content' },
      ]),
    ).toEqual({ '/mind/commitments': 2, '/mind/capabilities': 1, '/mind/explore': 1 });
  });
});
