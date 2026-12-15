import { z } from 'zod';
import type { Clock } from './clock.js';
import type { Logger } from './logger.js';
import { err, ok, type Result } from './result.js';

/** How often the core's contract version is checked while it is compatible. */
export const CONTRACT_CHECK_INTERVAL_MS = 60_000;
/**
 * How often it is checked while the core is unreachable or incompatible: a core restarted or
 * updated just after yuki-web started is noticed within seconds, not after a minute.
 */
export const CONTRACT_RECHECK_INTERVAL_MS = 5_000;

type Version = [number, number, number];

function parseVersion(v: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  if (m === null) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function cmp(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Whether `version` satisfies a caret range (`^x.y.z`, npm semantics: same leftmost non-zero
 * part, not lower). Only caret ranges and exact versions are supported; anything else is false.
 */
export function satisfiesRange(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (v === null) return false;
  const r = range.trim();
  if (!r.startsWith('^')) {
    const exact = parseVersion(r);
    return exact !== null && cmp(v, exact) === 0;
  }
  const base = parseVersion(r.slice(1));
  if (base === null || cmp(v, base) < 0) return false;
  const [M, m] = base;
  if (M > 0) return v[0] === M;
  if (m > 0) return v[0] === 0 && v[1] === m;
  return cmp(v, base) === 0;
}

/** What the server knows about the core it talks to. */
export interface ContractState {
  /** The core's contract version, or null while it has not been read. */
  coreContract: string | null;
  /** The range this yuki-web supports (package.json `yukiContract`). */
  supports: string;
  /** True when the core's version is known and inside the range. */
  compatible: boolean;
  /** True when the core is known to be outside the range: only the error page is served. */
  blocked: boolean;
  /** The last read failure, or null. */
  lastError: string | null;
}

/** Periodic contract check against `GET {API}/api/v1/status`. */
export interface ContractMonitor {
  state(): ContractState;
  /** Reads the status once now. */
  check(): Promise<void>;
  /**
   * Checks now and then every {@link CONTRACT_CHECK_INTERVAL_MS}, or every
   * {@link CONTRACT_RECHECK_INTERVAL_MS} while the core is unreachable or incompatible.
   */
  start(): void;
  stop(): void;
}

/** Reads the core's contract version; a failure is an expected result (core down). */
export type StatusReader = () => Promise<Result<string, string>>;

const statusSchema = z.object({ contractVersion: z.string() });

/**
 * A {@link StatusReader} that calls the API with the bearer token.
 * @param fetchFn injected `fetch`
 */
export function createStatusReader(deps: {
  apiUrl: string;
  apiToken: string;
  fetchFn: typeof fetch;
  timeoutMs?: number;
}): StatusReader {
  return async () => {
    try {
      const res = await deps.fetchFn(`${deps.apiUrl}/api/v1/status`, {
        headers: { authorization: `Bearer ${deps.apiToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000),
      });
      if (!res.ok) return err(`status ${res.status}`);
      const parsed = statusSchema.safeParse(await res.json());
      if (!parsed.success) return err('status response without contractVersion');
      return ok(parsed.data.contractVersion);
    } catch (e) {
      return err(e instanceof Error ? e.message : 'request failed');
    }
  };
}

/** The message for an incompatible core (journal and error page). */
export function incompatibleMessage(coreContract: string, supports: string): string {
  return `yuki-core contract ${coreContract}, this yuki-web supports ${supports}: update yuki-web`;
}

/** Creates a {@link ContractMonitor}. */
export function createContractMonitor(deps: {
  clock: Clock;
  logger: Logger;
  supports: string;
  read: StatusReader;
}): ContractMonitor {
  const { clock, logger, supports } = deps;
  let current: ContractState = {
    coreContract: null,
    supports,
    compatible: false,
    blocked: false,
    lastError: null,
  };
  let cancel: (() => void) | null = null;
  let running = false;

  const check = async (): Promise<void> => {
    const res = await deps.read();
    if (!res.ok) {
      if (current.lastError !== res.error) {
        logger.warn('cannot read yuki-core status', { error: res.error });
      }
      current = { ...current, lastError: res.error };
      return;
    }
    const compatible = satisfiesRange(res.value, supports);
    if (!compatible && (current.coreContract !== res.value || !current.blocked)) {
      logger.error(incompatibleMessage(res.value, supports), {
        coreContract: res.value,
        supports,
      });
    } else if (compatible && current.coreContract !== res.value) {
      logger.info('yuki-core contract compatible', { coreContract: res.value, supports });
    }
    current = {
      coreContract: res.value,
      supports,
      compatible,
      blocked: !compatible,
      lastError: null,
    };
  };

  const loop = (): void => {
    if (!running) return;
    void check().finally(() => {
      if (running)
        cancel = clock.setTimer(
          loop,
          current.compatible ? CONTRACT_CHECK_INTERVAL_MS : CONTRACT_RECHECK_INTERVAL_MS,
        );
    });
  };

  return {
    state: () => current,
    check,
    start() {
      if (running) return;
      running = true;
      loop();
    },
    stop() {
      running = false;
      cancel?.();
      cancel = null;
    },
  };
}
