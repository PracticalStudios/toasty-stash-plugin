// WATCH-02A (G-WATCH-010) + PLAYER P2 (WATCH-PLAYER-DESKTOP-DESIGN.md decision 2.1 to 2.3): when the watch page's controls show. A pure
// rule plus the one hook that runs it.
// App rule (player_screen_controls.dart): shown on a tap or any action (_showControls); while the video plays, and nothing is being
// dragged and no window is open, they hide after `playerControlsHideDelay` = StashTokens.controlsHide = 3 s (player_screen_controls.dart:6,
// tokens.dart:813); a paused video never hides them. Desktop form (design 2): a pointer move over the stage shows them; 3 s without a move
// hides them while playing; the pointer leaving the stage hides them after 0.5 s; a pointer resting on the row or the bar keeps them; keyboard
// focus on a control keeps them. A video that has not been touched shows none (D124): the clock starts "long ago", and the loading phase counts
// as hideable, so a video opened by a card click shows nothing until the first pointer move. A paused, ended or failed video shows them.
// Reels' own rule (reelsChromeVisible) has no timer, so it does not fit; this file is the watch page's.
import * as React from "react";

/** controlsHide, 3 s (tokens.dart:813). */
export const WATCH_CONTROLS_HIDE_MS = 3000;
/** Design 2.3: after the pointer leaves the stage the controls stay 0.5 s (the bar sits on the stage's edge: a 3 px overshoot must not flicker). */
export const WATCH_POINTER_LEAVE_MS = 500;
/** The clock value of "never touched" (D124). */
export const WATCH_NEVER_ACTIVE = -1e9;

export interface WatchControlsState {
  /** The video is playing (the stage's phase "playing"). Paused, ended and failed count as not playing: the controls stay. */
  readonly playing: boolean;
  /** The seek bar is being dragged (the app: `_scrub != null`). */
  readonly scrubbing: boolean;
  /** A window of the controls is open (the gear's menu: a later group sets it; the app: `_sheetOpen`). */
  readonly menuOpen: boolean;
  /** Keyboard focus (focus-visible) is on a control of the layer. */
  readonly keyboardFocusInside: boolean;
  /** Clock time of the last pointer move over the stage or other action, ms. */
  readonly lastActivityAt: number;
  /** The video is loading (no frame yet): it may hide the controls like a playing one (D124: no controls on open). Default false. */
  readonly loading?: boolean;
  /** The pointer is over the stage. Absent: not known (the 3 s rule alone). */
  readonly pointerInside?: boolean;
  /** The pointer rests on a part of the row, the center disc or the bar: the controls stay while it does. */
  readonly pointerOnChrome?: boolean;
  /** Clock time the pointer left the stage; absent: it never did. */
  readonly leftAt?: number;
  /** The pager's first video (option showOnOpen): the controls are held up from opening, through loading, until the video has played; they then count 3 s from that moment. */
  readonly holding?: boolean;
  /** D179 (the app's `_hideControlsAtOnce`): the controls were hidden at once (full screen entered or left). They stay hidden, even for a paused video or with
   *  focus or the pointer on them, until the next pointer move, action, focus or key (`poke`, `pointerMove`, `setKeyboardFocusInside(true)`, `release`). */
  readonly suppressed?: boolean;
}

/** Whether the controls may hide at all in this state (a video that runs or loads, and nothing holds them). */
function mayHide(s: WatchControlsState): boolean {
  if (s.holding === true) return false;
  return (s.playing || s.loading === true) && !s.scrubbing && !s.menuOpen && !s.keyboardFocusInside && s.pointerOnChrome !== true;
}

/** Whether the controls show at `now` (ms, the same clock as `lastActivityAt`). */
export function watchControlsShown(s: WatchControlsState, now: number): boolean {
  if (s.suppressed === true) return false;
  if (!mayHide(s)) return true;
  if (s.pointerInside === false && s.leftAt !== undefined) return now - s.leftAt < WATCH_POINTER_LEAVE_MS && now - s.lastActivityAt < WATCH_CONTROLS_HIDE_MS;
  return now - s.lastActivityAt < WATCH_CONTROLS_HIDE_MS;
}

/** The clock time at which a SHOWN state turns hidden when nothing else changes; null when it never does. */
export function watchControlsHideAt(s: WatchControlsState, now: number): number | null {
  if (!watchControlsShown(s, now)) return null;
  if (!mayHide(s)) return null; // (a suppressed state is never shown, so it returned above)
  const byClock = s.lastActivityAt + WATCH_CONTROLS_HIDE_MS;
  if (s.pointerInside === false && s.leftAt !== undefined) return Math.min(byClock, s.leftAt + WATCH_POINTER_LEAVE_MS);
  return byClock;
}

export interface WatchControlsVisibility {
  readonly shown: boolean;
  /** An action: shows the controls and restarts the 3 s. Cheap. (A pointer move uses `pointerMove`.) */
  poke(): void;
  /** The pointer moved over the stage; `onChrome`: it is over a part of the row, the disc or the bar. Shows the controls and restarts the 3 s. */
  pointerMove(onChrome: boolean): void;
  /** The pointer left the stage: the controls hide 0.5 s later (while playing). */
  pointerLeave(): void;
  setKeyboardFocusInside(on: boolean): void;
  /** D179: hides the controls at once and keeps them hidden (also while paused) until the next pointer move, action, focus or key. */
  hideNow(): void;
  /** The next key press (D179): ends the hide-at-once; the controls then show as the rules say (a paused video shows them), without counting as activity. */
  release(): void;
}

/** One timer at most, set for the moment the controls would hide; no polling. */
export function useWatchControlsVisibility(inputs: { readonly playing: boolean; readonly scrubbing: boolean; readonly menuOpen: boolean; readonly loading?: boolean;
  /** showOnOpen (the Feed pager's first video only; the watch page passes nothing and keeps D124): up from the open, through loading, until 3 s after the first frame; a video that never plays keeps them. */
  readonly showOnOpen?: boolean;
  /** The video has played (the stage reported "playing" at least once): ends the showOnOpen hold. */
  readonly firstFrame?: boolean }): WatchControlsVisibility {
  const clock = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const stateRef = React.useRef<WatchControlsState>({ ...inputs, holding: inputs.showOnOpen === true, keyboardFocusInside: false, lastActivityAt: WATCH_NEVER_ACTIVE, pointerInside: false, pointerOnChrome: false });
  const timer = React.useRef<number | null>(null);
  // D124: a video that was not touched shows no controls (a paused one shows them: `mayHide` is false for it).
  const [shown, setShown] = React.useState(() => watchControlsShown(stateRef.current, clock()));
  const shownRef = React.useRef(shown);

  const evaluate = React.useCallback((): void => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    const now = clock();
    const s = stateRef.current;
    const next = watchControlsShown(s, now);
    if (next !== shownRef.current) { shownRef.current = next; setShown(next); }
    const at = watchControlsHideAt(s, now);
    if (at !== null) timer.current = window.setTimeout(evaluate, Math.max(0, at - now) + 1);
  }, []);

  // The inputs of the page: a change is an action too when it starts a play of a video the user has touched (so the 3 s count from then).
  React.useEffect(() => {
    const was = stateRef.current;
    const touched = was.lastActivityAt > WATCH_NEVER_ACTIVE / 2;
    // showOnOpen: the hold ends at the first frame (the first time the video plays); the 3 s count from then
    const released = was.holding === true && inputs.firstFrame === true;
    stateRef.current = { ...was, holding: released ? false : was.holding, playing: inputs.playing, scrubbing: inputs.scrubbing, menuOpen: inputs.menuOpen, loading: inputs.loading === true,
      lastActivityAt: released || (touched && ((inputs.playing && !was.playing) || (!inputs.scrubbing && was.scrubbing))) ? clock() : was.lastActivityAt };
    evaluate();
  }, [inputs.playing, inputs.scrubbing, inputs.menuOpen, inputs.loading, inputs.firstFrame, evaluate]);
  React.useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  const poke = React.useCallback((): void => {
    stateRef.current = { ...stateRef.current, lastActivityAt: clock(), suppressed: false };
    if (!shownRef.current) evaluate();
    else if (timer.current === null && mayHide(stateRef.current)) evaluate();
  }, [evaluate]);
  const pointerMove = React.useCallback((onChrome: boolean): void => {
    const was = stateRef.current;
    const chromeChanged = (was.pointerOnChrome === true) !== onChrome;
    stateRef.current = { ...was, pointerInside: true, pointerOnChrome: onChrome, lastActivityAt: clock(), suppressed: false };
    // A move that changes nothing but the clock needs no work while the timer runs: it re-reads the clock when it fires.
    if (chromeChanged || !shownRef.current || timer.current === null) evaluate();
  }, [evaluate]);
  const pointerLeave = React.useCallback((): void => {
    const t = clock();
    stateRef.current = { ...stateRef.current, pointerInside: false, pointerOnChrome: false, leftAt: t, lastActivityAt: t };
    evaluate();
  }, [evaluate]);
  const setKeyboardFocusInside = React.useCallback((on: boolean): void => {
    // A keyboard focus MOVE between controls while the hide-at-once holds ends it (design 2.2, 2.8: Tab shows the controls); focus resting where it was does not fire this.
    if (on && stateRef.current.suppressed === true) { stateRef.current = { ...stateRef.current, keyboardFocusInside: true, lastActivityAt: clock(), suppressed: false }; evaluate(); return; }
    if (stateRef.current.keyboardFocusInside === on) return;
    stateRef.current = { ...stateRef.current, keyboardFocusInside: on, lastActivityAt: clock(), suppressed: on ? false : stateRef.current.suppressed };
    evaluate();
  }, [evaluate]);
  const hideNow = React.useCallback((): void => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    stateRef.current = { ...stateRef.current, suppressed: true };
    evaluate();
  }, [evaluate]);
  const release = React.useCallback((): void => {
    if (stateRef.current.suppressed !== true) return;
    stateRef.current = { ...stateRef.current, suppressed: false };
    evaluate();
  }, [evaluate]);
  return { shown, poke, pointerMove, pointerLeave, setKeyboardFocusInside, hideNow, release };
}
