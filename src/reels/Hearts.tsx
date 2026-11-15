/**
 * RL-07 Hearts.tsx: the heart burst (C-R13; app: reels_hearts.dart ReelsHeartLayer 48-, _BurstView 72-). A 104 px heart in
 * the like colour pops at the point of the double click (0 to 1.25 to 0.92 to 1, holds, then rises 110 px while growing to
 * 1.35 and fades over the last 30 %, tilted -15 to +15 degrees) and six 8 px dots fly out from 30 to 78 px (600 ms, after
 * 80 ms). 950 ms in all, drawn by the CSS animations `ts-reel-heart-run` and `ts-reel-heart-dot` (transform and opacity
 * only). Reduced motion: the heart only fades in and out (700 ms), no dots. Each burst removes itself; several can run at
 * once; the layer takes no touches. A burst is asked by a new `heart.id`; the same id again is not a second burst.
 */
import * as React from "react";
import { heartLifeMs } from "./gestureMath";
import { reducedMotion } from "./gestureMotion";

export interface ReelsHeartsProps {
  readonly heart: { readonly x: number; readonly y: number; readonly id: number } | null;
  /** Gallery and tests only: draws the reduced-motion form whatever the system setting. */
  readonly calm?: boolean;
  /** Gallery and tests only: draws this burst stopped `frozenMs` into its run (no timer; it stays). */
  readonly frozenMs?: number;
  /** Gallery and tests only: draws the burst in its fully shown pose (the prototype's `is-shown`), no run, no timer. */
  readonly still?: boolean;
}

interface Burst {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

export function ReelsHearts(props: ReelsHeartsProps): React.ReactElement {
  const { heart, calm, frozenMs, still } = props;
  const [bursts, setBursts] = React.useState<ReadonlyArray<Burst>>([]);
  const seen = React.useRef<number | null>(null);
  const timers = React.useRef(new Map<number, number>());
  const reduced = React.useRef(false);
  React.useEffect(() => {
    if (heart === null || seen.current === heart.id) return;
    seen.current = heart.id;
    const burst: Burst = { id: heart.id, x: heart.x, y: heart.y };
    reduced.current = calm === true || reducedMotion();
    setBursts((list) => [...list, burst]);
    if (frozenMs !== undefined || still === true) return; // a frozen burst stays for the picture
    const t = window.setTimeout(() => {
      timers.current.delete(burst.id);
      setBursts((list) => list.filter((b) => b.id !== burst.id));
    }, heartLifeMs(reduced.current));
    timers.current.set(burst.id, t);
  }, [heart, calm, frozenMs, still]);
  React.useEffect(() => () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current.clear();
  }, []);
  return (
    <React.Fragment>
      {bursts.map((b) => {
        const cls = ["ts-reel-heart", calm === true ? "ts-reel-heart--calm" : "",
          still === true ? "is-shown" : "is-running", frozenMs !== undefined ? "is-frozen" : ""].filter((c) => c !== "").join(" ");
        const style = { "--ts-reel-x": b.x + "px", "--ts-reel-y": b.y + "px",
          ...(frozenMs !== undefined ? { "--rl-freeze": frozenMs + "ms" } : {}) } as React.CSSProperties;
        return (
          <div key={b.id} className={cls} style={style} data-component="C-R13" aria-hidden="true">
            <span className="ts-icon ts-icon--heart ts-reel-heart__icon" aria-hidden="true" />
            <i className="ts-reel-heart__dot" /><i className="ts-reel-heart__dot" /><i className="ts-reel-heart__dot" />
            <i className="ts-reel-heart__dot" /><i className="ts-reel-heart__dot" /><i className="ts-reel-heart__dot" />
          </div>
        );
      })}
    </React.Fragment>
  );
}
