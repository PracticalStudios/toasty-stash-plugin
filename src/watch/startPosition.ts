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
import { parseWatchQuery, WATCH_RESUME_ASK } from "./address";
import { watchResumeChoice } from "./defaults";

export interface WatchStart {
  /** The second the video starts at. */
  readonly startSec: number;
  /** The resume prompt to show before playing; always null until the prompt group is built. */
  readonly prompt: { readonly resumeSec: number } | null;
}

/** An address second this close to the end (seconds left) counts as "left at its end" when the page is reached by Back / Forward. */
export const WATCH_END_NEAR_SEC = 3;

/** Stash's saved second counts as "partly watched" when it is past the start and before the finished share. */
export function isPartlyWatched(resumeSec: number | null, durationSec: number | null, clearPercent: number): boolean {
  if (resumeSec === null || !(resumeSec > 0) || !Number.isFinite(resumeSec)) return false;
  if (durationSec === null || !(durationSec > 0)) return true;
  return (resumeSec / durationSec) * 100 < clearPercent;
}

/** `resume` is the settings screen's "Partly watched videos" (watch/defaults.ts; default "continue", today's behavior): "restart" starts a partly
 *  watched scene at 0. An explicit `t` always wins. */
export function decideStart(query: WatchQuery, scene: { readonly resumeTimeSec: number | null; readonly durationSec: number | null },
  clearPercent: number = 98, resume: "continue" | "restart" = watchResumeChoice(), historyReturn: boolean = false): WatchStart {
  // A Back / Forward to a scene left at its end (autoplay moved on from it): it starts again from 0 (as YouTube does for a finished video) instead of
  // ending at once, which would autoplay away again and drop the Forward entry.
  if (query.t !== null) return { startSec: historyReturn && scene.durationSec !== null && scene.durationSec > 0 && scene.durationSec - query.t < WATCH_END_NEAR_SEC ? 0 : query.t, prompt: null };
  if (resume === "continue" && query.resume === WATCH_RESUME_ASK && isPartlyWatched(scene.resumeTimeSec, scene.durationSec, clearPercent)) {
    return { startSec: scene.resumeTimeSec as number, prompt: null };
  }
  return { startSec: 0, prompt: null };
}

/**
 * SO-27: the start of a scene opened at Stash's address (/scenes/<id>?...). Stash's own parameters are not read here except `t` (`autoplay` needs
 * nothing: the Home player plays on open; `continue` and the queue parameters are other pieces'). `t`, a number of 0 or more (fractions kept):
 * start there and never ask to resume. No `t`, or one that is not a number: the Home player's rule for a card (`resume=ask`: continue from
 * Stash's saved second when the scene is partly watched). A move the Home player makes itself (Next, Previous, autoplay) is not an address read:
 * its address carries no `resume`, so it starts at 0, as today.
 */
export function queryOfSceneAddress(search: string, fromList: boolean = false): WatchQuery {
  const q = parseWatchQuery(search);
  return { t: q.t, resume: q.t === null && !fromList ? WATCH_RESUME_ASK : null, list: null }; // Play all: every video from the beginning
}

/** SO-02: the search part of an address with `t` set to the whole second, every other pair left exactly as written (order and encoding kept:
 *  URLSearchParams would re-encode Stash's own `qfc` values). A `t` already there is replaced in place; none: appended. `search` may start with "?". */
export function setTInSearch(search: string, sec: number): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const value = "t=" + String(Math.floor(sec));
  const pairs = raw === "" ? [] : raw.split("&");
  let done = false;
  const out: string[] = [];
  for (const pair of pairs) {
    const eq = pair.indexOf("=");
    const name = eq < 0 ? pair : pair.slice(0, eq);
    let decoded = name;
    try { decoded = decodeURIComponent(name.replace(/\+/g, " ")); } catch { /* an undecodable name is not `t` */ }
    if (decoded === "t") {
      if (!done) { out.push(value); done = true; }
      continue; // a second `t` is dropped: Stash reads the first only
    }
    out.push(pair);
  }
  if (!done) out.push(value);
  return "?" + out.join("&");
}
