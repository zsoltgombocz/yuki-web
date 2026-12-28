import { useState, type ReactNode } from 'react';
import type { MindNodeItem } from '../lib/mind2';
import { filterActive, splitOlder, statusOptions, type NodeFilter } from '../lib/node-list';
import { IconSearch } from './icons';
import { Select } from './kit/controls';

/*
 * The pieces of a long node list: the search and status filter, a group that shows its recent
 * items and keeps the older ones behind "Show N older", and the closed items folded at the end
 * (rendered only once opened, so hundreds of them cost nothing until then).
 */

/** The search box and the status filter, with "n of total" while a filter is set. */
export function NodeFilterBar({
  nodes,
  filter,
  onChange,
  shown,
}: {
  nodes: readonly Pick<MindNodeItem, 'status'>[];
  filter: NodeFilter;
  onChange: (f: NodeFilter) => void;
  /** How many nodes match the filter. */
  shown: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="search" aria-label="Filter the list">
      <label className="relative flex items-center">
        <IconSearch className="pointer-events-none absolute left-2.5 size-4 text-muted" />
        <input
          type="search"
          placeholder="Search…"
          aria-label="Search this list"
          value={filter.text}
          onChange={(e) => {
            onChange({ ...filter, text: e.target.value });
          }}
          className="y-control y-search w-56"
        />
      </label>
      <Select
        label="Status"
        value={filter.status}
        options={[
          { value: '', label: 'Any status' },
          ...statusOptions(nodes).map((s) => ({ value: s, label: s.replaceAll('_', ' ') })),
        ]}
        onChange={(status) => {
          onChange({ ...filter, status });
        }}
      />
      {filterActive(filter) && (
        <>
          <span className="text-[12px] text-muted tabular-nums">
            {String(shown)} of {String(nodes.length)}
          </span>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            data-variant="ghost"
            onClick={() => {
              onChange({ text: '', status: '' });
            }}
          >
            Clear
          </button>
        </>
      )}
    </div>
  );
}

/** A group's items: the recent ones, then "Show N older" for the rest. */
export function NodeGroupList<T extends MindNodeItem>({
  items,
  now,
  selectedId,
  pinned,
  render,
}: {
  items: readonly T[];
  now: number;
  selectedId: string | null;
  pinned?: (n: T) => boolean;
  render: (n: T) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <p className="text-[12px] text-muted">Nothing here.</p>;
  const { shown, older } = splitOlder(items, now, {
    selectedId,
    ...(pinned !== undefined ? { pinned } : {}),
  });
  return (
    <>
      {shown.length > 0 ? (
        <ul className="flex flex-col gap-2">{shown.map(render)}</ul>
      ) : (
        !all && <p className="text-[12px] text-muted">Nothing changed this week.</p>
      )}
      {older.length > 0 && (
        <>
          {all && <ul className="flex flex-col gap-2">{older.map(render)}</ul>}
          <button
            type="button"
            className="y-btn self-start"
            data-size="sm"
            data-variant="ghost"
            aria-expanded={all}
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? 'Hide older' : `Show ${String(older.length)} older`}
          </button>
        </>
      )}
    </>
  );
}

/** The closed items, folded; their cards are rendered only while it is open. */
export function ClosedNodes<T extends MindNodeItem>({
  title,
  items,
  selectedId,
  render,
}: {
  title: string;
  items: readonly T[];
  /** The node open in the drawer: opens the fold when it is closed. */
  selectedId: string | null;
  render: (n: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [adopted, setAdopted] = useState<string | null>(null);
  if (selectedId !== null && selectedId !== adopted && items.some((n) => n.id === selectedId)) {
    setAdopted(selectedId);
    setOpen(true);
  }
  if (items.length === 0) return null;
  return (
    <details
      className="y-card"
      aria-label={title}
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer px-3 py-2.5 text-[13px] font-semibold">
        {title} <span className="font-normal text-muted tabular-nums">{items.length}</span>
      </summary>
      {open && (
        <ul className="grid gap-2 border-t border-line p-3 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
          {items.map(render)}
        </ul>
      )}
    </details>
  );
}
