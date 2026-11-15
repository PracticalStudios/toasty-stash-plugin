/**
 * RL-02 watch.ts: when Reels may save watch time (app: lib/features/reels/domain/reels_watch.dart and the controller's
 * trackingAllowed; interface: src/reels/types.ts RS6). The tracker itself (PlayTracker: when a play counts, when watch
 * time is sent) is src/player (play_accounting); this file holds only the gate. Pure.
 */
import { APP_DEFAULTS } from "../core/constants";

/** Watch time may be saved (D17 fix 6): the app's "Save play history" (constant, true) AND Stash's trackActivity. */
export function reelsTrackingAllowed(serverTrackActivity: boolean): boolean {
  return APP_DEFAULTS.savePlayHistory && serverTrackActivity;
}
