import { z } from 'zod';
import type { Clock } from './clock.js';
import { constantTimeEqual, randomToken, sha256Hex } from './crypto-util.js';
import { createHmac } from 'node:crypto';
import type { Db } from './db.js';

/** Session lifetimes: idle 12 h, absolute 7 days. */
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
/** `last_seen_at` is written at most this often per session. */
const TOUCH_EVERY_MS = 60 * 1000;

/** A live session as the UI lists it. */
export interface SessionInfo {
  /** A short public id (a prefix of the stored hash; never the cookie value). */
  id: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  client: string;
  userAgent: string;
}

/** A session found by its cookie value. */
export interface ValidSession extends SessionInfo {
  /** The per-session CSRF token the browser must send in `X-CSRF-Token`. */
  csrfToken: string;
}

/** Server-side sessions, stored hashed in web.db. */
export interface SessionStore {
  /** Creates a session. @returns the raw token for the cookie (shown nowhere else). */
  create(meta: { client: string; userAgent: string }): { token: string; session: ValidSession };
  /** Looks up a cookie value; expired sessions are deleted and give null. Touches `last_seen_at`. */
  validate(token: string): ValidSession | null;
  /** Ends one session by cookie value. */
  revokeToken(token: string): void;
  /** Ends one session by public id. @returns whether one was ended. */
  revokeId(id: string): boolean;
  /** Ends every session. @returns how many. */
  revokeAll(): number;
  /** Ends every session except the one with this cookie value. @returns how many. */
  revokeOthers(token: string): number;
  /** Live sessions, newest activity first. */
  list(): SessionInfo[];
  /** Checks a CSRF header value against the session's token in constant time. */
  checkCsrf(session: ValidSession, header: string | undefined): boolean;
}

const rowSchema = z.object({
  id_hash: z.string(),
  created_at: z.number().int(),
  last_seen_at: z.number().int(),
  expires_at: z.number().int(),
  client: z.string(),
  user_agent: z.string(),
});

const PUBLIC_ID_LEN = 16;

function info(r: z.infer<typeof rowSchema>): SessionInfo {
  return {
    id: r.id_hash.slice(0, PUBLIC_ID_LEN),
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    expiresAt: r.expires_at,
    client: r.client,
    userAgent: r.user_agent,
  };
}

function csrfFor(token: string): string {
  return createHmac('sha256', token).update('yuki-web csrf v1').digest('base64url');
}

/** Creates a {@link SessionStore}. */
export function createSessionStore(deps: { db: Db; clock: Clock }): SessionStore {
  const { db, clock } = deps;
  const sweep = (now: number): void => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at <= ?').run(
      now,
      now - SESSION_IDLE_MS,
    );
  };
  return {
    create({ client, userAgent }) {
      const now = clock.now();
      sweep(now);
      const token = randomToken(32);
      const row = {
        id_hash: sha256Hex(token),
        created_at: now,
        last_seen_at: now,
        expires_at: now + SESSION_ABSOLUTE_MS,
        client: client.slice(0, 64),
        user_agent: userAgent.slice(0, 200),
      };
      db.prepare(
        `INSERT INTO sessions (id_hash, created_at, last_seen_at, expires_at, client, user_agent)
         VALUES (@id_hash, @created_at, @last_seen_at, @expires_at, @client, @user_agent)`,
      ).run(row);
      return { token, session: { ...info(row), csrfToken: csrfFor(token) } };
    },
    validate(token) {
      if (token.length < 20 || token.length > 100) return null;
      const now = clock.now();
      const raw: unknown = db
        .prepare('SELECT * FROM sessions WHERE id_hash = ?')
        .get(sha256Hex(token));
      if (raw === undefined) return null;
      const r = rowSchema.parse(raw);
      if (r.expires_at <= now || r.last_seen_at + SESSION_IDLE_MS <= now) {
        db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(r.id_hash);
        return null;
      }
      if (now - r.last_seen_at >= TOUCH_EVERY_MS) {
        db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').run(now, r.id_hash);
        r.last_seen_at = now;
      }
      return { ...info(r), csrfToken: csrfFor(token) };
    },
    revokeToken(token) {
      db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256Hex(token));
    },
    revokeId(id) {
      if (!/^[0-9a-f]{16}$/.test(id)) return false;
      return (
        db.prepare('DELETE FROM sessions WHERE substr(id_hash, 1, 16) = ?').run(id).changes > 0
      );
    },
    revokeAll() {
      return db.prepare('DELETE FROM sessions').run().changes;
    },
    revokeOthers(token) {
      return db.prepare('DELETE FROM sessions WHERE id_hash <> ?').run(sha256Hex(token)).changes;
    },
    list() {
      sweep(clock.now());
      const rows: unknown[] = db.prepare('SELECT * FROM sessions ORDER BY last_seen_at DESC').all();
      return rows.map((r) => info(rowSchema.parse(r)));
    },
    checkCsrf(session, header) {
      if (header === undefined || header.length === 0) return false;
      return constantTimeEqual(header, session.csrfToken);
    },
  };
}
