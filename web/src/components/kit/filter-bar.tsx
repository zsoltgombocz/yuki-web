import { useEffect, useRef, useState } from 'react';
import { IconClose, IconPlus } from '../icons';

/*
 * The filter bar: active filters as removable chips ("Kind: chat ×") and a "+ Filter" menu to add
 * one. Filters live in the URL (the page passes its URL filters in), so a filtered view can be
 * bookmarked.
 */

/** One filter the bar can set. */
export interface FilterField {
  key: string;
  label: string;
  /** Fixed choices; without them the filter is free text. */
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
}

/** The label of a filter's value (its option label, else the value itself). */
export function filterValueLabel(field: FilterField, value: string): string {
  return field.options?.find((o) => o.value === value)?.label ?? value;
}

/** The fields that have a value, in the bar's order. */
export function activeFilters(
  fields: readonly FilterField[],
  values: Readonly<Record<string, string>>,
): { field: FilterField; value: string }[] {
  return fields
    .map((field) => ({ field, value: values[field.key] ?? '' }))
    .filter((f) => f.value !== '');
}

/** Removable chips for the active filters and a menu to add one. */
export function FilterBar({
  fields,
  values,
  onChange,
}: {
  fields: readonly FilterField[];
  values: Readonly<Record<string, string>>;
  onChange: (key: string, value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FilterField | null>(null);
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (box.current !== null && e.target instanceof Node && !box.current.contains(e.target)) {
        setOpen(false);
        setEditing(null);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
        setEditing(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const active = activeFilters(fields, values);
  const close = (): void => {
    setOpen(false);
    setEditing(null);
    setDraft('');
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {active.map(({ field, value }) => (
        <span key={field.key} className="y-filter-chip">
          <strong>{field.label}:</strong>
          <span className="max-w-48 truncate">{filterValueLabel(field, value)}</span>
          <button
            type="button"
            aria-label={`Remove filter ${field.label}`}
            onClick={() => {
              onChange(field.key, '');
            }}
          >
            <IconClose className="size-3" />
          </button>
        </span>
      ))}
      <div ref={box} className="relative">
        <button
          type="button"
          className="y-filter-add"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => {
            if (open) close();
            else setOpen(true);
          }}
        >
          <IconPlus className="size-3.5" />
          Filter
        </button>
        {open && (
          <div className="y-menu left-0" role="menu" aria-label="Add a filter">
            {editing === null ? (
              fields.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="menuitem"
                  className="y-menu-item"
                  onClick={() => {
                    setEditing(f);
                    setDraft(values[f.key] ?? '');
                  }}
                >
                  {f.label}
                  {values[f.key] !== undefined && values[f.key] !== '' && (
                    <span className="ml-auto text-xs text-muted">
                      {filterValueLabel(f, values[f.key] ?? '')}
                    </span>
                  )}
                </button>
              ))
            ) : editing.options !== undefined ? (
              <>
                <div className="px-2.5 pt-1 pb-1.5 text-xs font-medium text-muted">
                  {editing.label}
                </div>
                {editing.options.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={values[editing.key] === o.value}
                    className="y-menu-item"
                    onClick={() => {
                      onChange(editing.key, o.value);
                      close();
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </>
            ) : (
              <form
                className="flex flex-col gap-2 p-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  onChange(editing.key, draft.trim());
                  close();
                }}
              >
                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  {editing.label}
                  <input
                    // The menu was opened to type this filter, so the field takes the focus.
                    autoFocus
                    value={draft}
                    placeholder={editing.placeholder}
                    onChange={(e) => {
                      setDraft(e.target.value);
                    }}
                    className="y-control px-2.5"
                  />
                </label>
                <button type="submit" className="y-btn" data-size="sm" data-variant="primary">
                  Apply
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
