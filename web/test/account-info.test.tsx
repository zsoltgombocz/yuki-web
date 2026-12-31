import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { logFileName, logLinesText } from '../src/lib/log-download';
import { recoveryCodesLeft } from '../src/lib/account-info';
import { AccountSecurityCards } from '../src/pages/account';

const NOW = new Date(2026, 11, 31, 12, 0).getTime();

describe('recovery codes left', () => {
  it('counts what is left of the set made, warning at three or fewer and none', () => {
    expect(recoveryCodesLeft({ recoveryCodesLeft: 7, recoveryCodesTotal: 10 })).toEqual({
      label: '7 of 10 left',
      tone: 'ok',
    });
    expect(recoveryCodesLeft({ recoveryCodesLeft: 3, recoveryCodesTotal: 10 }).tone).toBe('warn');
    expect(recoveryCodesLeft({ recoveryCodesLeft: 0, recoveryCodesTotal: 10 }).tone).toBe('bad');
    expect(recoveryCodesLeft({ recoveryCodesLeft: 0, recoveryCodesTotal: 0 }).label).toBe(
      'none made',
    );
  });
});

describe('the ways to sign in with the account facts', () => {
  it('shows when the password changed, the codes left and Make new recovery codes', () => {
    const html = renderToStaticMarkup(
      <AccountSecurityCards
        onChangeAuthenticator={() => undefined}
        onNewCodes={() => undefined}
        now={NOW}
        info={{
          passwordChangedAt: NOW - 3 * 3_600_000,
          recoveryCodesLeft: 7,
          recoveryCodesTotal: 10,
          recoveryCodesAt: NOW - 3 * 3_600_000,
        }}
      />,
    );
    expect(html).toContain('Changed 3 h ago');
    expect(html).toContain('7 of 10 left');
    expect(html).toContain('Made 3 h ago');
    expect(html).toMatch(/<\/svg>Make new recovery codes<\/button>/);
  });

  it('without the facts or the action, shows neither', () => {
    const html = renderToStaticMarkup(
      <AccountSecurityCards onChangeAuthenticator={() => undefined} />,
    );
    expect(html).not.toMatch(/of \d+ left/);
    expect(html).not.toMatch(/<\/svg>Make new recovery codes<\/button>/);
  });
});

describe('the logs download', () => {
  it('writes the lines oldest first, one JSON object each, and names the file by the time', () => {
    const line = (id: number, time: string) => ({
      id,
      time,
      level: 'info' as const,
      module: 'runner',
      lane: null,
      runId: null,
      eventId: null,
      msg: `line ${String(id)}`,
      fields: {},
    });
    const text = logLinesText([line(2, '2026-12-31T10:00:01Z'), line(1, '2026-12-31T10:00:00Z')]);
    const rows = text.trimEnd().split('\n');
    expect(rows).toHaveLength(2);
    expect(JSON.parse(rows[0] ?? '{}')).toMatchObject({ id: 1, msg: 'line 1' });
    expect(text.endsWith('\n')).toBe(true);
    expect(logLinesText([])).toBe('');
    expect(logFileName(new Date(2026, 11, 31, 8, 5).getTime())).toBe(
      'yuki-logs-2026-12-31-0805.jsonl',
    );
  });
});
