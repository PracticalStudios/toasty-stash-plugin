// P7: the speed list of the gear window (pure). App: player_speed.dart (snapSpeed, speedText), player_screen_settings.dart speedOptions (the presets),
// player_tokens.dart speedMin / speedMax / speedStep (0.25 / 2 / 0.05). The range is the speed keys' (keys.ts), so the window and the keys agree.
import { WATCH_SPEED_MAX, WATCH_SPEED_MIN } from "./keys";

/** The fine control's step (the app's PlayerTokens.speedStep). */
export const WATCH_SPEED_FINE_STEP = 0.05;
/** The presets under the fine control (the app's speedOptions). */
export const WATCH_SPEED_PRESETS: ReadonlyArray<number> = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

/** `v` rounded to the fine step and held inside the range (the app's snapSpeed). */
export function watchSnapSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1;
  const stepped = Math.round(v / WATCH_SPEED_FINE_STEP) * WATCH_SPEED_FINE_STEP;
  const rounded = Math.round(stepped * 100) / 100;
  return Math.min(WATCH_SPEED_MAX, Math.max(WATCH_SPEED_MIN, rounded));
}

/** "1.0", "1.25", "1.35" (the app's speedText). */
export function watchSpeedText(v: number): string {
  return v === Math.round(v) ? v.toFixed(1) : String(watchSnapSpeed(v));
}
