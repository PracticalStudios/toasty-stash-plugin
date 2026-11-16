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
import { CardHeaderRow, CardFooter, NotForMeButton } from "./CardParts";
import type { SceneHeaderProps } from "./CardParts";
import { GalleryCountBadge } from "./GalleryCard";
import { Fold } from "../ui/Fold";
import { LikeButton } from "../ui/LikeButton";
import { feedGalleryPlaceholderHeight } from "./albumLayout";
import {
  FEED_FALLBACK_METRICS, PROBE_CLASS, TitleWidths, feedCardHeight, feedScenePictureHeight, feedTitleLines, normalizeTitle, readFeedCardMetrics,
} from "./cardHeight";
import type { FeedCardMetrics, FeedCardShape } from "./cardHeight";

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
  /** The Feed width choice: a card's largest width in px (the Feed sets the token --ts-feed-card-max to the same value on its
   *  box, so the CSS and these estimates agree). Absent: the token's own value (today's 760 px). */
  readonly maxCardPx?: number;
  /** The assembly's part of the list's estimateKey: a new value when anything its estimates read changes besides the card width (the grid
   *  size, the window size the gallery batch reads, the folds). */
  readonly estimateKey?: string | number;
  /** What the estimate needs of a card besides its picture (title, meta line, avatar, count badge, fold), from the data the card draws.
   *  Absent or null: a one-line title with the meta line, the avatar and the badge. */
  readonly cardShapeOf?: (key: ItemKey) => FeedCardShape | null;
}

/** The Feed width steps: a card's largest width (px). Step 2 is the token's own value (--ts-feed-card-max, 760): the default.
 *  The old Stash feed plugin's range is 300 to 1300 px (default 600); here 520 is the smallest step that still holds a card with
 *  its header and footer rows, and 1280 the largest (the list is never wider than the page: its box has max-width and 100 % width). */
export const FEED_WIDTH_STEPS_PX: Readonly<Record<1 | 2 | 3 | 4, number>> = { 1: 520, 2: CARD_MAX_FALLBACK_PX, 3: 1000, 4: 1280 };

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
function CardFrame(props: { readonly itemKey: ItemKey; readonly est?: number; readonly children: React.ReactNode }): React.ReactElement {
  // data-feed-est: the estimate the Feed gives the list for this card at the current width (the audit hook; nothing visible).
  return (
    <div className="ts-feed-frame" data-component="C-F11" data-feed-key={props.itemKey} data-feed-est={props.est !== undefined && Number.isFinite(props.est) ? props.est.toFixed(2) : undefined}>
      {props.children}
    </div>
  );
}

/** The root font size (px), read once per synchronous run (a list rebuild asks for thousands of estimates). */
let rootFontCache: number | null = null;
function rootFontNow(): number {
  if (rootFontCache !== null) return rootFontCache;
  let v = 16;
  try {
    v = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  } catch { /* none */ }
  rootFontCache = v;
  queueMicrotask(() => { rootFontCache = null; });
  return v;
}
/** A fallback reading (the probe had no layout) is kept for the rest of the synchronous run only, then the probe is read again. */
let fallbackFresh = false;
function markFallbackFresh(): void {
  if (fallbackFresh) return;
  fallbackFresh = true;
  queueMicrotask(() => { fallbackFresh = false; });
}

const PROBE_LONG_TITLE = "M ".repeat(300).trim();
const noop = (): void => undefined;
function probeHeader(lines: 1 | 2, meta: boolean, avatar: boolean): SceneHeaderProps {
  return {
    title: lines === 1 ? "A" : PROBE_LONG_TITLE, href: "#", performers: meta ? [{ id: "p", name: "A" }] : [], studio: null, sortValue: null,
    avatar: avatar ? { name: "A", imageUrl: null, size: "md", href: "#", onPress: noop } : null, onOpen: noop, onMenu: noop,
  };
}
const PROBE_VARIANTS: ReadonlyArray<readonly [1 | 2, boolean, boolean]> = [
  [1, false, false], [1, false, true], [1, true, false], [1, true, true], [2, false, false], [2, false, true], [2, true, false], [2, true, true],
];

/** The hidden probe (ENGINE-OPEN-POINTS-RULING piece 2): the real header row in its eight forms (title lines x meta line x avatar), a
 *  scene footer, a gallery footer with its count badge and a fold line, one card wide. Not seen, not read aloud, not focusable, no pointer
 *  input; drawn after the list so a page query finds the real cards first. cardHeight.ts reads it. */
const FeedCardProbe = React.memo(function FeedCardProbe(props: { readonly widthPx: number; readonly probeRef: React.Ref<HTMLDivElement> }): React.ReactElement {
  return (
    <div
      ref={props.probeRef}
      className={PROBE_CLASS}
      aria-hidden="true"
      style={{ position: "absolute", visibility: "hidden", pointerEvents: "none", insetInlineStart: 0, top: 0, width: props.widthPx > 0 ? props.widthPx : undefined, contain: "layout" }}
    >
      {PROBE_VARIANTS.map(([l, m, a]) => (
        <article key={`${l}${m ? 1 : 0}${a ? 1 : 0}`} className="ts-feed-card" data-probe-header={`${l}${m ? 1 : 0}${a ? 1 : 0}`}>
          <CardHeaderRow header={probeHeader(l, m, a)} />
        </article>
      ))}
      <article className="ts-feed-card" data-probe-footer="scene">
        <CardFooter liked={false} meh={false} onLike={noop} onMeh={noop} />
      </article>
      <article className="ts-feed-card" data-probe-footer="gallery">
        <div className="ts-feed-card__footer">
          <GalleryCountBadge count={88} onOpen={noop} />
          <div className="ts-feed-card__reactions">
            <NotForMeButton on={false} onToggle={noop} />
            <LikeButton liked={false} onToggle={noop} />
          </div>
        </div>
      </article>
      <div data-probe-fold="">
        <Fold fold={{ text: text("feedUndo"), onUndo: noop }}>{null}</Fold>
      </div>
      <p className="ts-feed-card__title" style={{ position: "absolute", top: 0, insetInlineStart: 0 }}>
        <span data-probe-nowrap="" style={{ position: "absolute", top: 0, insetInlineStart: 0, whiteSpace: "nowrap" }} />
      </p>
    </div>
  );
});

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
  const max = props.maxCardPx !== undefined && props.maxCardPx > 0 ? props.maxCardPx : readPx("--ts-feed-card-max", CARD_MAX_FALLBACK_PX);
  const cardW = feedCardWidth(widthPx, cols, gap, max);

  const entries = React.useMemo<ReadonlyArray<FeedEntry>>(() => items.map((it) => ({ key: it.key, isScene: it.isScene })), [items]);

  // Estimates from the post's shape: a scene is a 16:9 picture plus the header and footer rows; a gallery is its collage
  // (when the assembly knows its height) or a 4:3 picture, plus the same rows.
  // The card's drawn height (cardHeight.ts): the chrome is read from the hidden probe below (once per root font size; a font that finishes
  // loading reads it again and bumps the key), the title has 1 or 2 lines by its unbroken width, nothing is rounded.
  const probeRef = React.useRef<HTMLDivElement | null>(null);
  const metricsRef = React.useRef<{ readonly font: number; readonly m: FeedCardMetrics; readonly fallback: boolean } | null>(null);
  const titleWidths = React.useRef(new TitleWidths());
  const [metricsVersion, bumpMetrics] = React.useReducer((n: number) => n + 1, 0);
  // A text size change is a new reading of the card metrics (the chrome follows the root font size): the key the list gets changes with it, so
  // the list reads every estimate again (ENGINE-OPEN-POINTS-RULING piece 2: each new reading bumps the version). Seen at render, because a text
  // size change reaches the Feed as a render; the cached reading and the title widths are dropped here, the next estimate reads the probe.
  const fontSeen = React.useRef<number | null>(null);
  const fontStep = React.useRef(0);
  {
    const f = rootFontNow();
    if (fontSeen.current !== null && fontSeen.current !== f) {
      fontStep.current += 1;
      metricsRef.current = null;
      titleWidths.current.clear();
    }
    fontSeen.current = f;
  }
  const metricsKey = metricsVersion + fontStep.current;
  const metricsNow = React.useCallback((): FeedCardMetrics => {
    const font = rootFontNow();
    const c = metricsRef.current;
    if (c !== null && c.font === font && (!c.fallback || fallbackFresh)) return c.m;
    const p = probeRef.current;
    const read = p !== null && p.isConnected ? readFeedCardMetrics(p) : null;
    const m = read ?? FEED_FALLBACK_METRICS;
    metricsRef.current = { font, m, fallback: read === null };
    if (read === null) markFallbackFresh();
    return m;
  }, []);
  React.useEffect(() => {
    const fonts = typeof document !== "undefined" ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined;
    if (fonts === undefined || typeof fonts.addEventListener !== "function") return undefined;
    const on = (): void => {
      metricsRef.current = null;
      titleWidths.current.clear();
      bumpMetrics();
    };
    fonts.addEventListener("loadingdone", on);
    return () => fonts.removeEventListener("loadingdone", on);
  }, []);
  /** The page's own unbroken width of a title (the probe's no-wrap span), for a title within 2 px of its box. */
  const pageTitleWidth = (title: string): number => {
    const sp = probeRef.current?.querySelector<HTMLElement>("[data-probe-nowrap]") ?? null;
    if (sp === null) return NaN;
    sp.textContent = title;
    const w = sp.getBoundingClientRect().width;
    sp.textContent = "";
    return w;
  };
  /** The estimate of one card at width w. */
  const estimateFor = (it: FeedEntry, w: number): number => {
    const p = cb.current;
    const m = metricsNow();
    const shape = p.cardShapeOf?.(it.key) ?? null;
    let pic: number;
    if (it.isScene) pic = feedScenePictureHeight(w);
    else {
      // The drawn collage follows the cell's width in CSS (an aspect ratio, no JavaScript width), so its height at the list's cell width w is
      // what the assembly gives for w; the card's own width (cardW, one render later after a resize) only picks its pictures and arrangement.
      const g = p.galleryMediaHeightPx?.(it.key, w);
      pic = typeof g === "number" && Number.isFinite(g) && g > 0 ? g : feedGalleryPlaceholderHeight(null, null, w);
    }
    let lines: 1 | 2 = 1;
    if (shape !== null && m.titleFont !== null) {
      const t = normalizeTitle(shape.title);
      if (t !== "") {
        const box = w - (shape.avatar ? m.titleInset.avatar : m.titleInset.none);
        lines = feedTitleLines(titleWidths.current.width(t, m.titleFont, m.titleSpacing), box, () => pageTitleWidth(t));
      }
    }
    return feedCardHeight({
      kind: it.isScene ? "scene" : "gallery", pictureH: pic, lines,
      meta: shape?.meta ?? true, avatar: shape?.avatar ?? true, badge: shape?.badge ?? true, fold: shape?.fold ?? "none",
    }, m);
  };
  /** The cell width the list last laid out for (its third argument), for data-feed-est. */
  const listCellW = React.useRef(0);
  // The width is the list's cell width when the list gives it (the width it lays out for: the Feed's own cardW comes from a ResizeObserver
  // and a state update, one render after the list's own measure of a resize), else cardW.
  const estimate = React.useCallback((it: FeedEntry, _i: number, cellWidthPx?: number): number => {
    const w = cellWidthPx !== undefined && cellWidthPx > 0 ? cellWidthPx : cardW;
    if (cellWidthPx !== undefined && cellWidthPx > 0) listCellW.current = cellWidthPx;
    return estimateFor(it, w);
  }, [cardW]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const est = estimateFor(it, listCellW.current > 0 ? listCellW.current : cardW);
    return <CardFrame itemKey={it.key} est={est}>{body}</CardFrame>;
  }, [cardW, metricsKey]); // eslint-disable-line react-hooks/exhaustive-deps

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
              estimateKey={(props.estimateKey ?? "") + "|m" + metricsKey}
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
            <FeedCardProbe widthPx={cardW} probeRef={probeRef} />
          </div>
        </div>
      </div>
      <BackToTop shown={past} onPress={toTop} />
    </>
  );
}

const keyOfEntry = (it: FeedEntry): string => it.key;
const noRef = (): void => undefined;
