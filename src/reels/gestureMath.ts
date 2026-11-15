/**
 * RL-07 gestureMath.ts: the pure rules of the Reels mouse gestures, callable without a browser (a test writer passes a
 * fake Scheduler). Nothing here touches the DOM, a clock or a global; time comes only from the injected Scheduler.
 *
 * What the app does (all lines are in the Android app's features/reels/ui/ folder):
 *  - reels_page.dart 205-224: ONE GestureDetector on the video with onTap, onDoubleTap(+Down), onLongPressStart/End/Cancel.
 *    Flutter's own timings apply (no override in the app): a double tap is a second tap down inside kDoubleTapTimeout
 *    (300 ms) of the first tap's up and within kDoubleTapSlop (100 logical px); a single tap is reported only when that
 *    window has passed without a second tap (so a single click waits CLICK_WAIT_MS); a long press starts after
 *    kLongPressTimeout (500 ms) and ends on release or cancel.
 *  - reels_page.dart 144-156 `_doubleTap`: the video's width is split in 3 equal zones (ReelsLook.doubleTapZones,
 *    reels_chrome.dart 103): x < width/3 seeks `rtl` (back in left-to-right text), x > width - width/3 seeks `!rtl`,
 *    otherwise it likes at the point.
 *  - reels_seek_feedback.dart 26-47 and player_seek_feedback.dart 27: the label adds up on the same side, a side change
 *    (or a hidden label) starts again at one step, and it hides doubleTapOverlayHide = 800 ms after the last double tap.
 *  - reels_play_pause.dart 41-63, 128-137: the flash lives 700 ms (fade in 220, hold 260, fade out 220); under reduced
 *    motion it is fully drawn for 480 ms and then gone.
 *  - reels_hearts.dart 99-100: a burst lives 950 ms (700 ms under reduced motion).
 */

import type { Scheduler } from "../core/api";
import type { ClickArbiter, ReelsClickOutcome, ReelsClickZone } from "./types";

/** Flutter kDoubleTapTimeout: the wait a single click makes for a possible second click (reels_page.dart, framework default). */
export const CLICK_WAIT_MS = 300;
/** Flutter kDoubleTapSlop: a second click further than this from the first is a new first click. */
export const DOUBLE_CLICK_SLOP_PX = 100;
/** Flutter kLongPressTimeout: how long the button is held before 2x starts (prototype: "after 0.5 s"). */
export const HOLD_DELAY_MS = 500;
/** LOCAL DEPARTURE: the largest pointer movement that still counts as a click. Flutter's mouse tap slop is 1 px; a browser
 *  reports sub-pixel jitter and the stage has no drag meaning, so a few pixels are allowed. */
export const CLICK_SLOP_PX = 6;
/** doubleTapOverlayHide (player_seek_feedback.dart 27). */
export const SEEK_HIDE_MS = 800;
/** ReelsPlayPauseLook (reels_play_pause.dart 41-63). */
export const FLASH_LIFE_MS = 700;
export const FLASH_FADE_IN_MS = 220;
export const FLASH_FADE_OUT_MS = 220;
export const FLASH_REDUCED_HOLD_MS = 480;
/** _BurstViewState (reels_hearts.dart 99-100). */
export const HEART_LIFE_MS = 950;
export const HEART_LIFE_REDUCED_MS = 700;

/** Which third of a frame `width` px wide the point `x` (px from the frame's left edge) is in. The outer thirds are
 *  strict (`x < third`, `x > width - third`), as the app writes them; a frame of no width is all middle. */
export function zoneOfX(x: number, width: number): ReelsClickZone {
  if (!(width > 0) || !Number.isFinite(x)) return "middle";
  const third = width / 3;
  if (x < third) return "left";
  if (x > width - third) return "right";
  return "middle";
}

/** reels_page.dart 150-154: the left third seeks `rtl` (back in left-to-right text), the right third `!rtl`.
 *  The middle zone has no seek: null. */
export function seekForwardOfZone(zone: ReelsClickZone, rtl: boolean): boolean | null {
  if (zone === "left") return rtl;
  if (zone === "right") return !rtl;
  return null;
}

/** The label of the seek feedback (reels_seek_feedback.dart 26-47). `prev` is the label while it is shown, null when hidden. */
export interface SeekCount {
  readonly forward: boolean;
  readonly seconds: number;
}
export function nextSeekCount(prev: SeekCount | null, forward: boolean, seconds: number): SeekCount {
  if (prev === null || prev.forward !== forward) return { forward, seconds };
  return { forward, seconds: prev.seconds + seconds };
}

/** The flash's opacity `ms` after the ask (reels_play_pause.dart 128-137). The page's CSS draws the same curve; this is
 *  the rule in numbers, for tests. */
export function flashOpacityAt(ms: number, reduced: boolean): number {
  if (reduced) return ms < FLASH_REDUCED_HOLD_MS ? 1 : 0;
  if (ms < 0 || ms >= FLASH_LIFE_MS) return 0;
  if (ms < FLASH_FADE_IN_MS) return ms / FLASH_FADE_IN_MS;
  if (ms <= FLASH_LIFE_MS - FLASH_FADE_OUT_MS) return 1;
  return Math.min(1, Math.max(0, (FLASH_LIFE_MS - ms) / FLASH_FADE_OUT_MS));
}
/** How long the flash stays in the page. */
export function flashLifeMs(reduced: boolean): number {
  return reduced ? FLASH_REDUCED_HOLD_MS : FLASH_LIFE_MS;
}
/** How long a burst stays in the page. */
export function heartLifeMs(reduced: boolean): number {
  return reduced ? HEART_LIFE_REDUCED_MS : HEART_LIFE_MS;
}

/** The flash a change of the settled reel's pause state asks for (reels_screen.dart 464-471): a tap that pauses shows the
 *  play glyph, one that resumes shows the pause glyph; no change, no flash. null when either value is unknown. */
export function flashOfPauseChange(before: boolean | null, after: boolean | null): "play" | "pause" | null {
  if (before === null || after === null || before === after) return null;
  return after ? "play" : "pause";
}

/**
 * The click arbiter (src/reels/types.ts ClickArbiter; this is its implementation: the stub in types.ts throws "not built",
 * and the assembly replaces it by `export { createClickArbiter } from "./gestureMath"`).
 *
 * click(): no click waiting: it waits `intervalMs`, then reports `single`. A click while one waits, within
 * DOUBLE_CLICK_SLOP_PX of it, reports `double` at once with the SECOND click's zone and point and cancels the wait (the
 * app records the second tap's position, onDoubleTapDown). A click while one waits but further away reports the first as
 * `single` at once and starts a new wait. The window runs from the first click to the second click (both measured at
 * the button's release); Flutter measures to the second press, so a slow second click is up to its own press time
 * stricter here (LOCAL DEPARTURE, listed in the hand-back).
 */
export function createClickArbiter(args: {
  readonly scheduler: Scheduler;
  readonly intervalMs: number;
  readonly onOutcome: (o: ReelsClickOutcome) => void;
}): ClickArbiter {
  const { scheduler, intervalMs, onOutcome } = args;
  let handle: number | null = null;
  let first: { readonly x: number; readonly y: number } | null = null;
  let disposed = false;

  const clearWait = (): void => {
    if (handle !== null) scheduler.clearTimeout(handle);
    handle = null;
    first = null;
  };
  const startWait = (x: number, y: number): void => {
    first = { x, y };
    handle = scheduler.setTimeout(() => {
      handle = null;
      first = null;
      if (!disposed) onOutcome({ kind: "single" });
    }, intervalMs);
  };

  return {
    click(zone: ReelsClickZone, x: number, y: number): void {
      if (disposed) return;
      if (first === null) {
        startWait(x, y);
        return;
      }
      const dx = x - first.x;
      const dy = y - first.y;
      const near = Math.hypot(dx, dy) <= DOUBLE_CLICK_SLOP_PX;
      clearWait();
      if (near) {
        onOutcome({ kind: "double", zone, x, y });
      } else {
        onOutcome({ kind: "single" });
        startWait(x, y);
      }
    },
    /** Drops a waiting click without any outcome (a hold started, the reel changed, the layer closed). */
    cancel(): void {
      clearWait();
    },
    dispose(): void {
      disposed = true;
      clearWait();
    },
  };
}

/**
 * The hold: the button is down for HOLD_DELAY_MS, then `onStart`; `onEnd` runs once when the hold ends by release
 * (`up`) or by any `end` (pointer leave, window blur, hidden page, unmount). A press that held is not a click:
 * `up()` returns true for it. A press that moves too far before the delay calls `abandon()` (no hold, no click).
 */
export interface HoldTracker {
  down(): void;
  /** The button went up: ends a running hold; true when this press was a hold (it must not count as a click). */
  up(): boolean;
  /** Ends a running hold (or drops the pending start) without the press ending; the later `up()` still says true after a hold. */
  end(): void;
  /** Drops the pending start only (the pointer moved away before the delay). A running hold is not touched. */
  abandon(): void;
  readonly holding: boolean;
  dispose(): void;
}
export function createHoldTracker(args: {
  readonly scheduler: Scheduler;
  readonly delayMs: number;
  readonly onStart: () => void;
  readonly onEnd: () => void;
}): HoldTracker {
  const { scheduler, delayMs, onStart, onEnd } = args;
  let handle: number | null = null;
  let holding = false;
  let held = false;
  let disposed = false;

  const clearPending = (): void => {
    if (handle !== null) scheduler.clearTimeout(handle);
    handle = null;
  };
  const stopHold = (): void => {
    if (!holding) return;
    holding = false;
    onEnd();
  };

  return {
    down(): void {
      if (disposed) return;
      clearPending();
      stopHold();
      held = false;
      handle = scheduler.setTimeout(() => {
        handle = null;
        if (disposed) return;
        holding = true;
        held = true;
        onStart();
      }, delayMs);
    },
    up(): boolean {
      clearPending();
      stopHold();
      const was = held;
      held = false;
      return was;
    },
    end(): void {
      clearPending();
      stopHold();
    },
    abandon(): void {
      clearPending();
    },
    get holding(): boolean {
      return holding;
    },
    dispose(): void {
      disposed = true;
      clearPending();
      stopHold();
    },
  };
}
