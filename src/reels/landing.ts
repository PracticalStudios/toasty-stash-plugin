/**
 * RL-04 landing.ts: the pure rules of the Reels pager (C-R01, C-W09). No React, no timers; time comes in as the event's
 * own timeStamp, so tests drive it with plain numbers.
 *
 * Sources: plan row RL-04 (450 ms wheel lock, one notch = one reel, experiment A-15: by script, CSS snapping alone does
 * not stop at one reel); app reels_screen.dart 375-390 (animateToPage: settled at the START of the 400 ms slide,
 * durPop 400 ms, easeSheet; reduced motion: jumpToPage), reels_landing.dart (the early settle, R-129);
 * reels_screen_scroll.dart 51-58 (target, current and settled set together, R-134); B18 / B-KEYS (the key rule);
 * prototype reels.js 136-180 (wheel and key handlers) and PROTOTYPE-NOTES.md "The key map, once".
 *
 * The wheel rule (measured in headless Chromium and Firefox with a wheel probe):
 *   both engines deliver one event per synthesized notch (deltaY 100, deltaMode 0) and one event per synthesized
 *   trackpad sample (deltaMode 0, small deltas; gaps 27..64 ms on the loaded PC). A GESTURE is a run of wheel events
 *   with no gap of WHEEL_GESTURE_GAP_MS or more. A gesture moves at most one reel: at the first of its events where
 *   (a) its summed vertical delta reaches WHEEL_MIN_PX and (b) WHEEL_LOCK_MS have passed since the last wheel move.
 *   So one notch moves one reel; a long trackpad scroll (and its momentum tail) moves one reel until it ends; notches
 *   spun faster than one per 200 ms count as one gesture; notches 200 ms or more apart move one reel each, at most one
 *   per 450 ms.
 */

import type { ReelsInputAction } from "./types";

/** Row RL-04 and the prototype (reels.js 138): no second wheel move within 450 ms of the last. */
export const WHEEL_LOCK_MS = 450;
/** A wheel gesture ends after this long with no wheel event (measured trackpad gaps: 64 ms at most). */
export const WHEEL_GESTURE_GAP_MS = 200;
/** Summed vertical movement a gesture needs before it moves a reel (a notch is 100 px in both engines). */
export const WHEEL_MIN_PX = 10;
/** R-129: the slide of keys, buttons and the end of a reel is the app's durPop (400 ms); token --ts-dur-pop. */
export const PAGER_SLIDE_MS = 400;
/** Prototype reels.js 62: the bounce at the last reel lasts 260 ms. */
export const PAGER_SPRING_MS = 260;
/** Pixels per line and per page for deltaMode 1 and 2 (only the size against WHEEL_MIN_PX matters). */
const LINE_PX = 16;
const PAGE_PX = 800;

export interface WheelSample {
  readonly deltaX: number;
  readonly deltaY: number;
  /** 0 pixels, 1 lines, 2 pages (WheelEvent.deltaMode). */
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  /** WheelEvent.timeStamp (ms, monotonic). */
  readonly timeStamp: number;
}

/**
 * What the pager does with one wheel event:
 *   "pass"  not ours (Ctrl + wheel is the browser's zoom): no preventDefault.
 *   "eat"   ours, no move (preventDefault so the page never scrolls; the pager is moved only by script).
 *   "next" / "previous"  ours, move one reel.
 */
export type WheelDecision = "pass" | "eat" | "next" | "previous";

export interface WheelPaging {
  /** `locked`: paging locked (scrubbing, 2x): the event is eaten and the gesture does not move. */
  decide(e: WheelSample, locked: boolean): WheelDecision;
  reset(): void;
}

export function createWheelPaging(opts?: { lockMs?: number; gapMs?: number; minPx?: number }): WheelPaging {
  const lockMs = opts?.lockMs ?? WHEEL_LOCK_MS;
  const gapMs = opts?.gapMs ?? WHEEL_GESTURE_GAP_MS;
  const minPx = opts?.minPx ?? WHEEL_MIN_PX;
  let lastEventAt = -Infinity;
  let lastMoveAt = -Infinity;
  let sum = 0;
  let moved = false;
  return {
    decide(e, locked) {
      if (e.ctrlKey) return "pass";
      const t = e.timeStamp;
      if (t - lastEventAt >= gapMs || t < lastEventAt) {
        // a new gesture
        sum = 0;
        moved = false;
      }
      lastEventAt = t;
      const scale = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1;
      const dy = e.deltaY * scale;
      const dx = e.deltaX * scale;
      if (Math.abs(dy) > Math.abs(dx)) sum += dy;
      if (moved || locked) return "eat";
      if (Math.abs(sum) < minPx) return "eat";
      if (t - lastMoveAt < lockMs) return "eat";
      moved = true;
      lastMoveAt = t;
      return sum > 0 ? "next" : "previous";
    },
    reset() {
      lastEventAt = -Infinity;
      lastMoveAt = -Infinity;
      sum = 0;
      moved = false;
    },
  };
}

// ---- keys (B18 / B-KEYS; local handler until WEB-01's key layer exists) ------------------------------------------------

/** Where focus is: src/shell/api.ts KeyFocus ("text", "layer", "control", "stage", "none") with the "control" kind split in two, the way the
 *  watch page's key rule does (src/watch/keys.ts WatchKeyTarget): "button" is a button or link (it takes Space and Enter itself), "slider" is a
 *  slider or the foot line (it takes its own arrows, Home, End, Page Up / Down). "control" is any other focusable thing: only Escape is ours. */
export type PagerFocus = "text" | "layer" | "control" | "button" | "slider" | "stage" | "none";

/** The keys a focused slider handles itself (the kit's slider, the foot line). */
const SLIDER_OWN_KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

export interface KeySample {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly repeat: boolean;
}

/** Actions whose key may repeat while held (the browser's own repeat): the steps (gated by the slide, see the pager)
 *  and the skips, as a held arrow scrolls a page. Toggles fire once per press (Space / K "a short press only"). */
const REPEATABLE: ReadonlySet<ReelsInputAction> = new Set<ReelsInputAction>(["next", "previous", "skipBack", "skipForward"]);

/**
 * The reels key map of B18 (prototype PROTOTYPE-NOTES.md "The key map, once"): which action a key asks for, given
 * where focus is. null = the key is not ours (it keeps its normal job). Escape on a control is "toStage" (focus returns
 * to the stage); Escape in a layer is the layer's own. Bar keys (Arrow Left / Right, Home, End on the focused scrub
 * bar) are the scrub bar's (RL-09): a focused control, so not here.
 */
export function reelsKeyAction(k: KeySample, focus: PagerFocus): ReelsInputAction | "toStage" | null {
  if (k.ctrlKey || k.altKey || k.metaKey) return null;
  // (1) a text field and an open window, menu or sheet take every key
  if (focus === "text" || focus === "layer") return null;
  // (4) Escape on any focused control hands focus back to the stage
  if (focus === "control") return k.key === "Escape" ? "toStage" : null;
  if (focus === "button" || focus === "slider") {
    if (k.key === "Escape") return "toStage";
    // (2) a focused button or link takes Space and Enter only; (3) a focused slider takes its own arrows, Home, End, Page Up / Down and Space
    if (k.key === " " || k.key === "Spacebar" || k.key === "Enter") return null;
    if (focus === "slider" && SLIDER_OWN_KEYS.has(k.key)) return null;
    // every other Reels key (K, M, F, L, I, Shift+>, the paging keys, Left / Right on a button) stays Reels'
  }
  let a: ReelsInputAction | null = null;
  const lk = k.key.length === 1 ? k.key.toLowerCase() : k.key;
  switch (lk) {
    case "ArrowDown": case "PageDown": a = "next"; break;
    case "ArrowUp": case "PageUp": a = "previous"; break;
    case "ArrowRight": a = "skipForward"; break;
    case "ArrowLeft": a = "skipBack"; break;
    case " ": case "k": a = "playPause"; break;
    case "m": a = "mute"; break;
    case "f": a = "fillFit"; break;
    case "l": a = "like"; break;
    case "i": a = "info"; break;
    case "Escape": a = "back"; break;
    default:
      if (k.key === ">" || (k.code === "Period" && k.shiftKey)) a = "speedLatch";
  }
  if (a === null) return null;
  if (k.repeat && !REPEATABLE.has(a)) return null;
  return a;
}

// ---- which pages exist in the page at once ----------------------------------------------------------------------------

/**
 * The pages the pager keeps in the page: the shown page and one on each side (so the container of a reel within one
 * page of the current one is never re-created), plus pages still sliding out (`leaving`). Sorted, inside 0..count-1.
 * `count` is max(1, list length) (R-127: an empty list shows one state page).
 */
export function pagerWindow(shown: number, count: number, leaving: Iterable<number>): number[] {
  const set = new Set<number>();
  const add = (p: number): void => { if (p >= 0 && p < count) set.add(p); };
  add(shown - 1); add(shown); add(shown + 1);
  for (const p of leaving) add(p);
  return Array.from(set).sort((a, b) => a - b);
}

/** R-127: the pager always has at least one page. */
export function pagerPageCount(listSize: number): number {
  return Math.max(1, listSize);
}

/** The position class of a page against the shown one (prototype reels.css 31-36). */
export function pagePosition(page: number, shown: number): "is-current" | "is-before" | "is-after" {
  return page === shown ? "is-current" : page < shown ? "is-before" : "is-after";
}
