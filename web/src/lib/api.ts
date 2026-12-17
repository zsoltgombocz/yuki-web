import type { z } from 'zod';
import { errorBodySchema } from './schemas';

/** An HTTP error from yuki-web or from yuki-core (through the proxy). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Query parameters; empty and undefined values are left out. */
export type Params = Record<string, string | number | boolean | null | undefined>;

/** Builds `path?query` from {@link Params}. */
export function withQuery(path: string, params: Params = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s === '' ? path : `${path}?${s}`;
}

let onUnauthorized: (() => void) | null = null;

/** Registers what happens when the session has ended (a 401 from yuki-web). */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

async function toError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // not JSON
  }
  const parsed = errorBodySchema.safeParse(body);
  if (parsed.success)
    return new ApiError(res.status, parsed.data.error.code, parsed.data.error.message);
  return new ApiError(res.status, 'http_error', `${res.status} ${res.statusText}`);
}

/** GETs JSON and validates it. Throws {@link ApiError} (TanStack Query's error channel). */
export async function getJson<S extends z.ZodType>(
  path: string,
  schema: S,
  params?: Params,
  signal?: AbortSignal,
): Promise<z.infer<S>> {
  const res = await fetch(withQuery(path, params), {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (res.status === 401) onUnauthorized?.();
  if (!res.ok) throw await toError(res);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success)
    throw new ApiError(
      res.status,
      'bad_response',
      'The response did not match the expected contract.',
    );
  return parsed.data;
}

/** POSTs JSON with the CSRF header and validates the answer. */
export async function postJson<S extends z.ZodType>(
  path: string,
  body: unknown,
  schema: S,
  csrfToken?: string,
): Promise<z.infer<S>> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...(csrfToken !== undefined ? { 'x-csrf-token': csrfToken } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) throw await toError(res);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new ApiError(res.status, 'bad_response', 'Unexpected response.');
  return parsed.data;
}

/** PUTs JSON with the CSRF header and validates the answer. */
export async function putJson<S extends z.ZodType>(
  path: string,
  body: unknown,
  schema: S,
  csrfToken?: string,
): Promise<z.infer<S>> {
  const res = await fetch(path, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...(csrfToken !== undefined ? { 'x-csrf-token': csrfToken } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  if (res.status === 401) onUnauthorized?.();
  if (!res.ok) throw await toError(res);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new ApiError(res.status, 'bad_response', 'Unexpected response.');
  return parsed.data;
}

/** A readable message for any thrown value. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}
