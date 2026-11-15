// WATCH-01: where the watch page starts, and THE SEAM the resume prompt (G-WATCH-026) plugs into. Pure.
// App: lib/features/player/ui/player_screen_resume.dart, app/router/routes.dart 25-58 (`t`, `resume=ask`);
// ui/player_resume_prompt.dart (the prompt card: a later group).
//
// Rule (G-WATCH-041): an explicit `t` starts there and never asks. With `resume=ask` the app may ask when the scene is
// partly watched: the saved second is past the start and before the "treat as finished" share (the server's 98 percent).
// Anything else starts at 0.
//
// THE SEAM: `decideStart` returns `{ startSec, prompt }`. Today (group 1) a partly watched scene with `resume=ask` starts
// silently at its saved second and `prompt` is always null. The prompt group changes ONLY this function: for the same
// case it returns `{ startSec: 0, prompt: { resumeSec } }` and the page shows the card before playing, then calls the
// stage's seek / reload with the second the user picked. Nothing else in the page reads the address's `resume`.
import type { WatchQuery } from "./address";
import { WATCH_RESUME_ASK } from "./address";

export interface WatchStart {
  /** The second the video starts at. */
  readonly startSec: number;
  /** The resume prompt to show before playing; always null until the prompt group is built. */
  readonly prompt: { readonly resumeSec: number } | null;
}

/** Stash's saved second counts as "partly watched" when it is past the start and before the finished share. */
export function isPartlyWatched(resumeSec: number | null, durationSec: number | null, clearPercent: number): boolean {
  if (resumeSec === null || !(resumeSec > 0) || !Number.isFinite(resumeSec)) return false;
  if (durationSec === null || !(durationSec > 0)) return true;
  return (resumeSec / durationSec) * 100 < clearPercent;
}

export function decideStart(query: WatchQuery, scene: { readonly resumeTimeSec: number | null; readonly durationSec: number | null },
  clearPercent: number = 98): WatchStart {
  if (query.t !== null) return { startSec: query.t, prompt: null };
  if (query.resume === WATCH_RESUME_ASK && isPartlyWatched(scene.resumeTimeSec, scene.durationSec, clearPercent)) {
    return { startSec: scene.resumeTimeSec as number, prompt: null };
  }
  return { startSec: 0, prompt: null };
}
