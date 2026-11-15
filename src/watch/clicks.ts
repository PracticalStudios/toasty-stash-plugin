// PLAYER P2 (WATCH-PLAYER-DESKTOP-DESIGN.md decisions 2.4 to 2.6): what a mouse click on the bare video does, as pure functions.
//  - The FIRST click plays or pauses AT ONCE (no wait to see whether a second one follows).
//  - A SECOND click within the double-click time is a double click: it undoes the first click's play / pause (so the video's state is as
//    before), cancels the center flash and asks for full screen (a seam until the full-screen group; the caller wires it).
//  - Press and hold for 0.5 s without moving = 2x while held; the release is not a click.
// The design sets no double-click time; 300 ms is the YouTube-like value and the one used here.
export const WATCH_DOUBLE_CLICK_MS = 300;
/** Design 2.6: the hold that starts 2x. */
export const WATCH_HOLD_MS = 500;
/** "Without moving": a pointer that travels farther than this (CSS px) while pressed is not a hold. */
export const WATCH_HOLD_SLOP_PX = 6;
/** The rate while held (the app's 2x, row G-WATCH-045). */
export const WATCH_HOLD_RATE = 2;

export interface WatchClickMemory {
  /** Clock time (ms) of the previous click that counted as a first click; null: none waiting for a second one. */
  readonly firstAt: number | null;
}
export const WATCH_CLICK_FRESH: WatchClickMemory = { firstAt: null };

export type WatchClickPlan =
  /** Play or pause now, with the center flash. */
  | { readonly kind: "toggle" }
  /** The second click of a double click: undo the first toggle without a flash, cancel the flash that is showing, ask for full screen. */
  | { readonly kind: "double" }
  /** This click ends a hold: it does nothing. */
  | { readonly kind: "none" };

export function watchClickPlan(memory: WatchClickMemory, click: { readonly at: number; readonly endsHold: boolean }):
  { readonly plan: WatchClickPlan; readonly memory: WatchClickMemory } {
  if (click.endsHold) return { plan: { kind: "none" }, memory: WATCH_CLICK_FRESH };
  if (memory.firstAt !== null && click.at - memory.firstAt >= 0 && click.at - memory.firstAt <= WATCH_DOUBLE_CLICK_MS) {
    return { plan: { kind: "double" }, memory: WATCH_CLICK_FRESH };
  }
  return { plan: { kind: "toggle" }, memory: { firstAt: click.at } };
}

/** True when a pressed pointer has moved too far for a hold. */
export function watchHoldMoved(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > WATCH_HOLD_SLOP_PX;
}
