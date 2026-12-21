import { groupChecks, type DoctorCheck } from '../lib/doctor';
import { IconAlert, IconCheck, IconXCircle } from './icons';

/** One check with its mark and detail. Every value is rendered as text. */
function CheckRow({ check, tone }: { check: DoctorCheck; tone: 'bad' | 'warn' | 'ok' }) {
  const Icon = tone === 'bad' ? IconXCircle : tone === 'warn' ? IconAlert : IconCheck;
  const color = tone === 'bad' ? 'text-bad-fg' : tone === 'warn' ? 'text-warn-fg' : 'text-ok-fg';
  return (
    <li className="flex min-w-0 items-start gap-2 py-1.5 text-[13px]">
      <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden="true" />
      <div className="min-w-0">
        <span className="font-medium break-words">{check.name}</span>
        <span className="sr-only">
          {tone === 'bad' ? ' (failed)' : tone === 'warn' ? ' (warning)' : ' (passed)'}
        </span>
        {check.detail !== undefined && check.detail.trim() !== '' && (
          <p className="text-[12.5px] break-words whitespace-pre-wrap text-muted">{check.detail}</p>
        )}
      </div>
    </li>
  );
}

/**
 * A doctor run's checks, grouped: failed first (red), then warnings (amber), then the passed
 * ones, collapsed by default. Every name and detail is rendered as text.
 */
export function DoctorChecks({
  checks,
  passedOpen = false,
}: {
  checks: readonly DoctorCheck[];
  /** Show the passed checks expanded. */
  passedOpen?: boolean;
}) {
  const g = groupChecks(checks);
  return (
    <div className="flex flex-col gap-3">
      {g.failed.length > 0 && (
        <section
          aria-label="Failed checks"
          className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2"
        >
          <h3 className="label text-bad-fg">Failed · {g.failed.length}</h3>
          <ul className="flex flex-col">
            {g.failed.map((c, i) => (
              <CheckRow key={`${c.name}-${String(i)}`} check={c} tone="bad" />
            ))}
          </ul>
        </section>
      )}
      {g.warnings.length > 0 && (
        <section
          aria-label="Warnings"
          className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2"
        >
          <h3 className="label text-warn-fg">Warnings · {g.warnings.length}</h3>
          <ul className="flex flex-col">
            {g.warnings.map((c, i) => (
              <CheckRow key={`${c.name}-${String(i)}`} check={c} tone="warn" />
            ))}
          </ul>
        </section>
      )}
      {g.passed.length > 0 && (
        <details
          className="group rounded-lg border border-line px-3 py-2"
          open={passedOpen || undefined}
        >
          <summary className="label cursor-pointer list-none text-ok-fg select-none [&::-webkit-details-marker]:hidden">
            Passed · {g.passed.length}
            <span className="ml-2 font-normal text-muted group-open:hidden">show</span>
            <span className="ml-2 hidden font-normal text-muted group-open:inline">hide</span>
          </summary>
          <ul className="flex flex-col">
            {g.passed.map((c, i) => (
              <CheckRow key={`${c.name}-${String(i)}`} check={c} tone="ok" />
            ))}
          </ul>
        </details>
      )}
      {checks.length === 0 && <p className="text-[13px] text-muted">The run reported no checks.</p>}
    </div>
  );
}
