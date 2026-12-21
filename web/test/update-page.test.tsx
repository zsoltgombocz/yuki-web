import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AdminRequest } from '../src/lib/persona';
import { listBehind, RefreshLine } from '../src/pages/update';

const base: AdminRequest = {
  id: 'r1',
  action: 'refresh_releases',
  createdAt: '2026-12-21T07:10:10.000Z',
  status: 'applied',
  summary: {},
  result: {
    id: 'r1',
    action: 'refresh_releases',
    processedAt: '2026-12-21T07:10:12.000Z',
    status: 'applied',
    code: 'ok',
    message: '15 release(s) listed',
  },
  resultError: null,
  hint: null,
};

describe('the release list after an update', () => {
  it('is re-read while it names another release than the running one', () => {
    expect(listBehind(true, '0.12.0', '0.11.0')).toBe(true);
  });
  it('stops once it names the running release, or before the update finished', () => {
    expect(listBehind(true, '0.12.0', '0.12.0')).toBe(false);
    expect(listBehind(false, '0.12.0', '0.11.0')).toBe(false);
    expect(listBehind(true, undefined, '0.11.0')).toBe(false);
  });
});

describe('the release check outcome', () => {
  it('is one quiet line when the check passed', () => {
    const html = renderToStaticMarkup(<RefreshLine request={base} />);
    expect(html).toContain('Checked: 15 release(s) listed');
    expect(html).not.toContain('y-request');
  });
  it('says why when the check failed', () => {
    const html = renderToStaticMarkup(
      <RefreshLine
        request={{
          ...base,
          status: 'failed',
          result: {
            ...base.result,
            status: 'failed',
            message: 'GitHub said 503',
          } as AdminRequest['result'],
        }}
      />,
    );
    expect(html).toContain('The check failed: GitHub said 503');
  });
});
