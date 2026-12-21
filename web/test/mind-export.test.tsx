import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExportStatus } from '../src/components/download';
import { MindExportPanel, panelAlign } from '../src/components/mind-export-panel';
import { ApiError } from '../src/lib/api';
import {
  MIND_EXPORT_NEEDS_CORE,
  mindExportErrorMessage,
  mindExportFileName,
  mindExportHref,
  mindExportPresetOf,
  mindExportPresets,
  mindExportProblem,
  mindExportRange,
} from '../src/lib/mind-export';

const NOW = new Date(2026, 11, 20, 21, 40).getTime();
const noop = (): void => undefined;
// An epoch that started on the local day 2026-12-05.
const EPOCH = new Date(2026, 11, 5, 9, 30).toISOString();

describe('mind export range', () => {
  it('turns the quick picks into local days', () => {
    expect(mindExportRange('today', NOW)).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(mindExportRange('7d', NOW)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(mindExportRange('30d', NOW)).toEqual({ from: '2026-11-21', to: '2026-12-20' });
    expect(mindExportRange('epoch', NOW, EPOCH)).toEqual({ from: '2026-12-05', to: '2026-12-20' });
    // Without an epoch (or a bad time) it falls back to the default week.
    expect(mindExportRange('epoch', NOW, null)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(mindExportRange('epoch', NOW, 'nonsense')).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    // An epoch that "starts" after today never makes the range end after today.
    expect(mindExportRange('epoch', NOW, new Date(2026, 11, 22).toISOString())).toEqual({
      from: '2026-12-20',
      to: '2026-12-20',
    });
  });

  it('offers "This epoch" only with an active epoch and recognises the picks', () => {
    expect(mindExportPresets(null).map((p) => p.value)).toEqual(['today', '7d', '30d', 'custom']);
    expect(mindExportPresets(EPOCH).map((p) => p.label)).toEqual([
      'Today',
      '7 days',
      '30 days',
      'This epoch',
      'Custom',
    ]);
    expect(mindExportPresetOf('2026-12-14', '2026-12-20', NOW, null)).toBe('7d');
    expect(mindExportPresetOf('2026-12-05', '2026-12-20', NOW, EPOCH)).toBe('epoch');
    expect(mindExportPresetOf('2026-12-05', '2026-12-20', NOW, null)).toBe('custom');
    expect(mindExportPresetOf('2026-12-20', '2026-12-20', NOW, EPOCH)).toBe('today');
  });

  it('applies the export rules: days in order, not after today, at most 31', () => {
    const today = '2026-12-20';
    expect(mindExportProblem('2026-12-14', today, today)).toBeNull();
    expect(mindExportProblem('', today, today)).toBe('Pick the first day.');
    expect(mindExportProblem('2026-12-20', '2026-12-19', today)).toBe(
      'The last day is before the first day.',
    );
    expect(mindExportProblem('2026-12-20', '2026-12-21', today)).toBe(
      'The range ends after today.',
    );
    expect(mindExportProblem('2026-10-01', today, today)).toBe('At most 31 days per export.');
  });

  it('builds the download URL and the file name with both days', () => {
    expect(mindExportHref('2026-12-20', '2026-12-20')).toBe('/api/v1/mind/export?from=2026-12-20');
    expect(mindExportHref('2026-12-14', '2026-12-20')).toBe(
      '/api/v1/mind/export?from=2026-12-14&to=2026-12-20',
    );
    expect(mindExportFileName('2026-12-14', '2026-12-20')).toBe(
      'yuki-mind-2026-12-14_2026-12-20.json.gz',
    );
    expect(mindExportFileName('2026-12-20', '2026-12-20')).toBe(
      'yuki-mind-2026-12-20_2026-12-20.json.gz',
    );
  });
});

describe('mind export on an older core', () => {
  it('says which release it needs when the route answers 404', () => {
    expect(mindExportErrorMessage(new ApiError(404, 'not_found', 'not found'))).toBe(
      'needs yuki-core 0.12.0 (contract 2.14.0)',
    );
    expect(mindExportErrorMessage(new ApiError(413, 'too_large', 'shorten the range'))).toBe(
      'shorten the range',
    );
    const html = renderToStaticMarkup(
      <ExportStatus
        state={{ kind: 'failed', message: mindExportErrorMessage(new ApiError(404, 'x', 'y')) }}
        onCancel={noop}
      />,
    );
    expect(html).toContain(MIND_EXPORT_NEEDS_CORE);
  });
});

describe('MindExportPanel', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on the last 7 days with the note on what is included', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const html = renderToStaticMarkup(<MindExportPanel epochStart={EPOCH} />);
    expect(html).toContain('value="2026-12-14"');
    expect(html).toContain('value="2026-12-20"');
    expect(html).toContain('yuki-mind-2026-12-14_2026-12-20.json.gz');
    expect(html).toContain('This epoch');
    expect(html).toContain('itch over time');
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>7 days/);
  });
});

describe('the export panel placement', () => {
  it('hangs from the right edge when it fits to the left of the button', () => {
    expect(panelAlign({ left: 1400, right: 1500 }, 1600)).toBe('right');
  });
  it('hangs from the left edge when the button starts a wrapped row', () => {
    expect(panelAlign({ left: 288, right: 367 }, 1260)).toBe('left');
  });
  it('falls back to the right edge on a screen too narrow for either', () => {
    expect(panelAlign({ left: 100, right: 180 }, 400)).toBe('right');
  });
});
