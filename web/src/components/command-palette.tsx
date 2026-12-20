import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paletteActions } from '../lib/nav';
import { IconArrowRight, IconSearch } from './icons';

/**
 * The ⌘K command palette: go to any page, or search the runs or the activity log for a text.
 * Arrow keys move, Enter runs, Esc closes.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const actions = paletteActions(query);
  const active = Math.min(index, Math.max(0, actions.length - 1));
  useEffect(() => {
    input.current?.focus();
  }, []);
  const run = (i: number): void => {
    const a = actions[i];
    if (a === undefined) return;
    onClose();
    void navigate(a.to);
  };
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
            aria-activedescendant={actions[active] !== undefined ? `palette-${active}` : undefined}
            aria-label="Type a page or a text to search"
            placeholder="Go to a page, or search runs and activity…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((active + 1) % Math.max(1, actions.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((active - 1 + actions.length) % Math.max(1, actions.length));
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
        <ul
          id="palette-list"
          role="listbox"
          aria-label="Commands"
          className="max-h-80 overflow-y-auto p-1.5"
        >
          {actions.map((a, i) => (
            <li
              key={a.id}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[13px] ${i === active ? 'bg-brand-soft' : 'hover:bg-control-hover'}`}
              onMouseEnter={() => {
                setIndex(i);
              }}
              onClick={() => {
                run(i);
              }}
            >
              <IconArrowRight className="size-3.5 text-muted" />
              <span className="min-w-0 flex-1 truncate">{a.label}</span>
              <span className="text-[11px] text-muted">{a.hint}</span>
            </li>
          ))}
          {actions.length === 0 && (
            <li className="px-3 py-6 text-center text-[13px] text-muted">No page matches.</li>
          )}
        </ul>
        <div className="border-t border-line px-4 py-2 text-[11.5px] text-muted">
          People, memories and messages are not searchable yet.
        </div>
      </div>
    </div>
  );
}
