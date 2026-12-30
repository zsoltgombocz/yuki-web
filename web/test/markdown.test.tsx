import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown, safeHref } from '../src/components/markdown';
import { ReleaseItem } from '../src/pages/update';

const render = (source: string): string => renderToStaticMarkup(<Markdown source={source} />);

/** Elements the renderer may emit. */
const ALLOWED = new Set([
  'a',
  'blockquote',
  'br',
  'code',
  'div',
  'em',
  'h3',
  'h4',
  'hr',
  'li',
  'ol',
  'p',
  'pre',
  'span',
  'strong',
  'ul',
]);

/** Every tag with its attributes (React writes `name="value"` with values escaped). */
function tags(html: string): { name: string; attrs: Record<string, string> }[] {
  return [
    ...html.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*\/?>/g),
  ].map((m) => ({
    name: (m[1] ?? '').toLowerCase(),
    attrs: Object.fromEntries(
      [...(m[2] ?? '').matchAll(/\s+([^\s"'>/=]+)(?:="([^"]*)")?/g)].map((a) => [
        (a[1] ?? '').toLowerCase(),
        a[2] ?? '',
      ]),
    ),
  }));
}

/** Only known elements, no handlers or styles, links only to absolute https/http URLs. */
function expectSafe(html: string): void {
  const all = tags(html);
  expect(all.length).toBe((html.match(/<[a-zA-Z]/g) ?? []).length);
  for (const t of all) {
    expect(ALLOWED.has(t.name), `unexpected <${t.name}>`).toBe(true);
    for (const [name, value] of Object.entries(t.attrs)) {
      expect(name.startsWith('on'), name).toBe(false);
      expect(['style', 'src', 'srcdoc', 'xlink:href', 'action', 'formaction']).not.toContain(name);
      if (name === 'href') {
        expect(value).toMatch(/^https?:\/\//);
        expect(t.attrs.rel).toBe('noopener noreferrer nofollow');
        expect(t.attrs.target).toBe('_blank');
      }
    }
  }
}

const HOSTILE = [
  '<script>alert("xss")</script>',
  '<img src=x onerror=alert(1)>',
  '[click](javascript:alert(1))',
  '[click](JaVaScRiPt:alert(1))',
  '[click]( javascript:alert(1) )',
  '[data](data:text/html;base64,PHNjcmlwdD4=)',
  '[rel](/admin/update)',
  '[proto](//evil.example/x)',
  '[creds](https://user:pw@evil.example/)',
  '![img](https://evil.example/pixel.png)',
  '<a href="javascript:alert(1)">link</a>',
  '<iframe src="https://evil.example/"></iframe>',
  '<style>body{display:none}</style>',
  '"><svg onload=alert(1)>',
  '<details open ontoggle=alert(1)>',
  '<https://ok.example/"onmouseover="alert(1)>',
  'javascript:alert(document.cookie)',
  '```\n<script>alert(1)</script>\n```',
  '`<b onmouseover=alert(1)>`',
  '> <img src=x onerror=alert(1)>\n> > [x](javascript:alert(1))',
  '- <b>item</b>\n- [x](vbscript:msgbox(1))',
  `${'['.repeat(200)}x${']'.repeat(200)}`,
  `${'*'.repeat(500)}x`,
  `${'> '.repeat(100)}deep`,
];

describe('Markdown (release notes)', () => {
  it.each(HOSTILE)('renders %j inert', (source) => {
    const html = render(source);
    expectSafe(html);
    expect(html).not.toMatch(/<(script|img|iframe|style|svg|a href="javascript)/i);
  });

  it('keeps raw HTML visible as text', () => {
    const html = render('Hello <script>alert("x")</script> <b>bold</b>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });

  it('renders unsafe links as their text only', () => {
    const html = render('[click me](javascript:alert(1)) and [home](/admin)');
    expect(html).toContain('click me');
    expect(html).toContain('home');
    expect(html).not.toContain('href');
  });

  it('renders safe links with rel and target', () => {
    const html = render(
      'See [the PR](https://github.com/example/repo/pull/1), <https://example.com/a> and https://example.com/b.',
    );
    expectSafe(html);
    expect(
      tags(html)
        .filter((t) => t.name === 'a')
        .map((t) => t.attrs.href),
    ).toEqual([
      'https://github.com/example/repo/pull/1',
      'https://example.com/a',
      'https://example.com/b',
    ]);
    // The full stop after a bare URL is not part of it.
    expect(html).toContain('https://example.com/b</a>.');
  });

  it('renders the usual release-note structure', () => {
    const html = render(
      [
        '## [0.3.0] - 2026-12-15',
        '',
        '### Added',
        '',
        '- **Update button** in the web: _one click_ (`yukictl update`)',
        '- Second item',
        '  continued',
        '',
        '1. first',
        '2. second',
        '',
        '```sh',
        'sudo yukictl update',
        '```',
        '',
        '---',
        '> quoted',
        'snake_case_names stay as they are',
      ].join('\n'),
    );
    expectSafe(html);
    expect(html).toContain('<h3');
    expect(html).toContain('<h4');
    expect(html).toContain('<strong>Update button</strong>');
    expect(html).toContain('<em>one click</em>');
    expect(html).toMatch(/<code[^>]*>yukictl update<\/code>/);
    expect(html).toContain('Second item<br/>continued');
    expect(html).toMatch(/<ol[^>]*><li>first<\/li><li>second<\/li><\/ol>/);
    expect(html).toMatch(/<pre[^>]*>sudo yukictl update<\/pre>/);
    expect(html).toContain('<hr');
    expect(html).toContain('<blockquote');
    expect(html).toContain('snake_case_names stay as they are');
  });

  it('safeHref accepts only absolute http(s) URLs without credentials', () => {
    expect(safeHref('https://example.com/x?y=1#z')).toBe('https://example.com/x?y=1#z');
    expect(safeHref('http://example.com')).toBe('http://example.com/');
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      '/admin',
      '//evil.example',
      'https://u:p@evil.example',
      'mailto:a@b.c',
      'https://',
    ])
      expect(safeHref(bad), bad).toBeNull();
  });
});

describe('ReleaseItem', () => {
  const release = {
    tag: 'v0.3.0',
    version: '0.3.0',
    publishedAt: '2026-12-14T10:00:00Z',
    notes: HOSTILE.join('\n\n'),
    web: '<b>0.2.0</b>',
    installable: true,
  };

  it('renders hostile notes and fields as safe text', () => {
    const html = renderToStaticMarkup(
      <ReleaseItem release={release} recommended disabled={false} onUpdate={() => undefined} />,
    );
    expect(html).not.toMatch(/<(script|img|iframe|style|svg)/i);
    expect(html).not.toMatch(/href="(?!https?:\/\/)/);
    for (const t of tags(html)) {
      expect(Object.keys(t.attrs).some((a) => a.startsWith('on'))).toBe(false);
      if (t.attrs.href !== undefined) expect(t.attrs.rel).toBe('noopener noreferrer nofollow');
    }
    expect(html).toContain('&lt;b&gt;0.2.0&lt;/b&gt;');
    expect(html).toContain('Install 0.3.0');
  });

  it('offers no update button for a release that is not installable', () => {
    const html = renderToStaticMarkup(
      <ReleaseItem
        release={{ ...release, installable: false, notes: '' }}
        recommended={false}
        disabled={false}
        onUpdate={() => undefined}
      />,
    );
    expect(html).toContain('not installable');
    expect(html).not.toContain('Install 0.3.0');
  });
});
