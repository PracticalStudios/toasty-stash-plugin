// The burst stamps of the watch page's Next, Previous and Up next picks. The page remounts for every scene (WatchPage key={sceneId}), so the
// stamps live in the visit (WatchScene), which does not remount; a control drawn alone (no visit around it) keeps its own.
import * as React from "react";

export interface WatchBurst {
  /** When Next / Previous were last pressed (kept or ignored). */
  readonly move: { next: number | null; previous: number | null };
  /** The last Up next pick (kept or ignored): its card, when, and which list instance made it. */
  pick: { id: string; at: number; owner: object } | null;
  /** The last press on Play all's next card or rows (PlayAll.tsx). */
  play?: { id: string; at: number; owner: object };
}

export function newWatchBurst(): WatchBurst {
  return { move: { next: null, previous: null }, pick: null };
}

export const WatchBurstContext = React.createContext<WatchBurst | null>(null);

/** The visit's stamps, or this control's own when it has no visit around it. */
export function useWatchBurst(): WatchBurst {
  const own = React.useRef<WatchBurst | null>(null);
  if (own.current === null) own.current = newWatchBurst();
  return React.useContext(WatchBurstContext) ?? own.current;
}

/** A burst's quiet time (ms) and how long after a mount that follows it stays quiet: the page that mounts for the new scene is part of the burst. */
export const WATCH_BURST_QUIET_MS = 600;
export const WATCH_BURST_MOUNT_QUIET_MS = 250;
/** `stamp` moved so that its quiet time ends WATCH_BURST_MOUNT_QUIET_MS after `t` (only for a stamp that is recent: a burst in progress). */
export function stampAtMount(stamp: number | null, t: number): number | null {
  if (stamp === null || t - stamp < 0 || t - stamp > 3000) return stamp;
  return t - (WATCH_BURST_QUIET_MS - WATCH_BURST_MOUNT_QUIET_MS);
}
