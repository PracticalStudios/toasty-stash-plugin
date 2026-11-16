// GAP-A fix 1 (review L1): leaving a page from inside a window (a Sheet with its own history entry) the way the viewer's linkOut does:
// close the window, wait until RT-01's back() for its entry is done (OverlayHistory.whenSettled), THEN push the page. A push while the entry is
// still open leaves it behind: after Back the next Back does nothing visible.
// The wait starts in an effect that runs when `open` is false, which is after the Sheet's own cleanup has asked for its back() (children's
// effects run before the parent's), so whenSettled sees it pending. A page that unmounted meanwhile is not pushed to.
import * as React from "react";
import { addressHistoryOf } from "../core/history";
import type { OverlayHistory } from "../shell/api";

/** Returns `leave(go)`: dismisses the window (`dismiss` must make `open` false) and calls `go` once the window's history entry is gone. */
export function useLeaveAfterClose(open: boolean, overlays: OverlayHistory | undefined, dismiss: () => void): (go: () => void) => void {
  // One activation = at most one push. `pending`: a request not yet served; `epoch` changes whenever the window is opened again,
  // which cancels a leave that waits for its settle (the newest action wins); `inflight`: a leave is waiting for its settle.
  const pending = React.useRef<(() => void) | null>(null);
  const alive = React.useRef(true);
  const openNow = React.useRef(open);
  const epoch = React.useRef(0);
  const inflight = React.useRef(false);
  openNow.current = open;
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  React.useEffect(() => {
    if (open) { pending.current = null; epoch.current++; inflight.current = false; return; }
    if (pending.current === null) return;
    const go = pending.current;
    pending.current = null;
    const token = epoch.current;
    inflight.current = true;
    const run = (): void => {
      if (token !== epoch.current) return; // reopened meanwhile: cancelled
      inflight.current = false;
      if (alive.current && !openNow.current) go();
    };
    const fail = (): void => { if (token === epoch.current) inflight.current = false; };
    const h = addressHistoryOf(overlays);
    if (h !== null) {
      let p: Promise<void>;
      try { p = h.whenSettled(); } catch { fail(); return; }
      p.then(run, fail);
    } else run();
  }, [open, overlays]);
  return React.useCallback((go: () => void): void => {
    // Already closed or closing (a push is under way or was made), or a request is already waiting: this activation is dropped.
    if (!openNow.current || inflight.current || pending.current !== null) return;
    pending.current = go;
    dismiss();
  }, [dismiss]);
}
