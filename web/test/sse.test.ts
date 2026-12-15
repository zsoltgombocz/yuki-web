import { describe, expect, it } from 'vitest';
import { createSseParser } from '../src/lib/sse';

describe('SSE parser', () => {
  it('parses the log stream format with comments, ids and event names', () => {
    const p = createSseParser();
    const events = p.push(': connected\n\nid: 1042\nevent: log\ndata: {"id":1042}\n\n: ping\n\n');
    expect(events).toEqual([{ id: '1042', event: 'log', data: '{"id":1042}' }]);
  });

  it('handles chunks split anywhere, CRLF and multi-line data', () => {
    const p = createSseParser();
    const text = 'id: 1\r\nevent: log\r\ndata: a\r\ndata: b\r\n\r\nid: 2\ndata: c\n\n';
    const out = [];
    for (const ch of text) out.push(...p.push(ch));
    expect(out).toEqual([
      { id: '1', event: 'log', data: 'a\nb' },
      { id: '2', event: 'message', data: 'c' },
    ]);
  });

  it('keeps the last id for later events and ignores events without data', () => {
    const p = createSseParser();
    expect(p.push('id: 7\n\n')).toEqual([]);
    expect(p.push('data: x\n\n')).toEqual([{ id: '7', event: 'message', data: 'x' }]);
  });
});
