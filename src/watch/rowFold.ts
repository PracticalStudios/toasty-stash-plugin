// P1 (WATCH-PLAYER-DESKTOP-DESIGN.md 1.14, 9): what folds when the controls row is too narrow. Pure; Controls.tsx measures the row and
// the time and calls this. Fold order: the chapter name, the mini player button, the theater button, the autoplay switch. Nothing else
// ever folds. The chapter name folds when under WATCH_CHAPTER_MIN_PX is left for it; it is otherwise cut with an ellipsis.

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
  /** The sound slider is open (hover or keyboard focus). */
  readonly sliderOpen: boolean;
  /** Which optional parts exist at all. */
  readonly hasChapter: boolean;
  readonly hasMini: boolean;
  readonly hasTheater: boolean;
  readonly hasAutoplay: boolean;
  readonly hasCaptions: boolean;
  /** The Feed pager's row: Previous and Next are its own rail's, so the row has no such buttons (default: it has them). */
  readonly noSkipButtons?: boolean;
}

export interface WatchRowFold {
  readonly chapter: boolean;
  readonly mini: boolean;
  readonly theater: boolean;
  readonly autoplay: boolean;
}

/** Width of everything that never folds: Previous, Play, Next, the speaker, the time, the gear, full screen, captions when present,
 *  the slider when open, and the flexible space's gap (the chapter name and the end group are separated by the spacer, min 0). */
function fixedWidth(p: WatchRowParts): number {
  const fixedButtons = (p.noSkipButtons === true ? 1 : 3) + 1 + 1 + 1 + (p.hasCaptions ? 1 : 0); // prev, play, next, speaker, gear, full screen (+ captions)
  const items = fixedButtons + 1; // + the time
  const gaps = Math.max(0, items - 1);
  return 2 * WATCH_ROW_PAD_PX + fixedButtons * WATCH_ROW_BTN_PX + WATCH_ROW_PLAY_EXTRA_PX + p.timeWidth + gaps * WATCH_ROW_GAP_PX + (p.sliderOpen ? WATCH_ROW_SLIDER_PX : 0);
}

export function watchRowFold(p: WatchRowParts): WatchRowFold {
  // What each optional part would cost if it stays (its own width plus the gap before it).
  const cost = {
    chapter: p.hasChapter ? WATCH_CHAPTER_MIN_PX + WATCH_ROW_GAP_PX : 0,
    mini: p.hasMini ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    theater: p.hasTheater ? WATCH_ROW_BTN_PX + WATCH_ROW_GAP_PX : 0,
    autoplay: p.hasAutoplay ? WATCH_ROW_AUTOPLAY_PX + WATCH_ROW_GAP_PX : 0,
  };
  const fold = { chapter: false, mini: false, theater: false, autoplay: false };
  const order: Array<keyof WatchRowFold> = ["chapter", "mini", "theater", "autoplay"];
  const fixed = fixedWidth(p);
  const needed = (): number => {
    let n = fixed;
    for (const k of order) if (!fold[k]) n += cost[k];
    return n;
  };
  for (const k of order) {
    if (needed() <= p.room) break;
    if (cost[k] > 0) fold[k] = true;
  }
  return fold;
}
