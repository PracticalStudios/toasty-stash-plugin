// Reels full screen (owner 2026-11-17: "add a full screen button to reels"). The browser's own full screen (the same API the watch page's
// button uses, src/watch/Controls.tsx toggleFullscreen), on the Reels screen's frame: the stage, its column and its overlays are in it; the
// plugin's top strip and side panel are not. AnchoredWindow portals its windows into the full-screen element while one is on.
// Spam rule: a press changes the WANTED state and makes its own browser request at once, from the press handler (an enter request needs the press's user
// activation, so none is made later from a settle). A leave needs no activation: a "off" press that came while an enter was pending finishes from that
// enter's settle. Five quick presses end in the last press's state where the browser allows it; a refused request is caught, never unhandled.
import * as React from "react";

/** True when the browser can put an element in full screen (the button is hidden otherwise). */
export function fullscreenSupported(): boolean {
  return typeof document !== "undefined" && document.fullscreenEnabled === true;
}

export interface ReelsFullscreen {
  readonly supported: boolean;
  /** The Reels frame is the full-screen element now. */
  readonly on: boolean;
  readonly toggle: () => void;
  /** Leaves full screen if Reels' frame is in it (no-op otherwise). */
  readonly exit: () => void;
  /** True while the full-screen element is Reels' frame (read at once, not from the state). */
  readonly isOn: () => boolean;
}

/** `getTarget`: the element that goes full screen (the Reels frame); read at each press. */
export function useReelsFullscreen(getTarget: () => HTMLElement | null): ReelsFullscreen {
  const [on, setOn] = React.useState(false);
  const targetRef = React.useRef(getTarget);
  targetRef.current = getTarget;
  const wanted = React.useRef<boolean | null>(null);
  const pending = React.useRef(0); // requests issued and not settled yet
  const lastTarget = React.useRef<HTMLElement | null>(null);
  const awaitLeave = React.useRef(false);
  const chain = React.useRef(0); // follow-up requests made from a settle for the current press

  const isOn = React.useCallback((): boolean => {
    const t = targetRef.current();
    return t !== null && document.fullscreenElement === t;
  }, []);

  // Every ENTER request is made straight from the press handler (the browser's user-activation rule refuses one made later from a promise settle).
  // A leave needs no activation, so a press that wants "off" while an enter is still pending is finished from the settle.
  const issue = React.useCallback((want: boolean): void => {
    let p: Promise<void> | undefined;
    try {
      if (want) {
        const t = targetRef.current();
        if (t === null || typeof t.requestFullscreen !== "function") { wanted.current = null; return; }
        if (isOn()) return; // already in full screen (a leave still pending): a request now would only use up the press's activation; the leave's settle asks again
        lastTarget.current = t;
        p = t.requestFullscreen();
      } else {
        if (document.fullscreenElement === null) return; // nothing to leave yet: an enter still pending is left from its settle
        p = document.exitFullscreen();
      }
    } catch { wanted.current = null; return; } // a browser that refuses full screen: nothing changes
    pending.current++;
    const settle = (): void => {
      pending.current--;
      if (pending.current > 0) return; // the last request decides
      const w = wanted.current;
      if (w === false && document.fullscreenElement !== null && isOn() && chain.current < 2) { chain.current++; issue(false); }
      // The last press wanted ON but its request met an element still in full screen (a leave was pending): ask again now that the leave is done.
      // A browser keeps the press's activation for a short while; a refusal is caught and ends it (at most two such tries per press).
      else if (w === true && !isOn() && chain.current < 2) { chain.current++; issue(true); }
      // A leave settled but the element is still in full screen (Firefox answers before the change): the change event asks, see onChange.
      else if (!want && w === true && isOn() && chain.current < 2) awaitLeave.current = true;
      else wanted.current = null;
    };
    if (p === undefined || typeof p.then !== "function") { settle(); return; }
    p.then(settle, settle); // a refused request is not an unhandled rejection
  }, [isOn]);

  const toggle = React.useCallback((): void => {
    chain.current = 0;
    awaitLeave.current = false;
    wanted.current = !(wanted.current !== null ? wanted.current : isOn());
    issue(wanted.current);
  }, [isOn, issue]);

  const exit = React.useCallback((): void => {
    if (!isOn() && wanted.current !== true) return;
    chain.current = 0;
    awaitLeave.current = false;
    wanted.current = false;
    issue(false);
  }, [isOn, issue]);

  React.useEffect(() => {
    const onChange = (): void => {
      setOn(isOn());
      if (pending.current === 0 && awaitLeave.current && wanted.current === true && !isOn()) { awaitLeave.current = false; chain.current++; issue(true); return; }
      if (pending.current === 0) { awaitLeave.current = false; wanted.current = null; } // the browser changed it itself (Escape, its own exit): nothing is wanted any more
    };
    // The browser takes Escape itself in full screen; one that hands the key to the page leaves full screen here, unless a window took the key first.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || !isOn()) return;
      wanted.current = false;
      issue(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("keydown", onKey);
    onChange();
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("keydown", onKey);
      wanted.current = null;
      try { // leaving Reels leaves full screen
        const t = lastTarget.current;
        if (t !== null && document.fullscreenElement === t) void document.exitFullscreen().catch(() => undefined);
      } catch { /* none */ }
    };
  }, [isOn, issue]);

  return { supported: fullscreenSupported(), on, toggle, exit, isOn };
}
