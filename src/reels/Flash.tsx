/**
 * RL-07 Flash.tsx: the play / pause flash (C-R11; app: reels_play_pause.dart ReelsPlayPauseFlashLayer 98-). A centred glyph
 * over the video: the play glyph after a pause, the pause glyph after a resume. 700 ms (fade in 220, hold 260, fade out
 * 220; the glyph pops 0.7 to 1 over the first 31 %), drawn by the CSS animation `ts-reel-flash-run` (transform and opacity
 * only). Reduced motion: fully drawn at once and gone after 480 ms (the CSS media query; the timer below removes the run).
 * It takes no touches. A new ask restarts it (new element); `flash` null, or a new reel, hides it at once.
 * Draws only: the caller decides when a flash is asked (Gestures.tsx derives it from the machine's pause state).
 */
import * as React from "react";
import { flashLifeMs } from "./gestureMath";
import { reducedMotion } from "./gestureMotion";

export interface ReelsFlashProps {
  readonly flash: "play" | "pause" | null;
  /** Counts the asks, so the same glyph asked again restarts the run. Absent: a change of `flash` restarts it. */
  readonly serial?: number;
  /** Gallery and tests only: draws the glyph fully shown (the prototype's `is-shown`) with no run and no timer. */
  readonly still?: boolean;
}

export function ReelsFlash(props: ReelsFlashProps): React.ReactElement {
  const { flash, serial, still } = props;
  const [run, setRun] = React.useState<{ readonly glyph: "play" | "pause"; readonly n: number } | null>(null);
  const counter = React.useRef(0);
  React.useEffect(() => {
    if (still === true || flash === null) { setRun(null); return undefined; }
    counter.current += 1;
    setRun({ glyph: flash, n: counter.current });
    const id = window.setTimeout(() => setRun(null), flashLifeMs(reducedMotion()));
    return () => window.clearTimeout(id);
  }, [flash, serial, still]);
  const glyph = still === true ? flash : run !== null ? run.glyph : null;
  const cls = ["ts-reel-flash", glyph !== null ? "ts-reel-flash--" + glyph : "", still === true && flash !== null ? "is-shown" : "",
    still !== true && run !== null ? "is-running" : ""].filter((c) => c !== "").join(" ");
  return (
    <div key={still === true ? "still" : run !== null ? run.n : "idle"} className={cls} data-component="C-R11" aria-hidden="true">
      <span className="ts-icon ts-icon--play ts-reel-flash__play" aria-hidden="true" />
      <span className="ts-icon ts-icon--pause ts-reel-flash__pause" aria-hidden="true" />
    </div>
  );
}
