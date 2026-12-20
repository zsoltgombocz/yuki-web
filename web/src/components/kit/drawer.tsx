import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { IconClose, IconExternal } from '../icons';
import { isTyping } from './controls';

/**
 * The detail drawer: a panel on the right of a list (420–560px) with "Open full page" and close.
 * Its content has its own URL (the page keeps the open id in the query), so back and forward work;
 * Esc closes it. On a narrow screen it slides over the list with a backdrop.
 */
export function DetailDrawer({
  label,
  fullPageHref,
  onClose,
  children,
}: {
  /** What the drawer shows, for screen readers ("Run 01MA…"). */
  label: string;
  fullPageHref?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || isTyping(e.target) || e.defaultPrevented) return;
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  // Move the keyboard focus into the drawer when it opens (or shows another item).
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, [label]);
  return (
    <>
      <button
        type="button"
        aria-label="Close details"
        tabIndex={-1}
        className="fixed inset-0 z-30 bg-black/40 xl:hidden"
        onClick={onClose}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label={label}
        className="y-drawer y-drawer-enter fixed inset-y-2 right-2 z-40 w-[calc(100%-1rem)] max-w-[560px] outline-none xl:sticky xl:inset-auto xl:top-[4.5rem] xl:z-auto xl:h-[calc(100vh-5.5rem)] xl:w-auto xl:max-w-none"
      >
        <div className="flex items-center justify-end gap-2 border-b border-line px-4 py-2.5">
          {fullPageHref !== undefined && (
            <Link to={fullPageHref} className="y-btn" data-size="sm">
              <IconExternal className="size-3.5" />
              Open full page
            </Link>
          )}
          <button
            type="button"
            className="y-icon-btn"
            data-size="sm"
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <IconClose className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </>
  );
}
