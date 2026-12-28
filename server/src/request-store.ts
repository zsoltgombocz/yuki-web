import { randomUUID } from 'node:crypto';
import { chmodSync, closeSync, openSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { adminActionSchema, type AdminAction } from './admin-contracts.js';
import type { Clock } from './clock.js';
import type { Db } from './db.js';

/** The exact schema of `requests.db` (fixed by yuki-core's admin contract; root reads it). */
export const REQUESTS_TABLE_SQL =
  'CREATE TABLE requests (id TEXT PRIMARY KEY, action TEXT NOT NULL, params TEXT NOT NULL, requested_by TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL)';

/** One stored admin request. `params` stays the JSON text it was written as. */
export interface StoredRequest {
  id: string;
  action: AdminAction;
  params: string;
  requestedBy: string;
  createdAt: string;
  status: string;
}

/** The admin request DB, written only by yuki-web and read (as a copy) by root. */
export interface RequestStore {
  /**
   * Inserts a `pending` request and, after the insert committed, writes the current time to the
   * kick file root's path unit watches. A failed kick is logged by the caller through
   * `kicked: false`; root's one-minute timer picks the request up anyway.
   * @param params already validated against the action's params schema
   */
  insert(action: AdminAction, params: unknown): { id: string; kicked: boolean };
  /** Newest first. Rows with an action this version does not know are left out. */
  list(limit: number): StoredRequest[];
  /** The newest requests of one action, newest first. */
  listByAction(action: AdminAction, limit: number): StoredRequest[];
  get(id: string): StoredRequest | null;
  /**
   * Empties the picture of every `content_image` request older than `maxAgeMs` (root refuses
   * requests older than a day as expired anyway), so pictures do not pile up in `requests.db`;
   * an emptied picture no longer passes the params check either. Returns how many were emptied.
   */
  dropOldImages(maxAgeMs: number): number;
  close(): void;
}

/** Dependencies of {@link createRequestStore}. */
export interface RequestStoreDeps {
  clock: Clock;
  /** Path of `requests.db`, or `:memory:` in tests. */
  file: string;
  /** Path of `requests.kick`. */
  kickFile: string;
  /** Writes the kick file (tests observe the order); defaults to a 0600 file write. */
  writeKick?: (path: string, text: string) => void;
}

const rowSchema = z.object({
  id: z.string(),
  action: z.string(),
  params: z.string(),
  requested_by: z.string(),
  created_at: z.string(),
  status: z.string(),
});

/** A row as a {@link StoredRequest}, or null for an action this version does not know. */
function toStored(raw: unknown): StoredRequest | null {
  const r = rowSchema.parse(raw);
  const action = adminActionSchema.safeParse(r.action);
  if (!action.success) return null;
  return {
    id: r.id,
    action: action.data,
    params: r.params,
    requestedBy: r.requested_by,
    createdAt: r.created_at,
    status: r.status,
  };
}

/** The current time as ISO 8601 with milliseconds and the UTC offset `Z`. */
function isoNow(clock: Clock): string {
  return new Date(clock.now()).toISOString();
}

/**
 * Opens (or creates) `requests.db`: mode 0600, `journal_mode=DELETE` (root copies the file
 * alone, so it must be complete without a WAL), the table exactly as the contract fixes it.
 */
export function createRequestStore(deps: RequestStoreDeps): RequestStore {
  const { clock, file, kickFile } = deps;
  const writeKick =
    deps.writeKick ??
    ((path: string, text: string) => {
      writeFileSync(path, text, { mode: 0o600 });
    });
  if (file !== ':memory:') {
    // Create the file 0600 before SQLite opens it; journals inherit the database file's mode.
    closeSync(openSync(file, 'a', 0o600));
    chmodSync(file, 0o600);
  }
  const db: Db = new Database(file);
  db.pragma('journal_mode = DELETE');
  db.pragma('secure_delete = ON');
  const exists = db
    .prepare<[], { n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'requests'",
    )
    .get();
  if ((exists?.n ?? 0) === 0) db.exec(REQUESTS_TABLE_SQL);

  return {
    insert(action, params) {
      const id = randomUUID();
      const createdAt = isoNow(clock);
      db.prepare(
        'INSERT INTO requests (id, action, params, requested_by, created_at, status) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(id, action, JSON.stringify(params), 'owner', createdAt, 'pending');
      // better-sqlite3 runs in autocommit mode: the row is committed when run() returns.
      let kicked = true;
      try {
        writeKick(kickFile, `${isoNow(clock)}\n`);
      } catch {
        kicked = false;
      }
      return { id, kicked };
    },
    list(limit) {
      return db
        .prepare('SELECT * FROM requests ORDER BY created_at DESC, rowid DESC LIMIT ?')
        .all(limit)
        .map(toStored)
        .filter((r) => r !== null);
    },
    listByAction(action, limit) {
      return db
        .prepare(
          'SELECT * FROM requests WHERE action = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
        )
        .all(action, limit)
        .map(toStored)
        .filter((r) => r !== null);
    },
    get(id) {
      const row: unknown = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      return row === undefined ? null : toStored(row);
    },
    dropOldImages(maxAgeMs) {
      const cutoff = new Date(clock.now() - maxAgeMs).toISOString();
      return db
        .prepare(
          `UPDATE requests SET params = json_set(params, '$.image.data', '')
           WHERE action = 'content_image' AND created_at < ?
             AND json_valid(params) AND json_type(params, '$.image.data') = 'text'
             AND json_extract(params, '$.image.data') <> ''`,
        )
        .run(cutoff).changes;
    },
    close() {
      db.close();
    },
  };
}
