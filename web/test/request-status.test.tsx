import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RequestStatusBanner } from '../src/components/request-status';

describe('the request status line', () => {
  it('lets the time wrap under the text in a narrow card instead of squeezing the text', () => {
    const html = renderToStaticMarkup(
      <RequestStatusBanner
        request={{
          action: 'promise_drop',
          status: 'pending',
          result: null,
          resultError: null,
          hint: null,
        }}
        aside="Promise dropped · Dec 21, 2026, 12:50:11"
      />,
    );
    // The row wraps, the text keeps a minimum width, and the time may shrink and wrap.
    expect(html).toContain('class="y-request flex-wrap"');
    expect(html).toContain('min-w-[10rem] flex-1');
    expect(html).not.toContain('shrink-0 text-[12px]');
  });
});
