import { groupChecks, type DoctorCheck } from '../lib/doctor';
import { StatusBadge } from './kit/status-badge';

/** One check that needs fixing: its name, a problem or warning badge and its detail (as text). */
function FixRow({ check, tone }: { check: DoctorCheck; tone: 'bad' | 'warn' }) {
  return (
    <li className="y-row">
      <div className="y-rt">
        <span className="y-t">{check.name}</span>
        <StatusBadge tone={tone} label={tone === 'bad' ? 'problem' : 'warning'} />
      </div>
      {check.detail !== undefined && check.detail.trim() !== '' && (
        <p className="y-m break-words whitespace-pre-wrap">{check.detail}</p>
      )}
    </li>
  );
}

/** One passed check in a tight row. */
function PassedRow({ check }: { check: DoctorCheck }) {
  return (
    <li className="y-row" data-tight="true">
      <div className="y-rt">
        <span className="break-words">{check.name}</span>
        <StatusBadge tone="ok" label="passed" />
      </div>
      {check.detail !== undefined && check.detail.trim() !== '' && (
        <p className="y-d break-words whitespace-pre-wrap">{check.detail}</p>
      )}
    </li>
  );
}

/**
 * A doctor run's checks, after the design: **Fix this** (what failed, then the warnings, each with
 * its detail) and **Passed**, folded by default. Every name and detail is rendered as text.
 */
export function DoctorChecks({
  checks,
  passedOpen = false,
  headingLevel = 'h3',
}: {
  checks: readonly DoctorCheck[];
  /** Show the passed checks expanded. */
  passedOpen?: boolean;
  /** The headings' level (h2 on the Doctor page, h3 inside a request's details). */
  headingLevel?: 'h2' | 'h3';
}) {
  const g = groupChecks(checks);
  const H = headingLevel;
  const fix = g.failed.length + g.warnings.length;
  return (
    <div className="flex flex-col gap-5">
      {fix > 0 && (
        <section className="y-sec" aria-label="Fix this">
          <H className="y-h2">
            Fix this <span className="y-h2-n">{fix}</span>
          </H>
          <ul className="y-card">
            {g.failed.map((c, i) => (
              <FixRow key={`f-${c.name}-${String(i)}`} check={c} tone="bad" />
            ))}
            {g.warnings.map((c, i) => (
              <FixRow key={`w-${c.name}-${String(i)}`} check={c} tone="warn" />
            ))}
          </ul>
        </section>
      )}
      {g.passed.length > 0 && (
        <details className="y-card y-fold" open={passedOpen || undefined}>
          <summary>
            Passed <span className="y-h2-n">{g.passed.length}</span>
          </summary>
          <ul className="border-t border-line">
            {g.passed.map((c, i) => (
              <PassedRow key={`${c.name}-${String(i)}`} check={c} />
            ))}
          </ul>
        </details>
      )}
      {checks.length === 0 && <p className="y-m">The run reported no checks.</p>}
    </div>
  );
}
