import { z } from 'zod';

/*
 * The talk page's sessions (contract 2.31.0): `GET /api/v1/talk-sessions` (never tokens), and the
 * admin request `talk_revoke` that yuki-web files for the owner. Only the Discord ids in
 * `talk.discord_login` log in there.
 */

/** The release that brought the talk page. */
export const TALK_SESSIONS_MIN_CORE = 'yuki-core 0.23.0 (contract 2.31.0)';

const iso = z.string();

/** `GET /api/v1/talk-sessions`. */
export const talkSessionsSchema = z.object({
  enabled: z.boolean(),
  publicUrl: z.string().nullable(),
  /** The Discord ids that may log in (`talk.discord_login`). */
  discordLogin: z.array(z.string()),
  sessions: z.array(
    z.object({
      id: z.string(),
      personId: z.string(),
      personName: z.string(),
      createdAt: iso,
      lastSeenAt: iso,
      revokedAt: iso.nullable(),
      /** Whether `talk.discord_login` or an approved request still lets this account in. */
      allowed: z.boolean(),
    }),
  ),
  /** Requests to talk (contract 2.40.0; absent from an older core). Statuses stay strings. */
  applicants: z
    .array(
      z.object({
        personId: z.string(),
        discordName: z.string(),
        email: z.string().nullable(),
        accountCreatedAt: iso,
        adultConfirmedAt: iso,
        status: z.string(),
        appliedAt: iso,
        decidedAt: iso.nullable(),
        logins: z.number(),
      }),
    )
    .optional(),
  /** Messages a day an approved account may send (contract 2.40.0). */
  freeMessagesPerDay: z.number().optional(),
});
export type TalkSessions = z.infer<typeof talkSessionsSchema>;
export type TalkSession = TalkSessions['sessions'][number];
export type TalkApplicant = NonNullable<TalkSessions['applicants']>[number];

/** The owner's answers to a request to talk. */
export const TALK_DECISIONS = ['approve', 'reject', 'block'] as const;
export type TalkDecision = (typeof TALK_DECISIONS)[number];

/** The body of `POST /admin/talk/decide`. */
export function talkDecideBody(
  personId: string,
  decision: TalkDecision,
): { personId: string; decision: TalkDecision } {
  return { personId, decision };
}

/** How old a Discord account is, in words ("3 years", "5 months", "12 days"). */
export function accountAge(createdAt: string, now: number): string {
  const days = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 86_400_000));
  if (days >= 365) {
    const y = Math.floor(days / 365);
    return `${String(y)} year${y === 1 ? '' : 's'}`;
  }
  if (days >= 60) return `${String(Math.floor(days / 30))} months`;
  return `${String(days)} day${days === 1 ? '' : 's'}`;
}

/** A young Discord account (under 30 days): worth a second look. */
export function youngAccount(createdAt: string, now: number): boolean {
  return now - Date.parse(createdAt) < 30 * 86_400_000;
}

/** Requests waiting for the owner first (oldest first, the order they came), then the rest, newest decided first. */
export function sortApplicants(list: readonly TalkApplicant[]): {
  waiting: TalkApplicant[];
  decided: TalkApplicant[];
} {
  return {
    waiting: list
      .filter((a) => a.status === 'pending')
      .sort((a, b) => Date.parse(a.appliedAt) - Date.parse(b.appliedAt)),
    decided: list
      .filter((a) => a.status !== 'pending')
      .sort(
        (a, b) => Date.parse(b.decidedAt ?? b.appliedAt) - Date.parse(a.decidedAt ?? a.appliedAt),
      ),
  };
}

/** A request's status in words. */
export function applicantStatusLabel(status: string): string {
  switch (status) {
    case 'pending':
      return 'waiting for you';
    case 'approved':
      return 'can talk';
    case 'rejected':
      return 'turned down';
    case 'blocked':
      return 'blocked';
    default:
      return status;
  }
}

/** The query key of the sessions list. */
export const TALK_SESSIONS_KEY = ['talk-sessions'] as const;

/** A short word for a session's state. */
export function sessionStateLabel(s: TalkSession): string {
  if (s.revokedAt !== null) return 'ended';
  if (!s.allowed) return 'no longer allowed';
  return 'active';
}

/** Sessions that still talk come first, then the newest. */
export function sortSessions(sessions: readonly TalkSession[]): TalkSession[] {
  const live = (s: TalkSession): number => (s.revokedAt === null && s.allowed ? 0 : 1);
  return [...sessions].sort(
    (a, b) => live(a) - live(b) || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
  );
}
