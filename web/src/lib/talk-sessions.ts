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
      /** Whether `talk.discord_login` still lets this account in. */
      allowed: z.boolean(),
    }),
  ),
});
export type TalkSessions = z.infer<typeof talkSessionsSchema>;
export type TalkSession = TalkSessions['sessions'][number];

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
