import { spanWords, type MindStep, type StepAction } from './mind2';

/*
 * Mind › Decisions in short readable sentences: what she chose ("Read about why tides turn"),
 * what woke her ("woke up because a conversation ended"), and why the code said no ("Not
 * allowed: it is quiet time"). Only what the step says; an unknown kind or code is named plainly.
 */

/** A name for a person id (the shared people map), else the id. */
type NameOf = (personId: string) => string;

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The title of a node an action names, from the step's `nodes`, else "something". */
function titleOf(a: StepAction, id: unknown): string {
  const nodeId = str(id);
  if (nodeId === null) return 'something';
  const hit = a.nodes?.find((n) => n.id === nodeId);
  return hit?.title !== null && hit?.title !== undefined && hit.title !== ''
    ? hit.title
    : 'something';
}

/** One action as a short sentence: "Write to Juno", "Read about why tides turn", "Rest". */
export function actionSentence(a: StepAction, nameOf: NameOf = (id) => id): string {
  const x = a.action;
  const kind = str(x.kind) ?? 'action';
  const person = str(x.personId);
  switch (kind) {
    case 'deliver': {
      const ids = Array.isArray(x.nodeIds) ? x.nodeIds : [];
      const what = ids.map((id) => titleOf(a, id)).join(', ');
      return `Tell ${person !== null ? nameOf(person) : 'someone'} about ${what !== '' ? what : 'something'}`;
    }
    case 'reach_out':
      return `Write to ${person !== null ? nameOf(person) : 'someone'}`;
    case 'ask_owner':
      return `Ask you: ${titleOf(a, x.askId)}`;
    case 'research':
      return `Read about ${titleOf(a, x.nodeId)}`;
    case 'commitment_step':
      return `Work on a promise: ${titleOf(a, x.nodeId)}`;
    case 'project_step':
      return `Work on ${titleOf(a, x.nodeId)}`;
    case 'content_step':
      return `Work on a post: ${titleOf(a, x.nodeId)}`;
    case 'habit':
      return `Keep a habit: ${titleOf(a, x.nodeId)}`;
    case 'draw':
      return `Draw: ${str(x.brief) ?? 'a picture'}`;
    case 'write':
      return `Write: ${str(x.brief) ?? 'a text'}`;
    case 'rest':
      return 'Rest';
    case 'wake_at':
      return typeof x.minutes === 'number'
        ? `Look again in ${spanWords(x.minutes * 60_000)}`
        : 'Look again later';
    default:
      return kind.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
  }
}

/** The step's title: what she chose first (and how many more), or that she did nothing. */
export function stepTitle(s: Pick<MindStep, 'actions'>, nameOf?: NameOf): string {
  const first = s.actions.find((a) => a.accepted) ?? s.actions[0];
  if (first === undefined) return 'Looked around and did nothing';
  const more = s.actions.length - 1;
  return `${actionSentence(first, nameOf)}${more > 0 ? ` and ${String(more)} more` : ''}`;
}

/** The step's badge: done, chose to rest, refused, partly refused or nothing. */
export function stepBadge(s: Pick<MindStep, 'actions'>): {
  word: string;
  tone: 'ok' | 'warn' | 'bad' | 'quiet';
} {
  if (s.actions.length === 0) return { word: 'did nothing', tone: 'quiet' };
  const refused = s.actions.filter((a) => !a.accepted).length;
  if (refused === s.actions.length) return { word: 'refused', tone: 'bad' };
  if (refused > 0) return { word: 'partly refused', tone: 'warn' };
  if (s.actions.every((a) => a.action.kind === 'rest' || a.action.kind === 'wake_at'))
    return { word: 'chose to rest', tone: 'quiet' };
  return { word: 'done', tone: 'ok' };
}

const WOKE: Readonly<Record<string, string>> = {
  turn_digest: 'a conversation ended',
  job_result: 'a job finished',
  tool_failure: 'a tool failed',
  deadline: 'something was due',
  presence: 'someone came online',
  wake: 'it was time to look again',
  day_closed: 'the day ended',
  percept_burst: 'a lot happened at once',
  owner: 'you asked her to',
  rejected_action: 'an earlier action was refused',
};

/** What woke her, as the end of "woke up because …". */
export function wokeWords(kind: string): string {
  return WOKE[kind] ?? kind.replaceAll('_', ' ');
}

const REFUSALS: Readonly<Record<string, string>> = {
  quiet_hours: 'it is quiet time for them',
  quiet_mode: 'she is in quiet mode',
  budget: 'the budget for today is used up',
  inner_life_budget: 'the budget for her own thinking is used up',
  own_time: 'this wake is her own time',
  repeated_refusal: 'the same thing was refused before',
  muted_by_owner: 'you muted this',
  slowed_by_owner: 'you slowed this down',
  outreach_disabled: 'writing first is off for this person',
  conversation_active: 'a conversation is going on',
  already_asked: 'she asked this already',
  already_delivered: 'it was delivered already',
  already_offered: 'she offered it already',
  already_unanswered: 'her last message is still unanswered',
  away_unanswered: 'they are away and have not answered',
  chain_limit: 'too many refusals in a row',
  closed: 'it is closed',
  not_open: 'it is not open',
  no_web_slot: 'no web reading is left this hour',
  stale_commitment: 'the promise went stale',
  unknown_node: 'the thing she named is gone',
  wrong_compartment: 'it is private to someone else',
  wrong_type: 'it is the wrong kind of thing',
  activity_running: 'something else is running',
  invalid_action: 'the action was not filled in right',
  unknown_action: 'she has no such action',
  no_executor: 'nothing here can do it',
  threw: 'it failed while running',
};

/** Why the code said no, as the end of "Not allowed: …" (an unknown code in plain words). */
export function refusalWords(code: string): string {
  return REFUSALS[code] ?? code.replaceAll('_', ' ');
}

/** The step's line under her thought: the time's place, what woke her, the first refusal. */
export function stepMeta(s: Pick<MindStep, 'stimulus' | 'actions'>): string {
  const parts = [`woke up because ${wokeWords(s.stimulus.kind)}`];
  const refused = s.actions.find((a) => !a.accepted && a.reason !== null);
  if (refused?.reason !== undefined && refused.reason !== null)
    parts.push(`Not allowed: ${refusalWords(refused.reason)}`);
  return parts.join(' · ');
}
