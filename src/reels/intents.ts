/**
 * RL-01 intents.ts: the input helper `reelsIntentOfAction` (interface: src/reels/types.ts, rule RS5; plan B18, the
 * single key map). The intent union itself is data, declared in types.ts (app reels_intents.dart).
 *
 * One input action plus the settled player's live values gives one intent. The key map (WEB-01), the wheel (RL-04)
 * and the click wait (RL-07) choose the action; this function never sees a key, a wheel delta or a timer.
 * Pure; imports only types.
 */

import type { ReelsInputAction, ReelsInputSource, ReelsIntent, ReelsLiveValues } from "./types";

/** B18 key map: with the scrub bar focused, Arrow Left / Right step 5 s, as a slider does. */
export const REELS_BAR_STEP_MS = 5000;

/** One action to one intent (B18 table); null for an action this screen does not know. */
export function reelsIntentOfAction(action: ReelsInputAction, live: ReelsLiveValues, source: ReelsInputSource):
  ReelsIntent | null {
  switch (action) {
    case "next":
      return { type: "ReelsStep", direction: "next", source };
    case "previous":
      return { type: "ReelsStep", direction: "previous", source };
    case "playPause":
      return { type: "ReelsTap", isPlaying: live.isPlaying, source };
    case "speedLatch":
      return { type: "ReelsSpeedLatchToggled" };
    case "skipBack":
      return { type: "ReelsSkip", forward: false, positionMs: live.positionMs, durationMs: live.durationMs };
    case "skipForward":
      return { type: "ReelsSkip", forward: true, positionMs: live.positionMs, durationMs: live.durationMs };
    case "fillFit":
      return { type: "ReelsToggleFillScreen" };
    case "like":
      // Plan RL-07, review B3 row: a double click on the middle third only ever likes; the button and L toggle.
      return {
        type: "ReelsLike", source, likeOnly: source === "double_click",
        positionMs: live.positionMs, durationMs: live.durationMs,
      };
    case "info":
      return { type: "ReelsToggleInfo" };
    case "mute":
      return { type: "ReelsToggleMute" };
    case "back":
      return { type: "ReelsSystemBack" };
    case "barStepBack":
      return { type: "ReelsBarStep", stepMs: -REELS_BAR_STEP_MS, positionMs: live.positionMs,
        durationMs: live.durationMs };
    case "barStepForward":
      return { type: "ReelsBarStep", stepMs: REELS_BAR_STEP_MS, positionMs: live.positionMs,
        durationMs: live.durationMs };
    case "barStart":
      return { type: "ReelsBarJump", to: "start", durationMs: live.durationMs };
    case "barEnd":
      return { type: "ReelsBarJump", to: "end", durationMs: live.durationMs };
    default:
      return null;
  }
}
