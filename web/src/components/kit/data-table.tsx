import {
  Fragment,
  useEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { errorMessage } from '../../lib/api';
import { groupByDay } from '../../lib/time';
import { IconChevron, IconRefresh, IconSparkle, IconXCircle } from '../icons';

/*
 * The data table: a sticky header, sortable columns, whole-row click with a hover state (Enter on
 * a focused row does the same), a violet bar on the selected row, day separators, loading
 * skeletons, empty and error states, and "Load older" that also loads by itself as it scrolls
 * into view. Cells render whatever the page gives them; untrusted text stays React text.
 */

/** One column. */
export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
  /** Makes the column sortable by this value. */
  sortValue?: (row: T) => number | string;
  /** Extra classes for the column's cells. */
  className?: string;
}

/** The sort of a table: a column key and a direction. */
export interface Sort {
  key: string;
  dir: 'asc' | 'desc';
}

/** Rows sorted by a column's sort value (a stable sort; rows without the column keep their order). */
export function sortRows<T>(rows: readonly T[], columns: readonly Column<T>[], sort: Sort): T[] {
  const col = columns.find((c) => c.key === sort.key);
  const value = col?.sortValue;
  if (value === undefined) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      if (a.v < b.v) return -sign;
      if (a.v > b.v) return sign;
      return a.i - b.i;
    })
    .map((x) => x.row);
}

/** The next sort when a header is clicked: the same column flips, another starts descending. */
export function nextSort(current: Sort, key: string): Sort {
  if (current.key === key) return { key, dir: current.dir === 'desc' ? 'asc' : 'desc' };
  return { key, dir: 'desc' };
}

/** What a click or key press on a row does: open it here, open it in a new tab, or nothing. */
export function rowActivation(e: {
  type: 'click' | 'key';
  key?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  /** Whether the event started on a link, button or field inside the row. */
  fromControl: boolean;
}): 'open' | 'newtab' | null {
  if (e.fromControl) return null;
  if (e.type === 'key') return e.key === 'Enter' || e.key === ' ' ? 'open' : null;
  return e.metaKey || e.ctrlKey ? 'newtab' : 'open';
}

function fromControl(target: EventTarget, row: Element): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest('a, button, input, select, textarea, summary, label');
  return control !== null && control !== row && row.contains(control);
}

/** Loading and failure state of a table's data. */
export interface TableState {
  loading: boolean;
  error: unknown;
  onRetry?: () => void;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowLabel,
  onOpen,
  rowHref,
  selectedKey,
  sort,
  onSort,
  timeOf,
  timeSortKey,
  now,
  density = 'comfortable',
  state,
  empty,
  caption,
}: {
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  /** What a screen reader hears for a row. */
  rowLabel: (row: T) => string;
  onOpen?: (row: T) => void;
  /** The row's own page, opened in a new tab with Cmd/Ctrl-click. */
  rowHref?: (row: T) => string;
  selectedKey?: string | null;
  sort?: Sort;
  onSort?: (s: Sort) => void;
  /** The row's time: groups rows under day separators while sorted by `timeSortKey`. */
  timeOf?: (row: T) => string;
  timeSortKey?: string;
  now: number;
  density?: 'comfortable' | 'dense';
  state: TableState;
  empty: ReactNode;
  caption: string;
}) {
  const shown = sort !== undefined ? sortRows(rows, columns, sort) : [...rows];
  const byDay =
    timeOf !== undefined && (sort === undefined || sort.key === timeSortKey)
      ? groupByDay(shown, timeOf, now)
      : [{ day: '', label: '', items: shown }];

  const activate = (row: T, how: 'open' | 'newtab' | null): void => {
    if (how === 'open') onOpen?.(row);
    else if (how === 'newtab' && rowHref !== undefined)
      window.open(rowHref(row), '_blank', 'noopener');
    else if (how === 'newtab') onOpen?.(row);
  };

  return (
    <div className="overflow-x-auto">
      <table className="y-table" data-density={density}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={c.align === 'right' ? 'text-right' : undefined}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  {c.sortValue !== undefined && sort !== undefined && onSort !== undefined ? (
                    <button
                      type="button"
                      className="y-sort"
                      data-active={active ? 'true' : undefined}
                      onClick={() => {
                        onSort(nextSort(sort, c.key));
                      }}
                    >
                      {c.header}
                      {active && (
                        <IconChevron
                          className={`size-3 ${sort.dir === 'desc' ? 'rotate-90' : '-rotate-90'}`}
                        />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {state.loading ? (
            [0, 1, 2, 3, 4].map((i) => (
              <tr key={`sk-${i}`} aria-hidden="true">
                {columns.map((c) => (
                  <td key={c.key}>
                    <div className="y-skeleton h-3.5 w-full max-w-32" />
                  </td>
                ))}
              </tr>
            ))
          ) : state.error !== null && state.error !== undefined && rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                <TableMessage
                  icon="error"
                  title="Couldn’t load this list"
                  text={errorMessage(state.error)}
                  {...(state.onRetry !== undefined ? { onRetry: state.onRetry } : {})}
                />
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{empty}</td>
            </tr>
          ) : (
            byDay.map((g) => (
              <Fragment key={g.day || 'all'}>
                {g.label !== '' && (
                  <tr className="y-day">
                    <td colSpan={columns.length}>
                      <div className="y-day-label">{g.label}</div>
                    </td>
                  </tr>
                )}
                {g.items.map((row) => {
                  const k = rowKey(row);
                  const clickable = onOpen !== undefined;
                  return (
                    <tr
                      key={k}
                      data-clickable={clickable ? 'true' : undefined}
                      aria-selected={selectedKey === k ? true : undefined}
                      aria-label={clickable ? rowLabel(row) : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      onClick={
                        clickable
                          ? (e: MouseEvent<HTMLTableRowElement>) => {
                              activate(
                                row,
                                rowActivation({
                                  type: 'click',
                                  metaKey: e.metaKey,
                                  ctrlKey: e.ctrlKey,
                                  fromControl: fromControl(e.target, e.currentTarget),
                                }),
                              );
                            }
                          : undefined
                      }
                      onKeyDown={
                        clickable
                          ? (e: KeyboardEvent<HTMLTableRowElement>) => {
                              const how = rowActivation({
                                type: 'key',
                                key: e.key,
                                metaKey: e.metaKey,
                                ctrlKey: e.ctrlKey,
                                fromControl: fromControl(e.target, e.currentTarget),
                              });
                              if (how !== null) {
                                e.preventDefault();
                                activate(row, how);
                              }
                            }
                          : undefined
                      }
                    >
                      {columns.map((c) => (
                        <td
                          key={c.key}
                          className={`${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className ?? ''}`}
                        >
                          {c.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A centred message for an empty or failed list. */
export function TableMessage({
  icon,
  title,
  text,
  onRetry,
  children,
}: {
  icon: 'empty' | 'error';
  title: string;
  text?: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      role={icon === 'error' ? 'alert' : undefined}
      className="flex flex-col items-center gap-2 px-4 py-10 text-center"
    >
      <span
        className={`y-cat-icon size-10 rounded-xl`}
        data-cat={icon === 'error' ? 'alert' : 'reply'}
      >
        {icon === 'error' ? <IconXCircle className="size-5" /> : <IconSparkle className="size-5" />}
      </span>
      <div className="text-[14px] font-semibold">{title}</div>
      {text !== undefined && <p className="max-w-sm text-[13px] text-muted">{text}</p>}
      {children}
      {onRetry !== undefined && (
        <button type="button" className="y-btn mt-1" onClick={onRetry}>
          <IconRefresh className="size-4" />
          Try again
        </button>
      )}
    </div>
  );
}

/**
 * "Load older": a button that also loads by itself when it scrolls into view, and the count of
 * what is shown.
 */
export function LoadOlder({
  hasMore,
  loading,
  onLoad,
  shown,
  noun,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
  shown: number;
  noun: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const loadRef = useRef(onLoad);
  useEffect(() => {
    loadRef.current = onLoad;
  }, [onLoad]);
  useEffect(() => {
    const el = ref.current;
    if (el === null || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadRef.current();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => {
      io.disconnect();
    };
  }, [hasMore]);
  if (shown === 0) return null;
  return (
    <div
      ref={ref}
      className="flex flex-wrap items-center justify-center gap-3 px-4 py-3 text-[12px] text-muted"
    >
      {hasMore ? (
        <>
          <button
            type="button"
            className="y-btn"
            data-size="sm"
            disabled={loading}
            onClick={onLoad}
          >
            <IconChevron className="size-3.5 rotate-90" />
            {loading ? 'Loading…' : `Load older ${noun}`}
          </button>
          <span>Showing {shown.toLocaleString()} · loads more as you reach the end</span>
        </>
      ) : (
        <span>
          All {shown.toLocaleString()} {noun} shown
        </span>
      )}
    </div>
  );
}
