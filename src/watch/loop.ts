// P7 (the gear window's "Loop video" row; app: player_screen_settings.dart _setLoop: "kept for every scene of this player"): the loop choice stays for the
// visit to the watch page, like the speed (speed.ts): each scene is a new video element, so the choice is kept here and put on each new element.
// A module variable: one page, one visit; `Watch` (index.tsx) clears it when the page is left. The Feed pager does not keep it.
let visitLoop = false;

export function watchVisitLoop(): boolean { return visitLoop; }
export function setWatchVisitLoop(on: boolean): void { visitLoop = on === true; }
export function resetWatchVisitLoop(): void { visitLoop = false; }

/** Puts the visit's loop choice on a video element (nothing when it is off, so a fresh element is left alone). */
export function applyWatchVisitLoop(el: HTMLVideoElement): void {
  if (!visitLoop) return;
  try { el.loop = true; } catch { /* an element that refuses */ }
}
