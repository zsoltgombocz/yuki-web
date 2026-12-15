import { useState } from 'react';
import { Card, Field, PageHeader } from '../components/ui';
import { withQuery } from '../lib/api';
import { browserClock } from '../lib/clock';
import { localDay } from '../lib/format';

/** The daemon's limit on one export (observability.api.export_max_days). */
const MAX_DAYS = 31;

/** Days between two `YYYY-MM-DD` dates, inclusive. */
export function inclusiveDays(from: string, to: string): number {
  const a = Date.UTC(
    Number(from.slice(0, 4)),
    Number(from.slice(5, 7)) - 1,
    Number(from.slice(8, 10)),
  );
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Download a day or a range of days as one gzip JSON document. */
export function ExportPage() {
  const today = localDay(new Date(browserClock.now()));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [traces, setTraces] = useState(false);
  const days = from !== '' && to !== '' ? inclusiveDays(from, to) : 0;
  const problem =
    from === ''
      ? 'Pick the first day.'
      : days < 1
        ? 'The last day is before the first day.'
        : days > MAX_DAYS
          ? `At most ${MAX_DAYS} days per export.`
          : null;
  const href = withQuery('/api/v1/export', {
    from,
    to: to === from ? undefined : to,
    traces: traces ? 'true' : undefined,
  });

  return (
    <>
      <PageHeader
        title="Export"
        description="A day or a range of local days as one gzip JSON file: activity log, runs, logs, outreach decisions, messages, memories and costs."
      />
      <Card className="max-w-xl">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            <Field label="First day">
              <input
                type="date"
                value={from}
                max={today}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
                required
              />
            </Field>
            <Field label="Last day">
              <input
                type="date"
                value={to}
                max={today}
                onChange={(e) => {
                  setTo(e.target.value);
                }}
                required
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn px-2 py-1 text-xs"
              onClick={() => {
                setFrom(today);
                setTo(today);
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="btn px-2 py-1 text-xs"
              onClick={() => {
                setFrom(localDay(new Date(browserClock.now() - 6 * 86_400_000)));
                setTo(today);
              }}
            >
              Last 7 days
            </button>
            <button
              type="button"
              className="btn px-2 py-1 text-xs"
              onClick={() => {
                setFrom(localDay(new Date(browserClock.now() - 30 * 86_400_000)));
                setTo(today);
              }}
            >
              Last 31 days
            </button>
          </div>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={traces}
              onChange={(e) => {
                setTraces(e.target.checked);
              }}
            />
            <span>
              Include run traces
              <span className="block text-xs text-zinc-500">
                Private content (full prompts, DMs) and much larger files.
              </span>
            </span>
          </label>
          {problem !== null ? (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {problem}
            </p>
          ) : (
            <p className="text-zinc-500">
              {days === 1 ? '1 day' : `${days} days`}
              {traces ? ', with traces' : ''}.
            </p>
          )}
          <div>
            {problem === null ? (
              <a className="btn btn-primary" href={href} download>
                Download export
              </a>
            ) : (
              <button type="button" className="btn btn-primary" disabled>
                Download export
              </button>
            )}
          </div>
        </div>
      </Card>
    </>
  );
}
