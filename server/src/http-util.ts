import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import { err, ok, type Result } from './result.js';

/** The session cookie name. `__Host-` makes the browser require Secure, Path=/ and no Domain. */
export const SESSION_COOKIE = '__Host-yuki_session';

/** The header carrying the per-session CSRF token. */
export const CSRF_HEADER = 'x-csrf-token';

/** The body of every error this server sends: `{ error: { code, message } }`. */
export function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  extraHeaders: Record<string, string> = {},
): void {
  sendJson(res, status, { error: { code, message } }, extraHeaders);
}

/** Sends a JSON body with `Cache-Control: no-store`. */
export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(text);
}

/** Parses the Cookie header into name → value (first occurrence wins). */
export function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (header === undefined) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!out.has(name)) out.set(name, value);
  }
  return out;
}

/** The Set-Cookie value for a new session (idle and absolute limits are enforced server-side). */
export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAgeSeconds}; Secure; HttpOnly; SameSite=Strict`;
}

/** The Set-Cookie value that removes the session cookie. */
export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}

/** A single header value (the first when repeated). */
export function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

/** Why a JSON body was refused. */
export type BodyError = { status: 400 | 413 | 415; message: string };

/**
 * Reads and validates a small JSON body. The body is never logged.
 * @param maxBytes larger bodies give 413
 */
export async function readJsonBody<S extends z.ZodType>(
  req: IncomingMessage,
  schema: S,
  maxBytes = 16 * 1024,
): Promise<Result<z.infer<S>, BodyError>> {
  const type = header(req, 'content-type') ?? '';
  if (!/^application\/json(\s*;|$)/i.test(type)) {
    req.resume();
    return err({ status: 415, message: 'expected application/json' });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      return err({ status: 413, message: 'body too large' });
    }
    chunks.push(chunk);
  }
  let json: unknown;
  try {
    json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return err({ status: 400, message: 'invalid JSON' });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return err({ status: 400, message: 'invalid request body' });
  return ok(parsed.data);
}

/**
 * Same-origin check for writes: `Sec-Fetch-Site: same-origin`, or (for browsers that do not
 * send it) an `Origin` whose host equals the request's `Host`. Any other value is refused.
 */
export function isSameOrigin(req: IncomingMessage): boolean {
  const site = header(req, 'sec-fetch-site');
  if (site !== undefined) return site === 'same-origin';
  const origin = header(req, 'origin');
  const host = header(req, 'host');
  if (origin === undefined || host === undefined || origin === 'null') return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
