/**
 * IV-19a host.tsx: the ONE shell-level host of the image viewer (PLAN-GALLERY IV-F02, A22 items 2 and 5; rows IV-017,
 * IV-018). It watches Stash's router's `location.search` for `image=` and draws the viewer's layer, which is a SLOT:
 * IV-19b registers the real layer (registerViewerLayer) or the shell passes one (`layer` prop); without a layer the host
 * does nothing at all (no open, no strip), so the page is never left with an invisible viewer.
 *
 * RULES (binding; open.ts O1-O8 are the session's):
 *  H1 Plugin screens only: the host acts only when the router path is a plugin screen (`matchRoute` not null) and, for
 *     "/", only while the front page draws Home. `/?image=` while the front page shows Stash's own page, or `?image=` on
 *     a Stash page, is ignored (left as it is).
 *  H2 While a viewer is open the host ignores every change of `image=` (a pop onto an older viewer or window entry
 *     keeps it open; RT-01 strips that entry's old marker itself). Two exceptions, both without a back() and without a
 *     strip: an ADOPTED viewer is dismissed when the router lands on an entry of its path WITHOUT `image=`; any viewer
 *     is dismissed when the router path leaves the viewer's path (a pushed one through RT-01's reconcile, so its entry
 *     is dropped, not popped). An adopted viewer that pages onto an image whose address cannot be written is dismissed
 *     by the first exception; accepted, because Stash's image ids are decimal integers and the case needs an id of
 *     about 49,000 characters.
 *  H3 No viewer open and `image=` present: on a FRESH mount (the first location the host sees in this page load, or a
 *     location whose path differs from the previous one: a reload, Back from a Stash page, a pasted address) it opens
 *     the viewer over the screen, ADOPTING the entry (open.ts O3), AFTER the screen's own list restore: the screen calls
 *     `reportListRestored(pathname)` once it has taken its ListRestore place on mount; the host waits for that report,
 *     at most VIEWER_RESTORE_WAIT_MS, then opens anyway. On a MOUNTED screen (same path as the previous location: a
 *     Forward onto a stale entry after a close) it strips `image` and `list` through Stash's router
 *     `replace(samePath + query)` inside RT-01's replaceCurrent and shows no layer; nothing remounts.
 *     After a link-out (linkOut.ts) no entry from the link-out's base entry up carries `image=`; an older entry with
 *     `image=` is stripped when reached on a mounted screen and opens its own photo on a fresh mount (this rule).
 *  H2b While a viewer stays open and the router lands on an entry of its path whose `image=` names another photo than the
 *     one shown (G18), the host has the viewer rewrite that entry (controller.syncAddress; one replace, no new entry),
 *     so the address names the photo on screen once RT-01 is settled.
 *  H4 The list of an adopted viewer: the address's token (readViewerQuery). A token that is missing or rejected (for
 *     another image, malformed) opens the one image of `image=` alone (singleList, rule IV-006), and the address is
 *     rewritten to that list's token (replace, no new entry).
 *  H5 The host reacts after the router's change has fully landed: one macrotask later (RT-01's popstate listener runs
 *     after history 4's), then after RT-01's whenSettled; it reads the router's location again at that time.
 *
 * The layer gets ViewerLayerProps: the session (list, origin, grid, flight, phase), `close` (X, Escape at the viewer's
 * level), `settled(index, imageId)` (paging settled, and the first photo when its id was not known at the open) and
 * `closed()` (its close flight ended). The windows the layer opens push plain RT-01 entries (`push(onClose)`, no query):
 * they keep the viewer's address (IV-F01).
 */

import * as React from "react";
import { useHistory } from "react-router-dom";
import type { Unsubscribe } from "../core/api";
import { addressHistoryOf } from "../core/history";
import type { AddressOverlayHistory } from "../core/history";
import { shellOverlayHistory } from "../shell/Drawer";
import { frontPageShowsStash } from "../shell/frontPage";
import { matchRoute } from "../shell/routes";
import { VIEWER_QUERY_IMAGE, readViewerQuery, singleList } from "./imageList";
import type { ViewerController, ViewerRouter, ViewerSession } from "./open";
import { hasViewerImage, openerQuery, viewerController } from "./open";

/** Longest wait for a screen's list-restore report before a fresh-mount open goes ahead (H3). */
export const VIEWER_RESTORE_WAIT_MS = 1500;

// ---- the screens' list-restore reports (H3) --------------------------------------------------------------------------

export interface RestoreReports {
  /** A screen took its ListRestore place on mount (router path of the screen). */
  report(pathname: string): void;
  /** Forget a report of `pathname` (a new visit of that path starts). */
  reset(pathname: string): void;
  /** Resolves true on a report of `pathname` (one made before also counts), false after `ms`. */
  wait(pathname: string, ms: number, timers?: HostTimers): Promise<boolean>;
}

export interface HostTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: HostTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function norm(pathname: string): string {
  const p = (pathname.split(/[?#]/)[0] || "/").replace(/\/+$/, "");
  return p === "" ? "/" : p;
}

export function createRestoreReports(): RestoreReports {
  const done = new Set<string>();
  const waiters = new Map<string, Set<() => void>>();
  return {
    report(pathname) {
      const p = norm(pathname);
      done.add(p);
      const ws = waiters.get(p);
      if (ws) {
        waiters.delete(p);
        for (const w of Array.from(ws)) w();
      }
    },
    reset(pathname) {
      done.delete(norm(pathname));
    },
    wait(pathname, ms, timers = realTimers) {
      const p = norm(pathname);
      if (done.has(p)) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        let set = waiters.get(p);
        if (!set) waiters.set(p, (set = new Set()));
        const w = () => {
          timers.clearTimeout(t);
          resolve(true);
        };
        set.add(w);
        const t = timers.setTimeout(() => {
          waiters.get(p)?.delete(w);
          resolve(false);
        }, ms);
      });
    },
  };
}

const sharedReports = createRestoreReports();
/** A plugin screen calls this once it has taken its ListRestore place on mount (H3), with its router path. */
export function reportListRestored(pathname: string): void {
  sharedReports.report(pathname);
}

// ---- the host engine (H1-H5), free of React so it can be checked with a fake router --------------------------------

export interface ViewerHostEnv {
  readonly router: ViewerRouter;
  readonly overlays: AddressOverlayHistory;
  /** True while "/" draws Home (not Stash's own front page). Default: always true. */
  readonly frontPageDrawsHome?: () => boolean;
  /** H5: runs `fn` one macrotask later. Default setTimeout(fn, 0). */
  readonly defer?: (fn: () => void) => void;
  readonly reports?: RestoreReports;
  readonly restoreWaitMs?: number;
  readonly timers?: HostTimers;
}

export interface ViewerHost {
  dispose(): void;
}

/** True when the host may act on this router path (H1). */
export function isViewerScreen(pathname: string, frontPageDrawsHome: () => boolean): boolean {
  if (!matchRoute(pathname)) return false;
  return norm(pathname) !== "/" || frontPageDrawsHome();
}

export function createViewerHost(controller: ViewerController, env: ViewerHostEnv): ViewerHost {
  const { router, overlays } = env;
  const drawsHome = env.frontPageDrawsHome ?? (() => true);
  const defer = env.defer ?? ((fn: () => void) => void setTimeout(fn, 0));
  const reports = env.reports ?? sharedReports;
  const waitMs = env.restoreWaitMs ?? VIEWER_RESTORE_WAIT_MS;
  const timers = env.timers ?? realTimers;
  let disposed = false;
  /** The current visit of a path: fresh until its first evaluation; `n` tells visits apart. */
  let visit = { path: norm(router.location.pathname), fresh: true, n: 1 };
  let scheduled = false;
  /** A fresh-mount open waiting for the screen's restore (its visit number), or 0. */
  let opening = 0;

  const detach = controller.attach({ router, overlays });

  function schedule(): void {
    if (scheduled || disposed) return;
    scheduled = true;
    defer(() => {
      void overlays.whenSettled().then(() => {
        scheduled = false;
        if (!disposed) evaluate();
      });
    });
  }

  function strip(): void {
    const loc = router.location;
    const target = loc.pathname + openerQuery(loc.search);
    if (!overlays.replaceCurrent(() => router.replace(target))) schedule();
  }

  function evaluate(): void {
    const loc = router.location;
    const path = norm(loc.pathname);
    const s: ViewerSession | null = controller.current();
    const open = controller.isOpen();
    // H2: the viewer's path was left (a Stash page, another screen): dismiss without a back().
    if (open && s && norm(s.pathname) !== path) {
      if (s.entry === "pushed") overlays.depth(); // RT-01's reconcile drops the abandoned entry (onClose -> closing)
      if (controller.isOpen()) controller.dismiss();
    }
    if (!isViewerScreen(loc.pathname, drawsHome)) {
      visit.fresh = false;
      return;
    }
    if (controller.isOpen()) {
      const cur = controller.current();
      // H2: an adopted viewer on an entry of its path without `image=`: dismissed, no back(), no strip.
      if (cur && cur.entry === "adopted" && !hasViewerImage(loc.search)) controller.dismiss();
      else if (cur && norm(cur.pathname) === path && hasViewerImage(loc.search)) {
        // H2b (G18): the viewer stays open, but the entry the router landed on may name an older photo than the one
        // shown (a Back from a window that paged, a Back onto an older viewer entry): the address is made to name the
        // photo shown, once (the viewer's rewrite is a replace: no new entry, no re-mount of the opener).
        controller.syncAddress(new URLSearchParams(loc.search).get(VIEWER_QUERY_IMAGE));
      }
      visit.fresh = false;
      return;
    }
    if (!hasViewerImage(loc.search)) {
      visit.fresh = false;
      return;
    }
    if (visit.fresh) {
      visit.fresh = false;
      const n = visit.n;
      const search = loc.search;
      opening = n;
      void reports.wait(path, waitMs, timers).then(() => {
        if (disposed || opening !== n) return;
        opening = 0;
        const now = router.location;
        // The address moved while we waited: the next evaluation decides (the visit is no longer fresh).
        if (visit.n !== n || now.search !== search || controller.isOpen()) return;
        if (!isViewerScreen(now.pathname, drawsHome)) return;
        const q = readViewerQuery(now.search);
        if (q.imageId === null) return;
        controller.adopt(q.list ?? singleList(q.imageId)); // H4
      });
      return;
    }
    if (opening === visit.n) return; // a fresh-mount open is still waiting for this visit
    strip(); // H3: a mounted screen
  }

  const unlisten = router.listen((location) => {
    const path = norm(location.pathname);
    if (path !== visit.path) {
      reports.reset(path);
      visit = { path, fresh: true, n: visit.n + 1 };
      opening = 0;
    }
    schedule();
  });
  schedule();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      opening = 0;
      unlisten();
      detach();
    },
  };
}

// ---- the slot and the React host ------------------------------------------------------------------------------------

export interface ViewerLayerProps {
  readonly session: ViewerSession;
  /** The viewer's own close (X, Escape at the viewer's level): open.ts O6 / O3. */
  readonly close: () => void;
  /** Paging settled on `index` (image `imageId`): open.ts O4. */
  readonly settled: (index: number, imageId: string) => void;
  /** The close flight ended: the session ends. */
  readonly closed: () => void;
  /** IV-15: the layer moved between the grid and the single view (open.ts setGrid); optional so a layer without a grid ignores it. */
  readonly setGrid?: (grid: boolean, at?: { readonly index: number; readonly imageId: string }) => void;
}
export type ViewerLayer = React.ComponentType<ViewerLayerProps>;

let registeredLayer: ViewerLayer | null = null;
const layerListeners = new Set<() => void>();
/** IV-19b registers the viewer's layer here; returns the unregister. */
export function registerViewerLayer(layer: ViewerLayer): Unsubscribe {
  registeredLayer = layer;
  layerListeners.forEach((l) => l());
  return () => {
    if (registeredLayer === layer) {
      registeredLayer = null;
      layerListeners.forEach((l) => l());
    }
  };
}

function useRegisteredLayer(): ViewerLayer | null {
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    const l = () => tick((n) => n + 1);
    layerListeners.add(l);
    return () => {
      layerListeners.delete(l);
    };
  }, []);
  return registeredLayer;
}

function useSession(controller: ViewerController): ViewerSession | null {
  const [s, set] = React.useState<ViewerSession | null>(() => controller.current());
  React.useEffect(() => {
    set(controller.current());
    return controller.subscribe(set);
  }, [controller]);
  return s;
}

export interface ViewerHostProps {
  /** The layer to draw (else the registered one). Without either the host does nothing. */
  readonly layer?: ViewerLayer;
  /** Test seams; the product leaves them out. */
  readonly controller?: ViewerController;
  readonly overlays?: AddressOverlayHistory;
}

/** The shell-level host: mount ONCE in the shell's frame (inside Stash's router). */
export function ViewerHost(props: ViewerHostProps): React.ReactElement | null {
  const router = useHistory() as unknown as ViewerRouter;
  const controller = props.controller ?? viewerController();
  const registered = useRegisteredLayer();
  const Layer = props.layer ?? registered;
  const session = useSession(controller);
  const hasLayer = Layer !== null;
  const givenOverlays = props.overlays;
  React.useEffect(() => {
    if (!hasLayer) return;
    const overlays = givenOverlays ?? addressHistoryOf(shellOverlayHistory());
    if (!overlays) {
      console.error("[toasty] the overlay history has no address additions; the image viewer is off");
      return;
    }
    const host = createViewerHost(controller, { router, overlays, frontPageDrawsHome: () => !frontPageShowsStash() });
    return () => host.dispose();
  }, [router, controller, hasLayer, givenOverlays]);
  if (!session || !Layer) return null;
  const id = session.id;
  return (
    <Layer key={id} session={session} close={() => controller.close()}
      settled={(index, imageId) => controller.settled(index, imageId)} closed={() => controller.closed(id)}
      setGrid={(grid, at) => controller.setGrid(grid, at)} />
  );
}
