import { backupItems } from './attention';
import type { BackupStatus } from './backup';
import type { ServerAttention, ServerAttentionItem } from './mind2';
import type { NeedsYouItem } from './needs-you';
import { attentionTarget } from './needs-you';
import { accountAge, type TalkApplicant } from './talk-sessions';

/*
 * Home › Waits for you: one line per thing the owner decides, worded as a question or a verb
 * ("Approve post: …", "Answer Yuki: …", "Let in Robin?", "Drop promise? …", "Allow …?", "Merge 2
 * double memories?", "Update to 0.41.0", "Back up again: …"), each with its action in place. An
 * item goes away when its state changes, whoever changed it. Ideas, follows and videos are not
 * here: they wait in Content. The analysis's notes are not here: there is nothing to decide.
 */

/** What a waiting item is, and what its action needs. */
export type WaitAct =
  | { kind: 'post'; id: string }
  | { kind: 'question'; askId: string }
  | { kind: 'person'; personId: string; name: string; facts: readonly WaitFact[] }
  | { kind: 'promise-node'; nodeId: string }
  | { kind: 'promise'; id: string }
  | { kind: 'capability'; id: string }
  | { kind: 'merge'; id: string }
  | { kind: 'backup'; step: 'run' | 'check' | 'restore-test' }
  | { kind: 'link'; to: string; button: string };

/** A short fact to decide by ("Discord: Robin, 4 years"). */
export interface WaitFact {
  label: string;
  value: string;
}

/** One line of Waits for you. */
export interface WaitItem {
  key: string;
  /** The bold start: the verb or the question ("Approve post:", "Let in Robin?"). */
  lead: string;
  /** The rest of the line, plain ("first question for a goddess"). */
  text: string;
  /** Something failed (a red mark), as opposed to a decision. */
  problem: boolean;
  /** Shown when the line is opened (why it waits, in her words or the system's). */
  detail: string | null;
  /** Her own words about it, in her bubble (contract 2.44.0 `show.said`). */
  said?: string;
  /** A post's text to read before approving (contract 2.44.0 `show.text`). */
  text2?: string;
  act: WaitAct;
}

/** The order of kinds after the failures: posts, her questions, people, promises, the rest. */
const ORDER: Record<WaitAct['kind'], number> = {
  backup: 0,
  link: 8,
  post: 2,
  question: 3,
  person: 4,
  'promise-node': 5,
  promise: 5,
  capability: 6,
  merge: 7,
};

/** A line's text, cut to one line's worth (the whole stays in the detail). */
function short(text: string, max = 90): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** One server attention item as a line, or null for what does not wait for the owner here. */
export function waitOfAttention(i: ServerAttentionItem): WaitItem | null {
  const id = i.ref?.id;
  const base = {
    key: i.id,
    detail: i.detail,
    problem: false,
    ...(i.show?.said !== undefined ? { said: i.show.said } : {}),
    ...(i.show?.text !== undefined ? { text2: i.show.text } : {}),
  };
  switch (i.kind) {
    case 'owner_ask':
      return id === undefined
        ? null
        : {
            ...base,
            lead: 'Answer Yuki:',
            text: short(i.title),
            act: { kind: 'question', askId: id },
          };
    case 'capability_request':
    case 'capability_gap':
      return id === undefined
        ? null
        : {
            ...base,
            lead: `Allow ${short(i.title, 60)}?`,
            text: '',
            act: { kind: 'capability', id },
          };
    case 'content_review':
      if (id === undefined) return null;
      if (i.detail === 'failed')
        return {
          ...base,
          problem: true,
          detail: null,
          lead: 'Fix post:',
          text: `${short(i.title, 60)} failed its checks`,
          act: { kind: 'link', to: `/content?content=${encodeURIComponent(id)}`, button: 'Open' },
        };
      return {
        ...base,
        detail: null,
        lead: 'Approve post:',
        text: short(i.title),
        act: { kind: 'post', id },
      };
    case 'stale_commitment':
      if (id === undefined) return null;
      return {
        ...base,
        lead: 'Drop promise?',
        text: short(i.title),
        act:
          i.ref?.type === 'promise'
            ? { kind: 'promise', id }
            : { kind: 'promise-node', nodeId: id },
      };
    case 'talk_request':
      return id === undefined
        ? null
        : {
            ...base,
            detail: null,
            lead: short(i.title, 60),
            text: '',
            act: {
              kind: 'person',
              personId: id,
              name: i.title.replace(/^Let in /, '').replace(/\?$/, ''),
              facts: i.show?.facts ?? [],
            },
          };
    case 'merge':
      return id === undefined
        ? null
        : { ...base, lead: 'Merge double memories?', text: '', act: { kind: 'merge', id } };
    case 'budget':
      return {
        ...base,
        problem: true,
        lead: 'Raise the limit:',
        text: "today's budget is used up",
        act: { kind: 'link', to: '/costs', button: 'Open Costs' },
      };
    case 'backup':
      return {
        ...base,
        problem: true,
        lead: 'Back up again:',
        text: short(i.detail ?? 'the last backup failed', 70),
        detail: null,
        act: { kind: 'backup', step: 'run' },
      };
    case 'update': {
      const version = i.title.split('→').pop()?.trim() ?? '';
      return {
        ...base,
        lead: version !== '' ? `Update to ${version}` : 'Update',
        text: '',
        act: { kind: 'link', to: '/update', button: 'Update' },
      };
    }
    case 'persona_request':
      return {
        ...base,
        lead: 'Review persona change:',
        text: short(i.title.replace(/^change proposed to /, ''), 60),
        act: { kind: 'link', to: '/persona', button: 'Review' },
      };
    default: {
      // A kind this console does not know yet: a plain line with a link to where it is decided.
      if (i.kind === 'analysis_warning') return null;
      const t = attentionTarget(i);
      return {
        ...base,
        lead: short(i.title),
        text: '',
        act: { kind: 'link', to: t.to, button: 'Open' },
      };
    }
  }
}

/** The backup lines, one per target and failed step, each with its step to run again. */
export function backupWaits(backup: BackupStatus, now: number): WaitItem[] {
  const steps: readonly ('run' | 'check' | 'restore-test')[] = ['run', 'check', 'restore-test'];
  return backup.targets.flatMap((t) =>
    (
      [
        [t.backup, 'Back up again:', steps[0]],
        [t.check, 'Check the copies again:', steps[1]],
        [t.restoreTest, 'Test a restore again:', steps[2]],
      ] as const
    ).flatMap(([r, lead, step]) =>
      r !== null && !r.ok && step !== undefined
        ? [
            {
              key: `backup:${t.name}:${step}`,
              lead,
              text: `the ${t.name} copy failed`,
              problem: true,
              detail: backupItems({ ...backup, targets: [t] }, now)[0]?.detail ?? null,
              act: { kind: 'backup' as const, step },
            },
          ]
        : [],
    ),
  );
}

/** A request to talk that waits: "Let in Robin?". */
export function personWait(a: TalkApplicant, now: number): WaitItem {
  return {
    key: `talk_request:${a.personId}`,
    lead: `Let in ${short(a.discordName, 40)}?`,
    text: '',
    problem: false,
    detail: null,
    act: {
      kind: 'person',
      personId: a.personId,
      name: a.discordName,
      facts: [
        { label: 'Discord', value: `${a.discordName}, ${accountAge(a.accountCreatedAt, now)} old` },
        ...(a.email !== null ? [{ label: 'E-mail', value: a.email }] : []),
        { label: '18+', value: 'confirmed' },
      ],
    },
  };
}

/** An item of the older client list (a core without `GET /attention`), as a plain line. */
export function waitOfClient(i: NeedsYouItem): WaitItem {
  return {
    key: i.key,
    lead: short(i.title),
    text: '',
    problem: i.tone === 'bad',
    detail: i.detail !== '' ? i.detail : null,
    act:
      i.askId !== undefined
        ? { kind: 'question', askId: i.askId }
        : { kind: 'link', to: i.to, button: i.action },
  };
}

/** Everything that waits, in order: failures first, then the decisions by kind. */
export function homeWaits(input: {
  attention: ServerAttention | undefined;
  client: readonly NeedsYouItem[];
  backup: BackupStatus | undefined;
  applicants: readonly TalkApplicant[] | undefined;
  now: number;
}): WaitItem[] {
  const out: WaitItem[] = [];
  if (input.attention !== undefined) {
    for (const i of input.attention.items) {
      // With the backup state read, its own per-step lines replace the server's one line.
      if (i.kind === 'backup' && input.backup !== undefined) continue;
      const w = waitOfAttention(i);
      if (w !== null) out.push(w);
    }
  } else {
    for (const i of input.client)
      if (i.key !== 'offline' && i.key !== 'backup') out.push(waitOfClient(i));
  }
  if (input.backup !== undefined) out.push(...backupWaits(input.backup, input.now));
  // A request to talk the server already lists (contract 2.44.0) is not listed twice.
  const listed = new Set(out.map((w) => w.key));
  for (const a of input.applicants ?? [])
    if (a.status === 'pending' && !listed.has(`talk_request:${a.personId}`))
      out.push(personWait(a, input.now));
  return out
    .map((w, n) => ({ w, n }))
    .sort(
      (a, b) =>
        Number(b.w.problem) - Number(a.w.problem) ||
        ORDER[a.w.act.kind] - ORDER[b.w.act.kind] ||
        a.n - b.n,
    )
    .map((x) => x.w);
}
