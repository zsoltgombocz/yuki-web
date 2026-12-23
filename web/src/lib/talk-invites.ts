import { z } from 'zod';

/*
 * The talk page's invites (contract 2.31.0): `GET /api/v1/talk-invites` (never codes or tokens),
 * and the admin requests `talk_invite` / `talk_revoke` that yuki-web files for the owner.
 */

/** The release that brought invites to the talk page. */
export const TALK_INVITES_MIN_CORE = 'yuki-core 0.23.0 (contract 2.31.0)';

const iso = z.string();

/** `GET /api/v1/talk-invites`. */
export const talkInvitesSchema = z.object({
  enabled: z.boolean(),
  publicUrl: z.string().nullable(),
  defaultDays: z.number(),
  invites: z.array(
    z.object({
      id: z.string(),
      personId: z.string().nullable(),
      label: z.string(),
      maxUses: z.number(),
      uses: z.number(),
      createdAt: iso,
      expiresAt: iso,
      lastUsedAt: iso.nullable(),
      revokedAt: iso.nullable(),
      state: z.enum(['open', 'used', 'expired', 'revoked']),
    }),
  ),
  sessions: z.array(
    z.object({
      id: z.string(),
      /** The invite it redeemed; null for a Discord login. */
      inviteId: z.string().nullable(),
      via: z.enum(['invite', 'discord']),
      personId: z.string(),
      personName: z.string(),
      createdAt: iso,
      lastSeenAt: iso,
      revokedAt: iso.nullable(),
    }),
  ),
});
export type TalkInvites = z.infer<typeof talkInvitesSchema>;
export type TalkInvite = TalkInvites['invites'][number];

/** `POST /admin/talk/invite` → 202: the request, and the invite code shown only now. */
export const inviteCreatedSchema = z.object({ id: z.string(), code: z.string() });

/** The query key of the invites list. */
export const TALK_INVITES_KEY = ['talk-invites'] as const;

/** The link an invite code opens: `<publicUrl>/i/<code>`, or null without a public URL. */
export function inviteLink(publicUrl: string | null, code: string): string | null {
  if (publicUrl === null || publicUrl.trim() === '') return null;
  return `${publicUrl.trim().replace(/\/+$/, '')}/i/${encodeURIComponent(code)}`;
}

/** What the invite form sends (before the TOTP code), or why it cannot. */
export function inviteParams(form: {
  label: string;
  personId: string;
  uses: string;
  days: string;
}):
  | { ok: true; value: { label: string; personId?: string; uses: number; days?: number } }
  | { ok: false; message: string } {
  const label = form.label.replace(/\s+/g, ' ').trim();
  if (label === '' || label.length > 80)
    return { ok: false, message: 'Say who the link is for (1–80 characters).' };
  const uses = Number(form.uses === '' ? '1' : form.uses);
  if (!Number.isInteger(uses) || uses < 1 || uses > 100)
    return { ok: false, message: 'Uses must be a whole number from 1 to 100.' };
  const days = form.days === '' ? undefined : Number(form.days);
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 90))
    return { ok: false, message: 'Days must be a whole number from 1 to 90.' };
  return {
    ok: true,
    value: {
      label,
      ...(form.personId !== '' ? { personId: form.personId } : {}),
      uses,
      ...(days !== undefined ? { days } : {}),
    },
  };
}

/** A short word for an invite's state. */
export function inviteStateLabel(i: TalkInvite): string {
  switch (i.state) {
    case 'open':
      return i.maxUses > 1 ? `open (${String(i.uses)}/${String(i.maxUses)} used)` : 'open';
    case 'used':
      return i.maxUses > 1 ? `used up (${String(i.maxUses)})` : 'used';
    case 'expired':
      return 'expired';
    case 'revoked':
      return 'revoked';
  }
}
