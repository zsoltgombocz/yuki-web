import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ADMIN_REQUEST_ID,
  adminResultSchema,
  PERSONA_FILE_NAME,
  PERSONA_HISTORY_ID,
  PERSONA_MAX_FILE_BYTES,
  personaHistorySchema,
  type AdminResult,
  type PersonaHistory,
} from './admin-contracts.js';
import { err, ok, type Result } from './result.js';

/** Largest index.json or result file read (they are small; anything bigger is not root's). */
const MAX_META_BYTES = 1024 * 1024;

/** One persona file with its content. */
export interface PersonaFile {
  name: string;
  content: string;
  /** SHA-256 hex of the UTF-8 bytes. */
  sha256: string;
  bytes: number;
}

/** A persona file left out of the editor, and why. */
export interface SkippedFile {
  name: string;
  reason: 'symlink' | 'not_regular' | 'too_large' | 'not_utf8';
}

/** The live persona set. */
export interface LiveSet {
  /** Top-level regular files with a valid name, at most 256 KiB each, by name. */
  files: PersonaFile[];
  /**
   * SHA-256 of every live regular persona file (including ones too large to edit), exactly the
   * set root compares a request's `base` with.
   */
  base: Record<string, string>;
  skipped: SkippedFile[];
}

/** Why a read under the persona or admin directory failed. */
export type AdminFsError =
  | { code: 'persona_dir_missing'; message: string }
  | { code: 'history_invalid'; message: string }
  | { code: 'unknown_history'; message: string }
  | { code: 'bad_id'; message: string }
  | { code: 'result_invalid'; message: string }
  | { code: 'io'; message: string };

/** Reads the live persona, root's persona history and root's request results. Never writes. */
export interface AdminFiles {
  readLive(): Promise<Result<LiveSet, AdminFsError>>;
  /** `index.json`; a missing file is an empty history. */
  readHistoryIndex(): Promise<Result<PersonaHistory, AdminFsError>>;
  /** The files of one saved version. The id must match the contract pattern. */
  readHistoryVersion(
    id: string,
  ): Promise<Result<{ id: string; files: PersonaFile[] }, AdminFsError>>;
  /** Root's result for a request, or null while there is none. */
  readResult(id: string): Promise<Result<AdminResult | null, AdminFsError>>;
}

type ReadError = 'missing' | 'symlink' | 'not_regular' | 'too_large' | 'io';

function errnoCode(e: unknown): string | undefined {
  return typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string'
    ? e.code
    : undefined;
}

/**
 * Reads a regular file without following a symlink (O_NOFOLLOW) and without blocking on a FIFO
 * (O_NONBLOCK); the type and size come from the opened descriptor, so nothing can be swapped in
 * between the check and the read.
 */
async function readRegularFile(
  path: string,
  maxBytes: number,
): Promise<Result<{ buf: Buffer; size: number }, ReadError>> {
  let fh;
  try {
    fh = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    const code = errnoCode(e);
    if (code === 'ENOENT') return err('missing');
    if (code === 'ELOOP' || code === 'EMLINK') return err('symlink');
    return err('io');
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return err('not_regular');
    if (st.size > maxBytes) return err('too_large');
    const buf = await fh.readFile();
    if (buf.length > maxBytes) return err('too_large');
    return ok({ buf, size: buf.length });
  } catch {
    return err('io');
  } finally {
    await fh.close();
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function decode(buf: Buffer): string | null {
  try {
    return utf8.decode(buf);
  } catch {
    return null;
  }
}

/** Reads every top-level persona file of `dir` (sorted by name). */
async function readPersonaDir(dir: string): Promise<Result<LiveSet, ReadError>> {
  let names: string[];
  try {
    const st = await stat(dir);
    if (!st.isDirectory()) return err('not_regular');
    names = (await readdir(dir)).filter((n) => PERSONA_FILE_NAME.test(n)).sort();
  } catch (e) {
    return err(errnoCode(e) === 'ENOENT' ? 'missing' : 'io');
  }
  const files: PersonaFile[] = [];
  const base: Record<string, string> = {};
  const skipped: SkippedFile[] = [];
  for (const name of names) {
    const path = join(dir, name);
    const r = await readRegularFile(path, PERSONA_MAX_FILE_BYTES);
    if (!r.ok) {
      if (r.error === 'missing') continue;
      if (r.error === 'too_large') {
        // Too large to edit, but still part of the live set root checks `base` against.
        const big = await readRegularFile(path, 64 * 1024 * 1024);
        if (big.ok) base[name] = sha256Bytes(big.value.buf);
        skipped.push({ name, reason: 'too_large' });
        continue;
      }
      if (r.error === 'io') return err('io');
      skipped.push({ name, reason: r.error });
      continue;
    }
    const sha = sha256Bytes(r.value.buf);
    base[name] = sha;
    const content = decode(r.value.buf);
    if (content === null) {
      skipped.push({ name, reason: 'not_utf8' });
      continue;
    }
    files.push({ name, content, sha256: sha, bytes: r.value.size });
  }
  return ok({ files, base, skipped });
}

/** SHA-256 hex of raw bytes (root hashes the file bytes, not a decoded string). */
function sha256Bytes(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

/** Creates {@link AdminFiles} over the persona dir and root's admin dir. */
export function createAdminFiles(deps: { personaDir: string; adminDir: string }): AdminFiles {
  const { personaDir, adminDir } = deps;
  const historyDir = join(adminDir, 'persona-history');

  return {
    async readLive() {
      const r = await readPersonaDir(personaDir);
      if (r.ok) return r;
      if (r.error === 'missing' || r.error === 'not_regular')
        return err({
          code: 'persona_dir_missing',
          message: 'The persona directory does not exist or is not a directory.',
        });
      return err({ code: 'io', message: 'The persona directory could not be read.' });
    },

    async readHistoryIndex() {
      const r = await readRegularFile(join(historyDir, 'index.json'), MAX_META_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok({ versions: [] });
        return err({
          code: 'history_invalid',
          message: `The persona history index could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'history_invalid', message: 'The persona history index is not JSON.' });
      }
      const parsed = personaHistorySchema.safeParse(json);
      if (!parsed.success)
        return err({
          code: 'history_invalid',
          message: 'The persona history index does not match the contract.',
        });
      return ok(parsed.data);
    },

    async readHistoryVersion(id) {
      if (!PERSONA_HISTORY_ID.test(id))
        return err({ code: 'bad_id', message: 'Not a persona history id.' });
      const dir = join(historyDir, id);
      try {
        const st = await lstat(dir);
        if (!st.isDirectory())
          return err({ code: 'unknown_history', message: 'No such persona version.' });
      } catch (e) {
        if (errnoCode(e) === 'ENOENT')
          return err({ code: 'unknown_history', message: 'No such persona version.' });
        return err({ code: 'io', message: 'The persona version could not be read.' });
      }
      const r = await readPersonaDir(dir);
      if (!r.ok) return err({ code: 'io', message: 'The persona version could not be read.' });
      return ok({ id, files: r.value.files });
    },

    async readResult(id) {
      if (!ADMIN_REQUEST_ID.test(id)) return err({ code: 'bad_id', message: 'Not a request id.' });
      const r = await readRegularFile(join(adminDir, 'results', `${id}.json`), MAX_META_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok(null);
        return err({
          code: 'result_invalid',
          message: `The result file could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'result_invalid', message: 'The result file is not JSON.' });
      }
      const parsed = adminResultSchema.safeParse(json);
      if (!parsed.success || parsed.data.id !== id)
        return err({
          code: 'result_invalid',
          message: 'The result file does not match the contract.',
        });
      return ok(parsed.data);
    },
  };
}
