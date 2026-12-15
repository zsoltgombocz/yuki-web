import type { ReactNode } from 'react';

/*
 * A small Markdown renderer for release notes, written for safety rather than completeness. It
 * builds React elements only (React escapes every text and attribute), never HTML strings:
 * raw HTML in the source stays visible as text, images are shown as their alt text (the CSP
 * would block them anyway), and links are kept only for absolute http(s) URLs, opened in a new
 * tab with `rel="noopener noreferrer nofollow"`. Everything else renders as plain text.
 * Supported: headings, paragraphs, lists, block quotes, fenced code, rules, `code`, **strong**,
 * *emphasis*, [links](https://…), <https://…> and bare https:// URLs.
 */

/** A parsed block. */
type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'code'; text: string }
  | { kind: 'rule' };

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST_ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

/** Most nesting of block quotes and inline markup followed; deeper input stays text. */
const MAX_DEPTH = 8;

/** Parses Markdown source into blocks. */
function parseBlocks(source: string, depth = 0): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const fence = FENCE.exec(line);
    if (fence !== null) {
      flush();
      const marker = fence[1] ?? '```';
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith(marker)) {
        body.push(lines[i] ?? '');
        i++;
      }
      blocks.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }
    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      flush();
      const inner: string[] = [];
      while (i < lines.length) {
        const q = QUOTE.exec(lines[i] ?? '');
        if (q === null) break;
        inner.push(q[1] ?? '');
        i++;
      }
      i--;
      blocks.push({ kind: 'quote', blocks: parseBlocks(inner.join('\n'), depth + 1) });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item !== null) {
      flush();
      const ordered = /\d/.test(item[1] ?? '');
      const items: string[] = [item[2] ?? ''];
      i++;
      while (i < lines.length) {
        const next = lines[i] ?? '';
        const nextItem = LIST_ITEM.exec(next);
        if (nextItem !== null) {
          // Nested items are shown flat, in order.
          items.push(nextItem[2] ?? '');
        } else if (next.trim() !== '' && /^\s+/.test(next)) {
          items[items.length - 1] = `${items[items.length - 1] ?? ''}\n${next.trim()}`;
        } else break;
        i++;
      }
      i--;
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

/**
 * The URL of a link if it is an absolute http(s) URL, else null (then the link is shown as
 * text). Relative URLs, `javascript:`, `data:` and anything unparseable are refused.
 */
export function safeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username !== '' || url.password !== '') return null;
    return url.href;
  } catch {
    return null;
  }
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="text-accent-700 underline break-words dark:text-accent-300"
    >
      {children}
    </a>
  );
}

const BARE_URL = /^https?:\/\/[^\s<>"'`]+/i;

/** Finds `]` closing the bracket opened just before `from`, honouring nesting and escapes. */
function closingBracket(text: string, from: number): number {
  let level = 1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === '[') level++;
    else if (c === ']') {
      level--;
      if (level === 0) return i;
    }
  }
  return -1;
}

/** Parses inline Markdown into React nodes (text, code, strong, em, links). */
function inline(text: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = '';
  const push = (node: ReactNode): void => {
    if (plain !== '') out.push(plain);
    plain = '';
    out.push(node);
  };
  const key = (): number => out.length;
  const deeper = depth < MAX_DEPTH;

  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? '';
    const rest = text.slice(i);

    if (c === '\\' && i + 1 < text.length && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (c === '`') {
      const run = /^`+/.exec(rest)?.[0] ?? '`';
      const end = text.indexOf(run, i + run.length);
      if (end !== -1) {
        push(
          <code
            key={key()}
            className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-xs dark:bg-zinc-800"
          >
            {text.slice(i + run.length, end).trim()}
          </code>,
        );
        i = end + run.length;
        continue;
      }
      plain += run;
      i += run.length;
      continue;
    }
    if (c === '!' && text[i + 1] === '[') {
      const close = closingBracket(text, i + 2);
      const paren =
        close === -1 ? null : /^\(([^()\s]*)(?:\s+"[^"]*")?\)/.exec(text.slice(close + 1));
      if (close !== -1 && paren !== null) {
        // An image: its alt text only.
        plain += text.slice(i + 2, close);
        i = close + 1 + paren[0].length;
        continue;
      }
    }
    if (c === '[' && deeper) {
      const close = closingBracket(text, i + 1);
      const paren =
        close === -1 ? null : /^\(([^()\s]*)(?:\s+"[^"]*")?\)/.exec(text.slice(close + 1));
      if (close !== -1 && paren !== null) {
        const label = inline(text.slice(i + 1, close), depth + 1);
        const href = safeHref(paren[1] ?? '');
        if (href !== null)
          push(
            <ExternalLink key={key()} href={href}>
              {label}
            </ExternalLink>,
          );
        else push(<span key={key()}>{label}</span>);
        i = close + 1 + paren[0].length;
        continue;
      }
    }
    if (c === '<') {
      const auto = /^<(https?:\/\/[^\s<>"'`]+)>/i.exec(rest);
      const href = auto === null ? null : safeHref(auto[1] ?? '');
      if (auto !== null && href !== null) {
        push(
          <ExternalLink key={key()} href={href}>
            {auto[1]}
          </ExternalLink>,
        );
        i += auto[0].length;
        continue;
      }
    }
    if ((c === 'h' || c === 'H') && (i === 0 || /[\s(]/.test(text[i - 1] ?? ''))) {
      const bare = BARE_URL.exec(rest);
      if (bare !== null) {
        const url = bare[0].replace(/[.,;:!?)\]]+$/, '');
        const href = safeHref(url);
        if (href !== null) {
          push(
            <ExternalLink key={key()} href={href}>
              {url}
            </ExternalLink>,
          );
          i += url.length;
          continue;
        }
      }
    }
    if ((c === '*' || c === '_') && deeper) {
      const double = text[i + 1] === c;
      const marker = double ? `${c}${c}` : c;
      const opensWord = c === '_' && i > 0 && /\w/.test(text[i - 1] ?? '');
      const after = text[i + marker.length] ?? '';
      if (!opensWord && after !== '' && !/\s/.test(after)) {
        let end = text.indexOf(marker, i + marker.length);
        // A single marker must not close on the first half of a double one.
        while (!double && end !== -1 && text[end + 1] === c) end = text.indexOf(marker, end + 2);
        const closesWord = c === '_' && end !== -1 && /\w/.test(text[end + marker.length] ?? '');
        if (end > i + marker.length && !/\s/.test(text[end - 1] ?? '') && !closesWord) {
          const inner = inline(text.slice(i + marker.length, end), depth + 1);
          push(double ? <strong key={key()}>{inner}</strong> : <em key={key()}>{inner}</em>);
          i = end + marker.length;
          continue;
        }
      }
      plain += marker;
      i += marker.length;
      continue;
    }
    plain += c;
    i++;
  }
  if (plain !== '') out.push(plain);
  return out;
}

/** Lines of a paragraph or item, with the line breaks kept. */
function lines(text: string): ReactNode[] {
  return text
    .split('\n')
    .flatMap((line, i) => (i === 0 ? inline(line) : [<br key={`br${i}`} />, ...inline(line)]));
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading':
      return block.level <= 2 ? (
        <h3 className="mt-3 text-sm font-semibold first:mt-0">{inline(block.text)}</h3>
      ) : (
        <h4 className="mt-2 text-sm font-medium first:mt-0">{inline(block.text)}</h4>
      );
    case 'paragraph':
      return <p>{lines(block.text)}</p>;
    case 'list': {
      const items = block.items.map((t, i) => <li key={i}>{lines(t)}</li>);
      return block.ordered ? (
        <ol className="list-decimal pl-5">{items}</ol>
      ) : (
        <ul className="list-disc pl-5">{items}</ul>
      );
    }
    case 'quote':
      return (
        <blockquote className="border-l-2 border-zinc-300 pl-3 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          <Blocks blocks={block.blocks} />
        </blockquote>
      );
    case 'code':
      return (
        <pre className="pre overflow-x-auto rounded-md bg-zinc-50 p-2 dark:bg-zinc-950">
          {block.text}
        </pre>
      );
    case 'rule':
      return <hr className="border-zinc-200 dark:border-zinc-800" />;
  }
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
    </>
  );
}

/** Renders untrusted Markdown (release notes) safely: see the file comment for the rules. */
export function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 break-words ${className ?? ''}`}>
      <Blocks blocks={parseBlocks(source)} />
    </div>
  );
}
