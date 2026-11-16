/**
 * IV-07 wheel.ts: what the viewer does with one wheel event (pure; time comes in as the event's own timeStamp, so a test
 * drives it with plain numbers). Rule IV-F12 (PLAN-GALLERY A23), prototype viewer.js 484-497.
 *
 * Default mode ("page"):
 *   - the plain wheel pages ONE photo per notch or per trackpad swipe: a gesture is a run of wheel events with no gap of
 *     VIEWER_WHEEL_LOCK_MS (350) or more; it moves at most one photo, at the first event where its summed movement reaches
 *     VIEWER_WHEEL_MIN_PX and no slide is running (VIEWER_SLIDE_MS, 420, from the move). So the lock lasts until 350 ms after the
 *     last wheel event of the gesture and until the slide ends. A long trackpad scroll and its momentum tail move one photo.
 *   - Ctrl + wheel (and a trackpad pinch, which the browser sends as a wheel with ctrlKey) zoom at the pointer: decision "zoom".
 *   - while the photo is zoomed the plain wheel pans it ("pan"; Shift + wheel pans sideways): it never pages.
 * The other mode ("zoom", VIEWER_WHEEL_MODE below): the plain wheel zooms at the pointer, Shift + wheel pages; zoomed, Shift +
 * wheel does nothing.
 *
 * A decision other than "pass" is always one the caller answers with preventDefault, so the page never scrolls and the browser
 * never zooms under the layer (E12). With the overlay or the grid up ("blocked") every event is eaten and nothing moves.
 */

import { VIEWER_SLIDE_MS } from "./keys";

export type ViewerWheelMode = "page" | "zoom";

/** The one switch of IV-F12: "page" (default: the wheel pages, Ctrl + wheel zooms) or "zoom" (the wheel zooms, Shift + wheel pages). */
export const VIEWER_WHEEL_MODE: ViewerWheelMode = "page";

/** A wheel gesture ends after this long with no wheel event; also the lock after the last event (rule IV-F12). */
export const VIEWER_WHEEL_LOCK_MS = 350;
/** Summed movement a gesture needs before it moves a photo (a mouse notch is 100 px in both engines; keeps a drifting finger from paging). */
export const VIEWER_WHEEL_MIN_PX = 10;
const LINE_PX = 16;
const PAGE_PX = 800;

export interface ViewerWheelSample {
  readonly deltaX: number;
  readonly deltaY: number;
  /** 0 pixels, 1 lines, 2 pages (WheelEvent.deltaMode). */
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  /** WheelEvent.timeStamp (ms, monotonic). */
  readonly timeStamp: number;
}

/** "pass": not ours. "eat": ours, nothing moves. "next" / "previous": page one photo. "zoom" / "pan": the zoom layer's (IV-09). */
export type ViewerWheelDecision = "pass" | "eat" | "next" | "previous" | "zoom" | "pan";

export interface ViewerWheelContext {
  readonly zoomed: boolean;
  /** The overlay or the grid is up: nothing moves. */
  readonly blocked: boolean;
  readonly rtl: boolean;
  readonly mode?: ViewerWheelMode;
  /** The slide's length (0 for reduced motion). Default VIEWER_SLIDE_MS. */
  readonly slideMs?: number;
}

export interface ViewerWheel {
  decide(e: ViewerWheelSample, ctx: ViewerWheelContext): ViewerWheelDecision;
  /** A move made by something else (a key or a button) starts the slide lock too. */
  noteMove(timeStamp: number, slideMs?: number): void;
  reset(): void;
}

export function createViewerWheel(opts?: { readonly lockMs?: number; readonly minPx?: number }): ViewerWheel {
  const lockMs = opts?.lockMs ?? VIEWER_WHEEL_LOCK_MS;
  const minPx = opts?.minPx ?? VIEWER_WHEEL_MIN_PX;
  let lastEventAt = -Infinity;
  let slideEndsAt = -Infinity;
  let sum = 0;
  let moved = false;
  return {
    noteMove(timeStamp, slideMs = VIEWER_SLIDE_MS) {
      slideEndsAt = Math.max(slideEndsAt, timeStamp + slideMs);
    },
    reset() {
      lastEventAt = -Infinity;
      slideEndsAt = -Infinity;
      sum = 0;
      moved = false;
    },
    decide(e, ctx) {
      const mode = ctx.mode ?? VIEWER_WHEEL_MODE;
      if (e.ctrlKey) return ctx.blocked ? "eat" : "zoom";
      if (ctx.blocked) return "eat";
      if (mode === "zoom" && !e.shiftKey) return "zoom";
      if (ctx.zoomed) return mode === "page" ? "pan" : "eat";
      const t = e.timeStamp;
      if (t - lastEventAt >= lockMs || t < lastEventAt) {
        sum = 0; // a new gesture
        moved = false;
      }
      lastEventAt = t;
      const scale = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      // the stronger axis counts; sideways movement to the right means "next" (to the left in right-to-left)
      sum += Math.abs(dx) > Math.abs(dy) ? (ctx.rtl ? -dx : dx) : dy;
      if (moved) return "eat";
      if (Math.abs(sum) < minPx) return "eat";
      if (t < slideEndsAt) return "eat";
      moved = true;
      slideEndsAt = t + (ctx.slideMs ?? VIEWER_SLIDE_MS);
      return sum > 0 ? "next" : "previous";
    },
  };
}
