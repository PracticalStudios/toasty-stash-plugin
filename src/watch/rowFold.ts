// P1 (WATCH-PLAYER-DESKTOP-DESIGN.md 1.14, 9): what folds when the controls row is too narrow. Pure; Controls.tsx measures the row and
// the time and calls this. Fold order: the chapter name, the mini player button, the theater button, the autoplay switch, then (Q5, the owner's
// 200 % text guarantee) captions, Up next, Previous and Next together. Nothing else ever folds (Play, speaker, time, gear, full screen). The chapter name folds when under WATCH_CHAPTER_MIN_PX is left for it; it is otherwise cut with an ellipsis.

/** Row geometry (px): button 40, gap 4, side padding 8. */
export const WATCH_ROW_BTN_PX = 40;
export const WATCH_ROW_GAP_PX = 4;
export const WATCH_ROW_PAD_PX = 8;
/** L1: Play is a larger circle than the other buttons (48 px against 40, as the app's 72 against 56): its extra width. */
export const WATCH_ROW_PLAY_EXTRA_PX = 8;
/** The autoplay switch's box (36 px track + 4 px each side). */
export const WATCH_ROW_AUTOPLAY_PX = 44;
/** The sound slider's open width (src/ui/sound/sound.css, layout "inline"). */
export const WATCH_ROW_SLIDER_PX = 120;
/** Room the chapter name needs at least (design 1.14). */
export const WATCH_CHAPTER_MIN_PX = 64;

export interface WatchRowParts {
  /** The row's inner width (its client width, padding excluded by the caller or not: pass clientWidth). */
  readonly room: number;
  /** The measured width of the time button. */
  readonly timeWidth: number;
  /** Q5: the time button's width when its two parts are set in two lines (the wider part plus the padding). Absent: no stacking. */
  readonly timeStackedWidth?: number;
  /** The sound slider is open (hover or keyboard focus). */
  readonly sliderOpen: boolean;
  /** Which optional parts exist at all. */
  readonly hasChapter: boolean;
  /** MF8: the width of the sound hint ("Click to play with sound") while the browser blocks sound; absent or 0: no hint. It is text, not a control: it folds away FIRST
   *  (the speaker button already shows the state) so it never pushes Settings and Full screen out of a narrow stage. */
  readonly hintWidth?: number;
  readonly hasMini: boolean;
  readonly hasTheater: boolean;
  readonly hasAutoplay: boolean;
  readonly hasCaptions: boolean;
  /** Q5: the Up next button is drawn (full screen with a panel). Absent: no. */
  readonly hasUpNext?: boolean;
  /** The Feed pager's row: Previous and Next are its own rail's, so the row has no such buttons (default: it has them). */
  readonly noSkipButtons?: boolean;
  /** SO-06 (piece 6): the extra button of the row (the cast button, drawn only when Stash's Chromecast setting is on) is there. It is one more button of the
   *  normal width that never folds, like the gear next to it. Absent or false: the row is as before. */
  readonly hasExtra?: boolean;
}

export interface WatchRowFold {
  /** MF8: the sound hint is not drawn (present and true only when it folded; absent otherwise). */
  readonly hint?: boolean;
  readonly chapter: boolean;
  readonly mini: boolean;
  readonly theater: boolean;
  readonly autoplay: boolean;
  /** Q5: the captions button (reachable in the gear window's Captions row, and the C key). */
  readonly captions: boolean;
  /** Q5: the Up next button of full screen (the N key; the gear window has no row for it). */
  readonly upnext: boolean;
  /** Q5: Previous and Next together (Shift+P / Shift+N; the gear window has no row for them). */
  readonly skip: boolean;
  /** Q5: the time is drawn in two lines (the last resort; the time itself never folds). */
  readonly stack: boolean;
}

/** Width of everything that never folds: Play, the speaker, the time, the gear, full screen,
 *  the slider when open, and the flexible space's gap (the chapter name and the end group are separated by the spacer, min 0). */
function fixedWidth(p: WatchRowParts): number {
  const fixedButtons = 1 + 1 + 1 + 1 + (p.hasExtra === true ? 1 : 0); // play, speaker, gear, full screen (+ the cast button)
  const items = fixedButtons + 1; // + the time
  const gaps = Math.max(0, items - 1);
  return 2 * WATCH_ROW_PAD_PX + fixedButtons * WATCH_ROW_BTN_PX + WATCH_ROW_PLAY_EXTRA_PX + p.timeWidth + gaps * WATCH_ROW_GAP_PX + (p.sliderOpen ? WATCH_ROW_SLIDER_PX : 0);
}

export function watchRowFold(p: WatchRowParts): WatchRowFold {
  // What each optional part would cost if it stays (its own width plus the gap before it).
  const hintCost = p.hintWidth !== undefined && p.hintWidth > 0 ? p.hintWidth : 0;
  const cost = {
    chapter: p.hasChapter ? WATCH_CHAPTER_MIN_PX + WATCH_ROW_GAP_PX : 0,
    mini: p.hasMini ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    theater: p.hasTheater ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    autoplay: p.hasAutoplay ? WATCH_ROW_AUTOPLAY_PX + WATCH_ROW_GAP_PX : 0,
    captions: p.hasCaptions ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    upnext: p.hasUpNext === true ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    skip: p.noSkipButtons === true ? 0 : 2 * (WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX),
  };
  const fold = { chapter: false, mini: false, theater: false, autoplay: false, captions: false, upnext: false, skip: false, stack: false };
  const order: Array<keyof typeof cost> = ["chapter", "mini", "theater", "autoplay", "captions", "upnext", "skip"];
  let fixed = fixedWidth(p);
  let hintFolded = false;
  const needed = (): number => {
    let n = fixed + (hintFolded ? 0 : hintCost);
    for (const k of order) if (!fold[k]) n += cost[k];
    return n;
  };
  if (hintCost > 0 && needed() > p.room) hintFolded = true; // MF8: the hint is the first thing to go
  for (const k of order) {
    if (needed() <= p.room) break;
    if (cost[k] > 0) fold[k] = true;
  }
  // Q5: the time never folds and is never cut; when everything that may fold has folded and the row is still too wide (a long time at 200 % text in a
  // narrow stage), the time is set in two lines (the position over "/ total"), which is narrower.
  if (needed() > p.room && p.timeStackedWidth !== undefined && p.timeStackedWidth > 0 && p.timeStackedWidth < p.timeWidth) {
    fold.stack = true;
    fixed -= p.timeWidth - p.timeStackedWidth;
  }
  return hintFolded ? { ...fold, hint: true } : fold;
}
