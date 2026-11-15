// PLAYER P3 (WATCH-PLAYER-DESKTOP-DESIGN.md 3.1, 3.2): the seek bar's hover card. One card in the app's media pill look (L2: black at 60 %, radiusSm,
// no outline, no shadow: player_stage_preview.dart _timeBubble): optionally a picture from Stash's sprite sheet (160 x 90 at most), under it on the foot
// the chapter name (one line, cut with an ellipsis, absent without markers) and the time in tabular digits (labelLarge). It follows the pointer, stays 8 px inside
// the stage's sides (measured here, after every render: no state), stands 12 px above the bar, and rises 4 px while it fades in (160 ms,
// --ts-dur-bubble). No timers. The picture itself (loading, ready, missing) is decided by SeekBar.tsx; this piece only draws it.
import * as React from "react";

/** The distance the card keeps from the stage's sides. */
export const WATCH_BUBBLE_EDGE_PX = 8;

/** The card's center (px from the bar's start), clamped so the card stays WATCH_BUBBLE_EDGE_PX inside a bar of `barWidth` px. Pure. */
export function watchBubbleCenter(pointerX: number, cardWidth: number, barWidth: number): number {
  const half = cardWidth / 2;
  const min = WATCH_BUBBLE_EDGE_PX + half;
  const max = barWidth - WATCH_BUBBLE_EDGE_PX - half;
  if (max < min) return barWidth / 2; // a stage narrower than the card: centered
  return Math.min(max, Math.max(min, pointerX));
}

/** The picture's part of the card. "loading": an empty box of the usual size holds the place (the card does not jump when the picture arrives). */
export type WatchBubblePicture =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly width: number; readonly height: number;
      readonly style: { readonly backgroundImage: string; readonly backgroundSize: string; readonly backgroundPosition: string } };

export interface WatchSeekBubbleProps {
  /** The pointer's x in px from the bar's start. */
  readonly x: number;
  /** The bar's width in px. */
  readonly barWidth: number;
  readonly timeText: string;
  readonly chapterName: string | null;
  /** Absent: no picture element at all (no sprite sheet for the scene, or the picture is off). */
  readonly picture?: WatchBubblePicture;
}

export function WatchSeekBubble(props: WatchSeekBubbleProps): React.ReactElement {
  const ref = React.useRef<HTMLDivElement>(null);
  const { x, barWidth, picture } = props;
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    // the box's real (fractional) width: a rounded offsetWidth let the card sit 0.3 px inside the 8 px
    el.style.left = String(watchBubbleCenter(x, el.getBoundingClientRect().width || el.offsetWidth, barWidth)) + "px";
  });
  return (
    <div ref={ref} className="ts-wc-bub" data-testid="watch-seek-bubble" aria-hidden="true">
      {picture !== undefined ? (
        <div className={"ts-wc-bub__pic" + (picture.kind === "loading" ? " is-loading" : "")} data-testid="watch-seek-picture"
          style={picture.kind === "ready" ? { width: picture.width + "px", height: picture.height + "px", ...picture.style } : undefined} />
      ) : null}
      <div className="ts-wc-bub__foot">
        {props.chapterName !== null && props.chapterName !== "" ? <div className="ts-wc-bub__chapter" data-testid="watch-seek-chapter">{props.chapterName}</div> : null}
        <div className="ts-wc-bub__time" data-testid="watch-seek-time">{props.timeText}</div>
      </div>
    </div>
  );
}
