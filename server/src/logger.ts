import type { Clock } from './clock.js';

/** Log levels, lowest first. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = { debug: 20, info: 30, warn: 40, error: 50 };

/** Structured fields attached to a log line. */
export type LogFields = Record<string, unknown>;

/** JSON-lines logger. Secret-looking keys are always redacted. */
export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds `fields` to every line. */
  child(fields: LogFields): Logger;
}

/** Dependencies of {@link createLogger}. */
export interface LoggerDeps {
  clock: Clock;
  /** Receives one JSON line (with a trailing newline). */
  write: (line: string) => void;
  level?: LogLevel;
}

/**
 * Keys whose values never reach a log line: tokens, passwords, cookies, auth headers,
 * secrets and request bodies.
 */
const SECRET_KEY = /token|password|passwd|secret|cookie|authorization|^body$|recovery|totp/i;

/** Replaces the values of secret-looking keys (recursively) with `[redacted]`. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Creates a JSON-lines {@link Logger}. */
export function createLogger(deps: LoggerDeps, base: LogFields = {}): Logger {
  const min = LEVELS[deps.level ?? 'info'];
  const emit = (level: LogLevel, msg: string, fields?: LogFields): void => {
    if (LEVELS[level] < min) return;
    const line = {
      time: new Date(deps.clock.now()).toISOString(),
      level,
      msg,
      ...(redact({ ...base, ...fields }) as LogFields),
    };
    let text: string;
    try {
      text = JSON.stringify(line);
    } catch {
      text = JSON.stringify({ time: line.time, level, msg, logError: 'unserializable fields' });
    }
    deps.write(`${text}\n`);
  };
  return {
    debug: (m, f) => {
      emit('debug', m, f);
    },
    info: (m, f) => {
      emit('info', m, f);
    },
    warn: (m, f) => {
      emit('warn', m, f);
    },
    error: (m, f) => {
      emit('error', m, f);
    },
    child: (fields) => createLogger(deps, { ...base, ...fields }),
  };
}
