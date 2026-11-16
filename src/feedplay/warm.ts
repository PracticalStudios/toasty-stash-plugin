// FEED PAGER (P3): the start of the next and the previous video is read ahead, so a move to them starts fast. App: the pager keeps the
// next and the previous video warm, paused and silent, at most 2 (player_pager.dart: want(), `slots`), starting once the shown video
// is up. The browser form: one detached, muted <video preload="auto"> per neighbour, never attached to the page, emptied when the
// pager moves on or closes (the browser's media cache then holds the start of the file). A live transcode is never warmed (it would
// start a server transcode for a video that may not be shown).
import type { PlayableScene } from "../player/api";

/** The shown video gets this long to start before the neighbours are read ahead (the app warms after the screen's own player is up). */
export const PAGER_WARM_DELAY_MS = 1200;
/** Neighbours warmed at most (player_pager.dart `slots`: the next and the previous one). */
export const PAGER_WARM_SLOTS = 2;

/** The address to read ahead for `scene`: its first stream when that is the Direct stream (native, playable), else null: never an HLS / DASH or converted address, in any browser (S-23). */
export function warmUrlOf(scene: PlayableScene): string | null {
  const s = scene.streams.length > 0 ? scene.streams[0] : null;
  return s !== null && s.kind === "original" && s.seekMode === "native" && s.playable !== false && !s.seekByRestart ? s.url : null;
}

/** Starts reading `url` ahead; the returned function stops it and frees the element. */
export function warmVideo(url: string): () => void {
  let v: HTMLVideoElement | null = null;
  try {
    v = document.createElement("video");
    v.preload = "auto";
    v.muted = true;
    v.src = url;
    v.load();
  } catch { /* an element that cannot read ahead: nothing is warmed */ }
  return () => {
    if (v === null) return;
    try { v.pause(); v.removeAttribute("src"); v.load(); } catch { /* already gone */ }
    v = null;
  };
}
