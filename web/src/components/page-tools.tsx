import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { RANGE_OPTIONS, presetRange, rangePreset, type RangePreset } from '../lib/date-range';
import { topBarTools } from '../lib/nav';
import { useNow } from '../lib/shell-data';
import { SearchBox, Select } from './kit/controls';

/*
 * A page's own search and date range, above its content (History, Heartbeats). Both live in the
 * address (`q`, `from`, `to`), so a link keeps them.
 */

function DateRange() {
  const [params, setParams] = useSearchParams();
  const now = useNow(60_000);
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const preset = rangePreset(from, to, now);
  const [custom, setCustom] = useState(false);
  const set = (patch: Record<string, string>): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };
  const showCustom = custom || preset === 'custom';
  return (
    <div className="hidden items-center gap-1.5 md:flex">
      <Select<RangePreset>
        label="Date range"
        value={showCustom ? 'custom' : preset}
        options={RANGE_OPTIONS}
        onChange={(v) => {
          if (v === 'custom') {
            setCustom(true);
            return;
          }
          setCustom(false);
          set(presetRange(v, now));
        }}
      />
      {showCustom && (
        <>
          <input
            type="date"
            aria-label="From day"
            className="y-control px-2"
            value={from}
            onChange={(e) => {
              set({ from: e.target.value });
            }}
          />
          <span className="text-subtle">–</span>
          <input
            type="date"
            aria-label="To day"
            className="y-control px-2"
            value={to}
            onChange={(e) => {
              set({ to: e.target.value });
            }}
          />
        </>
      )}
    </div>
  );
}

function PageSearch() {
  const [params, setParams] = useSearchParams();
  return (
    <SearchBox
      label="Search this page"
      placeholder="Search this page…"
      value={params.get('q') ?? ''}
      className="w-64"
      onChange={(v) => {
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (v === '') next.delete('q');
            else next.set('q', v);
            return next;
          },
          { replace: true },
        );
      }}
    />
  );
}

/** The page's own search and date range, above its content (History, Heartbeats). */
export function PageTools() {
  const location = useLocation();
  const tools = topBarTools(location.pathname);
  if (!tools.search && !tools.dates) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
      {tools.search && <PageSearch />}
      {tools.dates && <DateRange />}
    </div>
  );
}
