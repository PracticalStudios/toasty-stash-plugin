// FD-03: the Feed's list container (C-F09), its columns per width (C-F10), the frame each card sits in (C-F11), the
// end-of-list row (C-F61) and the back-to-top wiring (C-F35, see BackToTop.tsx). Draws FeedListProps (src/ui/props.ts) over
// the windowed list (src/ui/VirtualList.tsx, layout "masonry": one column is the same list with one column, so a column
// change moves a card and never remounts it). Pure drawing: the Feed's logic (FeedViewState, the controller) reaches it
// only through the props the assembly (FD-14) passes. The scene card is FD-04 + FD-05, the gallery card FD-08: each has a
// typed slot (`slots`), drawn inside the frame; nothing of the cards is drawn here.
// Styles: src/ui/feed/fd-03.css (list, frame, back-to-top holder), src/ui/states/fd-03.css (.ts-list-end, from states.css),
// src/ui/feed-sheets/fd-03.css (.ts-fs-end__row, from feed-sheets.css).
import * as React from "react";
import type { ItemKey, FeedItem } from "../core/api";
import type { FeedListProps, ListEndProps } from "../ui/props";
import { VirtualList } from "../ui/VirtualList";
import type { VirtualListExtras } from "../ui/VirtualList";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { resolveText, text } from "../ui/text";
import { FeedRangeVisibility } from "./tracking";
import type { FeedCardVisibility } from "./api";
import { FeedOfflineBlock } from "./FeedStates";
import { BackToTop, BACK_TO_TOP_AFTER_PX, scrollPageToTop } from "./BackToTop";

// ---------------------------------------------------------------------------------------------------------------------
// Columns per width (C-F10)
// ---------------------------------------------------------------------------------------------------------------------

/** The list is two columns from this width (px) of its own box (prototype: container query min-width 840px; the app: a
 *  window at least 840 wide). */
export const FEED_TWO_COLUMNS_FROM_PX = 840;
/** Side gutter of the list: 16 px (compact), 24 px (roomy) from 600 px of list width (the prototype's container query). */
export const FEED_ROOMY_FROM_PX = 600;
const GUTTER_COMPACT_PX = 16;
const GUTTER_ROOMY_PX = 24;
/** Gap between cards, in a column and between columns (token --ts-feed-card-gap, 24 px) and a card's largest width
 *  (token --ts-feed-card-max, 760 px). Read from the tokens at use; these are the fallbacks. */
const CARD_GAP_FALLBACK_PX = 24;
const CARD_MAX_FALLBACK_PX = 760;
/** Height of a scene card besides its 16:9 picture: header row (56 + 4 + 4 padding + 8 margin... measured 64) and footer row
 *  (48 touch target + 4 margin). The list measures real heights; this only has to be near. */
const CARD_CHROME_PX = 116;
/** A gallery card's picture when the assembly gives no height: a 4:3 collage. */
const GALLERY_ASPECT = 0.75;

/** One column or two for a list that is `widthPx` wide. A width that is not a positive number gives one column. */
export function feedColumnsFor(widthPx: number): 1 | 2 {
  return Number.isFinite(widthPx) && widthPx >= FEED_TWO_COLUMNS_FROM_PX ? 2 : 1;
}

/** The width of one card (px) in a list `widthPx` wide with `columns` columns. */
export function feedCardWidth(widthPx: number, columns: number, gapPx = CARD_GAP_FALLBACK_PX, maxPx = CARD_MAX_FALLBACK_PX): number {
  const w = Number.isFinite(widthPx) && widthPx > 0 ? widthPx : maxPx;
  const gutter = w >= FEED_ROOMY_FROM_PX ? GUTTER_ROOMY_PX : GUTTER_COMPACT_PX;
  const n = Math.max(1, Math.floor(columns) || 1);
  return Math.max(0, Math.min(maxPx, (w - 2 * gutter - gapPx * (n - 1)) / n));
}

/**
 * The columns for the box the ref is put on (the assembly puts it on the element that holds the toolbar, the states and the
 * list, so the skeleton and the list use the same count). Measured with a ResizeObserver; 1 until the first measure.
 * The count changes only across the threshold, so the side panel opening or a resize does not reflow the list otherwise.
 */
export function useFeedColumns<E extends HTMLElement>(chosen: 1 | 2 = 1): { readonly ref: React.RefObject<E>; readonly columns: 1 | 2; readonly widthPx: number } {
  const ref = React.useRef<E>(null);
  const [widthPx, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => setWidth(Math.round(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Owner 2026-11-14: one column by default; two only when the reader chose them AND the box is wide enough for two.
  return { ref, columns: chosen === 2 ? feedColumnsFor(widthPx) : 1, widthPx };
}

// ---------------------------------------------------------------------------------------------------------------------
// The stable element of a card's video (FD-06's containerFor)
// ---------------------------------------------------------------------------------------------------------------------

/** The element of each card the preview video is attached to. `refFor(key)` returns the SAME function for a key every time
 *  (so React never detaches and re-attaches it on a re-render); put it on the media container of the card (SceneMediaProps
 *  .containerRef). `containerFor(key)` is what useFeedPreviews wants; null when the card is not drawn. */
export interface FeedCardElements {
  containerFor(key: ItemKey): HTMLDivElement | null;
  refFor(key: ItemKey): (el: HTMLDivElement | null) => void;
}
export function createFeedCardElements(): FeedCardElements {
  const els = new Map<ItemKey, HTMLDivElement>();
  const refs = new Map<ItemKey, (el: HTMLDivElement | null) => void>();
  return {
    containerFor: (key) => els.get(key) ?? null,
    refFor(key) {
      let f = refs.get(key);
      if (f === undefined) {
        f = (el) => {
          if (el === null) els.delete(key);
          else els.set(key, el);
        };
        refs.set(key, f);
      }
      return f;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------------

/** What a card slot is given. */
export interface FeedCardSlotContext {
  readonly itemKey: ItemKey;
  readonly index: number;
  readonly columns: 1 | 2;
  /** The width of the card (px), for a card that sizes its picture from it. */
  readonly cardWidthPx: number;
  /** Put on the media container of a scene card (SceneMediaProps.containerRef): it becomes `containerFor(itemKey)`. */
  readonly mediaRef: (el: HTMLDivElement | null) => void;
}

/** Input of FeedList beyond FeedListProps (which stays as the interface declares it). */
export interface FeedListExtras {
  /** The typed slots: what is drawn inside the frame of a scene post (FD-04 + FD-05) and of a gallery post (FD-08). When
   *  absent, FeedListProps.renderCard is used for both. */
  readonly slots?: {
    readonly scene: (ctx: FeedCardSlotContext) => React.ReactNode;
    readonly gallery: (ctx: FeedCardSlotContext) => React.ReactNode;
  };
  /** The registry of the cards' video elements (createFeedCardElements). Slots get its refFor as `mediaRef`. */
  readonly elements?: FeedCardElements;
  /** The height (px) of a gallery card's collage when known (the estimate); null or absent: a 4:3 picture. */
  readonly galleryMediaHeightPx?: (key: ItemKey, cardWidthPx: number) => number | null;
  /** Called with the keys of the cards at least partly in view, only when they change (FD-06's keysInView). */
  readonly onKeysInView?: (keys: ReadonlyArray<ItemKey>) => void;
  /** The list is reloading after a control change (dimmed to 40 %, the prototype's is-reloading). */
  readonly reloading?: boolean;
  /** Scroll restore across screens (VirtualList's `restore`). */
  readonly restore?: VirtualListExtras["restore"];
  /** "More can be loaded now" (VirtualList's `moreKey`): the list asks again for more when this changes even if the row count did not (a short painted list whose
   *  first ask came before the session inputs were ready: the controller's loadPage returned early and nothing else would ask again). */
  readonly moreKey?: boolean;
}

interface FeedEntry {
  readonly key: ItemKey;
  readonly isScene: boolean;
}

function readPx(name: string, fallback: number): number {
  try {
    const raw = getComputedStyle(document.querySelector(".ts-root") ?? document.body).getPropertyValue(name).trim();
    const m = /^(-?\d+(?:\.\d+)?)px$/.exec(raw);
    return m ? Number(m[1]) : fallback;
  } catch {
    return fallback;
  }
}

/** C-F61: the slot after the last card (C-H27's look), in the Feed's states. */
export function FeedListEnd(props: { readonly state: ListEndProps["state"]; readonly filtered?: boolean; readonly onRetry?: () => void }): React.ReactElement {
  switch (props.state) {
    case "loadingMore":
      return (
        <div className="ts-list-end" data-component="C-F61">
          <Spinner size="sm" inRow label={text("feedLoadingMore")} />
        </div>
      );
    case "moreFailed":
      return (
        <div className="ts-list-end ts-fs-end__row" data-component="C-F61">
          <span>{resolveText(text("feedMoreFailed"))}</span>
          <Button variant="outline" size="sm" text={text("browseRetry")} onPress={props.onRetry} />
        </div>
      );
    case "exhausted":
      return <div className="ts-list-end" data-component="C-F61">{resolveText(text("feedEnd"))}</div>;
    case "exhaustedFiltered":
      return <div className="ts-list-end" data-component="C-F61">{resolveText(text("feedEndFiltered"))}</div>;
    case "offline":
      return (
        <div className="ts-list-end" data-component="C-F61">
          <FeedOfflineBlock />
        </div>
      );
    default:
      return <div className="ts-list-end" data-component="C-F61" aria-hidden="true" />;
  }
}

/** The box the Feed's states sit in when the list itself is not drawn (empty, loading after a control change, error, offline):
 *  the list's container (C-F09) with the state centered in the space of an empty list. `reloading` dims what is inside. */
export function FeedListHold(props: { readonly children: React.ReactNode; readonly reloading?: boolean }): React.ReactElement {
  return (
    <div className={props.reloading ? "ts-feed-list is-reloading" : "ts-feed-list"} data-component="C-F09">
      <div className="ts-feed-list__empty">{props.children}</div>
    </div>
  );
}

/** The frame (C-F11): the box around one card. One per post, keyed by the post (VirtualList keys the cells by it). */
function CardFrame(props: { readonly itemKey: ItemKey; readonly children: React.ReactNode }): React.ReactElement {
  return (
    <div className="ts-feed-frame" data-component="C-F11" data-feed-key={props.itemKey}>
      {props.children}
    </div>
  );
}

export function FeedList(props: FeedListProps & FeedListExtras): React.ReactElement {
  const { items, columns, end } = props;
  const cols: 1 | 2 = columns === 2 ? 2 : 1;
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = React.useState<number | null>(null);
  const widthPx = measured ?? 0;
  const cb = React.useRef(props);
  cb.current = props;

  // The list's own width: card width for the estimates.
  React.useLayoutEffect(() => {
    const el = wrapRef.current;
    if (el === null) return undefined;
    const read = (): void => setMeasured(Math.round(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gap = readPx("--ts-feed-card-gap", CARD_GAP_FALLBACK_PX);
  const max = readPx("--ts-feed-card-max", CARD_MAX_FALLBACK_PX);
  const cardW = feedCardWidth(widthPx, cols, gap, max);

  const entries = React.useMemo<ReadonlyArray<FeedEntry>>(() => items.map((it) => ({ key: it.key, isScene: it.isScene })), [items]);

  // Estimates from the post's shape: a scene is a 16:9 picture plus the header and footer rows; a gallery is its collage
  // (when the assembly knows its height) or a 4:3 picture, plus the same rows.
  const estimate = React.useCallback((it: FeedEntry): number => {
    if (it.isScene) return Math.round((cardW * 9) / 16 + CARD_CHROME_PX);
    const h = cb.current.galleryMediaHeightPx?.(it.key, cardW);
    return Math.round((typeof h === "number" && Number.isFinite(h) && h > 0 ? h : cardW * GALLERY_ASPECT) + CARD_CHROME_PX);
  }, [cardW]);

  const renderItem = React.useCallback((it: FeedEntry, index: number): React.ReactNode => {
    const p = cb.current;
    const slots = p.slots;
    let body: React.ReactNode;
    if (slots !== undefined) {
      const ctx: FeedCardSlotContext = {
        itemKey: it.key, index, columns: p.columns === 2 ? 2 : 1, cardWidthPx: cardW,
        mediaRef: p.elements !== undefined ? p.elements.refFor(it.key) : noRef,
      };
      body = it.isScene ? slots.scene(ctx) : slots.gallery(ctx);
    } else {
      body = p.renderCard(it.key, index);
    }
    return <CardFrame itemKey={it.key}>{body}</CardFrame>;
  }, [cardW]);

  // The cards in view -> FeedRangeVisibility's set form -> onVisibility; the place -> onPlace; the keys -> onKeysInView.
  const visibility = React.useRef(new FeedRangeVisibility());
  const bands = React.useRef(new Map<ItemKey, number>());
  const lastGen = React.useRef(props.generation);
  if (lastGen.current !== props.generation) {
    lastGen.current = props.generation;
    visibility.current.reset();
    bands.current.clear();
  }
  const shape = React.useRef<ReadonlyArray<FeedItem>>([]);
  shape.current = React.useMemo(
    () => entries.map((e) => ({ post: { key: e.key, type: e.isScene ? "scene" : "gallery" }, scene: null, gallery: null }) as unknown as FeedItem),
    [entries],
  );
  const lastPlace = React.useRef<ItemKey | null>(null);
  /** The cards of the last visible set, and the band each was last reported in (0 off, 1 partly, 2 from 50 %). */
  const indexesNow = React.useRef<ReadonlyArray<number>>([]);
  /** A card's visible share of its own height (the app starts a card's dwell at 50 %, feed_tracking.dart:11); a card
   *  taller than the window counts as seen when it fills half the window. 1 when it cannot be measured. */
  const ratioOf = React.useCallback((index: number): number => {
    const el = wrapRef.current?.querySelector<HTMLElement>(`[data-vl-index="${index}"]`);
    if (el === null || el === undefined) return 1;
    const r = el.getBoundingClientRect();
    if (!(r.height > 0)) return 1;
    const seen = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    if (seen <= 0) return 0;
    return Math.min(1, Math.max(seen / r.height, seen >= window.innerHeight / 2 ? 1 : 0));
  }, []);
  const onVisibleItems = React.useCallback((indexes: ReadonlyArray<number>): void => {
    const p = cb.current;
    const list = shape.current;
    indexesNow.current = indexes;
    const seen = visibility.current.updateIndexes(list, indexes, ratioOf);
    for (const v of seen) {
      if (v.ratio <= 0) bands.current.delete(v.key);
      else bands.current.set(v.key, v.ratio >= 0.5 ? 2 : 1);
    }
    p.onVisibility(seen);
    if (p.onKeysInView !== undefined) {
      const keys: ItemKey[] = [];
      for (const i of indexes) if (i >= 0 && i < list.length) keys.push(list[i].post.key);
      p.onKeysInView(keys);
    }
    const first = indexes.find((i) => i >= 0 && i < list.length);
    if (first !== undefined) {
      const key = list[first].post.key;
      if (key !== lastPlace.current) {
        lastPlace.current = key;
        p.onPlace(first, key);
      }
    }
  }, [ratioOf]);

  // Scrolling inside the same set of cards changes how much of each shows: report a card again only when it crosses
  // the 50 % line or the window's edge (the set itself comes from onVisibleItems above).
  React.useEffect(() => {
    let frame = 0;
    const run = (): void => {
      frame = 0;
      const list = shape.current;
      const out: FeedCardVisibility[] = [];
      for (const i of indexesNow.current) {
        if (i < 0 || i >= list.length) continue;
        const key = list[i].post.key;
        const ratio = ratioOf(i);
        const band = ratio >= 0.5 ? 2 : ratio > 0 ? 1 : 0;
        if ((bands.current.get(key) ?? 0) === band) continue;
        if (band === 0) bands.current.delete(key);
        else bands.current.set(key, band);
        out.push({ key, ratio, topPx: 0, isScene: key.startsWith("scene-") });
      }
      if (out.length > 0) cb.current.onVisibility(out);
    };
    const onScroll = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(run);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [ratioOf]);

  // Load more: only when the end row is idle or blank (loading, failed, offline and finished lists ask for nothing).
  const onEndReached = React.useCallback((): void => {
    const s = cb.current.end;
    if (s === "idle" || s === "blank") cb.current.onEndReached();
  }, []);

  // Back to top: shown past 600 px of the list's scroll offset.
  const [past, setPast] = React.useState(false);
  React.useEffect(() => {
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      const el = wrapRef.current;
      if (el === null) return;
      let pad = 0;
      try {
        pad = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      } catch { /* none */ }
      const offset = pad - el.getBoundingClientRect().top;
      setPast(offset > BACK_TO_TOP_AFTER_PX);
    };
    const onScroll = (): void => {
      if (raf === 0) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  const stopScroll = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => { stopScroll.current?.(); }, []);
  const toTop = React.useCallback((): void => {
    stopScroll.current?.();
    // BackToTopProps.onPress gives no press info: the button has keyboard focus (focus-visible) when a key pressed it.
    let byKeyboard = false;
    try {
      const a = document.activeElement;
      byKeyboard = a instanceof HTMLElement && a.closest(".ts-feed-fab") !== null && a.matches(":focus-visible");
    } catch { /* not supported: treat as the pointer */ }
    stopScroll.current = scrollPageToTop(() => {
      stopScroll.current = null;
      // Keyboard: the button scales out, so focus goes to the first card's first control (or the card's frame).
      if (!byKeyboard) return;
      const first = wrapRef.current?.querySelector<HTMLElement>('[data-vl-index="0"]');
      if (first === null || first === undefined) return;
      const target = first.querySelector<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? first.querySelector<HTMLElement>(".ts-feed-frame");
      if (target === null) return;
      if (!target.hasAttribute("tabindex") && target.tagName !== "BUTTON" && target.tagName !== "A") target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    });
  }, []);

  const classes = ["ts-feed-list", cols === 2 ? "ts-feed-list--two" : "ts-feed-list--one"];
  if (props.reloading) classes.push("is-reloading");
  return (
    <>
      <div ref={wrapRef} className={classes.join(" ")} data-component="C-F09" data-columns={cols}>
        <div className="ts-feed-list__cols">
          <div className="ts-feed-list__inner">
            {/* Not drawn before the first width is known (read before the first paint): the masonry places each card by its
                estimate when it first sees it, and an estimate from a wrong width would fix a wrong column for good. */}
            {measured === null ? null : <VirtualList<FeedEntry>
              items={entries}
              keyOf={keyOfEntry}
              estimateHeight={estimate}
              renderItem={renderItem}
              columns={cols}
              layout="masonry"
              componentId="C-F10"
              generation={props.generation}
              restoreIndex={props.restoreIndex}
              onRestored={props.onRestored}
              droppedHead={props.droppedHead}
              onEndReached={onEndReached}
              moreKey={props.moreKey}
              onVisibleItems={onVisibleItems}
              restore={props.restore}
              pinVar="--ts-feed-pin-h"
              footer={<FeedListEnd state={end} onRetry={props.onRetryMore} />}
            />}
          </div>
        </div>
      </div>
      <BackToTop shown={past} onPress={toTop} />
    </>
  );
}

const keyOfEntry = (it: FeedEntry): string => it.key;
const noRef = (): void => undefined;
