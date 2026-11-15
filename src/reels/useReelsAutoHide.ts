// Reels: feeds the auto-hide rule (autoHide.ts) with the page's events and runs its one timer. Returns whether the bubbles
// on the video are hidden right now. It only listens (document, capture phase) and never stops or changes an event, so no
// gesture, key or click of the screen is touched.
//  - A press is not counted until it is released, and moves during a press do not count: the bubbles' layer must not change
//    under a pointer that is held on the video (the gesture layer reads pointer down and up on the same surface).
//  - Keys: only the ones the Reels input table handles (reelsKeyAction with the stage's focus rule).
//  - Pointer: anywhere in the Reels stage (AREA_SELECTOR: the video, the wall, the column, the foot zone, the panel), design 3 decision 4b.
//  - Focus: only `:focus-visible` on a stage control (the video's frame, the column, the foot line); the stage itself does not count.
import * as React from "react";
import { reelsKeyAction } from "./landing";
import { REELS_AUTO_HIDE_INITIAL, reelsBubblesNextChangeAt, reelsBubblesShown } from "./autoHide";
import type { ReelsAutoHideState } from "./autoHide";

/** The stage's controls: the pager (the pages' frames), the column (owner 2026-11-14: the column fades with the bubbles) and the foot line.
 *  Keyboard focus is read here only. */
const FRAME_SELECTOR = '[data-screen="reels"] .ts-reel-pager, [data-screen="reels"] .ts-reel-rail, [data-screen="reels"] .ts-reel-scrub';
/** The Reels stage (design 3 decision 4b): the whole Reels screen under the top bar and beside the navigation: the video, the wall around it,
 *  the column, the foot zone and the details panel. The pointer counts anywhere in it (a pointer crossing the wall toward the column must show
 *  it); the rest of the page (the top bar, the navigation, an overlay window) is outside. */
const AREA_SELECTOR = '[data-screen="reels"] .ts-reels';
const RAIL_SELECTOR = '[data-screen="reels"] .ts-reel-rail';
/** A bubble you can rest the pointer on: a control in the column or the phone form's faded rows, or the foot zone (decision 4b: the pointer
 *  rests on a column button, on the open capsule or on the foot zone). */
const BUBBLE_SELECTOR = '.ts-reel-fade button, .ts-reel-fade [role="button"], .ts-reel-fade a[href], .ts-reel-fade .ts-sound, .ts-reel-scrub'; // [desktop] .ts-sound: the sound control's pill and slider

/** The pointer is inside the rail's column. A faded rail takes no pointer events (the same technique as the faded bubbles), so the
 *  event's target is what lies behind it: the rail is found by its rectangle. */
function overRailColumn(e: Event): boolean {
  const p = e as PointerEvent;
  if (typeof p.clientX !== "number") return false;
  const rail = document.querySelector(RAIL_SELECTOR);
  if (rail === null || rail.getClientRects().length === 0) return false;
  const r = rail.getBoundingClientRect();
  return p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
}

/** The pointer is on one of the rail's buttons (by rectangle, for the same reason). */
function overRailButton(e: Event): boolean {
  const p = e as PointerEvent;
  if (typeof p.clientX !== "number") return false;
  const rail = document.querySelector(RAIL_SELECTOR);
  if (rail === null) return false;
  return Array.from(rail.querySelectorAll("button")).some((b) => {
    const r = b.getBoundingClientRect();
    return r.width > 0 && p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
  });
}

export interface ReelsAutoHideInputs {
  readonly playing: boolean;
  readonly windowOpen: boolean;
  readonly noReel: boolean;
  readonly soundHint: boolean;
  /** Changes when the page changes to another reel (the settled scene's id). */
  readonly pageKey: string | null;
  readonly now: () => number;
}

function elementOf(t: EventTarget | null): Element | null {
  return t instanceof Element ? t : null;
}

function focusVisible(el: Element | null): boolean {
  if (el === null) return false;
  try { return el.matches(":focus-visible"); } catch { return true; }
}

export function useReelsAutoHide(inputs: ReelsAutoHideInputs): boolean {
  const { playing, windowOpen, noReel, soundHint, pageKey, now } = inputs;
  const ev = React.useRef<ReelsAutoHideState>({ ...REELS_AUTO_HIDE_INITIAL });
  const pressing = React.useRef(false);
  const timer = React.useRef<number | null>(null);
  const nowRef = React.useRef(now);
  nowRef.current = now;
  // The first evaluation of a mount is "shown": arrival counts as a page change.
  const [hidden, setHidden] = React.useState(false);
  const hiddenRef = React.useRef(false);

  const evaluate = React.useCallback((): void => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    const t = nowRef.current();
    const s = ev.current;
    const shown = reelsBubblesShown(s, t);
    if (hiddenRef.current === shown) { hiddenRef.current = !shown; setHidden(!shown); }
    const next = reelsBubblesNextChangeAt(s, t);
    if (next !== null) timer.current = window.setTimeout(evaluate, Math.max(1, next - t + 1));
  }, []);

  const patch = React.useCallback((p: Partial<ReelsAutoHideState>): void => {
    ev.current = { ...ev.current, ...p };
    evaluate();
  }, [evaluate]);

  // The inputs of the render (playback, windows, state pages, sound hint) join the state; a change re-evaluates.
  React.useEffect(() => {
    patch({ playing, windowOpen, noReel, soundHint });
  }, [playing, windowOpen, noReel, soundHint, patch]);

  // A page change (and arrival) shows the bubbles for the delay.
  React.useEffect(() => {
    patch({ lastPageChangeAt: nowRef.current() });
  }, [pageKey, patch]);

  React.useEffect(() => {
    const inFrame = (el: Element | null): boolean => el !== null && el.closest(FRAME_SELECTOR) !== null;
    const inArea = (el: Element | null): boolean => el !== null && (el.closest(AREA_SELECTOR) !== null || inFrame(el)); // the frame is inside the area on the page; kept so a screen drawn without the root still counts
    const pointerAt = (e: Event): void => {
      const el = elementOf(e.target);
      const t = nowRef.current();
      if (inArea(el) || overRailColumn(e)) {
        const over = (el !== null && el.closest(BUBBLE_SELECTOR) !== null) || overRailButton(e);
        if (pressing.current) patch({ pointerInFrame: true, pointerOverBubble: over });
        else patch({ pointerInFrame: true, pointerOverBubble: over, lastPointerAt: t });
      } else if (ev.current.pointerInFrame) {
        // R7: resting on a bubble held the bubbles while the 3 s window ran out underneath; when the rest ends by leaving the frame the
        // windows start from that moment, so the 600 ms leave delay applies (not 0).
        patch(ev.current.pointerOverBubble
          ? { pointerInFrame: false, pointerLeftAt: t, pointerOverBubble: false, lastPointerAt: t }
          : { pointerInFrame: false, pointerLeftAt: t, pointerOverBubble: false });
      }
    };
    const onDown = (e: PointerEvent): void => {
      if (e.isPrimary && e.button === 0 && inArea(elementOf(e.target))) pressing.current = true;
    };
    const onUp = (e: PointerEvent): void => {
      if (!pressing.current) return;
      pressing.current = false;
      if (inArea(elementOf(e.target))) patch({ pointerInFrame: true, lastPointerAt: nowRef.current() });
    };
    const onWheel = (e: Event): void => {
      if (inArea(elementOf(e.target)) && !pressing.current) patch({ pointerInFrame: true, lastPointerAt: nowRef.current() });
    };
    const onKey = (e: KeyboardEvent): void => {
      if (reelsKeyAction(e, "stage") !== null) patch({ lastKeyAt: nowRef.current() });
    };
    const onFocusIn = (e: FocusEvent): void => {
      const el = elementOf(e.target);
      patch({ focusVisibleInside: inFrame(el) && focusVisible(el) });
    };
    const onFocusOut = (e: FocusEvent): void => {
      const to = elementOf(e.relatedTarget);
      patch({ focusVisibleInside: inFrame(to) && focusVisible(to) });
    };
    const onWindowLeave = (): void => {
      if (!ev.current.pointerInFrame) return;
      const t = nowRef.current();
      patch(ev.current.pointerOverBubble
        ? { pointerInFrame: false, pointerLeftAt: t, pointerOverBubble: false, lastPointerAt: t }
        : { pointerInFrame: false, pointerLeftAt: t, pointerOverBubble: false });
    };
    document.addEventListener("pointermove", pointerAt, true);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.documentElement.addEventListener("mouseleave", onWindowLeave);
    return () => {
      document.removeEventListener("pointermove", pointerAt, true);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      document.removeEventListener("wheel", onWheel, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.documentElement.removeEventListener("mouseleave", onWindowLeave);
      if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    };
  }, [patch]);

  return hidden;
}
