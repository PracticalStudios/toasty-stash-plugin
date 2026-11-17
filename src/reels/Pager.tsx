/**
 * RL-04 Pager.tsx: the Reels stage and pager (C-R01; the frame of C-W08; the paging of C-W09). One reel per page,
 * moved by one wheel notch, Arrow Down / Up, Page Down / Up, or the rail's Next / Previous (the rail is drawn by another
 * piece, placed here as `railNode`; its buttons reach the runtime through the screen's ReelsRuntime.input, the same path as here).
 *
 * Who decides what (rule RS5, reels/types.ts): the pager decides NOTHING the state machine decides. Every input becomes
 * a ReelsInputAction through props.onAction; the machine answers ReelsStep with the effect ReelsAnimateToPage (or
 * ReelsScrollToPage), which the runtime hands to this pager's handle (ReelsScreenHost.animateToPage / jumpToPage). The
 * handle then reports target, current and settled page at the START of the slide (R-129, app reels_screen.dart
 * 375-390: "settled at the start of the 400 ms slide"), so a second step during a slide goes from the new page: the
 * latest target. The page drawn as current is props.settledPage, the machine's page: there is no scroll position (the
 * frame does not scroll; pages are placed by class), so the browser's scroll is never the source of truth.
 *
 * Landing: the current page at rest has no transform and fills the frame (position absolute, inset 0), so it is exactly
 * aligned at every window height, text size, side panel state and after a resize, with no measuring. Reduced motion:
 * no transition (instant move). History: the pager never touches the browser's history (Reels is one address).
 *
 * Keys: WEB-01's key layer (src/shell/api.ts createKeyLayer) is not built (its KEY_MAP is a stub), so this file binds a
 * LOCAL document keydown handler with the same rule (landing.ts reelsKeyAction + focusOf below). WEB-01 replaces it:
 * keyLayer.registerStage("reels", el) and keyLayer.bind("reels", handlers) where each handler calls
 * props.onAction(action, "key"), and this local handler is removed (search "LOCAL KEY HANDLER").
 */
import * as React from "react";
import type { ReelsStageProps } from "../ui/props";
import type { ReelsScreenHost } from "./types";
import { REELS_DETAILS_PANEL_ID } from "./Details";
import {
  createWheelPaging, pagePosition, pagerPageCount, pagerWindow, reelsKeyAction, PAGER_SLIDE_MS, PAGER_SPRING_MS,
  type PagerFocus,
} from "./landing";

/** What the runtime's ReelsScreenHost calls (jumpToPage, animateToPage), plus focus for the screen. */
export interface ReelsPagerHandle {
  /** R-128: a scroll request: no animation. */
  jumpToPage(page: number): void;
  /** R-129: a 400 ms slide (instant under reduced motion), settled at its start. */
  animateToPage(page: number): void;
  /** Focus the stage (B18: when Reels opens, after a click on the video, Escape from a control). */
  focusStage(): void;
}

/** Gallery only: draws a slide stopped part way (`progress` 0..1 from `from` to settledPage). Never used by a screen. */
export interface PagerPin {
  readonly from: number;
  readonly progress: number;
}

/** ReelsStageProps (with `frame` and `railNode`, interface batch 6 item 7) plus gallery-only inputs. */
export type PagerProps = ReelsStageProps & {
  /** The platform clock's milliseconds (the screen passes it, so tests with a fake clock see a slide end); absent (gallery) = the browser's own clock. */
  readonly nowMs?: () => number;
  /** Gallery only (see PagerPin). */
  readonly pinned?: PagerPin;
  /** Gallery and harness only: the desktop form whatever the window width (class ts-reels--desk), the stage as high as its parent. The
   *  value itself is not read (the room is the stage's own measure, rl-04.css). */
  readonly desk?: string;
  /** The form of the stage (design 3 decision 7): "desk" = the column, the foot line and the panel at the stage's edges; "phone" (and absent) =
   *  the app's controls over the stage. The screen measures it (stageFit.ts reelsIsDeskForm). */
  readonly form?: "desk" | "phone";
  /** Root classes the screen sets: is-panel-open (the stage's panel is open), is-push (it pushes the room; else it covers it). */
  readonly stageClass?: string;
  /** What stands last in the stage: the foot line (the scrub bar), after the details, so Seek ends the Tab order (design 8). */
  readonly footNode?: React.ReactNode;
};

const TEXT_SELECTOR = "input, textarea, select, [contenteditable=''], [contenteditable='true']";
/** A window, menu, sheet or the details panel (B18 point 4; prototype reels.js layers()). */
const LAYER_SELECTOR = ".ts-sheet, .ts-window, .ts-menu, .ts-dialog, [role='dialog'], [role='menu'], [role='listbox']";
/** Where the wheel belongs to a panel that scrolls (prototype reels.js 137). */
const WHEEL_PANEL_SELECTOR = ".ts-sheet, .ts-window, .ts-menu";

/** A slider: the kit's slider and the foot line (a button that says role="slider"). */
const SLIDER_SELECTOR = "[role='slider']";
/** A button or link. */
const BUTTON_SELECTOR = "button, a[href], [role='button']";

/** KeyFocus of src/shell/api.ts, read from document.activeElement, with the control kinds told apart (landing.ts PagerFocus). The details panel
 *  beside the column is NOT a modal layer (the keys of a button inside it work as on any column button); a window, menu or sheet is. */
export function focusOf(stage: HTMLElement | null): PagerFocus {
  const active = typeof document === "undefined" ? null : document.activeElement;
  if (active === null || active === document.body || active === document.documentElement) return "none";
  if (stage !== null && active === stage) return "stage";
  if (active.closest(TEXT_SELECTOR) !== null || (active as HTMLElement).isContentEditable) return "text";
  if (active.closest(`#${REELS_DETAILS_PANEL_ID}`) === null && active.closest(LAYER_SELECTOR) !== null) return "layer";
  if (active.closest(SLIDER_SELECTOR) !== null) return "slider";
  if (active.closest(BUTTON_SELECTOR) !== null) return "button";
  return active.closest(`#${REELS_DETAILS_PANEL_ID}`) !== null ? "button" : "control";
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function browserNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function cls(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const Pager = React.forwardRef<ReelsPagerHandle, PagerProps>(function Pager(props, ref) {
  const count = pagerPageCount(props.pageCount);
  const shown = Math.min(Math.max(props.settledPage, 0), count - 1);

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const pagerRef = React.useRef<HTMLDivElement | null>(null);
  const propsRef = React.useRef(props);
  propsRef.current = props;
  const now = (): number => (propsRef.current.nowMs ? propsRef.current.nowMs() : browserNow());
  const shownRef = React.useRef(shown);
  const countRef = React.useRef(count);
  countRef.current = count;
  const instantRef = React.useRef(false);
  const lastMoveAt = React.useRef(-Infinity);
  const wheel = React.useRef(createWheelPaging());
  // pages still sliding out: page -> time it may be removed
  const leaving = React.useRef(new Map<number, number>());
  const [, setTick] = React.useState(0);
  const [springing, setSpringing] = React.useState(false);

  // ---- a change of the shown page (the machine's settled page) --------------------------------------------------------
  if (shownRef.current !== shown) {
    const prev = shownRef.current;
    shownRef.current = shown;
    if (instantRef.current || reducedMotion()) leaving.current.clear();
    else leaving.current.set(prev, now() + PAGER_SLIDE_MS + 80);
  }
  const instant = instantRef.current;

  React.useLayoutEffect(() => {
    if (!instantRef.current) return;
    // the new page classes were applied with transitions off: flush the style, then switch transitions back on
    if (pagerRef.current !== null) void pagerRef.current.offsetHeight;
    instantRef.current = false;
    setTick((t) => t + 1);
  });

  // remove pages that finished sliding out
  React.useEffect(() => {
    if (leaving.current.size === 0) return undefined;
    const due = Math.min(...Array.from(leaving.current.values()));
    const id = window.setTimeout(() => {
      const t = now();
      leaving.current.forEach((until, p) => { if (until <= t) leaving.current.delete(p); });
      setTick((x) => x + 1);
    }, Math.max(0, due - now()));
    return () => window.clearTimeout(id);
  });

  // ---- the handle (ReelsScreenHost) -----------------------------------------------------------------------------------
  const report = (page: number): void => {
    const p = propsRef.current;
    // app reels_screen_scroll.dart _land: target, current, settled, in this order
    p.onTargetPage(page);
    p.onCurrentPage(page);
    p.onSettledPage(page);
  };
  const clampPage = (page: number): number => Math.min(Math.max(Math.trunc(page), 0), countRef.current - 1);

  const focusStage = React.useCallback((): void => {
    const el = rootRef.current;
    if (el !== null && document.activeElement !== el) {
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    }
  }, []);

  React.useImperativeHandle(ref, () => ({
    jumpToPage(page: number) {
      const to = clampPage(page);
      if (to === shownRef.current) {
        // the machine still gets its pages (app jumpToPage ends in a scroll end that dispatches all three)
        report(to);
        return;
      }
      instantRef.current = true;
      report(to);
    },
    animateToPage(page: number) {
      const to = clampPage(page);
      if (to === shownRef.current) return; // app _land: a snap to the settled page changes nothing
      if (reducedMotion()) instantRef.current = true;
      lastMoveAt.current = now();
      report(to);
    },
    focusStage,
  }), [focusStage]);

  // ---- inputs ---------------------------------------------------------------------------------------------------------
  const spring = React.useCallback((): void => {
    if (reducedMotion()) return;
    setSpringing(true);
  }, []);
  React.useEffect(() => {
    if (!springing) return undefined;
    const id = window.setTimeout(() => setSpringing(false), PAGER_SPRING_MS);
    return () => window.clearTimeout(id);
  }, [springing]);

  /** One step asked by the wheel or a key: through the machine (RS5). At the last reel, Next bounces (reels.js 62). */
  const step = React.useCallback((direction: "next" | "previous", source: "wheel" | "key"): void => {
    const p = propsRef.current;
    if (direction === "next" && shownRef.current >= countRef.current - 1 && p.pageCount > 0) spring();
    p.onAction(direction, source);
  }, [spring]);

  // wheel: a native listener (passive: false) so the page never scrolls under the stage
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const onWheel = (e: WheelEvent): void => {
      const p = propsRef.current;
      if (p.hidden) return;
      const t = e.target as Element | null;
      if (t !== null && t.closest && t.closest(WHEEL_PANEL_SELECTOR) !== null) return; // panels scroll
      const d = wheel.current.decide(e, p.locked);
      if (d === "pass") return;
      e.preventDefault();
      if (d === "next" || d === "previous") step(d, "wheel");
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [step]);

  // LOCAL KEY HANDLER (until WEB-01's key layer exists; see the file comment)
  React.useEffect(() => {
    if (props.hidden) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      const p = propsRef.current;
      if (e.defaultPrevented || p.hidden) return;
      const a = reelsKeyAction(e, focusOf(rootRef.current));
      if (a === null) return;
      if (a === "toStage") {
        e.preventDefault();
        // In full screen (a browser that hands us Escape) the key leaves it at once, also from a control (a window just closed puts focus on its button): no press spent on focus
        const fs = typeof document !== "undefined" ? document.fullscreenElement : null;
        if (e.key === "Escape" && fs && rootRef.current !== null && fs.contains(rootRef.current)) {
          p.onAction("back", "key");
          return;
        }
        focusStage();
        return;
      }
      if (a === "next" || a === "previous") {
        e.preventDefault();
        if (p.locked) return;
        // a held key moves at most one reel per slide; separate presses always move (to the latest target)
        if (e.repeat && now() - lastMoveAt.current < PAGER_SLIDE_MS) return;
        step(a, "key");
        return;
      }
      e.preventDefault();
      p.onAction(a, "key");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [props.hidden, focusStage, step]);

  // the stage takes focus when Reels opens or is shown again (B18 point 2)
  React.useEffect(() => {
    if (props.hidden) return;
    if (focusOf(rootRef.current) === "none") focusStage();
  }, [props.hidden, focusStage]);

  // a mouse click on the video or a rail button hands focus back to the stage (prototype reels.js 158); the capture
  // phase runs before the control's own click, so a window it opens still takes focus
  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.detail === 0) return; // a keyboard press keeps focus where it is
    const t = e.target as Element;
    if (t.closest(LAYER_SELECTOR) !== null || t.closest(TEXT_SELECTOR) !== null) return;
    // RL-fix3 T3: a MOUSE press on any rail button, the details button too, hands focus back to the stage, so one Escape closes the panel
    // the click opened. A keyboard activation (detail 0, returned above) keeps focus on the button: it is not taken from a keyboard user,
    // and it is where focus returns when the panel closes (index.tsx: openedByButton is set only while the button still has focus).
    if (t.closest(".ts-reel-pager") !== null || t.closest(".ts-reel-rail button") !== null) focusStage();
  };

  // ---- drawing --------------------------------------------------------------------------------------------------------
  const pin = props.pinned;
  const pages = pagerWindow(shown, count, pin ? [pin.from] : leaving.current.keys());
  const pinStyle = (page: number): React.CSSProperties | undefined => {
    if (!pin || pin.from === shown) return undefined;
    const dir = shown > pin.from ? 1 : -1;
    const f = Math.min(Math.max(pin.progress, 0), 1);
    if (page === shown) return { transform: `translateY(${dir * (1 - f) * 100}%)`, visibility: "visible", transition: "none" };
    if (page === pin.from) return { transform: `translateY(${-dir * f * 100}%)`, visibility: "visible", transition: "none" };
    return undefined;
  };

  return (
    <div
      ref={rootRef}
      className={cls("ts-reels", props.componentId === "C-W05" && "ts-reels--pager",
        // the desktop form stands on the wall (the page's own buttons and focus rings); the phone form's controls lie on the picture (media look)
        props.componentId !== "C-W05" && (props.desk !== undefined || props.form === "desk") ? "ts-reels--desk" : "ts-on-media",
        props.componentId !== "C-W05" && props.desk === undefined && props.form !== "desk" && "ts-reels--phone",
        props.hidden && "is-hidden", leaving.current.size > 0 && "is-paging", props.stageClass)}
      data-component={props.componentId}
      data-locked={props.locked ? "true" : undefined}
      style={props.desk ? ({ height: "100%" } as React.CSSProperties) : undefined}
      tabIndex={0}
      aria-hidden={props.hidden ? true : undefined}
      onClickCapture={onClickCapture}
    >
      <div ref={pagerRef} className={cls("ts-reel-pager", instant && "is-instant")} data-component="C-W09">
        {pages.map((p) => (
          <section
            key={p}
            className={cls("ts-reel-page", pagePosition(p, shown), springing && p === shown && "is-springing")}
            data-page={p}
            style={pinStyle(p)}
          >
            {props.renderPage(p)}
          </section>
        ))}
        {props.frame}
      </div>
      {props.railNode}
      {props.details}
      {props.footNode}
    </div>
  );
});

/**
 * The runtime's ReelsScreenHost moves for a pager that may not be mounted yet (app reels_screen.dart 361-373: a jump
 * before the pager has clients waits for the next frame). Requests made while no pager is attached are kept (the last
 * one) and replayed as a jump when one attaches. navigateBack and navigate are RT-01's / RL-03's: pass them in.
 */
export interface ReelsPagerLink {
  readonly host: ReelsScreenHost;
  /** Give it as the Pager's ref. */
  readonly ref: (h: ReelsPagerHandle | null) => void;
  /** Focus the stage (B18 point 4: a closed panel returns focus to the stage). A no-op while no pager is attached. */
  readonly focusStage: () => void;
}
export function createReelsPagerLink(rest: Pick<ReelsScreenHost, "navigateBack" | "navigate">): ReelsPagerLink {
  let handle: ReelsPagerHandle | null = null;
  let pending: number | null = null;
  return {
    host: {
      jumpToPage(page) { if (handle !== null) handle.jumpToPage(page); else pending = page; },
      animateToPage(page) { if (handle !== null) handle.animateToPage(page); else pending = page; },
      navigateBack: () => rest.navigateBack(),
      navigate: (d) => rest.navigate(d),
    },
    focusStage() { if (handle !== null) handle.focusStage(); },
    ref(h) {
      handle = h;
      if (h !== null && pending !== null) {
        const p = pending;
        pending = null;
        h.jumpToPage(p);
      }
    },
  };
}
