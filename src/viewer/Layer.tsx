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
 * NOT built here (other pieces): zoom and pan (IV-09: the `ZoomPort` of state.ts, a no-op now), the O menu, the chip menu and the More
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
import { Pressable } from "../ui/Pressable";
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
import type { ViewerPagerHandle } from "./Pager";
import { createViewerPreloader } from "./preloader";
import { ViewerGrid } from "./Grid";
import type { GridHandle } from "./Grid";
import { peekGridContext, setGridContext } from "./gridContext";
import { gridPageOf, gridSizeFor } from "./gridGeometry";
import { backToGrid, openFromCell } from "./gridMotion";
import type { ViewerPreloader } from "./preloader";
import { imageListSourceFromGallery } from "./pagedList";
import { createImageReads } from "./source";
import type { ImageReads } from "./source";
import { createImageWrites } from "./writes";
import type { ImageWrites } from "./writes";
import { VIEWER_CHROME_SELECTOR, VIEWER_LAYER_ATTR } from "./keys";
import type { ViewerKeyAction } from "./keys";
import type { ImageListRef } from "./imageList";
import type { ViewerLayerProps } from "./host";
import { SENTINEL_ATTR, cycleFrom, installModalFocus } from "./focus";
import {
  backStep, closeMs, closeShrinks, flightFrom, initialViewerUi, noZoom, openMs, overlayMounted, viewerUiReducer,
} from "./state";
import type { ZoomPort } from "./state";
import { viewerCovering } from "./index";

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

/** IV-09 plugs its zoom layer in here: it returns the port the layer hands every zoom action to. Now: nothing zooms. */
function useZoomPort(): ZoomPort {
  return noZoom;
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
  const [controller] = React.useState<ImageViewerController>(() => {
    const c = makeController(session.list);
    if (startsInGrid) c.holdDetail(true); // no photo's detail is read while the grid is up
    return c;
  });
  useControllerTick(controller);
  const serverBack = useServerBack();
  const [gridRange, setGridRange] = React.useState<{ readonly from: number; readonly to: number } | null>(null);
  const zoom = useZoomPort();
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
  /** The host's close is asked once per session: a press while the session is closing asks nothing. */
  const closeViewer = (): void => {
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
    const h = shellOverlayHistory().push(() => {
      overlayHandle.current = null;
      dispatch({ type: "hideOverlay" });
    }, { returnFocus: rootRef.current?.querySelector<HTMLElement>(".ts-iv-pager") ?? null });
    overlayHandle.current = h;
    return () => {
      if (overlayHandle.current === h) {
        overlayHandle.current = null;
        if (h.open) h.close();
      }
    };
  }, [overlayShown]);

  const showOverlay = (): void => {
    if (closingRef.current || controller.current === null) return;
    dispatch({ type: "showOverlay" });
  };
  const hideOverlay = (): void => dispatch({ type: "hideOverlay" });

  // ---- grid mode (IV-15): the moves between the single view and the grid, the choices of the Options window ----
  /** Single to grid (the overlay's grid button, Escape from a photo opened from the grid): the page holding the photo is the page shown (IV-141). */
  const toGrid = (): void => {
    if (closingRef.current || !gridAvailable) return;
    const at = controller.current;
    backToGrid(null, () => {
      dispatch({ type: "hideOverlay" });
      dispatch({ type: "overlayExited" });
      zoom.reset();
      dispatch({ type: "zoomed", zoomed: false });
      const index = controller.index;
      setGridEntry((g) => ({ serial: g.serial + 1, page: gridPageOf(index, gridSizeFor(visitSize, savedSize, window.innerWidth)) }));
      dispatch({ type: "mode", mode: "grid", fromGrid: false });
      controller.holdDetail(true);
      props.setGrid?.(true, at !== null ? { index, imageId: at.id } : undefined);
    });
  };
  /** A grid photo chosen: the single view opens at it (IV-139); Escape returns to the grid at the same page. */
  const openFromGrid = (index: number, rect: { left: number; top: number; width: number; height: number }): void => {
    if (closingRef.current) return;
    openFromCell(rect, () => {
      controller.settle(index); // the detail is held: nothing is read for the old photo
      controller.holdDetail(false); // reads the chosen photo's detail
      dispatch({ type: "mode", mode: "single", fromGrid: true });
      const id = controller.images.peekAt(index)?.id;
      props.setGrid?.(false, id !== undefined ? { index, imageId: id } : undefined);
    });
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
  /** A page turn whose first card was not in memory: the first photo of the page waiting for its address (null: none). */
  const gridWriteWaiting = React.useRef<number | null>(null);
  React.useEffect(() => {
    const first = gridWriteWaiting.current;
    if (first === null) return;
    if (ui.mode !== "grid") { gridWriteWaiting.current = null; return; }
    const id = controller.images.peekAt(first)?.id;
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
    if (uiRef.current.mode === "single" && uiRef.current.fromGrid) toGrid();
    else closeViewer();
  };

  // ---- keys the pager hands up: the overlay, the close, and the zoom actions (one place) ----
  const onKey = (action: ViewerKeyAction, event: KeyboardEvent): void => {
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
  const onWheel = (kind: "zoom" | "pan", event: WheelEvent): void => zoom.wheel(kind, event);

  // Escape while no pager is drawn (loading, empty, failed list): the viewer closes
  const images = controller.images;
  const phase = images.phase;
  const ready = phase === "ready";
  React.useEffect(() => {
    if (ready) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as Element | null;
      // A window nested in or over the viewer takes its own Escape; the layer's OWN root (role="dialog") never counts as one.
      const nested = t !== null && t.closest ? t.closest(".ts-window, .ts-dialog, .ts-sheet, .ts-menu, [role='dialog']") : null;
      if (nested !== null && nested !== rootRef.current) return;
      e.preventDefault();
      closeViewer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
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
  shownId.current = card?.id ?? shownId.current;
  const sidePane = useSidePane();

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
    showOverlay();
  };

  const renderPage = (i: number, info: { readonly current: boolean }): React.ReactNode => {
    const entry = images.peekAt(i);
    return (
      <Page
        entry={entry}
        active={info.current}
        pageFailed={images.isFailedAt(i)}
        onRetryPage={() => void images.retry(i)}
        zoomed={zoom.zoomed}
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
  const seedForGrid = ctx !== null && ctx.pictures !== null ? { pictures: ctx.pictures, count: ctx.count } : null;
  const showGrid = gridMode && (phase === "ready" || ((phase === "loading" || phase === "error") && seedForGrid !== null));
  const onRootKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!showGrid || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const t = e.target as Element | null;
    if (t !== null && t.closest(".ts-window, .ts-dialog, .ts-sheet, .ts-menu, input, textarea, select") !== null) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const rtl = rootRef.current !== null && typeof getComputedStyle === "function" && getComputedStyle(rootRef.current).direction === "rtl";
      e.preventDefault();
      gridRef.current?.go((e.key === "ArrowRight") !== rtl ? 1 : -1);
    } else if (e.key === "Escape" && ready) {
      e.preventDefault();
      closeViewer();
    }
  };

  let body: React.ReactNode;
  if (showGrid) {
    body = (
      <ViewerGrid
        key={gridEntry.serial}
        ref={gridRef}
        controller={controller}
        title={session.list.title ?? ""}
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
      />
    );
  } else if (phase === "loading" || phase === "error") {
    // IV-213 / IV-217: loading shows the spinner; a failed list keeps the loading look and reads again quietly (a click reads at once)
    body = (
      <div className="ts-iv19__state" data-state={phase} onClick={phase === "error" ? () => void images.retry() : undefined}>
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
          overlayOpen={ui.overlay !== "hidden"}
          disabled={closing}
          ariaLabel={stageLabel}
          onKey={onKey}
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
      data-phase={session.phase}
      data-mode={showGrid ? "grid" : "single"}
      onKeyDown={onRootKeyDown}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={stageLabel ?? resolveText(text("imageLoadingSemantic"))}
      style={style}
    >
      <span {...{ [SENTINEL_ATTR]: "start" }} className="ts-iv19__sentinel" tabIndex={0} aria-hidden="true" />
      {body}
      {showGrid ? null : (
        <Pressable
          className="ts-iv19__close"
          labelText={resolveText(text("imageClose"))}
          onPress={onCloseButton}
          attrs={{ "data-iv-chrome": "", "data-iv19-close": "" }}
        >
          <span className="ts-icon ts-icon--close" aria-hidden="true" />
        </Pressable>
      )}
      {!showGrid && overlayMounted(ui) && card !== null ? (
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
          onGrid={gridAvailable ? toGrid : undefined}
          onExited={() => {
            dispatch({ type: "overlayExited" });
            pagerRef.current?.focusStage();
          }}
        />
      ) : null}
      {showGrid ? null : <CounterPill index={index} total={total} zoomed={ui.zoomed} sidePaneOpen={ui.overlay === "shown" && sidePane} />}
      <span {...{ [SENTINEL_ATTR]: "end" }} className="ts-iv19__sentinel" tabIndex={0} aria-hidden="true" />
    </div>
  );
}

/** Exposed for tests: the sentinel step (a sentinel received focus). */
export { cycleFrom };
