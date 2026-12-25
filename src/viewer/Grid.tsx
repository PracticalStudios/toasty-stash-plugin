/**
 * IV-15 Grid.tsx: the viewer's GRID MODE (component C-IV16; "the gallery theater"): a page of the gallery's photos in the Feed theater's
 * mosaic on a radial near-black ground, under a 48 px bar (close, the gallery's title, "page n / N", Options), with a chevron column at
 * each side from 600 px of window width. Port of the app's lib/features/image/ui/viewer_grid.dart, viewer_grid_cell.dart and
 * viewer_grid_parts.dart; PLAN-GALLERY IV-133 to IV-158 as the plugin changed them for a desktop window:
 *   - the layout is the Feed theater's (`gridLayoutFor` over src/feed/albumLayout.ts), a pure function of the window and the page's
 *     photo sizes; nothing here sets state while measuring without a difference check (the window size is a ResizeObserver reading that
 *     only sets state when width or height changed);
 *   - pages: the page on screen and its two neighbours are mounted side by side; a chevron or a key moves one page with a 240 ms slide on
 *     the sheet curve (a jump under reduced motion); the first page has no previous, the last no next (the chevron is disabled);
 *     page swipe, the pull down and the pinch are touch-only and not built;
 *   - a page whose photos are not all in memory shows the spinner (after 0.3 s, kept 0.5 s) and reads whole: every position of the shown
 *     page is asked for at once (one list read of 40 photos per list page the page touches); the Feed's collage seeds page 1 before
 *     the list is read (F-184);
 *   - a click on a photo opens the single view at it (`onOpen`; a photo whose card is not read yet opens when it arrives); a click on the
 *     empty ground closes (nothing on a page still loading; a failed page is read again at once);
 *   - the list's failed pages are read again quietly by the layer (the page's range is given to it).
 * Keys (Left, Right, Escape) are the layer's: it calls `go` on the handle.
 *
 * Cost: at most three pages of at most 12 cells; thumbnails of the shown page claim the browser first because the neighbours' cells mount
 * after the shown page's; one layout per page per window size (cached).
 */
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import { Pressable } from "../ui/Pressable";
import { Spinner } from "../ui/Spinner";
import { resolveText, text } from "../ui/text";
import type { GridContext } from "./gridContext";
import {
  GRID_BAR_PX, GRID_CHEVRON_PX, GRID_SLIDE_MS, gridClampPage, gridGeometry, gridLayoutFor, gridFullResFor, gridPageAfterResize, gridPageCount, gridPageRange, gridSizeFor, gridSizeOf,
} from "./gridGeometry";
import type { GridWindow } from "./gridGeometry";
import { createViewerWheel } from "./wheel";
import { GridCell } from "./GridCell";
import type { GridCellPicture } from "./GridCell";
import { GridOptions } from "./GridOptions";
import { ViewerBar } from "./ViewerBar";
import type { ViewerBarSort } from "./ViewerBar";
import type { ImageViewerController } from "./controller";

export interface GridHandle {
  /** One page forward (+1) or back (-1) with the slide; false at either end. */
  go(delta: number): boolean;
  /** The first (0) or the last (-1) page (Home and End); false when it is the page on screen. */
  goEnd(last: boolean): boolean;
  /** Focus the grid (so its keys work). */
  focus(): void;
  /** The list position of the first photo of the page on screen (the Single image chip opens the viewer there). */
  firstOfPage(): number;
}

export interface GridProps {
  readonly controller: ImageViewerController;
  readonly title: string;
  /** The gallery being viewed (the bar's "Go to gallery" chip); null: none. */
  readonly galleryId?: string | null;
  /** Photos per page: this visit's Options choice, else the Feed's saved size (IV-137); null = not chosen / not saved (the default by window width). */
  readonly visitSize: number | null;
  readonly savedSize: number | null;
  /** The full-resolution switch: this visit's choice, else the Feed's saved value (IV-138). */
  readonly visitFullRes: boolean | null;
  readonly savedFullRes: boolean | null;
  /** The Feed's collage for the first page, and the gallery's count (null: no seed). */
  readonly seed: Pick<GridContext, "pictures" | "count"> | null;
  /** The page shown first. */
  readonly initialPage: number;
  /** A photo was chosen: its list position and its box in the viewport. */
  readonly onOpen: (index: number, rect: { left: number; top: number; width: number; height: number }) => void;
  readonly onClose: () => void;
  /** The shown page changed (a chevron, a key, a size change): `first` is its first list position. */
  readonly onPage: (page: number, first: number) => void;
  readonly onSize: (n: number) => void;
  readonly onFullRes: (on: boolean) => void;
  readonly overlays?: OverlayHistory;
  /** The grid's page range, as the layer's quiet retries read it. */
  readonly onRange?: (from: number, to: number) => void;
  /** The top bar's view chips and Sort chip (the layer's: ViewerBar.tsx). `onMode("single")` is a press on the Single image chip. */
  readonly onMode?: (next: "single" | "grid") => void;
  readonly sort?: ViewerBarSort;
}

function cardPicture(c: { readonly id: string; readonly title: string | null; readonly basename: string | null; readonly thumbnailUrl: string | null;
  readonly imageUrl: string | null; readonly isVideo: boolean; readonly width: number | null; readonly height: number | null }): GridCellPicture & { readonly width: number | null; readonly height: number | null } {
  const t = (c.title ?? "").trim();
  return { id: c.id, thumbUrl: c.thumbnailUrl, fullUrl: c.isVideo ? null : c.imageUrl, title: t !== "" ? t : c.basename ?? "", width: c.width, height: c.height };
}

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** The window size, kept up to date; state changes only when the size did. */
function useWindowSize(ref: React.RefObject<HTMLElement>): GridWindow {
  const [size, setSize] = React.useState<GridWindow>(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1024,
    height: typeof window !== "undefined" ? window.innerHeight : 768,
  }));
  React.useLayoutEffect(() => {
    const el = ref.current;
    const read = (): void => {
      const w = el !== null && el.clientWidth > 0 ? el.clientWidth : window.innerWidth;
      const h = el !== null && el.clientHeight > 0 ? el.clientHeight : window.innerHeight;
      setSize((s) => (s.width === w && s.height === h ? s : { width: w, height: h }));
    };
    read();
    if (el !== null && typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(read);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [ref]);
  return size;
}

export const ViewerGrid = React.forwardRef<GridHandle, GridProps>(function ViewerGrid(props, handleRef) {
  const { controller, title, seed, onOpen, onClose, onPage, onSize, onFullRes, overlays, onRange } = props;
  const images = controller.images;
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const win = useWindowSize(rootRef);
  const geom = gridGeometry(win);
  const size = gridSizeFor(props.visitSize, props.savedSize, win.width);
  const fullRes = gridFullResFor(props.visitFullRes, props.savedFullRes);
  const [rtl, setRtl] = React.useState(false);
  // Read after every render, but state is set only when the direction really changed (compared with the value drawn, not
  // through a functional setState: one that returns the old value still queues an update that counts toward React's
  // nested-update limit, the EdgeScroller loop of 2026-12-08).
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null || typeof getComputedStyle !== "function") return;
    const r = getComputedStyle(el).direction === "rtl";
    if (r !== rtl) setRtl(r);
  });
  const ready = images.phase === "ready";
  const total = images.length > 0 ? images.length : seed !== null ? seed.count : 0;
  const [page, setPage] = React.useState(() => Math.max(0, props.initialPage));
  const pageNow = gridClampPage(page, total, size);
  const pages = gridPageCount(total, size);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const [pending, setPending] = React.useState<number | null>(null);

  // a size change: the page holding the first photo of the page shown (viewer_grid.dart didUpdateWidget)
  const lastSize = React.useRef(size);
  React.useEffect(() => {
    if (lastSize.current === size) return;
    const next = gridPageAfterResize(pageNow, lastSize.current, size, total);
    lastSize.current = size;
    setPage(next);
    setPending(null);
  }, [size, pageNow, total]);

  // the page on screen: the list follows it (focus), the layer follows it (address)
  const reported = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (pageNow !== page) setPage(pageNow);
    const first = pageNow * size;
    images.focus(first);
    if (reported.current !== null && reported.current !== pageNow) {
      setPending(null);
      onPage(pageNow, first);
    }
    reported.current = pageNow;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNow, size, page]);

  // the page's range for the layer's quiet retries
  const range = gridPageRange(pageNow, total, size);
  React.useEffect(() => {
    onRange?.(range.start, range.end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end]);

  const go = React.useCallback((delta: number): boolean => {
    const target = pageNow + delta;
    if (target < 0 || target >= pages) return false;
    setPage(target);
    return true;
  }, [pageNow, pages]);
  const goEnd = React.useCallback((last: boolean): boolean => {
    const target = last ? pages - 1 : 0;
    if (target === pageNow || target < 0) return false;
    setPage(target);
    return true;
  }, [pageNow, pages]);
  React.useImperativeHandle(handleRef, () => ({ go, goEnd, focus: () => rootRef.current?.focus({ preventScroll: true }), firstOfPage: () => pageNow * size }), [go, goEnd, pageNow, size]);

  // Owner 2026-11-19, item 6: the wheel and the trackpad turn the grid's pages (one flick, one page: viewer wheel rules IV-F12, wheel.ts).
  // A native listener (passive: false) so the page under the layer never scrolls. Not ours: a window or menu that scrolls by itself, the
  // top bar (its chips slide sideways). Ctrl + wheel is eaten (the page under the layer never zooms, as in the single view).
  const wheel = React.useRef(createViewerWheel());
  const goRef = React.useRef(go);
  goRef.current = go;
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const onWheel = (e: WheelEvent): void => {
      if (e.defaultPrevented) return;
      const t = e.target as Element | null;
      if (t !== null && t.closest && t.closest(".ts-sheet, .ts-window, .ts-menu, .ts-ivbar") !== null) return;
      const reduced = reducedMotion();
      // the grid keeps its own rule (the wheel pages, Shift or not): the photo viewer's wheel setting and its Shift rule are the single view's
      const sample = { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, shiftKey: false, timeStamp: e.timeStamp };
      const d = wheel.current.decide(sample, { mode: "page", zoomed: false, blocked: false, rtl: getComputedStyle(el).direction === "rtl", slideMs: reduced ? 0 : GRID_SLIDE_MS });
      if (d === "pass") return;
      e.preventDefault();
      if (d === "next" || d === "previous") goRef.current(d === "next" ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // the neighbours' pages are asked for once the shown page has asked (the app's warm-up): one read per list page not in memory
  React.useEffect(() => {
    if (!ready) return;
    for (const p of [pageNow + 1, pageNow - 1]) {
      if (p < 0 || p >= pages) continue;
      const r = gridPageRange(p, total, size);
      for (let i = r.start; i < r.end; i++) images.ensure(i);
    }
  }, [ready, pageNow, pages, size, total, images]);

  const seedPictures = seed !== null && seed.pictures !== null ? seed.pictures : null;
  /** The picture at a list position: its card when read, else the Feed's collage picture, else null. `ask`: start the read of its page. */
  const pictureAt = (i: number, ask: boolean): (GridCellPicture & { readonly width: number | null; readonly height: number | null }) | null => {
    const c = ask ? images.itemAt(i) : images.peekAt(i);
    if (c !== null) return cardPicture(c);
    if (seedPictures !== null && i < seedPictures.length) {
      const s = seedPictures[i];
      return { id: s.id, thumbUrl: s.url, fullUrl: null, title: s.title, width: s.width, height: s.height };
    }
    return null;
  };

  // a photo chosen before its card was read opens when the card arrives (IV-134)
  React.useEffect(() => {
    if (pending === null) return;
    if (images.peekAt(pending) !== null) {
      setPending(null);
      const el = rootRef.current?.querySelector<HTMLElement>('[data-iv15-pos="' + pending + '"]');
      const r = el !== null && el !== undefined ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      onOpen(pending, { left: r.left, top: r.top, width: r.width, height: r.height });
    }
  });

  const dir = rtl ? -1 : 1;
  const stage = geom.stage;
  const failedHere = ready && (() => {
    for (let i = range.start; i < range.end; i++) if (images.isFailedAt(i)) return true;
    return false;
  })();

  const pageNodes: React.ReactNode[] = [];
  let shownLoaded = true;
  for (const p of [pageNow - 1, pageNow, pageNow + 1]) {
    if (p < 0 || p >= pages) continue;
    const current = p === pageNow;
    const r = gridPageRange(p, total, size);
    const pics: Array<ReturnType<typeof pictureAt>> = [];
    let complete = r.end > r.start;
    for (let i = r.start; i < r.end; i++) {
      const pic = pictureAt(i, current);
      pics.push(pic);
      if (pic === null) complete = false;
    }
    if (current) shownLoaded = complete;
    let cells: React.ReactNode = null;
    if (complete) {
      const layout = gridLayoutFor(pics.map((x) => gridSizeOf(x as { width: number | null; height: number | null })), geom);
      const frameTop = Math.round((stage.height - layout.total) / 2);
      cells = layout.cells.map((c, j) => {
        const pic = pics[j];
        if (pic === null || pic === undefined) return null;
        const x = layout.offsetX + c.x;
        const left = rtl ? stage.width - (x + c.w) : x;
        const pos = r.start + j;
        return (
          <GridCell
            key={pic.id}
            picture={pic}
            left={left}
            top={frameTop + c.y}
            width={c.w}
            height={c.h}
            fullRes={fullRes && current}
            inert={!current}
            posKey={pos}
            onOpen={(_id, rect) => {
              if (images.peekAt(pos) !== null) onOpen(pos, rect);
              else setPending(pos);
            }}
          />
        );
      });
    }
    const extra = current ? {} : { "aria-hidden": true, inert: "" };
    pageNodes.push(
      <div
        key={"p" + p}
        className="ts-iv15__page"
        data-iv15-page={p}
        data-current={current ? "true" : "false"}
        style={{ insetInlineStart: p * 100 + "%" }}
        {...extra}
      >
        {cells}
        {current ? <div className="ts-iv15__pending" data-loaded={complete ? "true" : "false"}><Spinner active={!complete} label={text("imageLoadingSemantic")} /></div> : null}
      </div>,
    );
  }

  const slide = reducedMotion() ? "none" : undefined;
  const stripStyle = { transform: "translateX(" + -pageNow * dir * 100 + "%)", transition: slide } as React.CSSProperties;

  const onRootClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented) return;
    const t = e.target as Element | null;
    if (t === null) return;
    // the bar's buttons, the chevrons, the photos and the Options window keep their own clicks
    if (t.closest("button, a, [role='button'], .ts-window, .ts-iv15__slot, .ts-ivbar") !== null) return;
    const inStage = t.closest(".ts-iv15__stage") !== null;
    if (inStage && !shownLoaded) {
      // a loading page: nothing; a failed one is read again at once
      if (failedHere) void images.retryFailedIn(range.start, range.end);
      return;
    }
    onClose();
  };

  const pageLabel = resolveText(text("feedTheaterPage", { page: pageNow + 1, total: pages }));
  const pageSpoken = resolveText(text("imageGridPageSemantic", { page: pageNow + 1, total: pages }));
  const canPrev = pageNow > 0;
  const canNext = pageNow < pages - 1;
  const chevronStyle = { width: GRID_CHEVRON_PX, top: GRID_BAR_PX } as React.CSSProperties;

  return (
    <div
      ref={rootRef}
      className="ts-iv15"
      data-component="C-IV16"
      data-chevrons={geom.chevrons ? "true" : "false"}
      data-page={pageNow}
      tabIndex={-1}
      onClick={onRootClick}
    >
      <div className="ts-iv15__ground" aria-hidden="true" />
      <ViewerBar
        mode="grid"
        gallery
        onMode={props.onMode ?? ((): void => undefined)}
        sort={props.sort}
        overlays={overlays}
        onClose={onClose}
        closeAttrs={{ "data-iv15-close": "" }}
        title={title}
        galleryId={props.galleryId}
        pageNo={{ text: pageLabel, spoken: pageSpoken }}
        onOptions={() => setOptionsOpen(true)}
      />
      {geom.chevrons ? (
        <>
          <div className="ts-iv15__chev is-prev" style={chevronStyle}>
            <Pressable className="ts-iv15__btn" labelText={resolveText(text("feedTheaterPrevious"))} disabled={!canPrev}
              onPress={() => { go(-1); }} attrs={{ "data-iv-chrome": "", "data-iv15-prev": "" }}>
              <span className="ts-icon ts-icon--chevron-left" aria-hidden="true" />
            </Pressable>
          </div>
          <div className="ts-iv15__chev is-next" style={chevronStyle}>
            <Pressable className="ts-iv15__btn" labelText={resolveText(text("feedTheaterNext"))} disabled={!canNext}
              onPress={() => { go(1); }} attrs={{ "data-iv-chrome": "", "data-iv15-next": "" }}>
              <span className="ts-icon ts-icon--chevron-right" aria-hidden="true" />
            </Pressable>
          </div>
        </>
      ) : null}
      <div className="ts-iv15__stage" data-iv15-stage="" style={{ left: stage.left, top: stage.top, width: stage.width, height: stage.height }}>
        <div className="ts-iv15__strip" style={stripStyle}>{pageNodes}</div>
      </div>
      <OptionsHost
        open={optionsOpen}
        rootRef={rootRef}
        overlays={overlays}
        size={size}
        fullRes={fullRes}
        onSize={onSize}
        onFullRes={onFullRes}
        onDismiss={() => setOptionsOpen(false)}
      />
    </div>
  );
});

/** The Options window, hung from the bar's Options button (found by its attribute: the button is the kit's Pressable). */
function OptionsHost(props: {
  readonly open: boolean;
  readonly rootRef: React.RefObject<HTMLElement>;
  readonly overlays?: OverlayHistory;
  readonly size: number;
  readonly fullRes: boolean;
  readonly onSize: (n: number) => void;
  readonly onFullRes: (on: boolean) => void;
  readonly onDismiss: () => void;
}): React.ReactElement | null {
  const { open, rootRef } = props;
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!open) return;
    const el = rootRef.current !== null ? rootRef.current.querySelector<HTMLElement>("[data-iv15-options-btn]") : null;
    setAnchor((a) => (a === el ? a : el));
  }, [open, rootRef]);
  return <GridOptions open={open} anchor={anchor} overlays={props.overlays} size={props.size} fullRes={props.fullRes} onSize={props.onSize} onFullRes={props.onFullRes} onDismiss={props.onDismiss} />;
}
