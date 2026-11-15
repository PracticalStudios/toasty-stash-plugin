// The saved-place guard of Home's lists (the For you list and the row lists share it; the same chip bar sits above both).
//
// A saved place at the list's start, left with the page at its top, is no place: restoring it would scroll the page until the
// first row sits at the top of the view, past the chip bar. A place further down is taken back (Back after scrolling), and so is
// the first row's when the page was left scrolled (the Feed's rule, src/feed/index.tsx: without it Back after a short scroll
// into the first row landed off by up to one row).
import * as React from "react";
import type { VirtualListExtras } from "../ui/VirtualList";

/** The page's scroll position when a list was left, per list id (this page load). */
const LEFT_AT = new Map<string, number>();
/** "At the top": the page scrolled this many pixels or fewer. */
const AT_TOP_PX = 4;

/** `restore` with its `take` guarded as described above; null when the caller gave none. Also notes the page's scroll position
 *  when the list is taken out (a layout effect: its cleanup runs before the page's content goes, so the position is the reader's). */
export function useGuardedPlace(restore: VirtualListExtras["restore"] | undefined): VirtualListExtras["restore"] {
  const restoreStore = restore ? restore.store : null;
  const restoreId = restore ? restore.listId : "";
  const restoreIdRef = React.useRef(restoreId);
  restoreIdRef.current = restoreId;
  React.useLayoutEffect(() => () => { if (restoreIdRef.current !== "") LEFT_AT.set(restoreIdRef.current, window.scrollY); }, []);
  return React.useMemo((): VirtualListExtras["restore"] => restoreStore === null ? null : {
    listId: restoreId,
    store: { ...restoreStore, take: (id: string) => { const p = restoreStore.take(id); return p !== null && (p.index > 0 || (LEFT_AT.get(id) ?? 0) > AT_TOP_PX) ? p : null; } },
  }, [restoreStore, restoreId]);
}
