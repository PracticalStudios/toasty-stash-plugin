/**
 * ViewerBar.tsx (owner 2026-11-19, items 2, 3, 4, 5): the image viewer's top bar, the same in the single view and in the gallery theater
 * (grid mode), always on screen (it never waits for the details overlay or the pointer).
 *
 * It is the app's chip slide bar (lib/features/home/ui/home_chip_bar.dart, HomeChipBar.sections of an entity page): one row 48 px
 * tall of pill chips that slides sideways when they do not fit (a mouse gets the round edge buttons, a finger or the wheel slides it);
 * the chosen chip is the inverse pill (light fill, dark text), the others the raised fill; the chosen chip is brought to the middle
 * of the row; a thin divider, then the action chips that stay in view at the end of the bar (the app's `actions`). Here:
 *   - the two views of a gallery as chips: "Gallery" (the theater: a page of photos) and "Single image" (one photo at a time); a press
 *     on the other one moves the viewer to it (the theater's page first photo, or the photo shown);
 *   - the Sort chip (a gallery's list only): the Reels Sort window for images (viewerSort.ts), a dot while the list is not in the
 *     remembered order's default (path, A to Z);
 *   - at the very end the close button, round, on the right as every viewer has it (the start side in right-to-left is the end side's
 *     mirror: logical properties).
 * In the grid the bar also carries the gallery's title (one line), the "page n / N" and the Options button (they keep the data
 * attributes the grid's tests and its Options window look for: data-iv15-*).
 *
 * The bar draws and calls back only; the moves, the sort and the memory are the layer's.
 */
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { SortSpec } from "../filters/api";
import { reelsSortDirectionLabel, reelsSortIsSelected, reelsSortOnTap } from "../reels/sort";
import { ReelsSortPanel } from "../reels/SortWindow";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { Chip } from "../ui/Chip";
import { EdgeScroller } from "../ui/EdgeScroller";
import { Pressable, classes } from "../ui/Pressable";
import { syncCutTitle } from "../ui/cutTitle";
import { resolveText, text, webText } from "../ui/text";
import { chipTarget } from "./Chips";
import { galleryPageId } from "./index";
import { linkOut } from "./linkOut";
import { openerQuery, viewerController } from "./open";
import { VIEWER_SORT_OPTIONS, viewerSortLabelOf } from "./viewerSort";

export type ViewerBarMode = "single" | "grid";

export interface ViewerBarSort {
  /** The list's sort now. */
  readonly spec: SortSpec;
  /** True while it is not the gallery's own order (the dot). */
  readonly changed: boolean;
  /** A pick of the window (already the Reels rule: a row not chosen gives its default direction, the chosen row flips, Random draws a new seed). */
  readonly onPick: (next: SortSpec) => void;
  /** The Sort window is being opened (the layer ends a single click's pending overlay). */
  readonly onOpen?: () => void;
}

export interface ViewerBarProps {
  /** Which view is shown. */
  readonly mode: ViewerBarMode;
  /** A gallery's list: the two view chips and the Sort chip exist; a one-photo or id list has only the close button (and the grid's parts). */
  readonly gallery: boolean;
  readonly onMode: (next: ViewerBarMode) => void;
  readonly sort?: ViewerBarSort;
  /** The gallery being viewed: a "Go to gallery" chip opens Stash's page of it (the viewer closes first, linkOut.ts). Null or absent (an id list, a Feed collage): no chip. */
  readonly galleryId?: string | null;
  readonly overlays?: OverlayHistory;
  readonly onClose: () => void;
  /** The single view's Details chip (an info icon; the inverse fill while the details are open): shows and hides the details overlay, so
   *  the overlay never waits for a click on the photo or a key nobody knows. Absent: no chip (the theater, a photo not read yet). */
  readonly details?: { readonly open: boolean; readonly onToggle: () => void };
  /** Extra attributes and class of the close button (data-iv19-close and ts-iv19__close in the single view, data-iv15-close in the theater). */
  readonly closeAttrs: Readonly<Record<string, string>>;
  readonly closeClass?: string;
  /** The grid's own parts. */
  readonly title?: string;
  readonly pageNo?: { readonly text: string; readonly spoken: string };
  readonly onOptions?: () => void;
}

const WIDE_QUERY = "(min-width: 600px)";

/** True from 600 px of window width (the Sort chip shows its label); the icon alone below. */
function useWide(): boolean {
  const query = (): boolean => {
    try { return window.matchMedia(WIDE_QUERY).matches; } catch { return true; }
  };
  const [wide, setWide] = React.useState(query);
  React.useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(WIDE_QUERY); } catch { return undefined; }
    const on = (): void => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/** The Sort chip and its window (the Reels Sort window's rows, viewerSort.ts). A pick closes the window: the list is read again and the view
 *  starts at its first photo, so the window would hang over a changing picture (the Reels window stays open: its list is not on screen under it). */
function SortChip(props: { readonly sort: ViewerBarSort; readonly overlays?: OverlayHistory }): React.ReactElement {
  const { sort, overlays } = props;
  const wide = useWide();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const label = webText("webViewerSortChip");
  const close = (): void => setOpen(false);
  const focusReturn = anchor === null ? null : anchor.querySelector<HTMLElement>("button");
  return (
    <span className="ts-ivbar__sort" ref={setAnchor} data-ivbar-sort="">
      <Chip icon="sort" label={label} ariaLabel={label} iconOnly={!wide} onPress={() => { if (!open) sort.onOpen?.(); setOpen((o) => !o); }} />
      {sort.changed ? <span className="ts-ivbar__dot" aria-hidden="true" data-ivbar-dot="" /> : null}
      <AnchoredWindow open={open && anchor !== null} anchor={anchor} align="end" overlays={overlays} focusReturn={focusReturn} holdPosition overStrip
        ariaLabel={text("reelsSortBy")} onDismiss={close}>
        <ReelsSortPanel
          open={open}
          anchor={anchor}
          options={VIEWER_SORT_OPTIONS}
          isSelected={(o) => reelsSortIsSelected(sort.spec, o)}
          directionLabel={(o) => reelsSortDirectionLabel(sort.spec, o)}
          labelOf={viewerSortLabelOf}
          onSelect={(o) => { sort.onPick(reelsSortOnTap(sort.spec, o)); close(); }}
          onDismiss={close}
        />
      </AnchoredWindow>
    </span>
  );
}

/**
 * Where "Go to gallery" goes. A viewer opened over Stash's page of that same gallery goes back to the page it came from: the same path
 * and the opener's own query (sort, direction, perPage, page; the viewer's `image=` and `list=` left out), so the page comes back as it
 * was and linkOut finds it already there (no second entry). From anywhere else it is the gallery's own page, Stash's default view.
 */
function galleryTarget(galleryId: string): string {
  const loc = viewerController().env()?.router.location;
  return loc !== undefined && galleryPageId(loc.pathname) === galleryId ? loc.pathname + openerQuery(loc.search) : chipTarget("gallery", galleryId);
}

/** "Go to gallery" (the app's card-menu words and photo-library icon): Stash's page of the gallery being viewed. The label shows from 600 px, the icon alone below. */
function GalleryChip(props: { readonly galleryId: string }): React.ReactElement {
  const wide = useWide();
  const label = text("cardMenuGoGallery");
  return (
    <span className="ts-ivbar__details" data-ivbar-gallery="">
      <Chip icon="photo-library" label={label} ariaLabel={label} iconOnly={!wide} onPress={() => { void linkOut(galleryTarget(props.galleryId)); }} />
    </span>
  );
}

export function ViewerBar(props: ViewerBarProps): React.ReactElement {
  const { mode, gallery, onMode, sort, overlays, onClose, closeAttrs, closeClass, title, pageNo, onOptions, details, galleryId } = props;
  const row = React.useRef<HTMLDivElement | null>(null);
  const placed = React.useRef(false);
  // The chosen chip comes to the middle of the row (the app's _reveal): the first placement is a jump, later ones scroll.
  const reveal = React.useCallback((smooth: boolean): void => {
    const el = row.current;
    const chip = el === null ? null : el.querySelector<HTMLElement>(".ts-chip.is-selected");
    if (el === null || chip === null) return;
    const rowBox = el.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    // A mouse's round edge buttons lie over the row's ends (the row's scroll-padding, hm-02.css, is the room they take): a chip that does not fit between them
    // stands clear of the Previous button instead of being centered under it (REFINE-D 10: "Single image" lay under it at 420 px, 200 %).
    let clear = 0;
    try { clear = parseFloat(getComputedStyle(el).scrollPaddingInlineStart) || 0; } catch { /* no buttons to clear */ }
    const at = el.scrollLeft + (chipBox.left - rowBox.left);
    const left = Math.max(0, chipBox.width + 2 * clear <= el.clientWidth ? at - (el.clientWidth - chipBox.width) / 2 : at - clear);
    if (smooth && typeof el.scrollTo === "function") el.scrollTo({ left, behavior: "smooth" });
    else el.scrollLeft = left;
  }, []);
  React.useLayoutEffect(() => {
    reveal(placed.current);
    placed.current = true;
  }, [mode, reveal]);
  // The row's width changed (a window resize, a text-size change): the chosen chip is brought into view again, so it is never left half under the edge button (REFINE-D 10).
  React.useEffect(() => {
    const el = row.current;
    if (el === null || typeof ResizeObserver !== "function") return undefined;
    let first = true; // the observer's first call is the row's start size, not a change
    const ro = new ResizeObserver(() => { if (first) { first = false; return; } reveal(false); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [reveal, gallery]);

  return (
    <div className={classes("ts-ivbar", "is-" + mode)} data-component="C-IV20" data-ivbar="" data-iv15-bar={mode === "grid" ? "" : undefined}>
      {gallery ? (
        <EdgeScroller fill={mode === "single"} rowClassName="ts-chip-row ts-ivbar__scroll" rowRole="group" rowLabel={resolveText(webText("webViewerViews"))} rowRef={row}>
          <Chip label={webText("webViewerViewGrid")} selected={mode === "grid"} onPress={() => { if (mode !== "grid") onMode("grid"); }} />
          <Chip label={webText("webViewerViewSingle")} selected={mode === "single"} onPress={() => { if (mode !== "single") onMode("single"); }} />
        </EdgeScroller>
      ) : <span className="ts-ivbar__fill" />}
      {/* after the chips, so the chips stand where they stand in the single view (review D5) */}
      {title !== undefined ? (
        <h2 className="ts-ivbar__title ts-iv15__title" onMouseEnter={(e) => syncCutTitle(e.currentTarget, e.currentTarget, "x")}>{title}</h2>
      ) : null}
      {details !== undefined ? (
        <span className="ts-ivbar__details" data-ivbar-details="">
          <Chip icon="info" iconOnly label={text("sceneSectionDetails")} ariaLabel={text("sceneSectionDetails")} selected={details.open} onPress={details.onToggle} />
        </span>
      ) : null}
      {gallery && sort !== undefined ? <SortChip sort={sort} overlays={overlays} /> : null}
      {gallery && galleryId ? <GalleryChip galleryId={galleryId} /> : null}
      {pageNo !== undefined ? <span className="ts-ivbar__page-no ts-iv15__page-no" aria-label={pageNo.spoken} data-iv15-pageno="">{pageNo.text}</span> : null}
      {onOptions !== undefined ? (
        <Pressable className="ts-ivbar__btn ts-iv15__btn" labelText={resolveText(text("imageGridOptions"))} onPress={onOptions}
          attrs={{ "data-iv-chrome": "", "data-iv15-options-btn": "" }}>
          <span className="ts-icon ts-icon--tune" aria-hidden="true" />
        </Pressable>
      ) : null}
      <Pressable className={classes("ts-ivbar__btn", "ts-ivbar__close", closeClass)} labelText={resolveText(text("imageClose"))} onPress={onClose} attrs={{ "data-iv-chrome": "", ...closeAttrs }}>
        <span className="ts-icon ts-icon--close" aria-hidden="true" />
      </Pressable>
    </div>
  );
}
