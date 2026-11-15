// Reels: the controls (design 3 decision 4: the whole column of buttons, the title with its gradient and the two times of the foot line;
// in the phone form the sound button, the Sort and Filter pills and the two discs) hide by themselves while a reel plays (owner 2026-11-14;
// design .planning/plugin/ref/REELS-OWNER-20261114.md B). "The frame" in the names and words below is the STAGE (the video, the wall, the
// column, the foot zone and the panel); only the area changed, the timings did not.
// This file is the whole rule as ONE pure function of a small state and a clock value: no timer, no DOM, no storage, so a test
// drives it with a fake clock. The component (useReelsAutoHide.ts) only feeds it events and runs one timer.
//
// The app has no hide timer for its chrome (reels_chrome.dart 99-109: only `chromeFade` 180 ms for scrubbing and 2x), so
// HIDE_DELAY is the design's default of 3000 ms; LEAVE_DELAY is the design's 600 ms. The fade is the existing chrome fade
// (--ts-dur-chrome-fade, 180 ms, Cubic(0, 0, 0.2, 1)) in rl-06.css; reduced motion makes it instant there.

/** The bubbles stay this long after the last pointer move, press or wheel in the frame, the last handled key, or a page change. */
export const REELS_HIDE_DELAY_MS = 3000;
/** After the pointer leaves the frame while a reel plays and nothing else holds, the bubbles go after this long. */
export const REELS_LEAVE_DELAY_MS = 600;

/** What the rule reads. Times are in the clock's milliseconds; null = never happened. */
export interface ReelsAutoHideState {
  /** The last pointer move, press release or wheel inside the frame. */
  readonly lastPointerAt: number | null;
  /** The pointer is inside the frame now. When it is not, `pointerLeftAt` is when it left (null: it has not been in yet). */
  readonly pointerInFrame: boolean;
  readonly pointerLeftAt: number | null;
  /** The pointer rests on one of the bubbles. */
  readonly pointerOverBubble: boolean;
  /** A control inside the frame has keyboard focus (`:focus-visible`). */
  readonly focusVisibleInside: boolean;
  /** The last key the Reels input table handles. */
  readonly lastKeyAt: number | null;
  /** The reel is playing: not paused, not buffering, not ended, not in error. */
  readonly playing: boolean;
  /** A window, menu or sheet opened from the bubbles is open (Sort, Filter, saved filters, the details as an overlay). The beside panel does not count. */
  readonly windowOpen: boolean;
  /** No playing reel to hide over: the empty, error, offline and loading states. */
  readonly noReel: boolean;
  /** The sound hint is showing. */
  readonly soundHint: boolean;
  /** The page changed to another reel at this time. */
  readonly lastPageChangeAt: number | null;
}

export const REELS_AUTO_HIDE_INITIAL: ReelsAutoHideState = {
  lastPointerAt: null, pointerInFrame: false, pointerLeftAt: null, pointerOverBubble: false, focusVisibleInside: false,
  lastKeyAt: null, playing: false, windowOpen: false, noReel: true, soundHint: false, lastPageChangeAt: null,
};

/** The instant a window that started at `at` ends, or null if it never began. */
function endOf(at: number | null, delay: number): number | null {
  return at === null ? null : at + delay;
}

/** The pointer-activity window: HIDE_DELAY from the last activity; once the pointer has left the frame (after that activity) it
 *  ends LEAVE_DELAY after the leave if that is sooner. */
function pointerEnd(s: ReelsAutoHideState): number | null {
  const base = endOf(s.lastPointerAt, REELS_HIDE_DELAY_MS);
  if (base === null) return null;
  if (!s.pointerInFrame && s.pointerLeftAt !== null && s.pointerLeftAt >= (s.lastPointerAt as number)) {
    return Math.min(base, s.pointerLeftAt + REELS_LEAVE_DELAY_MS);
  }
  return base;
}

/** The timed windows that can still hold the bubbles at `now`: their end instants (all in the future). */
function timedEnds(s: ReelsAutoHideState, now: number): number[] {
  const ends = [pointerEnd(s), endOf(s.lastKeyAt, REELS_HIDE_DELAY_MS), endOf(s.lastPageChangeAt, REELS_HIDE_DELAY_MS)];
  return ends.filter((e): e is number => e !== null && e > now);
}

/** SHOWN when any condition holds (design B); otherwise hidden. */
export function reelsBubblesShown(s: ReelsAutoHideState, now: number): boolean {
  if (s.noReel || !s.playing) return true;
  if (s.windowOpen || s.soundHint) return true;
  if (s.pointerOverBubble || s.focusVisibleInside) return true;
  return timedEnds(s, now).length > 0;
}

/** When the answer of `reelsBubblesShown` can next change by time alone: the soonest end of a timed window, or null when only an
 *  event can change it (the one timer of the component sleeps then). Not before `now`. */
export function reelsBubblesNextChangeAt(s: ReelsAutoHideState, now: number): number | null {
  const ends = timedEnds(s, now);
  return ends.length === 0 ? null : Math.min(...ends);
}
