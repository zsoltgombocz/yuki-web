import { isOpenRequest, type AdminRequest, type AdminResult } from './persona';

/*
 * The Doctor page: root runs the same checks as `sudo yukictl doctor` when the owner files a
 * `doctor_run` admin request (contract 2.19.0) and answers with every check and its detail.
 */

/** The yuki-web endpoint that files a `doctor_run` request. */
export const DOCTOR_RUN_PATH = '/admin/doctor/run';

/** The admin action of a doctor run. */
export const DOCTOR_ACTION = 'doctor_run';

/** One check of a run. */
export type DoctorCheck = NonNullable<AdminResult['checks']>[number];

/** A run's checks by outcome: failed first, then warnings, then passed (each in root's order). */
export interface DoctorGroups {
  failed: DoctorCheck[];
  warnings: DoctorCheck[];
  passed: DoctorCheck[];
}

/** Groups a run's checks: a failed check is failed even if it also warns. */
export function groupChecks(checks: readonly DoctorCheck[] | undefined): DoctorGroups {
  const out: DoctorGroups = { failed: [], warnings: [], passed: [] };
  for (const c of checks ?? []) {
    if (!c.ok) out.failed.push(c);
    else if (c.warn === true) out.warnings.push(c);
    else out.passed.push(c);
  }
  return out;
}

/**
 * The newest doctor run that has a result with checks, from the requests list (newest first):
 * what the page shows before anything is re-run.
 */
export function latestDoctorRun(items: readonly AdminRequest[]): AdminRequest | null {
  return items.find((r) => r.action === DOCTOR_ACTION && r.result?.checks !== undefined) ?? null;
}

/** The summary line of a run: root's message, or one built from the groups. */
export function doctorSummary(result: Pick<AdminResult, 'message' | 'checks'>): string {
  if (result.message.trim() !== '') return result.message;
  const g = groupChecks(result.checks);
  return `${String(g.passed.length + g.warnings.length)} passed, ${String(g.failed.length)} failed, ${String(g.warnings.length)} warning(s)`;
}

/** How long an unanswered run blocks a new one (yuki-web refuses another as busy until then). */
export const DOCTOR_BUSY_MS = 15 * 60 * 1000;

/** Whether a doctor run from the list still waits for root (and is recent enough to block). */
export function doctorRunWaiting(items: readonly AdminRequest[], now: number): boolean {
  return items.some((r) => {
    if (r.action !== DOCTOR_ACTION || !isOpenRequest(r)) return false;
    const created = Date.parse(r.createdAt);
    return Number.isFinite(created) && now - created <= DOCTOR_BUSY_MS;
  });
}
