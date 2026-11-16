// FD-08: the Feed's gallery card (C-F29 frame, C-F30 count badge, C-F31..C-F34 collage with its waiting placeholder, reveal,
// cells and click). Styles: src/ui/feed/fd-08.css (this piece) and src/ui/feed/ui-10.css (the waiting placeholder, UI-10).
// Logic without drawing (the reveal rule, gallery preparation, the layout cache) is in galleryPrep.ts; the layout is
// albumLayout.ts (FD-07, equal to the app's on 580 cases). Nothing here computes a layout.
//
// The card keeps its final box: the collage frame's height comes from the layout (or from the cover's shape while the
// pictures are not known) and is set on the frame at its FIRST draw; pictures arriving, the placeholder fading out and a
// late picture appearing change nothing about any box (decision D214). Opening: the card calls `onOpen` (the frame, the
// header, the count badge) or `onOpenImage` (a cell); the caller opens Stash's lightbox in place (feed/api.ts FE6).
import * as React from "react";
import type { Scheduler } from "../core/api";
import type { PressInfo, PinnedState, GalleryCollageProps } from "../ui/props";
import { Pressable } from "../ui/Pressable";
import { Picture } from "../ui/Picture";
import { StudioLink } from "../home/StudioLink";
import { resolveText, text } from "../ui/text";
import { effectiveBatchSize, feedGalleryReadSize } from "./albumLayout";
import type { GalleryCardLayout, WindowSize } from "./api";
import {
  createCollageCache, createGalleryReveal, createPreparedGalleries, galleryPicturesFor, preparedPictureOf,
} from "./galleryPrep";
import type {
  CollageCache, GalleryRevealState, PrepGallery, PreparedGalleries, PreparedPicture, ReadGalleryImages,
} from "./galleryPrep";

// ---------------------------------------------------------------------------------------------------------------------
// Shared defaults
// ---------------------------------------------------------------------------------------------------------------------

/** The browser's timers as the platform's scheduler. The Feed passes Platform.scheduler; a card without one uses this. */
export const browserScheduler: Scheduler = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (h) => window.clearTimeout(h),
};

/** Thumbnail addresses that finished loading in this page (G3). Bounded: the oldest go out first (a Set keeps insertion order). */
const LOADED_THUMBS_CAP = 300;
const LOADED_THUMBS = new Set<string>();
function rememberLoadedThumb(url: string): void {
  LOADED_THUMBS.delete(url); // a repeat counts as the newest
  LOADED_THUMBS.add(url);
  while (LOADED_THUMBS.size > LOADED_THUMBS_CAP) {
    const oldest = LOADED_THUMBS.values().next().value;
    if (oldest === undefined) break;
    LOADED_THUMBS.delete(oldest);
  }
}
/** For tests: forget every loaded thumbnail, so one test's state does not reach the next. */
export function resetLoadedThumbsForTests(): void { LOADED_THUMBS.clear(); }

let sharedCollages: CollageCache | null = null;
/** The layout cache a card uses when the Feed passes none. */
export function defaultCollageCache(): CollageCache {
  if (sharedCollages === null) sharedCollages = createCollageCache();
  return sharedCollages;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---------------------------------------------------------------------------------------------------------------------
// The reveal as a hook
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The reveal rule of galleryPrep.ts for one collage: a new reveal (with its own 3 s cap) for every new set of cells, as the
 * app builds a new collage state for a new layout. `onCellDecoded(i)` is safe to call from a picture's ref callback.
 */
export function useGalleryCollageReveal(signature: string, cells: number, scheduler: Scheduler, reducedMotion: boolean | undefined,
  /** F8: pictures already decoded in this card, by cell order (a new reveal after a width change counts them at once: a cell that stays mounted reports no second time). */
  alreadyDecoded?: ReadonlyArray<boolean>):
  { readonly state: GalleryRevealState; readonly onCellDecoded: (index: number) => void } {
  const ctrl = React.useMemo(
    () => createGalleryReveal({ cells, scheduler, reducedMotion: reducedMotion === true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, cells, scheduler],
  );
  const [state, setState] = React.useState<GalleryRevealState>(ctrl.state());
  React.useLayoutEffect(() => {
    setState(ctrl.state());
    const off = ctrl.subscribe(setState);
    ctrl.setReducedMotion(reducedMotion === true || prefersReducedMotion());
    if (alreadyDecoded !== undefined) alreadyDecoded.forEach((d, i) => { if (d) ctrl.cellDecoded(i); });
    ctrl.start();
    setState(ctrl.state());
    return () => { off(); ctrl.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, reducedMotion]);
  // A state read in the render that follows a new controller is that controller's, not the last one's.
  const shown = ctrl.state() === "revealed" ? "revealed" : state;
  const onCellDecoded = React.useCallback((i: number) => ctrl.cellDecoded(i), [ctrl]);
  return { state: shown, onCellDecoded };
}

// ---------------------------------------------------------------------------------------------------------------------
// The collage (C-F31 .. C-F34), presentational
// ---------------------------------------------------------------------------------------------------------------------

/** GalleryCollageProps (src/ui/props.ts) plus what the type cannot say: the placeholder's box (D214), the cells' spoken
 *  names, the menu gesture and pinned looks for the gallery. */
export interface GalleryCollageViewProps extends GalleryCollageProps {
  /** The cells' bounding box inside the frame (AlbumCollage.boxLeft / boxWidth); the waiting placeholder takes exactly it
   *  (D214). Absent while no layout exists: the placeholder then fills the whole frame. */
  readonly box?: { readonly left: number; readonly width: number } | null;
  /** The spoken name of each cell (the picture's display title), in cell order. */
  readonly cellLabels?: ReadonlyArray<string>;
  /** The spoken name of the frame (the post's title). */
  readonly frameLabel?: string;
  /** Right-click, Menu key, Shift + F10 on the frame or a cell (the card's menu). */
  readonly onMenu?: (info: PressInfo) => void;
  /** Gallery only: a pinned look on the frame, or on one cell. */
  readonly pin?: PinnedState;
  readonly cellPin?: { readonly index: number; readonly state: PinnedState };
  /** Gallery only: the placeholder's opacity is the stylesheet's (the fade is drawn as one still). Live use leaves it unset. */
  readonly frozen?: boolean;
  /** True when the pictures are not known yet (no cells): the placeholder is the whole frame. */
  readonly pending?: boolean;
  /** The width (px) the layout (heightPx, the cells, the box) was computed for. When given, the frame is `width: 100 %` with
   *  `aspect-ratio: frameWidthPx / heightPx` and every cell and the box sit in percent of that width and height, so the drawn collage
   *  follows the card's width in the same layout pass (no JavaScript width is read at draw time). Absent: px, as before. */
  readonly frameWidthPx?: number;
  /** The studio's id (the same post read): the name on the frame is then a link to Stash's studio page. */
  readonly studioId?: string | null;
  /** Real links (Home's rule): the frame is a link to the gallery's page, each cell a link to its image's page. A plain click is
   *  still `onOpen` / `onOpenImage`; Ctrl, Cmd, Shift and middle clicks are left to the browser (a new tab). */
  readonly frameHref?: string;
  readonly cellHref?: (imageId: string) => string;
}

export function GalleryCollage(props: GalleryCollageViewProps): React.ReactElement {
  const { state, heightPx, cells, studio, studioId, onOpenImage, onOpen, onCellDecoded, box, cellLabels, frameLabel, onMenu, pin, cellPin, frozen, frameHref, cellHref, frameWidthPx } = props;
  const wait = state !== "revealed";
  // Percent of the layout's own width and height (frameWidthPx, heightPx): the frame's box and every cell scale with the card's width.
  const scaled = frameWidthPx !== undefined && frameWidthPx > 0 && heightPx > 0;
  const fw = frameWidthPx as number;
  const pctW = (v: number): string => (v / fw * 100) + "%";
  const pctH = (v: number): string => (v / heightPx * 100) + "%";
  const waitStyle: React.CSSProperties = {};
  if (box) { waitStyle.left = scaled ? pctW(box.left) : box.left; waitStyle.right = "auto"; waitStyle.width = scaled ? pctW(box.width) : box.width; }
  if (state === "revealing" && !frozen) waitStyle.opacity = 0; // the fade runs from the waiting look to nothing
  return (
    <div
      className={"ts-feed-collage is-" + state + (pin === "pressed" ? " is-pressed" : "") + (pin === "focus" ? " is-focus" : "")}
      data-component="C-F31 C-F34"
      style={scaled ? { aspectRatio: fw + " / " + heightPx } : { height: heightPx }}
    >
      <Pressable
        className="ts-feed-collage__hit"
        href={frameHref}
        labelText={frameLabel}
        attrs={{ "aria-description": resolveText(text("feedOpenTheaterHint")) }}
        onPress={() => onOpen()}
        onMenu={onMenu}
      />
      {cells.map((c, i) => (
        <div key={c.imageId} className="ts-feed-collage__cellbox" style={scaled ? { left: pctW(c.x), top: pctH(c.y), width: pctW(c.w), height: pctH(c.h) } : { left: c.x, top: c.y, width: c.w, height: c.h }}>
          <Pressable
            className="ts-feed-collage__cell"
            componentId="C-F33"
            href={cellHref !== undefined ? cellHref(c.imageId) : undefined}
            labelText={cellLabels && cellLabels[i] !== undefined ? cellLabels[i] : undefined}
            pin={cellPin && cellPin.index === i ? cellPin.state : undefined}
            onPress={() => onOpenImage(c.imageId)}
            onMenu={onMenu}
          >
            <Picture src={c.url === "" ? null : c.url} alt="" eager onLoaded={() => onCellDecoded(c.imageId)} />
          </Pressable>
        </div>
      ))}
      {wait ? (
        <span
          className="ts-feed-collage__wait"
          data-component="C-F32"
          aria-hidden="true"
          style={waitStyle}
          onClick={() => onOpen()}
          onContextMenu={(e) => { if (onMenu) { e.preventDefault(); onMenu({ at: { x: e.clientX, y: e.clientY }, shift: e.shiftKey, source: "pointer" }); } }}
        />
      ) : null}
      {studio !== null && studio !== "" ? <StudioLink tag="p" id={studioId} name={studio} className="ts-feed-media__studio" component="C-F20" /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The card (C-F29)
// ---------------------------------------------------------------------------------------------------------------------

export interface GalleryCardProps {
  readonly itemKey: string;
  /** The post's title: the spoken name of the frame. */
  readonly title: string;
  /** The studio name drawn on the frame's top end, or null. */
  readonly studio: string | null;
  /** The studio's id (the same post read): the name is then a link to Stash's studio page. */
  readonly studioId?: string | null;
  readonly galleryCount: number | null;
  readonly postCount: number | null;
  /** The card's data is loaded (an unloaded card is never hidden). */
  readonly hydrated: boolean;
  /** The gallery's pictures known so far, in the gallery's order (from PreparedGalleries / useGalleryPictures); empty while unknown. */
  readonly pictures: ReadonlyArray<PreparedPicture>;
  /** The cover's size, for the waiting height before any picture is known. */
  readonly coverWidth?: number | null;
  readonly coverHeight?: number | null;
  /** The card's width in px (the slot context's cardWidthPx). */
  readonly cardWidth: number;
  /** The Feed setting "gridSize" (0 or another value: by device). */
  readonly gridSize: number;
  /** The browser window size, for the "by device" grid size. */
  readonly window: WindowSize;
  /** The header row above the collage (FD-04's, C-F13). */
  readonly header: React.ReactNode;
  /** The reactions bar at the end of the footer row (FD-04's, C-F25). */
  readonly reactions: React.ReactNode;
  /** The frame, the header and the count badge were activated: the caller opens Stash's lightbox. */
  readonly onOpen: () => void;
  /** A cell was activated (the picture's id and its index in the gallery's order). */
  readonly onOpenImage: (imageId: string, index: number) => void;
  /** The card's menu (right-click, Menu key). */
  readonly onMenu?: (info: PressInfo) => void;
  /** The gallery's page address and a picture's page address: the real links of the frame and the cells. */
  readonly frameHref?: string;
  readonly cellHref?: (imageId: string) => string;
  readonly collages?: CollageCache;
  readonly scheduler?: Scheduler;
  /** Reduced motion; absent: the browser's setting. */
  readonly reducedMotion?: boolean;
  /** Gallery only. */
  readonly forceState?: GalleryRevealState;
  readonly pin?: PinnedState;
  readonly cellPin?: { readonly index: number; readonly state: PinnedState };
}

export function GalleryCard(props: GalleryCardProps): React.ReactElement | null {
  const collages = props.collages ?? defaultCollageCache();
  const scheduler = props.scheduler ?? browserScheduler;
  const layout: GalleryCardLayout = React.useMemo(
    () => collages.layoutFor({
      itemKey: props.itemKey, pictures: props.pictures, galleryCount: props.galleryCount, postCount: props.postCount, hydrated: props.hydrated,
      cardWidth: props.cardWidth, gridSize: props.gridSize, window: props.window, coverWidth: props.coverWidth, coverHeight: props.coverHeight,
    }),
    [collages, props.itemKey, props.pictures, props.galleryCount, props.postCount, props.hydrated, props.cardWidth, props.gridSize, props.window.width, props.window.height, props.coverWidth, props.coverHeight], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const shown = props.pictures.slice(0, layout.shown);
  const cells = layout.collage.cells.map((c, i) => ({ imageId: shown[i].id, url: shown[i].url ?? "", x: c.x, y: c.y, w: c.w, h: c.h }));
  // F8: the reveal restarts for another set of pictures, not for a new geometry of the same ones (a width change moves the cells; the pictures stay
  // mounted and report no second decode, so a restarted reveal would wait for the cap with the placeholder over them).
  const signature = shown.map((p) => p.id).join(",") + "|" + cells.length;
  // G3: a picture that finished loading earlier in this page (the card was unmounted by a pager round trip or a move to Home and back, so its new
  // reveal never hears a second "loaded") counts as decoded when a reveal starts. The browser still has the file: the pictures are not asked for again.
  const reveal = useGalleryCollageReveal(signature, cells.length, scheduler, props.reducedMotion, cells.map((c) => c.url !== "" && LOADED_THUMBS.has(c.url)));
  const state: GalleryRevealState = props.forceState ?? (cells.length === 0 ? "waiting" : reveal.state);
  if (layout.hidden) return null;
  const idOf = (id: string): number => shown.findIndex((p) => p.id === id);
  // J8: a right-click (or the menu key) on the card's header or anywhere else on the card gives the card menu, as a scene card's does (SceneCard.tsx).
  // The frame, a cell and the count badge handle their own right-click first and prevent the default: the card then does nothing more.
  const onCardContextMenu = (e: React.MouseEvent<HTMLElement>): void => {
    if (e.defaultPrevented || props.onMenu === undefined) return;
    e.preventDefault();
    const keyboard = e.clientX === 0 && e.clientY === 0;
    props.onMenu(keyboard ? { at: null, shift: e.shiftKey, source: "keyboard" } : { at: { x: e.clientX, y: e.clientY }, shift: e.shiftKey, source: "pointer" });
  };
  return (
    <article className="ts-feed-card" data-component="C-F29" data-item-key={props.itemKey} onContextMenu={onCardContextMenu}>
      {props.header}
      <GalleryCollage
        state={state}
        heightPx={layout.frameHeight}
        frameWidthPx={cells.length > 0 ? Math.floor(props.cardWidth) : props.cardWidth}
        cells={cells}
        studio={props.studio}
        studioId={props.studioId}
        onOpenImage={(id) => props.onOpenImage(id, idOf(id))}
        onOpen={props.onOpen}
        onCellDecoded={(id) => { const u = shown[idOf(id)]; if (u !== undefined && u.url !== null && u.url !== "") rememberLoadedThumb(u.url); reveal.onCellDecoded(idOf(id)); }}
        box={cells.length > 0 ? { left: layout.collage.boxLeft, width: layout.collage.boxWidth } : null}
        cellLabels={shown.map((p) => p.title)}
        frameLabel={props.title}
        onMenu={props.onMenu}
        frameHref={props.frameHref}
        cellHref={props.cellHref}
        pin={props.pin}
        cellPin={props.cellPin}
        frozen={props.forceState !== undefined}
        pending={cells.length === 0}
      />
      <div className="ts-feed-card__footer" data-component="C-F24">
        {layout.badge > 0 ? <GalleryCountBadge count={layout.badge} onOpen={props.onOpen} onMenu={props.onMenu} pin={props.pin === "hover" || props.pin === "focus" ? props.pin : undefined} /> : null}
        {props.reactions}
      </div>
    </article>
  );
}

/** C-F30: the picture count in the footer, a small neutral button (D177). Spoken: "Open N images in the theater". */
export function GalleryCountBadge(props: { count: number; onOpen: () => void; onMenu?: (info: PressInfo) => void; pin?: PinnedState }): React.ReactElement {
  return (
    <Pressable
      className="ts-btn ts-btn--sm ts-feed-card__count"
      componentId="C-F30"
      ariaLabel={text("feedOpenTheaterImages", { count: props.count })}
      pin={props.pin}
      onPress={() => props.onOpen()}
      onMenu={props.onMenu}
    >
      <span className="ts-icon ts-icon--photo-library ts-btn__icon" aria-hidden="true" />
      <span className="ts-btn__label">{props.count}</span>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Getting the pictures
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The pictures a card draws (dart: _GalleryMediaState.build, 156-200): the prepared ones when the page brought them (the
 * card is then final on its first draw), else the card's own read of the first pictures; empty until they are known.
 * An unhydrated card reads nothing. A failed read leaves the list empty (the card keeps its waiting look).
 */
export function useGalleryPictures(a: {
  readonly prepared: PreparedGalleries;
  readonly readImages: ReadGalleryImages;
  readonly gallery: PrepGallery;
  readonly gridSize: number;
  readonly cardWidth: number;
  readonly window: WindowSize;
  readonly mediaUrl?: (u: string | null | undefined) => string | null;
}): ReadonlyArray<PreparedPicture> {
  const { prepared, readImages, gallery, gridSize, cardWidth, window: win, mediaUrl } = a;
  const size = effectiveBatchSize(gridSize, cardWidth, win);
  const fetchSize = feedGalleryReadSize(gridSize, cardWidth, win);
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  // The same source the list's estimate reads (galleryPicturesFor): the batch this need is met by, else the pictures read earlier (a card that
  // showed its collage keeps it while the larger batch is read; it never goes back to the waiting placeholder).
  const got = galleryPicturesFor(prepared, gallery, size);
  const ready = got.pictures;
  const exact = got.exact;
  React.useEffect(() => {
    if (exact || !gallery.hydrated || gallery.count <= 0) return undefined;
    let live = true;
    readImages([gallery.id], fetchSize).then((r) => {
      if (!live || !r.ok) return;
      const images = r.value.get(gallery.id);
      if (images === undefined) return;
      prepared.put(gallery.id, images.map((i) => preparedPictureOf(i, mediaUrl)), fetchSize);
      bump();
    }, () => undefined);
    return () => { live = false; };
  }, [exact, prepared, readImages, gallery.id, gallery.hydrated, gallery.count, fetchSize, mediaUrl]);
  return ready ?? EMPTY;
}
const EMPTY: ReadonlyArray<PreparedPicture> = [];

export { createPreparedGalleries };
