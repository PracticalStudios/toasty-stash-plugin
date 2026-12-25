/**
 * IV-19a host.tsx: the ONE shell-level host of the image viewer (PLAN-GALLERY IV-F02, A22 items 2 and 5; rows IV-017,
 * IV-018). It watches Stash's router's `location.search` for `image=` and draws the viewer's layer, which is a SLOT:
 * IV-19b registers the real layer (registerViewerLayer) or the shell passes one (`layer` prop); without a layer the host
 * does nothing at all (no open, no strip), so the page is never left with an invisible viewer.
 *
 * RULES (binding; open.ts O1-O8 are the session's):
 *  H1 Plugin screens only (and Stash's own gallery page, `/galleries/<id>`, whose pictures open this viewer: galleryPage.ts): the host
 *     acts only when the router path is a plugin screen (`matchRoute` not null) or that gallery page and, for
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
 *     `replace(samePath + query)` inside RT-01's replaceCurrent and shows no layer; nothing remounts. (H7 below: a POP onto such an
 *     entry reopens the viewer instead.)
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
 *  H6 Stash rewrites its own list page's address on arrival (it keeps its own parameters and drops `image=` and `list=`). A fresh visit
 *     whose router address has lost `image=` opens from the address the visit arrived with: the page's load address (loadAddressSearch:
 *     a reload, a pasted address) or the router's own change event (a Back onto the entry), and then writes the canonical address
 *     over Stash's. A Stash replace of the address while the open waits does not cancel it (only a push or a pop does). A Forward onto a
 *     mounted page stays H3's (stripped): the viewer is not reopened there, with the default order or any other.
 *
 *  H7 Back closes the viewer (its entry stays in the forward list); a Forward (any pop) onto an entry with `image=` while no viewer is open
 *     and the screen is mounted reopens the viewer on that photo and mode (the entry's own token), ADOPTING the entry: no new entry,
 *     the address kept with `image=` (also after Stash's own rewrite of it, read from the router's change event). Back again lands on
 *     the entry without `image=` and dismisses it (H2), so Back and Forward repeat consistently. A push or replace carrying `image=`
 *     on a mounted screen is still stripped (H3).
 *
 * The layer gets ViewerLayerProps: the session (list, origin, grid, flight, phase), `close` (X, Escape at the viewer's
 * level), `settled(index, imageId)` (paging settled, and the first photo when its id was not known at the open) and
 * `closed()` (its close flight ended). The windows the layer opens push plain RT-01 entries (`push(onClose)`, no query):
 * they keep the viewer's address (IV-F01).
 */

import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import type { Unsubscribe } from "../core/api";
import { addressHistoryOf } from "../core/history";
import type { AddressOverlayHistory } from "../core/history";
import { shellOverlayHistory } from "../shell/Drawer";
import { frontPageShowsStash } from "../shell/frontPage";
import { matchRoute } from "../shell/routes";
import { installGalleryPageClicks, readyForViewer } from "./galleryPage";
import { galleryPageId } from "./index";
import { VIEWER_QUERY_IMAGE, readViewerQuery, singleList } from "./imageList";
import type { ImageListSort } from "./imageList";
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
  /** H6 test seam: the page's load address search when it carries `image=` for the router's path. Default: read from the document (loadAddressSearch). */
  readonly loadSearch?: string | null;
}

export interface ViewerHost {
  dispose(): void;
}

/** True when the host may act on this router path (H1). */
export function isViewerScreen(pathname: string, frontPageDrawsHome: () => boolean): boolean {
  if (!matchRoute(pathname)) return galleryPageId(pathname) !== null; // H1: Stash's own gallery page too (galleryPage.ts)
  return norm(pathname) !== "/" || frontPageDrawsHome();
}

let loadAddressUsed = false;
/**
 * H6 Stash rewrites its own list page's address (it puts `sortby`, `perPage`, `p` in its own order and drops the parts it does not know,
 * `image=` and `list=` among them) on arrival, before or while this host starts. So the address the page was LOADED with (a reload, a
 * pasted address: the document's navigation entry) is read here, once per page load, for the router's path `pathname`; null when it has
 * no `image=` or names another page. A Back or Forward arrival is read from the router's own change event instead (createViewerHost).
 */
export function loadAddressSearch(pathname: string): string | null {
  if (loadAddressUsed) return null;
  try {
    const nav = performance.getEntriesByType("navigation")[0];
    if (!nav) return null;
    const u = new URL(nav.name);
    return norm(u.pathname).endsWith(norm(pathname)) && hasViewerImage(u.search) ? u.search : null;
  } catch {
    return null;
  }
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
  /** H6: the last address with `image=` this visit's path arrived with (the load address, or a router change before Stash's own rewrite). */
  let seen: { path: string; search: string } | null = null;
  const loaded = env.loadSearch === undefined ? loadAddressSearch(router.location.pathname) : env.loadSearch;
  loadAddressUsed = true;
  if (loaded !== null && hasViewerImage(loaded)) seen = { path: visit.path, search: loaded };
  /** Router changes that are a visit (a push or a pop); Stash's own rewrites are replaces and do not count (H6). */
  let moves = 0;
  /** H7: the address of the last pop that carried `image=` (Stash may rewrite it before the evaluation) and its `moves`. */
  let popSeen: { path: string; search: string; moves: number } | null = null;
  /** H6: `moves` when this host's adopted viewer opened, and how often Stash's replace was undone since. */
  let adoptedAt = -1;
  let restores = 0;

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
      popSeen = null; // H7: a viewer that is open already took (or does not need) the pop
      const cur = controller.current();
      // H2: an adopted viewer on an entry of its path without `image=`: dismissed, no back(), no strip.
      if (cur && cur.entry === "adopted" && !hasViewerImage(loc.search)) {
        // H6: Stash's own replace of its list address (no push, no pop since the viewer opened) took `image=` off: the address is written
        // again (a few times at most, so a page that strips it every time cannot loop); a pop or a push onto an entry without it dismisses.
        if (moves === adoptedAt && restores < 3 && norm(cur.pathname) === path) {
          restores++;
          controller.syncAddress(null);
        } else controller.dismiss();
      } else if (cur && norm(cur.pathname) === path && hasViewerImage(loc.search)) {
        // H2b (G18): the viewer stays open, but the entry the router landed on may name an older photo than the one
        // shown (a Back from a window that paged, a Back onto an older viewer entry): the address is made to name the
        // photo shown, once (the viewer's rewrite is a replace: no new entry, no re-mount of the opener).
        controller.syncAddress(new URLSearchParams(loc.search).get(VIEWER_QUERY_IMAGE));
      }
      visit.fresh = false;
      return;
    }
    // H6: a fresh visit whose address Stash already rewrote (no `image=` left) opens from the address it arrived with.
    const here = hasViewerImage(loc.search) ? loc.search : visit.fresh && seen !== null && seen.path === path ? seen.search
      : !visit.fresh && popSeen !== null && popSeen.moves === moves && popSeen.path === path ? popSeen.search : null; // H7: Stash may rewrite a popped address before this runs
    if (here === null) {
      visit.fresh = false;
      return;
    }
    if (visit.fresh) {
      popSeen = null; // H7: a fresh visit uses `seen` (H6)
      visit.fresh = false;
      const n = visit.n;
      const search = here;
      const movesAt = moves;
      opening = n;
      void reports.wait(path, waitMs, timers).then(() => {
        if (disposed || opening !== n) return;
        opening = 0;
        const now = router.location;
        // A push or a pop while we waited: the next evaluation decides (the visit is no longer fresh). Stash's own replace of its list address (H6) is not one.
        if (visit.n !== n || moves !== movesAt || controller.isOpen()) return;
        if (!isViewerScreen(now.pathname, drawsHome)) return;
        const q = readViewerQuery(hasViewerImage(now.search) ? now.search : search);
        if (q.list === null && q.imageId === null) return;
        adoptedAt = moves;
        restores = 0;
        controller.adopt(q.list ?? singleList(q.imageId as string)); // H4
      });
      return;
    }
    if (opening === visit.n) return; // a fresh-mount open is still waiting for this visit
    // H7: a pop (Back or Forward) onto an entry with `image=` on a mounted screen reopens the viewer on that entry (adopted, no new entry).
    if (popSeen !== null && popSeen.moves === moves && popSeen.path === path) {
      const q = readViewerQuery(hasViewerImage(loc.search) ? loc.search : popSeen.search);
      popSeen = null;
      if (q.list !== null || q.imageId !== null) {
        adoptedAt = moves;
        restores = 0;
        controller.adopt(q.list ?? singleList(q.imageId as string));
        return;
      }
    }
    strip(); // H3: a mounted screen (a push or a replace with `image=`)
  }

  const unlisten = router.listen((location, action) => {
    const path = norm(location.pathname);
    if (action !== "REPLACE") moves++;
    if (path !== visit.path) {
      reports.reset(path);
      visit = { path, fresh: true, n: visit.n + 1 };
      opening = 0;
      seen = null;
    }
    if (hasViewerImage(location.search)) {
      seen = { path, search: location.search };
      popSeen = action === "POP" ? { path, search: location.search, moves } : null;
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
  /** The list was put in another order (the Sort window): open.ts setSort. Optional so a layer without a Sort window ignores it. */
  readonly setSort?: (sort: ImageListSort) => void;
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
  const pathname = useLocation().pathname;
  const onGalleryPage = galleryPageId(pathname);
  // Stash's own gallery page: its pictures open this viewer (galleryPage.ts); that page has no list to restore, so the report is made now (H3).
  React.useEffect(() => {
    if (!hasLayer || onGalleryPage === null) return;
    void (hasViewerImage(router.location.search) || loadAddressSearch(pathname) !== null ? readyForViewer() : Promise.resolve()).then(() => reportListRestored(pathname)); // an address with image= waits for the words and the sheet
    return installGalleryPageClicks(onGalleryPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLayer, onGalleryPage]);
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
      setGrid={(grid, at) => controller.setGrid(grid, at)} setSort={(sort) => controller.setSort(sort)} />
  );
}
