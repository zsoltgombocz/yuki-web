import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MindPulse } from '../src/components/mind-pulse';
import { facingShare, webSlotLine, type WebSlot } from '../src/lib/mind-pulse';

const NOW = new Date(2026, 11, 21, 12, 20).getTime();
const at = (h: number) => new Date(2026, 11, 21, h, 0).toISOString();
const slot = (over: Partial<WebSlot>): WebSlot => ({
  free: false,
  reason: 'used',
  usedToday: 3,
  perDay: 10,
  nextAt: at(13),
  queued: null,
  ...over,
});

describe('the Mind page pulse', () => {
  it('says whether she can read on the web this hour, what has the hour and when the next opens', () => {
    expect(webSlotLine(slot({ free: true, reason: 'free', nextAt: null }), NOW)).toEqual({
      tone: 'ok',
      text: 'Web open this hour',
    });
    expect(
      webSlotLine(
        slot({
          used: { by: 'mind', kind: 'research', title: 'Tides', at: at(12), status: 'running' },
        }),
        NOW,
      ).text,
    ).toBe('This hour: reading “Tides” now · next 13:00');
    expect(
      webSlotLine(
        slot({ reason: 'daily_cap', nextAt: new Date(2026, 11, 22, 6).toISOString() }),
        NOW,
      ).text,
    ).toBe("Today's web hours are used · next tomorrow 06:00");
  });

  it('shows the outward and inward share of the day’s thoughts', () => {
    expect(facingShare({ outward: 7, inward: 3, unknown: 5 })).toEqual({
      outward: 70,
      inward: 30,
      total: 10,
    });
    expect(facingShare({ outward: 0, inward: 0, unknown: 4 }).total).toBe(0);
    const html = renderToStaticMarkup(
      <MindPulse
        mind={{
          webSlot: slot({ queued: { id: 'N1', title: 'Lighthouses' } }),
          facing: { outward: 7, inward: 3, unknown: 0 },
        }}
        now={NOW}
      />,
    );
    expect(html).toContain('3/10 web hours today');
    expect(html).toContain('planned: “Lighthouses”');
    expect(html).toContain('70% outward · 30% inward');
    expect(renderToStaticMarkup(<MindPulse mind={undefined} now={NOW} />)).toBe('');
  });
});
