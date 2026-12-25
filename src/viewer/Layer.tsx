/**
 * IV-19b Layer.tsx: the image viewer's layer (C-IV01): a full-window, modal layer over the page it was opened from, made of the
 * finished parts: the pager (IV-07), the pages (IV-08), the details overlay (IV-10) and the counter pill, put together with the
 * state machine (state.ts), the modal focus rules (focus.ts) and the logic (controller.ts). It is what src/viewer/host.tsx draws for
 * a session; index.tsx loads this file with a dynamic import on the first open (it is not part of the start-up files).
 *
 * What the layer does (PLAN-GALLERY): IV-026 the back order (state.ts backStep); IV-F06 a click on a chrome button keeps the arrows
 * (the pager); IV-F07 modal focus (focus.ts, two sentinels); IV-F08 "/" and the opener's keys do nothing while it is open (focus.ts;
 * the opener's own handlers ask `viewerController().isOpen()`); IV-F09 `setViewerCovering(true)` while it covers the page (index.tsx);
 * IV-F10 the ground is --ts-wall (iv-19.css); IV-081 / IV-082 the overlay (a click on the photo, Enter, Space, Up, Down show it;
 * its own X, Escape and a click on empty space hide it); IV-213..IV-218 the list's states (loading, empty, error: the loading look
 * and a quiet retry, no failure text and no Retry button); IV-013..IV-015 the flights (a thin form: one transform and one fade).
 *
 * NOT built here (other pieces): zoom and pan (IV-09: ZoomLayer.tsx and zoomController.ts), the O menu, the chip menu and the More
 * window (IV-12: their handlers are not passed, so their controls do nothing or do not appear), the slideshow, rotation.
 *
 * GRID MODE (IV-15, C-IV16): `ui.mode` "grid" draws Grid.tsx instead of the pager (the layer is transparent then; the grid has its own
 * ground). A viewer opened as a Feed gallery post starts there; the overlay's grid button and Escape (the back order's "toGrid") move
 * between the two. The move itself is gridMotion.ts (no flight yet: IV-14). The address carries the mode (open.ts setGrid).
 *
 * Writes: only on an explicit press of the overlay's stars and O pill, through `controller.setRating` and `controller.changeO`.
 * Nothing is written on open, close, paging or hover.
 *
 * History: the layer's own entry is open.ts's (pushed by `openViewer`, or the adopted entry of a reload). The overlay, while shown,
 * has ONE plain RT-01 entry (`shellOverlayHistory().push(onClose)`, no query): Back hides it; its own close pops it.
 */
import * as React from "react";
import type { Scheduler } from "../core/api";
import { isConnectivityError } from "../core/errors";
import { resolveText, text } from "../ui/text";
import { StateBlock } from "../ui/StateBlock";
import { Spinner } from "../ui/Spinner";
import { lockScroll, unlockScroll } from "../ui/scrollLock";
import { shellOverlayHistory } from "../shell/Drawer";
import { screenServices } from "../shell/screenServices";
import { createGallerySource } from "../gallery/source";
import type { GallerySource } from "../gallery/source";
import { createSoundState, bindUserGesture } from "../player/sound";
import type { SoundState } from "../player/api";
import { ImageViewerController } from "./controller";
import { CounterPill } from "./CounterPill";
import { createListRetry } from "./listRetry";
import { ViewerOverlay, useSidePane } from "./Overlay";
import { Page } from "./Page";
import { ViewerPager } from "./Pager";
import { ViewerBar } from "./ViewerBar";
import type { ViewerBarSort } from "./ViewerBar";
import type { ViewerPagerHandle } from "./Pager";
import { createViewerPreloader } from "./preloader";
import { ViewerGrid } from "./Grid";
import type { GridHandle } from "./Grid";
import { peekGridContext, setGridContext } from "./gridContext";
import { gridPageOf, gridSizeFor } from "./gridGeometry";
import { toGrid as flyToGrid, toSingle } from "./gridMotion";
import type { ViewerPreloader } from "./preloader";
import { imageListSourceFromGallery } from "./pagedList";
import { createImageReads } from "./source";
import type { ImageReads } from "./source";
import { createImageWrites } from "./writes";
import type { ImageWrites } from "./writes";
import { VIEWER_CHROME_SELECTOR, VIEWER_LAYER_ATTR, viewerKeyShield, viewerLayerOpen } from "./keys";
import type { ViewerKeyAction } from "./keys";
import { listWithSort } from "./imageList";
import { LOCATE_MAX_MS, locatePhoto } from "./locate";
import type { ImageListRef, ImageListSort } from "./imageList";
import { gallerySortOf, readViewerSortPick, sortSpecOf, viewerSortPickEdit } from "./viewerSort";
import type { SortSpec } from "../filters/api";
import { GALLERY_DEFAULT_SORT } from "../gallery/sorts";
import type { ViewerLayerProps } from "./host";
import { SENTINEL_ATTR, cycleFrom, installModalFocus } from "./focus";
import {
  backStep, closeMs, closeShrinks, flightFrom, initialViewerUi, openMs, overlayMounted, viewerUiReducer,
} from "./state";
import { ZoomCluster, useZoomLayer } from "./ZoomLayer";
import { setViewerWheelMode } from "./wheelMode";
import { PREFS } from "../settings/prefs";
import { viewerCovering } from "./index";
import { pushFirst, pushPlay } from "./pushFlight";

/** The double-click window of the Reels arbiter (src/reels/gestureMath.ts createClickArbiter): a single click on the photo acts after it. */
const CLICK_WAIT_MS = 300;

// ---- the viewer's reads and writes (one set per page load; the detail memory lives in `reads`) -------------------------------

interface ViewerSources {
  readonly gallery: GallerySource;
  readonly reads: ImageReads;
  readonly writes: ImageWrites;
}
let sources: ViewerSources | null = null;
function viewerSources(): ViewerSources {
  if (sources === null) {
    const s = screenServices();
    sources = { gallery: createGallerySource(s.stash), reads: createImageReads(s.stash), writes: createImageWrites(s.stash) };
  }
  return sources;
}

/** A photo's details are read this long (ms) after the pager settled on it, so a burst of next / previous presses reads only the last. */
const DETAIL_SETTLE_MS = 300;

/**
 * Owner 2026-11-19 (item 5, review D3): the remembered sort starts every gallery list the opener did not give an order of its own: a
 * Feed collage, a reload on an address, a photo that is not the first all count. An order in the address that is not the gallery's default
 * wins (an address always records its sort, so a default one in it cannot be told from none). Same images in the pick's order (rule
 * IV-009: the sorted list starts at position 0; a random pick draws its seed here). `from` is the opener's list when the opener named a
 * photo (an id or a position): the layer then finds that photo in the new order (locate.ts) and starts there.
 */
function startingList(list: ImageListRef): { readonly list: ImageListRef; readonly from: ImageListRef | null; readonly wait: boolean } {
  const same = { list, from: null, wait: false };
  if (list.galleryId === null) return same;
  if (list.sort.key !== GALLERY_DEFAULT_SORT.key || list.sort.direction !== GALLERY_DEFAULT_SORT.direction) return same;
  try {
    const store = screenServices().store;
    const saved = readViewerSortPick(store.prefs("home_prefs") as unknown as { readonly [k: string]: unknown });
    // a cold address in a browser with no local copy: the store is still reading, so the pick is asked again when it has read (below)
    if (saved === null) return store.status().phase === "loading" ? { list, from: null, wait: true } : same;
    if (saved.key === GALLERY_DEFAULT_SORT.key && saved.direction === GALLERY_DEFAULT_SORT.direction) return same;
    return { list: listWithSort(list, saved), from: list.imageId !== null || list.index !== 0 ? list : null, wait: false };
  } catch {
    return same;
  }
}

/** Resolves when the user store has read (or failed to), or after `ms`. */
function whenStoreRead(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    let off: (() => void) | null = null;
    let timer = 0;
    const done = (): void => { window.clearTimeout(timer); if (off !== null) off(); signal.removeEventListener("abort", done); resolve(); };
    try {
      const store = screenServices().store;
      if (store.status().phase !== "loading") { resolve(); return; }
      off = store.subscribe((c) => { if (c.kind === "status" ? c.status.phase !== "loading" : c.kind === "prefs") done(); });
    } catch { resolve(); return; }
    timer = window.setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

function makeController(list: ImageListRef): ImageViewerController {
  const s = screenServices();
  const v = viewerSources();
  return new ImageViewerController({
    list,
    listSource: imageListSourceFromGallery(v.gallery, v.reads.readImagesByIds),
    reads: v.reads,
    writes: v.writes,
    scheduler: s.platform.scheduler,
    likes: s.likes,
    gallery: v.gallery,
    log: s.platform.log,
    detailSettleMs: DETAIL_SETTLE_MS,
  });
}

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Re-renders on every change of the controller. */
function useControllerTick(c: ImageViewerController): void {
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => c.subscribe(force), [c]);
}

/** A counter that goes up each time the server answers again after a failure (the quiet retry's "serverBack"). */
function useServerBack(): number {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    const online = screenServices().online;
    return online.subscribe((on) => {
      if (on) setN((k) => k + 1);
    });
  }, []);
  return n;
}

/**
 * IV-032 / IV-218 / IV-220: a failed list or a failed page near the shown one is read again quietly (waits 1, 2, 4, 8, 16, 30 s, then
 * every 5 min; at once when the server answers again). No text, no button.
 */
function useQuietRetries(c: ImageViewerController, scheduler: Scheduler, serverBack: number, gridRange: { readonly from: number; readonly to: number } | null = null): void {
  const images = c.images;
  const phase = images.phase;
  const shown = c.index;
  const failedPages: number[] = [];
  if (phase === "ready") {
    // single mode: the shown photo and its neighbours; grid mode: every photo of the grid page on screen (a grid page can span two list pages)
    const first = gridRange !== null ? gridRange.from : Math.max(0, shown - 1);
    const last = gridRange !== null ? gridRange.to : shown + 1;
    for (let i = first; i <= last && i < images.length; i++) {
      const p = images.pageAt(i);
      if (p !== null && images.isFailedAt(i) && failedPages.indexOf(p) < 0) failedPages.push(p);
    }
  }
  const key = phase + ":" + failedPages.join(",");
  const backRef = React.useRef(serverBack);
  backRef.current = serverBack;
  const retriesRef = React.useRef<Array<ReturnType<typeof createListRetry>>>([]);
  React.useEffect(() => {
    const made: Array<ReturnType<typeof createListRetry>> = [];
    if (phase === "error") {
      const connectivity = images.failure !== null && isConnectivityError(images.failure);
      made.push(createListRetry({
        scheduler, onRetry: () => void images.retry(), timed: !connectivity, serverBack: backRef.current, retryKey: images, retrySlot: null, reads: images.reads,
      }));
    } else if (phase === "ready") {
      for (const p of failedPages) {
        const start = images.startOfPage(p);
        if (start === null) continue;
        const connectivity = ((): boolean => {
          const f = images.failureAt(start);
          return f !== null && isConnectivityError(f);
        })();
        made.push(createListRetry({
          scheduler, onRetry: () => void images.retry(start), timed: !connectivity, serverBack: backRef.current, retryKey: images, retrySlot: p, reads: images.readsAt(start),
        }));
      }
    }
    retriesRef.current = made;
    return () => {
      retriesRef.current = [];
      made.forEach((r) => r.dispose());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, images, scheduler]);
  React.useEffect(() => {
    retriesRef.current.forEach((r) => r.update({ serverBack }));
  }, [serverBack]);
}

export default function ViewerLayer(props: ViewerLayerProps): React.ReactElement {
  const { session } = props;
  const services = React.useMemo(() => screenServices(), []);
  // IV-136: the grid exists only for a gallery's photos. What the Feed handed this open (its saved grid choices, the collage) is read once
  // here and cleared when the layer unmounts (gridContext.ts).
  const gridAvailable = session.list.galleryId !== null;
  const startsInGrid = session.grid && gridAvailable;
  const [ctx] = React.useState(() => peekGridContext(session.list.galleryId));
  React.useEffect(() => () => setGridContext(null), []);
  const [start] = React.useState(() => startingList(session.list));
  const startList = start.list;
  // the photo the opener named, looked up in the remembered order: the view waits (the spinner) until it is found or the search gives up
  const [locating, setLocating] = React.useState(start.from !== null || start.wait);
  const [controller] = React.useState<ImageViewerController>(() => {
    const c = makeController(startList);
    if (startsInGrid) c.holdDetail(true); // no photo's detail is read while the grid is up
    return c;
  });
  // the remembered order started the list: the address says so (the next settle writes the photo shown under it)
  React.useEffect(() => {
    if (startList.sort !== session.list.sort) props.setSort?.(startList.sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useControllerTick(controller);
  React.useEffect(() => {
    if (start.from === null && !start.wait) return undefined;
    const ac = new AbortController();
    let dead = false;
    void (async () => {
      let target = startList;
      let from = start.from;
      if (start.wait) {
        await whenStoreRead(LOCATE_MAX_MS, ac.signal);
        if (dead) return;
        const late = startingList(session.list);
        if (late.list !== session.list) {
          target = late.list;
          from = late.from;
          props.setSort?.(target.sort);
          void controller.resort({ key: target.sort.key, direction: target.sort.direction, seed: target.sort.seed });
        }
      }
      let at: number | null = null;
      if (from !== null) {
        const timer = window.setTimeout(() => ac.abort(), LOCATE_MAX_MS);
        try { at = await locatePhoto(viewerSources().gallery, from, target, ac.signal); } catch { at = null; }
        window.clearTimeout(timer);
      }
      if (dead) return;
      let gaveUp = false;
      if (from !== null && at === null) {
        // D6: the photo was not found in time (a long gallery, a slow server): open in the opener's order at that photo, not at photo 1 of the new one
        target = session.list;
        props.setSort?.(target.sort);
        try { await controller.resort({ key: target.sort.key, direction: target.sort.direction, seed: target.sort.seed }); } catch { /* the list reads again */ }
        if (dead) return;
        at = from.index;
        gaveUp = true;
      }
      const found = at ?? 0;
      if (found > 0) controller.settle(found);
      // D7: the person may have entered the theater during the search (the Gallery chip): after the give-up it opens on the page holding the photo, and the address names it
      const inTheater = uiRef.current.mode === "grid";
      if (target !== session.list || inTheater) setGridEntry((e) => ({ serial: e.serial, page: gridPageOf(found, gridSizeFor(null, savedSize, typeof window !== "undefined" ? window.innerWidth : 1024)) }));
      // A token-only theater address counts its index in the order the token names. Found in the remembered order (or not found, index 0), the
      // address is rewritten to the order shown; with no id known yet it keeps the token as written and the id write below names it when the card is in.
      if (inTheater && (found > 0 || target !== session.list)) {
        const id = controller.images.peekAt(found)?.id ?? (gaveUp ? session.list.imageId ?? undefined : undefined);
        if (id !== undefined) props.setGrid?.(true, { index: found, imageId: id });
        else gridWriteWaiting.current = found;
      }
      setLocating(false);
    })();
    return () => { dead = true; ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const serverBack = useServerBack();
  const [gridRange, setGridRange] = React.useState<{ readonly from: number; readonly to: number } | null>(null);
  const slidRef = React.useRef(false);
  const zoom = useZoomLayer({
    root: () => rootRef.current,
    reduced: reducedMotion,
    enabled: () => uiRef.current.overlay === "hidden" && uiRef.current.mode === "single",
    onDragStart: () => cancelClick(),
  });
  // A reload on a gallery photo (an adopted address, not the grid): the photo the address names is shown, and Escape / X go back to the grid
  // of its gallery, as they do for a photo chosen from the grid.
  const [ui, dispatch] = React.useReducer(viewerUiReducer, startsInGrid, (grid: boolean) => ({
    ...initialViewerUi(), mode: grid ? "grid" as const : "single" as const, fromGrid: !grid && gridAvailable && session.entry === "adopted",
  }));
  const gridMode = ui.mode === "grid" && gridAvailable;
  useQuietRetries(controller, services.platform.scheduler, serverBack, gridMode ? gridRange : null);
  // this visit's Options choices (IV-137, IV-138); the Feed's saved ones stand behind them; a choice is saved through the Feed when one stands behind the grid
  const [visitSize, setVisitSize] = React.useState<number | null>(null);
  const [visitFullRes, setVisitFullRes] = React.useState<boolean | null>(null);
  const savedSize = ctx !== null && ctx.gridSize > 0 ? ctx.gridSize : null;
  const savedFullRes = ctx !== null ? ctx.fullRes : null;
  // where the grid starts when it is entered: the page holding the photo (IV-141); `serial` changes each time the grid is entered (a fresh grid)
  const [gridEntry, setGridEntry] = React.useState(() => ({
    serial: 0,
    page: gridPageOf(session.list.index, gridSizeFor(null, savedSize, typeof window !== "undefined" ? window.innerWidth : 1024)),
  }));
  const gridRef = React.useRef<GridHandle | null>(null);
  const uiRef = React.useRef(ui);
  uiRef.current = ui;
  const closing = session.phase === "closing";
  const closingRef = React.useRef(closing);
  closingRef.current = closing;
  /** The 300 ms wait of a single click on the photo (IV-059); any key, wheel, page move, grid switch or close ends it. */
  const clickWait = React.useRef(0);
  const cancelClick = (): void => window.clearTimeout(clickWait.current);
  /** The host's close is asked once per session: a press while the session is closing asks nothing. */
  const closeViewer = (): void => {
    cancelClick();
    if (closingRef.current) return;
    props.close();
  };

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const pagerRef = React.useRef<ViewerPagerHandle | null>(null);
  const loaded = React.useRef<Set<string>>(new Set());
  const openedId = React.useRef<string | null>(session.list.imageId ?? null);
  const shownId = React.useRef<string | null>(null);

  // The viewer's own sound state (a clip page plays muted; no sound control is built yet) and platform.
  const sound = React.useMemo<SoundState>(() => {
    const s = createSoundState({ platform: services.platform, initial: { muted: true, volume: 1 }, persist: () => undefined });
    return s;
  }, [services]);
  React.useEffect(() => bindUserGesture(document, sound), [sound]);

  // ---- the logic: read the list, release everything at the end ----
  React.useEffect(() => {
    void controller.start();
    return () => controller.dispose();
  }, [controller]);

  // ---- covering (IV-F09), the page under the layer does not scroll, modal focus ----
  React.useEffect(() => {
    viewerCovering(true);
    return () => viewerCovering(false);
  }, []);
  React.useEffect(() => {
    lockScroll();
    return unlockScroll;
  }, []);
  React.useEffect(() => installModalFocus({
    root: () => rootRef.current,
    focusStage: () => pagerRef.current?.focusStage(),
    active: () => !closingRef.current,
  }), []);

  // ---- the preloader (IV-08): one per layer; settle on each paging settle and when neighbors arrive ----
  const preloader = React.useRef<ViewerPreloader | null>(null);
  if (preloader.current === null) preloader.current = createViewerPreloader();
  React.useEffect(() => () => preloader.current?.clear(), []);
  const lastIndex = React.useRef(-1);
  const lastPreKey = React.useRef("");
  const feedPreloader = (): void => {
    const images = controller.images;
    const index = controller.index;
    if (images.phase !== "ready" || (uiRef.current.mode === "grid" && gridAvailable)) return; // the grid asks for no full-size neighbours
    const around = [index - 2, index - 1, index, index + 1, index + 2].map((i) => images.peekAt(i)?.id ?? "-").join(",");
    const key = index + ":" + around;
    if (key === lastPreKey.current) return;
    const direction = lastIndex.current < 0 || index >= lastIndex.current ? 1 : -1;
    lastPreKey.current = key;
    lastIndex.current = index;
    preloader.current?.settle({ index, direction, entryAt: (i) => images.peekAt(i) });
  };
  React.useEffect(feedPreloader);

  // ---- the flight (IV-013 .. IV-015): one transform and one fade ----
  const [entered, setEntered] = React.useState(false);
  const reduced = reducedMotion();
  React.useLayoutEffect(() => {
    let f2 = 0;
    const f1 = window.requestAnimationFrame(() => {
      f2 = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(f1);
      window.cancelAnimationFrame(f2);
    };
  }, []);
  const shrinks = closeShrinks(session.flight, openedId.current, shownId.current);
  const flightClose = closing ? (shrinks ? "card" : session.flight === "card" ? "fade" : "plain") : session.flight;
  const ms = closing ? closeMs(session.flight, reduced) : openMs(session.flight, reduced);
  const from = React.useMemo(() => session.origin === null || typeof window === "undefined" ? null
    : flightFrom(session.origin, { width: window.innerWidth, height: window.innerHeight }), [session.origin]);
  const closedRef = React.useRef(props.closed);
  closedRef.current = props.closed;
  React.useEffect(() => {
    if (!closing) return undefined;
    const t = window.setTimeout(() => closedRef.current(), ms + 20);
    return () => window.clearTimeout(t);
  }, [closing, ms]);

  // ---- the overlay (IV-081, IV-082): its own RT-01 entry while shown ----
  const overlayHandle = React.useRef<{ readonly open: boolean; close(): void } | null>(null);
  const overlayShown = ui.overlay === "shown";
  React.useEffect(() => {
    if (!overlayShown) return undefined;
    // Owner 2026-11-19, item 1 (reproduced: Escape, then Enter within the 240 ms of the exit left the overlay HIDDEN): the entry this effect
    // pushed is popped asynchronously after the overlay was hidden by a key; when the overlay was shown again meanwhile, that old pop's
    // onClose ran and hid the NEW overlay. An entry this effect has let go of (`stale`) no longer hides anything.
    let stale = false;
    const h = shellOverlayHistory().push(() => {
      if (stale) return;
      overlayHandle.current = null;
      dispatch({ type: "hideOverlay" });
    }, { returnFocus: rootRef.current?.querySelector<HTMLElement>(".ts-iv-pager") ?? null });
    overlayHandle.current = h;
    return () => {
      stale = true;
      if (overlayHandle.current === h) {
        overlayHandle.current = null;
        if (h.open) h.close();
      }
    };
  }, [overlayShown]);

  const showOverlay = (): void => {
    cancelClick(); // any other way of opening or closing the overlay ends a single click's pending one
    if (closingRef.current || controller.current === null) return;
    dispatch({ type: "showOverlay" });
  };
  const hideOverlay = (): void => { cancelClick(); dispatch({ type: "hideOverlay" }); };

  // ---- grid mode (IV-15): the moves between the single view and the grid, the choices of the Options window ----
  /** Single to grid (the overlay's grid button, Escape from a photo opened from the grid): the page holding the photo is the page shown (IV-141). */
  const toGrid = (): void => {
    cancelClick();
    if (closingRef.current || !gridAvailable) return;
    const at = controller.current;
    flyToGrid(null, () => {
      dispatch({ type: "hideOverlay" });
      dispatch({ type: "overlayExited" });
      zoom.reset();
      dispatch({ type: "zoomed", zoomed: false });
      const index = controller.index;
      setGridEntry((g) => ({ serial: g.serial + 1, page: gridPageOf(index, gridSizeFor(visitSize, savedSize, window.innerWidth)) }));
      dispatch({ type: "mode", mode: "grid", fromGrid: false });
      controller.holdDetail(true);
      props.setGrid?.(true, at !== null ? { index, imageId: at.id } : undefined);
    }, rootRef.current, controller.index);
  };
  /** A grid photo chosen: the single view opens at it (IV-139); Escape returns to the grid at the same page. */
  const openFromGrid = (index: number, rect: { left: number; top: number; width: number; height: number }): void => {
    if (closingRef.current) return;
    toSingle(rect, () => {
      controller.settle(index); // the detail is held: nothing is read for the old photo
      controller.holdDetail(false); // reads the chosen photo's detail
      dispatch({ type: "mode", mode: "single", fromGrid: true });
      const id = controller.images.peekAt(index)?.id;
      props.setGrid?.(false, id !== undefined ? { index, imageId: id } : undefined);
    }, rootRef.current);
  };
  /** The grid turned to a page: the address names that page's first photo (when its card is known), so a reload reopens on that page. */
  const onGridPage = (_page: number, first: number): void => {
    const id = controller.images.peekAt(first)?.id;
    if (id !== undefined) {
      gridWriteWaiting.current = null;
      props.setGrid?.(true, { index: first, imageId: id });
    } else {
      gridWriteWaiting.current = first; // written by the effect below the moment that card is in memory (a reload then reopens on this page)
    }
  };
  // A viewer opened straight in the theater whose opener did not know the photo's id (a Feed post's frame): the address has no `image=` yet, so
  // Forward could not reopen it. Its address is written the moment the id is known: the card in memory, else the Feed's collage picture at that
  // place (the grid draws the same one first), so a Back before the first page is read still leaves an entry Forward can reopen.
  /** A page turn (or this open) whose first card was not in memory: the first photo of the page waiting for its address (null: none). */
  const gridWriteWaiting = React.useRef<number | null>(startsInGrid && session.list.imageId === null && (session.list.index === 0 || (start.from === null && !start.wait)) ? session.list.index : null);
  React.useEffect(() => {
    let first = gridWriteWaiting.current;
    if (first === null) return;
    if (ui.mode !== "grid") { gridWriteWaiting.current = null; return; }
    if (first > 0 && controller.images.phase === "ready" && first >= controller.images.length) { // an index past the list's end (a hand-made address): the first photo
      first = gridWriteWaiting.current = 0;
      setGridEntry((g) => ({ serial: g.serial + 1, page: 0 }));
    }
    const id = controller.images.peekAt(first)?.id ?? (ctx !== null && ctx.pictures !== null && startList.sort === session.list.sort ? ctx.pictures[first]?.id : undefined);
    if (id === undefined) return;
    gridWriteWaiting.current = null;
    props.setGrid?.(true, { index: first, imageId: id });
  });
  const onGridSize = (n: number): void => {
    setVisitSize(n);
    ctx?.save?.("gridSize", n);
  };
  const onGridFullRes = (on: boolean): void => {
    setVisitFullRes(on);
    ctx?.save?.("theaterFullRes", on);
  };
  /** The X of a photo opened from the grid goes back to the grid; every other X closes the viewer. */
  const onCloseButton = (): void => {
    // D7: during the photo search X closes the viewer, as Escape and Back do (no photo is shown yet to go back from)
    if (!locating && uiRef.current.mode === "single" && uiRef.current.fromGrid) toGrid();
    else closeViewer();
  };

  // ---- the top bar (owner 2026-11-19): the two views as chips, the Sort chip ----
  /** A sort was picked and the address still names the old order: written when the new first photo is known (also when it is the same photo as before, which the pager does not report again). */
  const addressAfterSort = React.useRef(false);
  React.useEffect(() => {
    if (!addressAfterSort.current || controller.images.phase !== "ready") return;
    const c = controller.current;
    if (c === null) return;
    addressAfterSort.current = false;
    if (uiRef.current.mode === "single") props.settled(controller.index, c.id);
  });
  /** The Sort window's pick (the Reels rule gave the next spec): the same images in that order from the first photo (IV-009), remembered. */
  const onSortPick = (next: SortSpec): void => {
    cancelClick();
    const gs = gallerySortOf(next);
    if (closingRef.current || !gridAvailable || gs === null) return;
    void controller.resort(gs); // a random pick has no seed: the list draws a new one, on every pick of Random
    props.setSort?.(controller.sort);
    addressAfterSort.current = true; // the address names the first photo of the new order once its card arrives (below)
    dispatch({ type: "hideOverlay" });
    zoom.reset();
    if (uiRef.current.mode === "grid") {
      setGridEntry((g) => ({ serial: g.serial + 1, page: 0 }));
      gridWriteWaiting.current = 0; // the first photo of the new order names the address when its card arrives
    }
    try {
      const st = services.store;
      st.edit(viewerSortPickEdit(gs, st.newEditId(), services.platform.clock.nowMs()), { immediate: true });
    } catch (e) {
      services.platform.log.warn("[toasty] the viewer's sort pick could not be remembered", e instanceof Error ? e.message : String(e));
    }
  };
  const cs = controller.sort as ImageListSort | undefined; // a controller without a sort (a test's fake) draws no Sort chip
  const barSort: ViewerBarSort | undefined = gridAvailable && cs !== undefined
    ? { spec: { ...sortSpecOf({ key: cs.key, direction: cs.direction }), randomSeed: cs.seed }, changed: cs.key !== GALLERY_DEFAULT_SORT.key || cs.direction !== GALLERY_DEFAULT_SORT.direction, onPick: onSortPick, onOpen: cancelClick }
    : undefined;
  /** A press on a view chip. Single to the theater: the page holding the photo. The theater to single: the first photo of the page on screen. */
  const onBarMode = (next: "single" | "grid"): void => {
    if (closingRef.current || !gridAvailable) return;
    if (next === "grid") {
      if (uiRef.current.mode !== "grid") toGrid();
      return;
    }
    if (uiRef.current.mode === "grid") openFromGrid(gridRef.current !== null ? gridRef.current.firstOfPage() : 0, { left: 0, top: 0, width: 0, height: 0 });
  };

  // ---- keys the pager hands up: the overlay, the close, and the zoom actions (one place) ----
  const onKey = (action: ViewerKeyAction, event: KeyboardEvent): void => {
    cancelClick();
    switch (action) {
      case "showOverlay":
        showOverlay();
        return;
      case "hideOverlay":
        hideOverlay();
        return;
      case "close": {
        // IV-026: Escape one level at a time; with nothing above it, the viewer closes
        const step = backStep(uiRef.current);
        if (step === "hideOverlay") hideOverlay();
        else if (step === "resetZoom") zoom.reset();
        else if (step === "toGrid") toGrid();
        else closeViewer();
        return;
      }
      default:
        zoom.key(action, event);
    }
  };
  const onWheel = (kind: "zoom" | "pan", event: WheelEvent): void => { cancelClick(); zoom.wheel(kind, event); };

  // Escape while no pager is drawn (loading, empty, failed list, or the photo search spinner over a ready list): the viewer closes (the unmount cancels the search)
  const images = controller.images;
  const phase = images.phase;
  const ready = phase === "ready";
  React.useEffect(() => {
    if (ready && !locating) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as Element | null;
      // A window nested in or over the viewer takes its own Escape; the layer's OWN root (role="dialog") never counts as one.
      const nested = t !== null && t.closest ? t.closest(".ts-window, .ts-dialog, .ts-sheet, .ts-menu, [role='dialog']") : null;
      if (nested !== null && nested !== rootRef.current) return;
      e.preventDefault();
      closeViewer();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, locating]);
  // focus: the stage when the pager is there, else the layer itself (so Escape and Tab stay inside)
  React.useEffect(() => {
    if (closing) return;
    if (gridRef.current !== null) gridRef.current.focus(); // the grid's keys (Left, Right, Escape) need focus inside the layer
    else if (ready && pagerRef.current !== null) pagerRef.current.focusStage();
    else if (rootRef.current !== null && !rootRef.current.contains(document.activeElement)) rootRef.current.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ui.mode, gridEntry.serial]);

  const card = controller.current;
  const total = images.length;
  const index = controller.index;
  // Settings > Scroll wheel: read where the viewer lives, so a page load that never built the watch page follows it too; follows changes made meanwhile
  React.useEffect(() => {
    let p: ReturnType<typeof screenServices>["settingsPrefs"] | undefined;
    try { p = screenServices().settingsPrefs; } catch { return undefined; }
    if (p === undefined || typeof p.get !== "function") return undefined;
    const apply = (): void => { try { setViewerWheelMode(p.get(PREFS.wheelMode)); } catch { /* the default stands */ } };
    apply();
    try { return p.subscribe(apply); } catch { return undefined; }
  }, []);
  // IV-09: the zoom layer's state is the viewer's (the counter hides, Escape resets); a page change starts fitted (IV-067)
  React.useEffect(() => { dispatch({ type: "zoomed", zoomed: zoom.zoomed }); }, [zoom.zoomed]);
  React.useEffect(() => { cancelClick(); const slid = slidRef.current; slidRef.current = false; zoom.moved(slid); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  shownId.current = card?.id ?? shownId.current;
  const sidePane = useSidePane();
  // L2: the details pane pushing the photo beside it is one transform flight (pushFlight.ts); the rect it starts from is read while this render is built,
  // before the new layout is in the DOM. Only the overlay's own change plays it: a size-driven change of the form (sidePane) and a zoomed photo are instant.
  const prevPush = React.useRef({ overlay: ui.overlay, side: sidePane });
  const pushRect = React.useRef<DOMRect | null>(null);
  if (prevPush.current.overlay !== ui.overlay && prevPush.current.side === sidePane && sidePane && !zoom.zoomed && !gridMode) pushRect.current = pushFirst(rootRef.current);
  React.useLayoutEffect(() => {
    prevPush.current = { overlay: ui.overlay, side: sidePane };
    const first = pushRect.current;
    pushRect.current = null;
    if (first !== null) pushPlay(rootRef.current, first);
  }, [ui.overlay, sidePane]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSettled = (i: number, id: string): void => {
    if (openedId.current === null) openedId.current = id;
    props.settled(i, id);
    feedPreloader();
  };

  // a click on the photo shows the details overlay (IV-082); a click on a control, or while the photo loads, does nothing
  const onStageClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented || ui.overlay !== "hidden") return;
    const t = e.target as Element | null;
    if (t === null || t.closest(VIEWER_CHROME_SELECTOR) !== null || t.closest("button, a, [role='button']") !== null) return;
    const c = controller.current;
    if (c === null || !(loaded.current.has(c.id) || c.isVideo)) return;
    // IV-059: a click is a click only after the double-click window (300 ms); the second click of a double click cancels it
    cancelClick();
    if (e.detail >= 2) return;
    const at = controller.index;
    // it opens the overlay only on the photo that was clicked and only in the single view
    clickWait.current = window.setTimeout(() => { if (controller.index === at && uiRef.current.mode === "single" && uiRef.current.overlay === "hidden") showOverlay(); }, CLICK_WAIT_MS);
  };
  React.useEffect(() => () => window.clearTimeout(clickWait.current), []);

  const renderPage = (i: number, info: { readonly current: boolean }): React.ReactNode => {
    const entry = images.peekAt(i);
    return (
      <Page
        entry={entry}
        active={info.current}
        pageFailed={images.isFailedAt(i)}
        onRetryPage={() => void images.retry(i)}
        zoomed={zoom.zoomed}
        onFit={zoom.onFit}
        onLoad={(id) => { loaded.current.add(id); }}
        loop
        sound={sound}
        platform={services.platform}
      />
    );
  };

  const stageLabel = card !== null && total > 0
    ? resolveText(text("imageViewerSemantic", { position: index + 1, total, title: (card.title ?? "").trim() !== "" ? (card.title as string) : card.basename ?? "" }))
    : undefined;

  // IV-149 / IV-150: a grid opened from a Feed post shows the post's collage before the list is read; without one it waits for the list
  const seedForGrid = ctx !== null && ctx.pictures !== null && startList.sort === session.list.sort ? { pictures: ctx.pictures, count: ctx.count } : null;
  const showGrid = gridMode && !locating && (phase === "ready" || ((phase === "loading" || phase === "error") && seedForGrid !== null));
  const onRootKeyDown = (e: KeyboardEvent): void => {
    if (!showGrid || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || (rootRef.current !== null && viewerLayerOpen(rootRef.current))) return;
    const t = e.target as Element | null;
    if (t !== null && t.closest(".ts-window, .ts-dialog, .ts-sheet, .ts-menu, input, textarea, select") !== null) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const rtl = rootRef.current !== null && typeof getComputedStyle === "function" && getComputedStyle(rootRef.current).direction === "rtl";
      e.preventDefault();
      gridRef.current?.go((e.key === "ArrowRight") !== rtl ? 1 : -1);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      gridRef.current?.goEnd(e.key === "End");
    } else if (e.key === "Escape" && ready) {
      e.preventDefault();
      closeViewer();
    }
  };

  // the theater's keys and the page shield sit on the window's capture phase, so Stash's own page shortcuts never see a key the viewer takes
  const rootKeyRef = React.useRef(onRootKeyDown);
  rootKeyRef.current = onRootKeyDown;
  React.useEffect(() => {
    const release = viewerKeyShield.hold(() => rootRef.current);
    const h = (e: KeyboardEvent): void => rootKeyRef.current(e);
    window.addEventListener("keydown", h, true);
    return () => {
      window.removeEventListener("keydown", h, true);
      release();
    };
  }, []);

  let body: React.ReactNode;
  if (showGrid) {
    body = (
      <ViewerGrid
        key={gridEntry.serial}
        ref={gridRef}
        controller={controller}
        title={session.list.title ?? ""}
        galleryId={session.list.galleryId}
        visitSize={visitSize}
        savedSize={savedSize}
        visitFullRes={visitFullRes}
        savedFullRes={savedFullRes}
        seed={seedForGrid}
        initialPage={gridEntry.page}
        onOpen={openFromGrid}
        onClose={() => closeViewer()}
        onPage={onGridPage}
        onSize={onGridSize}
        onFullRes={onGridFullRes}
        overlays={shellOverlayHistory()}
        onRange={(from, end) => setGridRange((r) => (r !== null && r.from === from && r.to === end - 1 ? r : { from, to: end - 1 }))}
        onMode={onBarMode}
        sort={barSort}
      />
    );
  } else if (gridMode && (locating || phase === "loading" || phase === "error")) {
    // Owner 2026-11-19: a sort picked in the theater reads the list again: the theater's frame stays (bar, ground) with the spinner, so the
    // view does not flip to the single view's look for a second. A failed read keeps the spinner and reads again quietly (a click: at once).
    body = (
      <div className="ts-iv15 ts-iv15--wait" data-component="C-IV16" data-waiting={locating ? "loading" : phase} onClick={phase === "error" ? () => void images.retry() : undefined}>
        <div className="ts-iv15__ground" aria-hidden="true" />
        <ViewerBar mode="grid" gallery onMode={onBarMode} sort={barSort} overlays={shellOverlayHistory()} onClose={closeViewer} closeAttrs={{ "data-iv15-close": "" }} title={session.list.title ?? ""} galleryId={session.list.galleryId} />
        <div className="ts-iv15__pending" style={{ top: 48 }}><Spinner label={text("imageLoadingSemantic")} /></div>
      </div>
    );
  } else if (locating || phase === "loading" || phase === "error") {
    // IV-213 / IV-217: loading shows the spinner; a failed list keeps the loading look and reads again quietly (a click reads at once)
    body = (
      <div className="ts-iv19__state" data-state={locating ? "loading" : phase} onClick={phase === "error" ? () => void images.retry() : undefined}>
        <Spinner label={text("imageLoadingSemantic")} />
      </div>
    );
  } else if (phase === "empty") {
    body = (
      <div className="ts-iv19__state" data-state="empty">
        <StateBlock kind="empty" icon="image" title={text("imageListEmpty")} />
      </div>
    );
  } else {
    body = (
      <div className="ts-iv19__stage" onClick={onStageClick}>
        <ViewerPager
          ref={pagerRef}
          controller={controller}
          renderPage={renderPage}
          zoomed={zoom.zoomed}
          overlayOpen={ui.overlay === "shown"}
          pageWhileOverlay={sidePane}
          disabled={closing}
          ariaLabel={stageLabel}
          onKey={onKey}
          onMoveKey={cancelClick}
          onPageChange={(slid) => { slidRef.current = slid; }}
          onWheel={onWheel}
          onSettled={onSettled}
        />
      </div>
    );
  }

  const style = {
    ["--iv19-ms" as string]: ms + "ms",
    ...(from !== null ? { ["--iv19-s" as string]: String(from.scale), ["--iv19-dx" as string]: from.dx + "px", ["--iv19-dy" as string]: from.dy + "px" } : {}),
  } as React.CSSProperties;

  return (
    <div
      ref={rootRef}
      className="ts-root ts-iv19"
      {...{ [VIEWER_LAYER_ATTR]: "" }}
      data-component="C-IV01"
      data-in={entered && !closing ? "true" : "false"}
      data-fly={flightClose}
      data-overlay={ui.overlay}
      data-side={sidePane ? "" : undefined}
      data-phase={session.phase}
      data-mode={gridMode ? "grid" : "single"}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={stageLabel ?? resolveText(text("imageLoadingSemantic"))}
      style={style}
    >
      <span {...{ [SENTINEL_ATTR]: "start" }} className="ts-iv19__sentinel" tabIndex={0} aria-hidden="true" />
      {body}
      {gridMode ? null : (
        <ViewerBar
          mode="single"
          gallery={gridAvailable}
          onMode={onBarMode}
          sort={barSort}
          galleryId={session.list.galleryId}
          overlays={shellOverlayHistory()}
          onClose={onCloseButton}
          closeAttrs={{ "data-iv19-close": "" }}
          closeClass="ts-iv19__close"
          details={card !== null ? { open: ui.overlay === "shown", onToggle: () => (ui.overlay === "shown" ? hideOverlay() : showOverlay()) } : undefined}
        />
      )}
      {!gridMode && overlayMounted(ui) && card !== null ? (
        <ViewerOverlay
          open={ui.overlay === "shown"}
          card={card}
          detail={controller.detail}
          index={index}
          total={total}
          overlays={shellOverlayHistory()}
          onClose={hideOverlay}
          onRate={(r) => { void controller.setRating(r); }}
          onAddO={() => { void controller.changeO("increment"); }}
          onOMenu={() => { /* IV-12 */ }}
          pins={false}
          onExited={() => {
            dispatch({ type: "overlayExited" });
            pagerRef.current?.focusStage();
          }}
        />
      ) : null}
      {!gridMode && zoom.zoomed && zoom.controller !== null && ui.overlay === "hidden" ? <ZoomCluster controller={zoom.controller} focusStage={() => pagerRef.current?.focusStage()} onAction={cancelClick} /> : null}
      {gridMode ? null : <CounterPill index={index} total={total} zoomed={ui.zoomed} sidePaneOpen={ui.overlay === "shown" && sidePane} onSeek={closing ? undefined : (i) => controller.settle(i)} thumbAt={(i) => controller.images.peekAt(i)?.thumbnailUrl ?? null} />}
      <span {...{ [SENTINEL_ATTR]: "end" }} className="ts-iv19__sentinel" tabIndex={0} aria-hidden="true" />
    </div>
  );
}

/** Exposed for tests: the sentinel step (a sentinel received focus). */
export { cycleFrom };
