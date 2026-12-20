/*
 * Small charts drawn with SVG attributes only (the CSP allows no inline styles): a sparkline, a
 * ring, a stacked balance bar and a week of bars. Colours come from classes in theme.css.
 */

/** Polyline points for values scaled into a `w`×`h` box (a flat line for no variation). */
export function sparkPoints(values: readonly number[], w: number, h: number, pad = 2): string {
  if (values.length === 0) return '';
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min;
  const step = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = pad + i * step;
      const y = span === 0 ? h / 2 : pad + (1 - (v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** A sparkline with a soft area and a dot on the last value. */
export function Sparkline({
  values,
  tone,
  label,
}: {
  values: readonly number[];
  tone?: 'warn' | 'bad';
  label: string;
}) {
  const w = 64;
  const h = 26;
  const pts = sparkPoints(values, w, h);
  if (pts === '') return null;
  const last = pts.split(' ').at(-1)?.split(',') ?? [];
  const first = pts.split(' ')[0]?.split(',') ?? [];
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="y-spark h-[26px] w-16 shrink-0"
      data-tone={tone}
      role="img"
      aria-label={label}
    >
      <path
        className="y-spark-area"
        d={`M${first[0] ?? 0},${h} L${pts.replace(/ /g, ' L')} L${last[0] ?? w},${h} Z`}
      />
      <polyline className="y-spark-line" points={pts} />
      <circle className="y-spark-dot" cx={last[0]} cy={last[1]} r="2" />
    </svg>
  );
}

/** A ring showing `value` of `max` (today's spend against the budget). */
export function Ring({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const r = 14;
  const c = 2 * Math.PI * r;
  const tone = ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : undefined;
  return (
    <svg
      viewBox="0 0 36 36"
      className="y-ring size-10 shrink-0"
      data-tone={tone}
      role="img"
      aria-label={label}
    >
      <circle className="y-ring-track" cx="18" cy="18" r={r} strokeWidth="4" />
      <circle
        className="y-ring-value"
        cx="18"
        cy="18"
        r={r}
        strokeWidth="4"
        strokeDasharray={`${(ratio * c).toFixed(2)} ${c.toFixed(2)}`}
        transform="rotate(-90 18 18)"
      />
    </svg>
  );
}

/**
 * A thin horizontal meter: `fill` (0–1) of the track, violet when fine, amber when `warn`, red when
 * `bad` (the inner-life spend against its cap).
 */
export function Meter({
  fill,
  tone,
  label,
}: {
  fill: number;
  tone: 'ok' | 'warn' | 'bad';
  label: string;
}) {
  const w = Math.max(0, Math.min(1, fill)) * 100;
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="y-meter h-1.5 w-full"
      data-tone={tone}
      role="img"
      aria-label={label}
    >
      <rect className="y-share-track" x="0" y="0" width="100" height="6" rx="3" />
      {w > 0 && (
        <rect className="y-meter-value" x="0" y="0" width={Math.max(2, w)} height="6" rx="3" />
      )}
    </svg>
  );
}

/** One part of a {@link BalanceBar}. */
export interface BalancePart {
  key: string;
  value: number;
  /** A class from theme.css (`y-fill-promise`, …). */
  fill: string;
  label: string;
}

/** A thin stacked bar of parts (heartbeats by kind). */
export function BalanceBar({ parts, label }: { parts: readonly BalancePart[]; label: string }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  let x = 0;
  return (
    <svg
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className="h-1 w-full"
      role="img"
      aria-label={label}
    >
      {total === 0 ? (
        <rect className="y-bar-track" x="0" y="0" width="100" height="4" rx="2" />
      ) : (
        parts.map((p) => {
          const w = (Math.max(0, p.value) / total) * 100;
          const el = (
            <rect
              key={p.key}
              className={p.fill}
              x={x + 0.6}
              y="0"
              width={Math.max(0, w - 1.2)}
              height="4"
              rx="2"
            >
              <title>{`${p.label}: ${p.value}`}</title>
            </rect>
          );
          x += w;
          return el;
        })
      )}
    </svg>
  );
}

/** One bar of a {@link Bars} chart. */
export interface BarDatum {
  key: string;
  value: number;
  label: string;
  title: string;
  current?: boolean;
}

/** A row of vertical bars with labels under them (spend per day of the week). */
export function Bars({ data, label }: { data: readonly BarDatum[]; label: string }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  const n = Math.max(1, data.length);
  const slot = 100 / n;
  return (
    <div>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-16 w-full"
        role="img"
        aria-label={label}
      >
        {data.map((d, i) => {
          const h = max > 0 ? Math.max(1, (d.value / max) * 38) : 1;
          return (
            <rect
              key={d.key}
              className="y-bar"
              data-current={d.current === true ? 'true' : undefined}
              x={i * slot + slot * 0.12}
              y={40 - h}
              width={slot * 0.76}
              height={h}
              rx="1.2"
            >
              <title>{d.title}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-1 flex text-[10.5px] text-muted">
        {data.map((d) => (
          <span key={d.key} className="flex-1 text-center">
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}
