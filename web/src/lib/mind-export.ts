import { ApiError, errorMessage, withQuery } from './api';
import { exportProblem } from './export';
import { localDay } from './format';

/*
 * The mind export: what her mind did in a range of local days, from yuki-core's
 * `GET /api/v1/mind/export` (one gzip JSON document, contract 2.14.0), downloaded through the proxy
 * like the Export page's file. An older core answers 404: the panel then says which release it
 * needs.
 */

/** The release that brought the mind export. */
export const MIND_EXPORT_MIN_CORE = 'yuki-core 0.12.0 (contract 2.14.0)';

/** What the panel says on a core without the route. */
export const MIND_EXPORT_NEEDS_CORE = `needs ${MIND_EXPORT_MIN_CORE}`;

/** The quick picks of the mind export. `epoch` is offered only when a persona epoch is active. */
export type MindExportPreset = 'today' | '7d' | '30d' | 'epoch' | 'custom';

/** The quick picks in order; `epoch` only with an active epoch. */
export function mindExportPresets(
  epochStart: string | null,
): readonly { value: MindExportPreset; label: string }[] {
  return [
    { value: 'today', label: 'Today' },
    { value: '7d', label: '7 days' },
    { value: '30d', label: '30 days' },
    ...(epochStart !== null ? [{ value: 'epoch' as const, label: 'This epoch' }] : []),
    { value: 'custom', label: 'Custom' },
  ];
}

function dayMinus(now: number, days: number): string {
  const d = new Date(now);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - days));
}

/**
 * The first and last day of a preset. `epoch` runs from the local day the active epoch started
 * (an ISO time) to today; without an epoch it falls back to the last 7 days.
 */
export function mindExportRange(
  preset: Exclude<MindExportPreset, 'custom'>,
  now: number,
  epochStart: string | null = null,
): { from: string; to: string } {
  const today = dayMinus(now, 0);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: dayMinus(now, 6), to: today };
    case '30d':
      return { from: dayMinus(now, 29), to: today };
    case 'epoch': {
      const start = epochStart !== null ? Date.parse(epochStart) : Number.NaN;
      if (Number.isNaN(start)) return { from: dayMinus(now, 6), to: today };
      const first = localDay(new Date(start));
      return { from: first > today ? today : first, to: today };
    }
  }
}

/** Which preset a range is (the epoch only when it differs from the others), or `custom`. */
export function mindExportPresetOf(
  from: string,
  to: string,
  now: number,
  epochStart: string | null,
): MindExportPreset {
  for (const p of ['today', '7d', '30d'] as const) {
    const r = mindExportRange(p, now);
    if (r.from === from && r.to === to) return p;
  }
  if (epochStart !== null) {
    const r = mindExportRange('epoch', now, epochStart);
    if (r.from === from && r.to === to) return 'epoch';
  }
  return 'custom';
}

/** What is wrong with a range, or null (the same rules as the Export page). */
export function mindExportProblem(from: string, to: string, today: string): string | null {
  return exportProblem(from, to, today);
}

/** The proxy URL of a mind export. */
export function mindExportHref(from: string, to: string): string {
  return withQuery('/api/v1/mind/export', { from, to: to === from ? undefined : to });
}

/** The file name: `yuki-mind-2026-12-14_2026-12-20.json.gz` (both days, also for one day). */
export function mindExportFileName(from: string, to: string): string {
  return `yuki-mind-${from}_${to === '' ? from : to}.json.gz`;
}

/** The message of a failed download: an older core (404) gets the release it needs. */
export function mindExportErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return MIND_EXPORT_NEEDS_CORE;
  return errorMessage(e);
}
