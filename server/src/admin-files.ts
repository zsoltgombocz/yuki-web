import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ADMIN_REQUEST_ID,
  adminResultSchema,
  CONFIG_HISTORY_ID,
  configHistorySchema,
  PERSONA_FILE_NAME,
  PERSONA_HISTORY_ID,
  PERSONA_MAX_FILE_BYTES,
  personaHistorySchema,
  releasesSchema,
  voicelabVariantsSchema,
  type AdminResult,
  type ConfigHistory,
  type PersonaHistory,
  type Releases,
  type VoicelabVariants,
} from './admin-contracts.js';
import { z } from 'zod';
import { err, ok, type Result } from './result.js';
import {
  blindReportSchema,
  voicelabKeySchema,
  voicelabMetricsSchema,
  type BlindReport,
  type VoicelabKey,
  type VoicelabMetrics,
} from './voicelab-report.js';

/** Largest index.json or result file read (they are small; anything bigger is not root's). */
const MAX_META_BYTES = 1024 * 1024;
/** Largest saved config file read. */
const MAX_CONFIG_BYTES = 1024 * 1024;
/** Largest voicelab run file read (a report holds every reply of every variant). */
const MAX_VOICELAB_BYTES = 32 * 1024 * 1024;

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
  | { code: 'releases_invalid'; message: string }
  | { code: 'voicelab_invalid'; message: string }
  | { code: 'io'; message: string };

/** The HTTP status for an {@link AdminFsError}: root's file unreadable is a bad gateway. */
export function adminFsErrorStatus(e: AdminFsError): number {
  switch (e.code) {
    case 'bad_id':
      return 400;
    case 'unknown_history':
      return 404;
    case 'history_invalid':
    case 'result_invalid':
    case 'releases_invalid':
    case 'voicelab_invalid':
      return 502;
    case 'persona_dir_missing':
      return 503;
    case 'io':
      return 500;
  }
}

/** The files of a finished voicelab run, by what they hold. */
export interface VoicelabRunFiles {
  report: BlindReport;
  key: VoicelabKey;
  metrics: VoicelabMetrics;
}

/**
 * Reads the live persona, root's persona history, root's release list and root's request
 * results. Never writes.
 */
export interface AdminFiles {
  readLive(): Promise<Result<LiveSet, AdminFsError>>;
  /** `index.json`; a missing file is an empty history. */
  readHistoryIndex(): Promise<Result<PersonaHistory, AdminFsError>>;
  /** The files of one saved version. The id must match the contract pattern. */
  readHistoryVersion(
    id: string,
  ): Promise<Result<{ id: string; files: PersonaFile[] }, AdminFsError>>;
  /** `config-history/index.json`; a missing file is an empty history. */
  readConfigHistoryIndex(): Promise<Result<ConfigHistory, AdminFsError>>;
  /** The text of one saved config version. The id must match the contract pattern. */
  readConfigHistoryVersion(id: string): Promise<Result<{ id: string; text: string }, AdminFsError>>;
  /** Root's result for a request, or null while there is none. */
  readResult(id: string): Promise<Result<AdminResult | null, AdminFsError>>;
  /** Root's release list (`releases.json`), or null while root has not written one. */
  readReleases(): Promise<Result<Releases | null, AdminFsError>>;
  /** The voicelab variants root allows (`voicelab/variants.json`), or null while there is none. */
  readVoicelabVariants(): Promise<Result<VoicelabVariants | null, AdminFsError>>;
  /**
   * One file of a finished voicelab run (`voicelab/<request id>/<kind>.json`), or null while
   * root has not published it. The id must be a request id.
   */
  readVoicelabFile<K extends keyof VoicelabRunFiles>(
    id: string,
    kind: K,
  ): Promise<Result<VoicelabRunFiles[K] | null, AdminFsError>>;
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

/** Reads the live persona set. */
export type LiveReader = () => Promise<Result<LiveSet, AdminFsError>>;

/**
 * Reads the live persona from a directory. Used in tests and as a fallback: on a server the web
 * reads it through the core API ({@link createApiLiveReader}), because its uid has no access to
 * the persona dir.
 */
export function createFsLiveReader(personaDir: string): LiveReader {
  return async () => {
    const r = await readPersonaDir(personaDir);
    if (r.ok) return r;
    if (r.error === 'missing' || r.error === 'not_regular')
      return err({
        code: 'persona_dir_missing',
        message: 'The persona directory does not exist or is not a directory.',
      });
    return err({ code: 'io', message: 'The persona directory could not be read.' });
  };
}

const livePersonaSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      name: z.string().regex(PERSONA_FILE_NAME),
      content: z.string(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      bytes: z.number().int(),
    }),
  ),
  base: z.record(z.string().regex(PERSONA_FILE_NAME), z.string().regex(/^[0-9a-f]{64}$/)),
  skipped: z.array(
    z.strictObject({
      name: z.string(),
      reason: z.enum(['symlink', 'not_regular', 'too_large', 'not_utf8']),
    }),
  ),
});

/**
 * Reads the live persona through the core's read-only API (`GET /api/v1/persona`, contract
 * 2.6.0) with the API token: the daemon reads the files, so the web needs no access to the
 * persona dir (it sits in /etc/yuki, which the web's uid cannot enter).
 */
export function createApiLiveReader(deps: {
  apiUrl: string;
  apiToken: string;
  fetchFn: typeof fetch;
  timeoutMs?: number;
}): LiveReader {
  return async () => {
    let res: Response;
    try {
      res = await deps.fetchFn(`${deps.apiUrl}/api/v1/persona`, {
        headers: { authorization: `Bearer ${deps.apiToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000),
      });
    } catch {
      return err({
        code: 'io',
        message: 'yuki-core is not reachable, so the persona cannot be read.',
      });
    }
    if (res.status === 503)
      return err({
        code: 'persona_dir_missing',
        message: 'yuki-core cannot read its persona directory.',
      });
    if (!res.ok)
      return err({
        code: 'io',
        message: `yuki-core answered ${String(res.status)} for the persona.`,
      });
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return err({ code: 'io', message: 'yuki-core sent an unreadable persona.' });
    }
    const parsed = livePersonaSchema.safeParse(json);
    if (!parsed.success)
      return err({ code: 'io', message: 'yuki-core sent a persona in an unexpected form.' });
    return ok(parsed.data);
  };
}

const voicelabSchemas: { [K in keyof VoicelabRunFiles]: z.ZodType<VoicelabRunFiles[K]> } = {
  report: blindReportSchema,
  key: voicelabKeySchema,
  metrics: voicelabMetricsSchema,
};

/** Creates {@link AdminFiles}: the live persona from `readLive`, history and results from root's admin dir. */
export function createAdminFiles(deps: { adminDir: string; readLive: LiveReader }): AdminFiles {
  const { adminDir } = deps;
  const historyDir = join(adminDir, 'persona-history');
  const configHistoryDir = join(adminDir, 'config-history');

  return {
    readLive: deps.readLive,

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

    async readConfigHistoryIndex() {
      const r = await readRegularFile(join(configHistoryDir, 'index.json'), MAX_META_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok({ versions: [] });
        return err({
          code: 'history_invalid',
          message: `The config history index could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'history_invalid', message: 'The config history index is not JSON.' });
      }
      const parsed = configHistorySchema.safeParse(json);
      if (!parsed.success)
        return err({
          code: 'history_invalid',
          message: 'The config history index does not match the contract.',
        });
      return ok(parsed.data);
    },

    async readConfigHistoryVersion(id) {
      if (!CONFIG_HISTORY_ID.test(id))
        return err({ code: 'bad_id', message: 'Not a config history id.' });
      const dir = join(configHistoryDir, id);
      // The version directory itself must not be a symlink (O_NOFOLLOW guards only the file).
      try {
        const st = await lstat(dir);
        if (!st.isDirectory())
          return err({ code: 'unknown_history', message: 'No such config version.' });
      } catch (e) {
        if (errnoCode(e) === 'ENOENT')
          return err({ code: 'unknown_history', message: 'No such config version.' });
        return err({ code: 'io', message: 'The config version could not be read.' });
      }
      const r = await readRegularFile(join(dir, 'config.yaml'), MAX_CONFIG_BYTES);
      if (!r.ok) {
        if (r.error === 'missing' || r.error === 'symlink' || r.error === 'not_regular')
          return err({ code: 'unknown_history', message: 'No such config version.' });
        return err({ code: 'io', message: 'The config version could not be read.' });
      }
      const text = decode(r.value.buf);
      if (text === null)
        return err({ code: 'history_invalid', message: 'The saved config is not UTF-8 text.' });
      return ok({ id, text });
    },

    async readReleases() {
      const r = await readRegularFile(join(adminDir, 'releases.json'), MAX_META_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok(null);
        return err({
          code: 'releases_invalid',
          message: `The release list could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'releases_invalid', message: 'The release list is not JSON.' });
      }
      const parsed = releasesSchema.safeParse(json);
      if (!parsed.success)
        return err({
          code: 'releases_invalid',
          message: 'The release list does not match the contract.',
        });
      return ok(parsed.data);
    },

    async readVoicelabVariants() {
      const r = await readRegularFile(join(adminDir, 'voicelab', 'variants.json'), MAX_META_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok(null);
        return err({
          code: 'voicelab_invalid',
          message: `The voicelab variant list could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'voicelab_invalid', message: 'The voicelab variant list is not JSON.' });
      }
      const parsed = voicelabVariantsSchema.safeParse(json);
      if (!parsed.success)
        return err({
          code: 'voicelab_invalid',
          message: 'The voicelab variant list does not match the contract.',
        });
      return ok(parsed.data);
    },

    async readVoicelabFile(id, kind) {
      if (!ADMIN_REQUEST_ID.test(id)) return err({ code: 'bad_id', message: 'Not a request id.' });
      const dir = join(adminDir, 'voicelab', id);
      // The run directory itself must not be a symlink (O_NOFOLLOW guards only the file).
      try {
        const st = await lstat(dir);
        if (!st.isDirectory())
          return err({
            code: 'voicelab_invalid',
            message: 'The run directory is not a directory.',
          });
      } catch (e) {
        if (errnoCode(e) === 'ENOENT') return ok(null);
        return err({ code: 'io', message: 'The run directory could not be read.' });
      }
      const r = await readRegularFile(join(dir, `${kind}.json`), MAX_VOICELAB_BYTES);
      if (!r.ok) {
        if (r.error === 'missing') return ok(null);
        return err({
          code: 'voicelab_invalid',
          message: `The run's ${kind} file could not be read (${r.error}).`,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(r.value.buf.toString('utf8'));
      } catch {
        return err({ code: 'voicelab_invalid', message: `The run's ${kind} file is not JSON.` });
      }
      const parsed = voicelabSchemas[kind].safeParse(json);
      if (!parsed.success)
        return err({
          code: 'voicelab_invalid',
          message: `The run's ${kind} file is not in the expected form.`,
        });
      return ok(parsed.data);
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
