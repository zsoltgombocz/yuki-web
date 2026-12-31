/*
 * The Logs page's Download: the lines the page shows (already redacted by yuki-core), one JSON
 * object per line, built in the browser. Nothing is asked of the server again.
 */
import type { LogEvent } from './schemas';

/** The file's text: one log line as JSON per line, oldest first, ending with a newline. */
export function logLinesText(items: readonly LogEvent[]): string {
  const oldestFirst = [...items].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
  return oldestFirst.map((e) => JSON.stringify(e)).join('\n') + (items.length > 0 ? '\n' : '');
}

/** The file's name, from the time it is saved (local time): `yuki-logs-2026-12-31-0815.jsonl`. */
export function logFileName(nowMs: number): string {
  const d = new Date(nowMs);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `yuki-logs-${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.jsonl`;
}
