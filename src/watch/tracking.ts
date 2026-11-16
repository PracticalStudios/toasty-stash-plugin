// WATCH-01: play history for the watch page, wired the way Reels wires it (src/reels/runtime.ts: setPlaying on play / pause,
// position reports, ended, "leaving" = releaseAt(position)). The tracker (src/player/playTracker.ts) decides when a play
// counts and when watch time is saved (every 10 s, the first after 1 s; a play counted once by the minimum-play-percent
// rule); the sender (core/queries.ts createPlayActivitySender) writes, and asks the live "track activity" gate at EVERY send.
// This file only turns the stage's events into tracker calls. Rule: nothing is sent when the video never played.
import type { PlayTracker } from "../player/api";
import type { PageLifecycle } from "../core/api";
import type { WatchStageEvent } from "./Stage";

export interface WatchTracking {
  /** Feed every stage event here. */
  onEvent(e: WatchStageEvent): void;
  /** The page is left (unmount): the final save when the video ever played, else nothing at all. Safe to call twice. */
  dispose(): void;
}

/** `positionSec`: the scene clock now (the stage's positionSec()). `tracker`: made with the live gate (see services.ts). */
export function createWatchTracking(args: {
  tracker: PlayTracker;
  positionSec: () => number;
  lifecycle: PageLifecycle;
}): WatchTracking {
  const { tracker, positionSec, lifecycle } = args;
  let everPlayed = false;
  let done = false;
  let playing = false;
  // W1: once "ended" is handled (the app clears the resume point there), nothing later may save a position for this scene:
  // a leave / unmount / next sends no save. A new real "playing" phase (Play again) starts a new watch and lifts it.
  let endedHandled = false;

  const finish = (): void => {
    if (done) return;
    done = true;
    unsub();
    if (everPlayed && !endedHandled) tracker.releaseAt(positionSec());
    else tracker.release();
  };
  // The page is leaving (a reload, a closed tab): the final save with the position reached (rule R9 of core/api.ts).
  const unsub = lifecycle.subscribe((phase) => {
    if (phase === "leaving") finish();
  });

  return {
    onEvent(e) {
      if (done) return;
      if (e.type === "phase") {
        if (e.phase === "playing") {
          everPlayed = true;
          endedHandled = false;
          if (!playing) { playing = true; tracker.setPlaying(true, positionSec()); }
        } else if (e.phase === "paused" || e.phase === "failed" || e.phase === "ended" || e.phase === "loading" || e.phase === "buffering") {
          // "loading" mid-play = a transcode restarting after a seek: no play time counts until "playing" comes back (W10)
          // S-25: "buffering" (waiting / stalled) is not play time either; the next "playing" resumes the tracker
          if (playing) { playing = false; tracker.setPlaying(false, positionSec()); }
        }
      } else if (e.type === "position") {
        if (playing && !endedHandled) tracker.position(e.positionSec);
      } else if (e.type === "ended") {
        if (everPlayed && !endedHandled) {
          tracker.ended(); // flushes the unsent chunk and saves the duration (resume 0)
          endedHandled = true;
          // The stage may still be playing (a skip past the end fakes this event): stop the timer so no 10 s save follows with a position.
          if (playing) { playing = false; tracker.setPlaying(false, positionSec()); }
        }
      }
    },
    dispose: finish,
  };
}
