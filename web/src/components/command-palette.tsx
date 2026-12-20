import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { getJson } from '../lib/api';
import { isRouteUnsupported, NEEDS_NEWER_CORE } from '../lib/core-support';
import {
  markMatches,
  PALETTE_LIMIT,
  paletteModel,
  SEARCH_MIN_CHARS,
  searchKeys,
  searchResultSchema,
  type PaletteItem,
  type PaletteModel,
} from '../lib/search';
import { useNow } from '../lib/shell-data';
import { relativeTime } from '../lib/time';
import {
  IconArrowRight,
  IconBubble,
  IconDatabase,
  IconMind,
  IconPromise,
  IconRuns,
  IconSearch,
  IconUsers,
} from './icons';

/** How long the palette waits after the last key before it searches. */
const DEBOUNCE_MS = 200;

/** The index after moving `delta` rows in a list of `length`, wrapping around. */
export function moveIndex(index: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((index + delta) % length) + length) % length;
}

/**
 * The active row after the list changed (a search answer arrived, the text changed): the row that
 * was active keeps the highlight where it moved to; when it is gone, the first row.
 */
export function followActive(
  prevIds: readonly string[],
  nextIds: readonly string[],
  index: number,
): number {
  const id = prevIds[index];
  if (id === undefined) return 0;
  const at = nextIds.indexOf(id);
  return at === -1 ? 0 : at;
}

/** `value`, but only once it stopped changing for `ms` (at once for 0). */
function useDebounced(value: string, ms: number): string {
  const [out, setOut] = useState(value);
  useEffect(() => {
    if (ms <= 0) return;
    const t = window.setTimeout(() => {
      setOut(value);
    }, ms);
    return () => {
      window.clearTimeout(t);
    };
  }, [value, ms]);
  return ms <= 0 ? value : out;
}

/** The icon of a palette row (or a search hit) by its type. */
export function ItemIcon({ type }: { type: PaletteItem['type'] }) {
  const cls = 'size-3.5';
  switch (type) {
    case 'people':
      return <IconUsers className={cls} />;
    case 'runs':
      return <IconRuns className={cls} />;
    case 'messages':
      return <IconBubble className={cls} />;
    case 'memories':
      return <IconDatabase className={cls} />;
    case 'promises':
      return <IconPromise className={cls} />;
    case 'mindNodes':
      return <IconMind className={cls} />;
    case 'search':
    case 'all':
      return <IconSearch className={cls} />;
    case 'page':
      return <IconArrowRight className={cls} />;
  }
}

/** A text with the query's matches marked (as `<mark>` elements; the text stays React text). */
export function Marked({ text, query }: { text: string; query: string }) {
  return (
    <>
      {markMatches(text, query).map((p, i) =>
        p.hit ? (
          <mark key={i} className="y-mark">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** The palette's grouped list: sections with headings, one row active. */
export function PaletteList({
  model,
  active,
  query,
  onHover,
  onRun,
}: {
  model: PaletteModel;
  active: number;
  query: string;
  onHover: (i: number) => void;
  onRun: (i: number) => void;
}) {
  // The flat index of each row, so the arrow keys move across the sections.
  const offsets = model.sections.map((_, si) =>
    model.sections.slice(0, si).reduce((n, x) => n + x.items.length, 0),
  );
  return (
    <div
      id="palette-list"
      role="listbox"
      aria-label="Results"
      className="max-h-[60vh] overflow-y-auto p-1.5"
    >
      {model.sections.map((s, si) => (
        <div key={s.title} role="group" aria-label={s.title}>
          <div className="px-3 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-subtle uppercase">
            {s.title}
          </div>
          {s.items.map((a, ai) => {
            const i = (offsets[si] ?? 0) + ai;
            const plain = a.type === 'page' || a.type === 'search' || a.type === 'all';
            return (
              <div
                key={a.id}
                id={`palette-${i}`}
                role="option"
                aria-selected={i === active}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] ${i === active ? 'bg-brand-soft' : 'hover:bg-control-hover'}`}
                onMouseEnter={() => {
                  onHover(i);
                }}
                onClick={() => {
                  onRun(i);
                }}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-control text-muted">
                  <ItemIcon type={a.type} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {plain ? a.label : <Marked text={a.label} query={query} />}
                  </span>
                  {a.snippet !== undefined && (
                    <span className="block truncate text-[11.5px] text-muted">
                      <Marked text={a.snippet} query={query} />
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[11px] text-muted">{a.hint}</span>
              </div>
            );
          })}
        </div>
      ))}
      {model.items.length === 0 && (
        <div className="px-3 py-6 text-center text-[13px] text-muted">Nothing matches.</div>
      )}
    </div>
  );
}

/**
 * The ⌘K command palette: go to any page, search the runs or the activity log for a text, and
 * the global search over people, runs, messages, memories, promises and mind nodes, grouped.
 * Arrow keys move through every row, Enter opens it, Esc closes. On a core without the search
 * (older than contract 2.13.0) only the pages and the run and activity searches are offered.
 */
export function CommandPalette({
  onClose,
  debounceMs = DEBOUNCE_MS,
}: {
  onClose: () => void;
  debounceMs?: number;
}) {
  const now = useNow(60_000);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const q = useDebounced(query.trim(), debounceMs);
  const enabled = q.length >= SEARCH_MIN_CHARS;
  const search = useQuery({
    queryKey: searchKeys.query(q, PALETTE_LIMIT),
    queryFn: ({ signal }) =>
      getJson('/api/v1/search', searchResultSchema, { q, limit: PALETTE_LIMIT }, signal),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
  const unsupported = search.isError && isRouteUnsupported(search.error);
  // Hits only for the text in the box: while the next answer is on its way, none are shown.
  const result = enabled && q === query.trim() ? (search.data ?? null) : null;
  const model = paletteModel(query, result, (iso) => relativeTime(iso, now));
  // When the rows change between two key presses, the index follows the row it pointed at, so
  // Enter never opens a row that slid in under the highlight.
  const ids = model.items.map((i) => i.id);
  const signature = ids.join('\u0000');
  const [seen, setSeen] = useState({ signature, ids });
  if (seen.signature !== signature) {
    setSeen({ signature, ids });
    setIndex(followActive(seen.ids, ids, index));
  }
  const active = Math.min(index, Math.max(0, model.items.length - 1));
  useEffect(() => {
    input.current?.focus();
  }, []);
  // Keep the active row in view while the arrow keys move through a long list.
  useEffect(() => {
    const el = document.getElementById(`palette-${String(active)}`);
    if (el !== null && 'scrollIntoView' in el) el.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const run = (i: number): void => {
    const a = model.items[i];
    if (a === undefined) return;
    onClose();
    void navigate(a.to);
  };
  const footer =
    query.trim().length < SEARCH_MIN_CHARS
      ? 'Type to search people, runs, messages, memories, promises and her mind.'
      : unsupported
        ? `Searching people, memories and messages ${NEEDS_NEWER_CORE}.`
        : search.isError
          ? 'The search failed; pages and run search still work.'
          : search.isFetching
            ? 'Searching…'
            : null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Close the command palette"
        tabIndex={-1}
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <IconSearch className="size-4 text-muted" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={
              model.items[active] !== undefined ? `palette-${active}` : undefined
            }
            aria-label="Type a page or a text to search"
            placeholder="Search people, runs, memories… or go to a page"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex(moveIndex(active, 1, model.items.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex(moveIndex(active, -1, model.items.length));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(active);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            className="h-12 flex-1 border-0 bg-transparent px-0 text-[14px] shadow-none focus:ring-0"
          />
          <kbd className="y-kbd">Esc</kbd>
        </div>
        <PaletteList
          model={model}
          active={active}
          query={query.trim()}
          onHover={setIndex}
          onRun={run}
        />
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11.5px] text-muted">
          <span>
            <kbd className="y-kbd">↑</kbd> <kbd className="y-kbd">↓</kbd> move
          </span>
          <span>
            <kbd className="y-kbd">↵</kbd> open
          </span>
          {footer !== null && <span className="ml-auto truncate">{footer}</span>}
        </div>
      </div>
    </div>
  );
}
