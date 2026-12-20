import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

/*
 * Master–detail: a list page opens an item in a drawer on the right, and the open item lives in
 * the URL (`/runs?run=01MA…`), so the view can be bookmarked or shared, and the browser's back and
 * forward buttons open and close it. Opening pushes a history entry; closing replaces it.
 */

/** The search string with the drawer parameter set to `id` (or removed for null), other keys kept. */
export function withDrawer(search: string, param: string, id: string | null): string {
  const next = new URLSearchParams(search);
  if (id === null || id === '') next.delete(param);
  else next.set(param, id);
  const s = next.toString();
  return s === '' ? '' : `?${s}`;
}

/** The id the drawer shows, from a search string, or null. */
export function drawerIdOf(search: string, param: string): string | null {
  const v = new URLSearchParams(search).get(param);
  return v === null || v.trim() === '' ? null : v;
}

/** The open drawer item and how to open and close it. */
export interface DrawerState {
  openId: string | null;
  open: (id: string) => void;
  close: () => void;
}

/** The drawer bound to one URL parameter (`run` on the Runs and Activity pages). */
export function useDrawer(param: string): DrawerState {
  const [params, setParams] = useSearchParams();
  const openId = drawerIdOf(params.toString(), param);
  const open = useCallback(
    (id: string) => {
      setParams((prev) => new URLSearchParams(withDrawer(prev.toString(), param, id)));
    },
    [param, setParams],
  );
  const close = useCallback(() => {
    setParams((prev) => new URLSearchParams(withDrawer(prev.toString(), param, null)), {
      replace: true,
    });
  }, [param, setParams]);
  return { openId, open, close };
}
