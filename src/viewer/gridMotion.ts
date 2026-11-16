/**
 * IV-15 gridMotion.ts: the moves between the grid and the single photo, behind two small functions so the flights of IV-14 / IV-05 (the
 * photo grows out of its cell in 160 ms and shrinks back into it) can replace them later without touching the grid or the layer.
 *
 * NOW (no flight is built): each one applies the change at once (the plain open the thin viewer uses: the single view is drawn at once,
 * the grid is drawn at once). `from` is the cell's or the photo's rectangle in viewport pixels, for the flight to come; it is unused here.
 */

export interface MotionRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A click on a grid cell: the single view opens at `index`. `apply` shows it. The flight (IV-14) will call `apply` when it lands. */
export function openFromCell(_from: MotionRect | null, apply: () => void): void {
  apply();
}

/** From the single photo back to the grid (Escape, the grid button). `apply` shows the grid. The flight (IV-14) will call it at the end. */
export function backToGrid(_from: MotionRect | null, apply: () => void): void {
  apply();
}
