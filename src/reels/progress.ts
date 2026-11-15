/**
 * RL-02 progress.ts: the Reels scrub bar rules (app: lib/features/reels/domain/reels_progress.dart; interface:
 * src/reels/types.ts "Scrub bar"). Pure. Value imports: none (the screen type is imported as a type).
 */
import type { ReelsProgressView, ReelsScreen } from "./types";

export const REELS_POSITION_POLL_MS = 250;

/** ReelsProgressView.fractionOf: position / duration clamped to 0..1; 0 when the duration is not positive. */
export function reelsProgressFractionOf(positionMs: number, durationMs: number): number {
  if (!(durationMs > 0)) return 0;
  const f = positionMs / durationMs;
  return Number.isNaN(f) ? 0 : Math.min(1, Math.max(0, f));
}

/** `m:ss`, `h:mm:ss` from 60 minutes; zero, negative or not a number is "0:00". */
export function formatReelsTime(ms: number): string {
  if (!(ms > 0)) return "0:00";
  const totalSeconds = Math.trunc(ms / 1000);
  const minutes = Math.trunc(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const two = (v: number): string => String(v).padStart(2, "0");
  if (minutes >= 60) return `${Math.trunc(minutes / 60)}:${two(minutes % 60)}:${two(seconds)}`;
  return `${minutes}:${two(seconds)}`;
}

/** ReelsProgressView.from, fed from the screen part of the state (ReelsScreen.progress()). While the bar is dragged it
 *  shows scrubPositionMs, otherwise positionMs. */
export function reelsProgressView(sc: ReelsScreen): ReelsProgressView {
  const dragging = sc.barDragging;
  const shown = dragging ? sc.scrubPositionMs : sc.positionMs;
  const dur = sc.durationMs;
  return {
    size: dragging ? "dragging" : "thin",
    showTimeRow: (sc.isPaused || sc.barFocused) && !dragging,
    showScrubber: sc.isPaused || sc.barFocused || dragging,
    showBubble: dragging,
    positionMs: shown,
    durationMs: dur,
    fraction: reelsProgressFractionOf(shown, dur),
    markerFractions: dur > 0 ? sc.markerPositionsMs.map((m) => reelsProgressFractionOf(m, dur)) : [],
    positionText: formatReelsTime(shown),
    durationText: formatReelsTime(dur),
  };
}

/** Seek target: clamp(fraction, 0, 1) x duration, truncated; NaN is 0. */
export function reelsSeekFraction(fraction: number, durationMs: number): number {
  const f = Number.isNaN(fraction) ? 0 : Math.min(1, Math.max(0, fraction));
  return Math.trunc(f * durationMs);
}
