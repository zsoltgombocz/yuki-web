import Database from 'better-sqlite3';

/** The better-sqlite3 handle type. */
export type Db = Database.Database;

/**
 * Numbered schema migrations. A shipped migration is never edited; changes are new entries.
 * Times are integers (ms since the epoch).
 */
const MIGRATIONS: readonly { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE account (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password_hash TEXT NOT NULL,
        totp_secret TEXT NOT NULL,
        totp_last_step INTEGER,
        failed_streak INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code_hash TEXT NOT NULL UNIQUE,
        used_at INTEGER
      );
      CREATE TABLE sessions (
        id_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        client TEXT NOT NULL,
        user_agent TEXT NOT NULL
      );
      CREATE TABLE login_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        time INTEGER NOT NULL,
        event TEXT NOT NULL,
        client TEXT NOT NULL,
        user_agent TEXT NOT NULL,
        detail TEXT
      );
      CREATE INDEX login_audit_time ON login_audit (time DESC);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE voicelab_ratings (
        request_id TEXT NOT NULL,
        situation TEXT NOT NULL,
        ordering TEXT NOT NULL,
        note TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (request_id, situation)
      );
    `,
  },
  {
    // When the password was last set (null for an account from before: its creation time stands
    // in), and when the current recovery codes were made, for the Account page.
    version: 3,
    sql: `
      ALTER TABLE account ADD COLUMN password_changed_at INTEGER;
      ALTER TABLE account ADD COLUMN recovery_codes_at INTEGER;
    `,
  },
];

/**
 * Opens (or creates) web.db in WAL mode and applies pending migrations.
 * @param file a path, or `:memory:` for tests
 */
export function openDatabase(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('secure_delete = ON');
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)',
  );
  const applied = new Set(
    db
      .prepare<[], { version: number }>('SELECT version FROM schema_migrations')
      .all()
      .map((r) => r.version),
  );
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        m.version,
        0,
      );
    })();
  }
  return db;
}
