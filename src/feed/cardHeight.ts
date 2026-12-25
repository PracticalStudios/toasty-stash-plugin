// The Feed card's height before it is drawn (ENGINE-OPEN-POINTS-RULING, Point 1, piece 2): the list places and sizes every card it has not
// drawn from this estimate, so it must be the drawn height. A card is header row + its margin + picture + the footer's margin + footer row
// (FD-04 / FD-08); a folded card is its fold line; a collapsing card is nothing. The chrome (everything but the picture) is read from the
// real page through a hidden probe (FeedList's FeedCardProbe: the real header row, footers and fold line, one card wide), so it follows the
// text size and the tokens; the title has 1 or 2 lines (-webkit-line-clamp 2, fd-04.css), 1 exactly when its unbroken width fits the
// title box. Nothing is rounded: the list adds fractional heights.

/** What the estimate needs to know of one card (from the same data the card draws: headerOf in index.tsx). */
export interface FeedCardShape {
  /** The header's title as the card draws it. */
  readonly title: string;
  /** The meta line is drawn (performers, studio or sort value not empty: CardParts.tsx hasMeta). */
  readonly meta: boolean;
  /** The performer avatar is drawn. */
  readonly avatar: boolean;
  /** Gallery: the count badge is drawn in the footer. */
  readonly badge: boolean;
  /** C-F54: "folded" draws the fold line instead of the card; "collapsing" draws nothing; "hidden": a gallery drawn as nothing. */
  readonly fold: "none" | "folded" | "collapsing" | "hidden";
}

/** The chrome of a card, read from the page (or the fallback when the page has no layout). */
export interface FeedCardMetrics {
  /** Header row's height by title lines (1, 2), meta line and avatar: key `${lines}${meta ? 1 : 0}${avatar ? 1 : 0}`. */
  readonly header: Readonly<Record<string, number>>;
  /** The header row's bottom margin. */
  readonly headerGap: number;
  /** The footer row's top margin. */
  readonly footerGap: number;
  /** A scene card's footer row (and a gallery's without the count badge: the same row). */
  readonly footer: number;
  /** A gallery card's footer row with the count badge (the badge follows the text size). */
  readonly footerBadge: number;
  /** The fold line of a folded card. */
  readonly fold: number;
  /** The card width minus the title box's width, with and without the avatar (the title box is the card's only flexible part). */
  readonly titleInset: { readonly avatar: number; readonly none: number };
  /** The title's computed font (canvas form) and letter spacing; null: no layout (titles are taken as one line). */
  readonly titleFont: string | null;
  readonly titleSpacing: string;
}

/** The chrome measured at text 100 % (ruling, Firefox and Chromium): used only when the page cannot be read (no layout, e.g. jsdom). */
export const FEED_FALLBACK_METRICS: FeedCardMetrics = {
  header: { "100": 56, "101": 56, "110": 56, "111": 56, "200": 57.6, "201": 57.6, "210": 76.4, "211": 76.4 },
  headerGap: 8,
  footerGap: 4,
  footer: 48,
  footerBadge: 48,
  fold: 56,
  titleInset: { avatar: 0, none: 0 }, // not used: without layout every title counts as one line
  titleFont: null,
  titleSpacing: "normal",
};

/** The one 16:9 picture rule of a scene card (SceneMedia's frame: aspect-ratio 16 / 9 always, as the app's feed_scene_card.dart; the Feed passes no ratio). */
export function feedScenePictureHeight(widthPx: number, aspect = 16 / 9): number {
  return widthPx / aspect;
}

/** The card's height (px), not rounded. `pictureH`: the scene's 16:9 frame or the gallery's collage / placeholder. */
export function feedCardHeight(input: {
  readonly kind: "scene" | "gallery";
  readonly pictureH: number;
  readonly lines: 1 | 2;
  readonly meta: boolean;
  readonly avatar: boolean;
  readonly badge?: boolean;
  readonly fold?: FeedCardShape["fold"];
}, m: FeedCardMetrics): number {
  const fold = input.fold ?? "none";
  if (fold === "collapsing" || fold === "hidden") return 0;
  if (fold === "folded") return m.fold;
  const header = m.header[`${input.lines}${input.meta ? 1 : 0}${input.avatar ? 1 : 0}`];
  const footer = input.kind === "gallery" && input.badge === true ? m.footerBadge : m.footer;
  return header + m.headerGap + input.pictureH + m.footerGap + footer;
}

/** White space collapsed and trimmed, as the page draws the title. */
export function normalizeTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim();
}

/** 1 when the title's unbroken width fits the box (width <= box), else 2 (the clamp). `measure` gives the unbroken width; `pageMeasure`
 *  (optional) the page's own answer, asked only within 2 px of the box (canvas and the page differ by under a pixel). */
export function feedTitleLines(widthPx: number, boxPx: number, pageMeasure?: () => number): 1 | 2 {
  let w = widthPx;
  if (pageMeasure !== undefined && Math.abs(w - boxPx) <= 2) {
    const p = pageMeasure();
    if (Number.isFinite(p) && p >= 0) w = p;
  }
  return w <= boxPx ? 1 : 2;
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading the probe (DOM)
// ---------------------------------------------------------------------------------------------------------------------

/** The probe's parts (FeedList draws them; class names are its own, inside `.ts-feed-probe`). Header variants carry
 *  data-probe-header="LMA" (lines, meta, avatar). */
export const PROBE_CLASS = "ts-feed-probe";

function h(el: Element | null): number {
  return el === null ? 0 : el.getBoundingClientRect().height;
}
function px(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** Read the metrics from the probe; null when it has no layout (then the caller uses FEED_FALLBACK_METRICS). */
export function readFeedCardMetrics(probe: HTMLElement): FeedCardMetrics | null {
  const header: Record<string, number> = {};
  for (const el of Array.from(probe.querySelectorAll<HTMLElement>("[data-probe-header]"))) {
    const k = el.getAttribute("data-probe-header") ?? "";
    const row = el.querySelector(".ts-feed-card__header");
    const v = h(row);
    if (!(v > 0)) return null;
    header[k] = v;
  }
  if (Object.keys(header).length < 8) return null;
  const anyRow = probe.querySelector<HTMLElement>(".ts-feed-card__header");
  const scene = probe.querySelector<HTMLElement>("[data-probe-footer=\"scene\"] .ts-feed-card__footer");
  const gallery = probe.querySelector<HTMLElement>("[data-probe-footer=\"gallery\"] .ts-feed-card__footer");
  const fold = probe.querySelector<HTMLElement>("[data-probe-fold]");
  if (anyRow === null || scene === null || gallery === null || fold === null) return null;
  const inset = (k: string): number => {
    const wrap = probe.querySelector<HTMLElement>(`[data-probe-header="${k}"]`);
    const t = wrap?.querySelector<HTMLElement>(".ts-feed-card__title") ?? null;
    if (wrap === null || t === null) return 0;
    return wrap.getBoundingClientRect().width - t.getBoundingClientRect().width;
  };
  const title = probe.querySelector<HTMLElement>("[data-probe-header=\"111\"] .ts-feed-card__title");
  let font: string | null = null;
  let spacing = "normal";
  if (title !== null) {
    const cs = getComputedStyle(title);
    font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    spacing = cs.letterSpacing || "normal";
  }
  return {
    header,
    headerGap: px(getComputedStyle(anyRow).marginBottom),
    footerGap: px(getComputedStyle(scene).marginTop),
    footer: h(scene),
    footerBadge: h(gallery),
    fold: h(fold),
    titleInset: { avatar: inset("111"), none: inset("110") },
    titleFont: font,
    titleSpacing: spacing,
  };
}

/** Unbroken widths of titles, per font (canvas measureText; letter spacing applied when the canvas supports it). */
export class TitleWidths {
  private ctx: CanvasRenderingContext2D | null | undefined = undefined;
  private cache = new Map<string, Map<string, number>>();
  clear(): void {
    this.cache.clear();
  }
  width(title: string, font: string, spacing: string): number {
    let per = this.cache.get(font + "|" + spacing);
    if (per === undefined) {
      per = new Map();
      this.cache.set(font + "|" + spacing, per);
    }
    const hit = per.get(title);
    if (hit !== undefined) return hit;
    if (this.ctx === undefined) {
      try {
        this.ctx = document.createElement("canvas").getContext("2d");
      } catch {
        this.ctx = null;
      }
    }
    const ctx = this.ctx;
    if (ctx === null) return 0;
    ctx.font = font;
    try {
      (ctx as unknown as { letterSpacing: string }).letterSpacing = spacing !== "normal" ? spacing : "0px";
    } catch { /* not supported */ }
    const w = ctx.measureText(title).width;
    if (per.size > 4000) per.clear();
    per.set(title, w);
    return w;
  }
}
