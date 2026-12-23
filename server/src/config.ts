import { isIP } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import { err, ok, type Result } from './result.js';

/** The server's configuration, read from the environment (set by systemd from /etc/yuki/web.env). */
export interface WebConfig {
  /** Base URL of yuki-core's read-only API, without a trailing slash. */
  apiUrl: string;
  /** The owner bearer token for the API. Never logged, never sent to the browser. */
  apiToken: string;
  /** One IP address to listen on (never a wildcard). */
  bind: string;
  port: number;
  /** Data directory: web.db and the setup-token file. */
  dataDir: string;
  /** Root's admin directory (results, persona history; read only), or null when not configured. */
  adminDir: string | null;
  /** Directory of the built frontend. */
  publicDir: string;
  /** The avatar model of the talk page (VRM); `<data dir>/talk/avatar.vrm` unless set. */
  talkAvatar: string;
}

/** An optional directory: unset or empty means not configured. */
const optionalPath = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? null : v));

const envSchema = z.object({
  YUKI_API_URL: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/+$/, '')),
  YUKI_API_TOKEN: z.string().min(1, 'YUKI_API_TOKEN is required'),
  YUKI_WEB_BIND: z
    .string()
    .default('127.0.0.1')
    .refine((v) => isIP(v) !== 0, 'YUKI_WEB_BIND must be one IP address')
    .refine((v) => v !== '0.0.0.0' && v !== '::', 'YUKI_WEB_BIND must not be a wildcard address'),
  YUKI_WEB_PORT: z.coerce.number().int().min(1).max(65535).default(8790),
  YUKI_WEB_DATA: z.string().min(1).default('/var/lib/yuki-web'),
  YUKI_ADMIN_DIR: optionalPath,
  YUKI_WEB_TALK_AVATAR: optionalPath,
});

/**
 * Parses the environment into a {@link WebConfig}.
 * @param env the process environment
 * @param publicDir where the built frontend lives
 */
export function loadConfig(
  env: Record<string, string | undefined>,
  publicDir: string,
): Result<WebConfig, string> {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    return err(
      parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`).join('; '),
    );
  }
  const e = parsed.data;
  return ok({
    apiUrl: e.YUKI_API_URL,
    apiToken: e.YUKI_API_TOKEN,
    bind: e.YUKI_WEB_BIND,
    port: e.YUKI_WEB_PORT,
    dataDir: e.YUKI_WEB_DATA,
    adminDir: e.YUKI_ADMIN_DIR,
    publicDir,
    talkAvatar: e.YUKI_WEB_TALK_AVATAR ?? join(e.YUKI_WEB_DATA, 'talk', 'avatar.vrm'),
  });
}
