// P4 (design 4, "speed kept for the visit"): the playback rate the user chose with the speed keys stays for the whole visit to the watch page
// (Next, Previous, a card of Up next: each scene is a new video element that would otherwise start at 1x). The browser resets an element's
// rate to its `defaultPlaybackRate` whenever a new source loads, so the choice is written to both. A module variable: one page, one visit;
// `Watch` (index.tsx) clears it when the page is left. The Feed pager does not keep it.
import { WATCH_SPEED_MAX, WATCH_SPEED_MIN } from "./keys";
let defaultRate = 1; // the settings screen's Default speed (settings/prefs.ts); a visit starts at it
let visitRate = 1;

export function watchVisitRate(): number { return visitRate; }
/**
 * Keeps a rate only if the player can set it: from WATCH_SPEED_MIN to WATCH_SPEED_MAX (the speed keys' range in keys.ts, which follows the app).
 * Anything outside that range, NaN, 0 or a negative number reads as 1.
 */
export function setWatchVisitRate(rate: number): void {
  visitRate = Number.isFinite(rate) && rate >= WATCH_SPEED_MIN && rate <= WATCH_SPEED_MAX ? rate : 1;
}
export function resetWatchVisitRate(): void { visitRate = defaultRate; }
/** The rate every visit starts at (Default speed). A value outside the speed keys' range reads as 1. A visit that has not changed its rate follows it. */
export function setWatchDefaultRate(rate: number): void {
  const next = Number.isFinite(rate) && rate >= WATCH_SPEED_MIN && rate <= WATCH_SPEED_MAX ? rate : 1;
  if (visitRate === defaultRate) visitRate = next;
  defaultRate = next;
}

/** Puts the visit's rate on a video element (rate and default rate). A rate of 1 leaves a fresh element alone. */
export function applyWatchVisitRate(el: HTMLVideoElement): void {
  if (visitRate === 1 && el.defaultPlaybackRate === 1 && el.playbackRate === 1) return;
  try { el.defaultPlaybackRate = visitRate; el.playbackRate = visitRate; } catch { /* an element that refuses a rate */ }
}
