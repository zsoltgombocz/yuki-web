import { z } from 'zod';
import type { Db } from './db.js';

/** What the login audit records. */
export type AuditEvent =
  | 'login'
  | 'failure'
  | 'lockout'
  | 'locked'
  | 'rate_limited'
  | 'logout'
  | 'logout_all'
  | 'session_revoked'
  | 'setup'
  | 'reset'
  | 'setup_failure'
  | 'step_up'
  | 'step_up_failure'
  | 'admin_request'
  | 'totp_change'
  | 'totp_change_failure'
  | 'password_changed'
  | 'password_change_failure'
  | 'recovery_codes_new';

/** One audit line. */
export interface AuditEntry {
  id: number;
  time: number;
  event: AuditEvent;
  client: string;
  userAgent: string;
  detail: string | null;
}

/**
 * The audit in web.db: logins, failures, lockouts, logouts, setup, step-ups, admin requests,
 * authenticator changes and password changes.
 */
export interface AuditStore {
  record(entry: Omit<AuditEntry, 'id'>): void;
  /** Newest first; `before` is an id for paging. */
  list(opts: { limit: number; before?: number }): AuditEntry[];
}

const eventSchema = z.enum([
  'login',
  'failure',
  'lockout',
  'locked',
  'rate_limited',
  'logout',
  'logout_all',
  'session_revoked',
  'setup',
  'reset',
  'setup_failure',
  'step_up',
  'step_up_failure',
  'admin_request',
  'totp_change',
  'totp_change_failure',
  'password_changed',
  'password_change_failure',
  'recovery_codes_new',
]);

const rowSchema = z.object({
  id: z.number().int(),
  time: z.number().int(),
  event: eventSchema,
  client: z.string(),
  user_agent: z.string(),
  detail: z.string().nullable(),
});

/** Creates an {@link AuditStore}. */
export function createAuditStore(deps: { db: Db }): AuditStore {
  const { db } = deps;
  return {
    record(e) {
      db.prepare(
        'INSERT INTO login_audit (time, event, client, user_agent, detail) VALUES (?, ?, ?, ?, ?)',
      ).run(e.time, e.event, e.client.slice(0, 64), e.userAgent.slice(0, 200), e.detail);
    },
    list({ limit, before }) {
      const rows: unknown[] =
        before === undefined
          ? db.prepare('SELECT * FROM login_audit ORDER BY id DESC LIMIT ?').all(limit)
          : db
              .prepare('SELECT * FROM login_audit WHERE id < ? ORDER BY id DESC LIMIT ?')
              .all(before, limit);
      return rows.map((raw) => {
        const r = rowSchema.parse(raw);
        return {
          id: r.id,
          time: r.time,
          event: r.event,
          client: r.client,
          userAgent: r.user_agent,
          detail: r.detail,
        };
      });
    },
  };
}
