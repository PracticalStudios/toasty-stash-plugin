/**
 * RL-09 scrubMath.ts: the pure rules of the Reels scrub bar (C-R18). No DOM, no React, no timers.
 * App sources: lib/features/reels/ui/reels_progress_bar.dart (line numbers in each comment), reels_progress.dart
 * (src/reels/progress.ts holds the view rules), lib/features/player/service/sprite_scrubber.dart.
 */
import { reelsSeekFraction } from "./progress";

/** reels_progress_bar.dart: ReelsProgressStyle.trackSideDp, the free space left and right of the rail, in CSS px
 *  (the prototype's `--ts-space-4`, 16 px at 100 % text). The component reads the real value from the rail. */
export const SCRUB_SIDE_PX = 16;

/** A marker within this fraction of the position names itself in the bubble (reels_progress_bar.dart:60 `bestD = 0.02`). */
export const MARKER_NEAR = 0.02;

/** Arrow Left / Right on the focused bar step this long (PLAN RL-09 / B18; UI-COMPONENTS C-R18: "the arrows step 5 s"). */
export const SCRUB_KEY_STEP_MS = 5000;

/** Preview picture size (ReelsProgressStyle.previewWidthDp x previewHeightDp = 128 x 72; `_Bubble.build` clamps the width to 40..128). */
export const PREVIEW_W = 128;
export const PREVIEW_H = 72;
export const PREVIEW_MIN_W = 40;

/**
 * Position along the bar, 0..1, from a pointer x (reels_progress_bar.dart:96-100 `frac`): the rail is the box minus
 * `side` on both ends (at least 1 px); the result is clamped; under right-to-left it counts from the right edge
 * (`rtl ? 1 - f : f`). `left` and `width` are the bar's box. A box that is not a number gives 0.
 */
export function scrubFractionAt(clientX: number, left: number, width: number, side: number = SCRUB_SIDE_PX, rtl = false): number {
  if (!Number.isFinite(clientX) || !Number.isFinite(left) || !Number.isFinite(width)) return 0;
  const track = Math.max(1, width - 2 * side);
  const f = Math.min(1, Math.max(0, (clientX - left - side) / track));
  return rtl ? 1 - f : f;
}

/** Marker names parallel to the fractions; the closest one within 2 % of `fraction` (a later one wins a tie, as `<=` does in
 *  `_markerAt`, reels_progress_bar.dart:62-72), or null. A missing, empty or blank label is skipped. */
export function markerNameAt(fractions: ReadonlyArray<number>, labels: ReadonlyArray<string> | undefined, fraction: number): string | null {
  if (!labels) return null;
  let best: string | null = null;
  let bestD = MARKER_NEAR;
  const n = Math.min(fractions.length, labels.length);
  for (let i = 0; i < n; i++) {
    const d = Math.abs(fractions[i] - fraction);
    if (d <= bestD) { bestD = d; best = labels[i]; }
  }
  return best !== null && best.trim() !== "" ? best : null;
}

/** Tick places in percent (0..100) for the markers: out-of-range values are clamped, not-a-number ones are dropped. */
export function tickPercents(fractions: ReadonlyArray<number>): number[] {
  const out: number[] = [];
  for (const f of fractions) if (Number.isFinite(f)) out.push(Math.round(Math.min(1, Math.max(0, f)) * 1e6) / 1e4);
  return out;
}

/** What a key does on the focused bar: Arrow Left / Right step by 5 s, Home / End jump to the ends. Anything with Ctrl,
 *  Alt or Meta, and every other key, is not the bar's (null). Not flipped under right-to-left: the key map (B18) names
 *  Arrow Right as forward. */
export type ScrubKeyAction = { readonly kind: "step"; readonly stepMs: number } | { readonly kind: "jump"; readonly to: "start" | "end" } | null;
export function scrubKeyAction(key: string, mods: { readonly ctrl?: boolean; readonly alt?: boolean; readonly meta?: boolean } = {}): ScrubKeyAction {
  if (mods.ctrl || mods.alt || mods.meta) return null;
  switch (key) {
    case "ArrowRight": return { kind: "step", stepMs: SCRUB_KEY_STEP_MS };
    case "ArrowLeft": return { kind: "step", stepMs: -SCRUB_KEY_STEP_MS };
    case "Home": return { kind: "jump", to: "start" };
    case "End": return { kind: "jump", to: "end" };
    default: return null;
  }
}

/** The slider's value attributes: whole seconds, now clamped to 0..max (the prototype: min 0, max 76, now 24). */
export function scrubAriaValues(positionMs: number, durationMs: number): { min: number; max: number; now: number } {
  const max = durationMs > 0 ? Math.trunc(durationMs / 1000) : 0;
  const now = positionMs > 0 ? Math.min(max, Math.trunc(positionMs / 1000)) : 0;
  return { min: 0, max, now };
}

/** The time the bubble shows while the pointer rests on the bar (not dragging): the seek target of that place. */
export function hoverTimeMs(fraction: number, durationMs: number): number {
  return reelsSeekFraction(fraction, durationMs);
}

/** Preview picture width in px for a tile aspect (width / height): 72 x aspect, clamped to 40..128; no tile is 128 x 72
 *  (reels_progress_bar.dart `_Bubble.build`: `previewHeightDp * aspect`.clamp(40, previewWidthDp)). */
export function previewWidthFor(tileW: number | null, tileH: number | null): number {
  if (!(tileW !== null && tileH !== null && tileW > 0 && tileH > 0)) return PREVIEW_W;
  return Math.min(PREVIEW_W, Math.max(PREVIEW_MIN_W, PREVIEW_H * (tileW / tileH)));
}
