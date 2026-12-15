/** One Server-Sent Event. */
export interface SseEvent {
  id: string | null;
  event: string;
  data: string;
}

/**
 * An incremental `text/event-stream` parser (WHATWG rules: `field: value` lines, blank line
 * dispatches, `:` comments ignored, multi-line data joined with `\n`).
 */
export interface SseParser {
  /** Feeds a chunk of text; returns the events completed by it. */
  push(chunk: string): SseEvent[];
}

/** Creates an {@link SseParser}. */
export function createSseParser(): SseParser {
  let buffer = '';
  let data: string[] = [];
  let event = '';
  let id: string | null = null;
  let hasData = false;

  const line = (l: string, out: SseEvent[]): void => {
    if (l === '') {
      if (hasData) out.push({ id, event: event === '' ? 'message' : event, data: data.join('\n') });
      data = [];
      event = '';
      hasData = false;
      return;
    }
    if (l.startsWith(':')) return;
    const i = l.indexOf(':');
    const field = i < 0 ? l : l.slice(0, i);
    let value = i < 0 ? '' : l.slice(i + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') {
      data.push(value);
      hasData = true;
    } else if (field === 'event') event = value;
    else if (field === 'id' && !value.includes('\0')) id = value;
  };

  return {
    push(chunk) {
      buffer += chunk;
      const out: SseEvent[] = [];
      for (;;) {
        const m = /\r\n|\r|\n/.exec(buffer);
        if (m === null) break;
        // A lone \r at the end may be the first half of \r\n: wait for more.
        if (m[0] === '\r' && m.index === buffer.length - 1) break;
        line(buffer.slice(0, m.index), out);
        buffer = buffer.slice(m.index + m[0].length);
      }
      return out;
    },
  };
}

/** Why a stream ended. */
export type StreamEnd =
  | { kind: 'aborted' }
  | { kind: 'closed' }
  | { kind: 'error'; status: number | null; message: string };

/**
 * Reads an SSE endpoint with fetch (EventSource cannot be aborted cleanly and offers no status).
 * Same-origin: the session cookie authenticates; the bearer token stays on the server.
 */
export async function readSse(
  url: string,
  opts: {
    lastEventId?: string | null;
    signal: AbortSignal;
    onEvent: (e: SseEvent) => void;
    onOpen?: () => void;
  },
): Promise<StreamEnd> {
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        accept: 'text/event-stream',
        ...(opts.lastEventId !== undefined && opts.lastEventId !== null
          ? { 'last-event-id': opts.lastEventId }
          : {}),
      },
      signal: opts.signal,
    });
  } catch (e) {
    if (opts.signal.aborted) return { kind: 'aborted' };
    return {
      kind: 'error',
      status: null,
      message: e instanceof Error ? e.message : 'network error',
    };
  }
  if (!res.ok || res.body === null) {
    return { kind: 'error', status: res.status, message: `status ${res.status}` };
  }
  opts.onOpen?.();
  const parser = createSseParser();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { kind: 'closed' };
      for (const ev of parser.push(value)) opts.onEvent(ev);
    }
  } catch (e) {
    if (opts.signal.aborted) return { kind: 'aborted' };
    return {
      kind: 'error',
      status: null,
      message: e instanceof Error ? e.message : 'stream error',
    };
  }
}
