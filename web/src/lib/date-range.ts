import { localDay } from './format';

/*
 * The top bar's date range: presets ("Today", "Last 7 days", …) that set the page's `from`/`to`
 * URL filters (local days, both inclusive), and a custom range.
 */

export type RangePreset = 'any' | 'today' | '7d' | '30d' | 'custom';

export const RANGE_OPTIONS: readonly { value: RangePreset; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

function dayMinus(now: number, days: number): string {
  const d = new Date(now);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - days));
}

/** The `from`/`to` days of a preset (empty strings clear them). */
export function presetRange(preset: RangePreset, now: number): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: dayMinus(now, 0), to: '' };
    case '7d':
      return { from: dayMinus(now, 6), to: '' };
    case '30d':
      return { from: dayMinus(now, 29), to: '' };
    default:
      return { from: '', to: '' };
  }
}

/** Which preset a `from`/`to` pair is, or `custom`. */
export function rangePreset(from: string, to: string, now: number): RangePreset {
  if (from === '' && to === '') return 'any';
  const today = dayMinus(now, 0);
  if (to !== '' && to !== today) return 'custom';
  if (from === dayMinus(now, 0)) return 'today';
  if (from === dayMinus(now, 6)) return '7d';
  if (from === dayMinus(now, 29)) return '30d';
  return 'custom';
}
