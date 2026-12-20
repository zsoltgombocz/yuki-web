import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconChevron, IconSearch } from '../icons';

/*
 * Controls of the shared look (36px tall, 8px corners, a faint fill, a violet focus ring), the
 * same as the Mind page's toolbar. Selects stay native (keyboard and screen readers keep working)
 * with a custom chevron drawn over them.
 */

/** One option of a {@link Select} or {@link Segmented}. */
export interface Option<V extends string> {
  value: V;
  label: string;
}

/** A native select with the shared look; `prefix` is a muted word inside the control ("Kind"). */
export function Select<V extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (v: V) => void;
  className?: string;
}) {
  return (
    <span className={`relative inline-flex items-center ${className ?? ''}`}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          const o = options.find((x) => x.value === e.target.value);
          if (o !== undefined) onChange(o.value);
        }}
        className="y-control y-select"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <IconChevron className="y-select-chevron" />
    </span>
  );
}

/** A segmented control (a radio group of buttons). */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (v: V) => void;
}) {
  return (
    <div className="y-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className="y-segment"
          onClick={() => {
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Whether a key event should not be taken as a page shortcut (the user is typing somewhere). */
export function isTyping(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object' || !('tagName' in target)) return false;
  const el = target as { tagName: string; isContentEditable?: boolean };
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
}

/**
 * A search box with the "/" key hint. The text is applied on Enter, on blur and after a short
 * pause, so typing does not send a request per keystroke. With `slash`, pressing "/" anywhere on
 * the page (outside a field) focuses it.
 */
export function SearchBox({
  label,
  placeholder,
  value,
  onChange,
  slash = true,
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  slash?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (!slash) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [slash]);
  const apply = (): void => {
    const v = text.trim();
    if (v !== value) onChange(v);
  };
  return (
    <label className={`relative flex items-center ${className ?? ''}`}>
      <IconSearch className="pointer-events-none absolute left-2.5 size-4 text-muted" />
      <input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value === '') onChange('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
          if (e.key === 'Escape') ref.current?.blur();
        }}
        onBlur={apply}
        className="y-control y-search"
      />
      {slash && <kbd className="y-kbd absolute right-2">/</kbd>}
    </label>
  );
}

/** A small labelled toolbar row. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}
