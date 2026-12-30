import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useNameCrumb } from '../../lib/crumb';
import { IconCheck, IconClose, IconCopy, IconExternal } from '../icons';
import { isTyping } from './controls';

/**
 * The detail drawer: a panel on the right of a list (420–560px) with "Open full page" and close.
 * Its content has its own URL (the page keeps the open id in the query), so back and forward work;
 * Esc closes it (only the top one when two are open). On a narrow screen it slides over the list with a backdrop.
 *
 * With `overlay` it is always a full-height panel over a shade (620px, the whole width on a
 * phone): the content brings its own head (title and state) and may end in a sticky foot; the
 * drawer adds "Copy the link" and close at the top right.
 */
/**
 * The drawers open now, the last opened last. Esc closes only the top one (the Needs you drawer
 * over a page's drawer closes first, the page's drawer stays).
 */
const openDrawers: symbol[] = [];

/** Whether `me` is the drawer on top (the last one opened that is still open). */
export function isTopDrawer(me: symbol): boolean {
  return openDrawers[openDrawers.length - 1] === me;
}

export function DetailDrawer({
  label,
  fullPageHref,
  overlay = false,
  crumb,
  copyLink = true,
  dark = false,
  onClose,
  children,
}: {
  /** What the drawer shows, for screen readers ("Run 01MA…"). */
  label: string;
  fullPageHref?: string;
  /** A panel over the page (and a shade) instead of a column beside the list. */
  overlay?: boolean;
  /** The item's name for the breadcrumb while the drawer is open (the content may name it too). */
  crumb?: string | undefined;
  /** Offer "Copy the link" (only where the drawer has an address of its own). */
  copyLink?: boolean;
  /** Dark in both themes (the drawer of her mind's graph, which keeps its dark stage). */
  dark?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useNameCrumb(crumb);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const me = Symbol('drawer');
    openDrawers.push(me);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || isTyping(e.target) || e.defaultPrevented) return;
      if (!isTopDrawer(me)) return;
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const at = openDrawers.indexOf(me);
      if (at >= 0) openDrawers.splice(at, 1);
    };
  }, []);
  // Move the keyboard focus into the drawer when it opens (or shows another item).
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, [label]);
  if (overlay)
    return (
      <>
        <button
          type="button"
          aria-label="Close details"
          tabIndex={-1}
          className="y-scrim"
          onClick={onClose}
        />
        <aside
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className={`y-drawer y-drawer-enter outline-none ${dark ? 'y-theme-dark' : ''}`}
          data-overlay="true"
        >
          <div className="absolute top-3.5 right-4 z-[2] flex items-center gap-1 max-md:top-2 max-md:right-2">
            {copyLink && <CopyLinkButton />}
            <button
              type="button"
              className="y-icon-btn max-md:size-11"
              aria-label="Close"
              title="Close (Esc)"
              onClick={onClose}
            >
              <IconClose className="size-4" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
        </aside>
      </>
    );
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

/** Copies the address of what the drawer shows (its own URL), to send or keep. */
function CopyLinkButton() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="y-icon-btn max-md:size-11"
      aria-label={done ? 'Link copied' : 'Copy the link to this item'}
      title={done ? 'Link copied' : 'Copy the link to this item'}
      onClick={() => {
        void navigator.clipboard.writeText(window.location.href).then(
          () => {
            setDone(true);
          },
          () => {
            setDone(false);
          },
        );
      }}
      onBlur={() => {
        setDone(false);
      }}
    >
      {done ? <IconCheck className="size-4" /> : <IconCopy className="size-4" />}
    </button>
  );
}
