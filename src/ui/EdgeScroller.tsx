// HM-02: C-W15, the edge buttons of a row that scrolls sideways (prototype block ts-scroller, components/scroller.css).
// Shared by the Home chip row (C-H09) and the Photo sets shelf (C-H18). The component owns the scrolling row itself: it
// draws the element that scrolls, watches how much is hidden before and after, and draws one round button at each edge
// where something is hidden. The buttons are for a mouse only (the stylesheet shows them for hover-capable fine
// pointers), are out of the Tab order and out of the accessibility tree, and never take focus (a press on them does not
// move the focus), so a keyboard user keeps tabbing through the row's own items. A button scrolls by about a page
// (80 % of the row's width), smoothly; under the reduced-motion setting the row jumps at once.
// Markup and class names are the prototype's. Styles: src/ui/scroller/hm-02.css.
import * as React from "react";
import type { EdgeScrollerProps } from "./props";
import { resolveText, webText } from "./text";

/** Gallery only: draws a state whatever the pointer or the content (the prototype's ts-scroller--pin and is-* classes). */
export interface EdgeScrollerPin {
  /** Something is hidden before the start (the previous button and its fade show). */
  readonly scrolled?: boolean;
  /** Something is hidden past the end (the next button and its fade show). */
  readonly more?: boolean;
  readonly hover?: "prev" | "next";
  readonly pressed?: "prev" | "next";
  readonly focus?: "prev" | "next";
}

/** EdgeScrollerProps (src/ui/props.ts; interface batch 6 item 29) plus the gallery-only `pin`. */
export type EdgeScrollerViewProps = EdgeScrollerProps & {
  readonly pin?: EdgeScrollerPin;
};

/** The share of the row's width one press scrolls (prototype: 0.8). */
export const EDGE_SCROLL_PAGE = 0.8;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function EdgeScroller(props: EdgeScrollerViewProps): React.ReactElement {
  const { rowClassName, rowRole, rowLabel, rowRef, fill, pin, children } = props;
  const row = React.useRef<HTMLDivElement | null>(null);
  const [hidden, setHidden] = React.useState<{ before: boolean; after: boolean }>({ before: false, after: false });

  const setRow = React.useCallback((el: HTMLDivElement | null) => {
    row.current = el;
    if (rowRef) rowRef.current = el;
  }, [rowRef]);

  // The state as last set, read without scheduling anything: a measure that finds the same answer sets no state at all. (A
  // functional setState that returns the old value still queues an update while the component has one pending, and each
  // such update made in a layout effect counts toward React's limit of nested updates: during a window drag on Stash
  // 0.32.0 the owner's redraws added up to error #185, "Maximum update depth exceeded", thrown here.)
  const shown = React.useRef(hidden);
  shown.current = hidden;
  const measure = React.useCallback(() => {
    const el = row.current;
    if (el === null) return;
    const offset = Math.abs(el.scrollLeft);
    const before = offset > 1;
    const after = Math.ceil(offset + el.clientWidth) < el.scrollWidth - 1;
    const old = shown.current;
    if (old.before === before && old.after === after) return;
    shown.current = { before, after };
    setHidden(shown.current);
  }, []);

  // Measure after every render of the owner (items came or went), then when the row scrolls, is resized or its items change.
  React.useLayoutEffect(() => { measure(); });
  React.useEffect(() => {
    const el = row.current;
    if (el === null) return undefined;
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (resize !== null) {
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
    }
    const mutate = typeof MutationObserver === "function" ? new MutationObserver(() => {
      if (resize !== null) { resize.disconnect(); resize.observe(el); for (const child of Array.from(el.children)) resize.observe(child); }
      measure();
    }) : null;
    if (mutate !== null) mutate.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      if (resize !== null) resize.disconnect();
      if (mutate !== null) mutate.disconnect();
    };
  }, [measure]);

  const go = (direction: "prev" | "next") => {
    const el = row.current;
    if (el === null) return;
    const rtl = typeof getComputedStyle === "function" && getComputedStyle(el).direction === "rtl";
    const sign = (direction === "prev" ? -1 : 1) * (rtl ? -1 : 1);
    const left = sign * el.clientWidth * EDGE_SCROLL_PAGE;
    if (typeof el.scrollBy === "function") el.scrollBy({ left, behavior: reducedMotion() ? "auto" : "smooth" });
    else el.scrollLeft += left;
  };

  const showBefore = pin?.scrolled ?? hidden.before;
  const showAfter = pin?.more ?? hidden.after;
  const cls = ["ts-scroller", pin !== undefined ? "ts-scroller--pin" : "", showBefore ? "is-scrolled" : "", showAfter ? "is-more" : ""].filter(Boolean).join(" ");
  const button = (direction: "prev" | "next") => {
    const state = [pin?.hover === direction ? "is-hover" : "", pin?.pressed === direction ? "is-pressed" : "", pin?.focus === direction ? "is-focus" : ""].filter(Boolean).join(" ");
    return (
      <button
        type="button"
        className={"ts-scroller__btn ts-scroller__btn--" + direction + (state !== "" ? " " + state : "")}
        data-component="C-W15"
        data-edge={direction}
        tabIndex={-1}
        aria-hidden="true"
        aria-label={resolveText(webText(direction === "prev" ? "webScrollLeft" : "webScrollRight"))}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => go(direction)}
      >
        <span className={"ts-icon ts-icon--chevron-" + (direction === "prev" ? "left" : "right")} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div className={cls} data-component="C-W15" data-edge="row" style={fill === true ? { flex: "1 1 0" } : undefined}>
      <div className={rowClassName} ref={setRow} role={rowRole} aria-label={rowLabel}>{children}</div>
      {button("prev")}
      {button("next")}
    </div>
  );
}
