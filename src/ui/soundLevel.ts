// The pure rules of the shared sound control (src/ui/SoundControl.tsx): the Reels top row (layout "drop") and the watch page
// (layout "inline"). [desktop] No imports from the page, the player or React: a test checks every rule with plain values.
// Level: what the user chose, 0.05..1. Heard level: what comes out now (0 when muted or when the page's sound is not unlocked).

/** The smallest stored level (= MIN_VOLUME of src/player/sound.ts, = REELS_PREFS_MIN_VOLUME of src/reels/prefs.ts). */
export const SOUND_LEVEL_MIN = 0.05;
export const SOUND_LEVEL_STEP = 0.05;
/** From this heard level on the icon shows two waves. */
export const SOUND_ICON_HIGH_FROM = 0.5;
/** A mute toggle this soon (ms) after the unlock is ignored: the unlocking click only unlocks. */
export const SOUND_UNLOCK_GUARD_MS = 400;
/** The pill stays open this long (ms) after the pointer left. */
export const SOUND_CLOSE_DELAY_MS = 300;
/** Key and wheel steps are written once, this long (ms) after the last step. */
export const SOUND_COMMIT_DELAY_MS = 400;
export const SOUND_WHEEL_PX_PER_STEP = 100;
export const SOUND_WHEEL_MAX_STEPS = 2;

export interface SoundChoice { readonly muted: boolean; readonly volume: number }
export type SoundIconName = "volume-off" | "volume-down" | "volume-up";

/** The nearest multiple of 0.05 inside 0..1, with two decimals; a value that is not a number gives 0. */
export function snapLevel(v: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  const s = Math.round(v / SOUND_LEVEL_STEP) * SOUND_LEVEL_STEP;
  return Number(Math.min(1, Math.max(0, s)).toFixed(2));
}

/** What comes out: 0 when muted or not audible, else the level (0.05..1; not a number counts as 1). */
export function heardLevel(c: SoundChoice, audible: boolean): number {
  if (c.muted || !audible) return 0;
  const v = typeof c.volume === "number" && Number.isFinite(c.volume) ? c.volume : 1;
  return Math.min(1, Math.max(SOUND_LEVEL_MIN, v));
}

export function soundIconOf(heard: number): SoundIconName {
  if (heard <= 0) return "volume-off";
  return heard < SOUND_ICON_HIGH_FROM ? "volume-down" : "volume-up";
}

export function levelText(heard: number): string {
  return Math.round(heard * 100) + "%";
}

/** The choice after the slider was put at `value`: 0 mutes and keeps the stored level; else unmuted at that level. */
export function choiceAtSlider(c: SoundChoice, value: number): SoundChoice {
  const s = snapLevel(value);
  if (s === 0) return { muted: true, volume: c.volume };
  return { muted: false, volume: s };
}

/** The choice after `steps` steps (+ louder) counted from the stored level (a muted control stands at 0). While the page's sound is
 *  still locked the heard level is 0, but a step starts from the STORED level (60 % then 65 %), so the choice is not lost. */
export function choiceAfterSteps(c: SoundChoice, _audible: boolean, steps: number): SoundChoice {
  if (steps === 0) return c;
  return choiceAtSlider(c, heardLevel(c, true) + steps * SOUND_LEVEL_STEP);
}

/** True: ignore this mute toggle (the choice is "sound on" and the unlock happened less than 400 ms ago). */
export function skipToggleAfterUnlock(muted: boolean, unlockedAtMs: number | null, nowMs: number): boolean {
  if (muted || unlockedAtMs === null) return false;
  const d = nowMs - unlockedAtMs;
  return d >= 0 && d < SOUND_UNLOCK_GUARD_MS;
}

/** Wheel steps from one wheel event; `carryPx` is what is left of earlier small events. Positive steps are louder. */
export function wheelLevelSteps(carryPx: number, e: { deltaX: number; deltaY: number; deltaMode: number }):
  { steps: number; carryPx: number } {
  if (e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return { steps: 0, carryPx };
  const px = e.deltaMode === 1 ? (-e.deltaY * SOUND_WHEEL_PX_PER_STEP) / 3
    : e.deltaMode === 2 ? -e.deltaY * SOUND_WHEEL_PX_PER_STEP : -e.deltaY;
  const carry = carryPx * px < 0 ? 0 : carryPx;
  let total = carry + px;
  const near = Math.round(total / SOUND_WHEEL_PX_PER_STEP) * SOUND_WHEEL_PX_PER_STEP;
  if (Math.abs(total - near) < 0.001) total = near;
  const n = Math.trunc(total / SOUND_WHEEL_PX_PER_STEP);
  if (Math.abs(n) > SOUND_WHEEL_MAX_STEPS) return { steps: n > 0 ? SOUND_WHEEL_MAX_STEPS : -SOUND_WHEEL_MAX_STEPS, carryPx: 0 };
  return { steps: n, carryPx: total - n * SOUND_WHEEL_PX_PER_STEP };
}

export function soundControlOpen(s: { hovered: boolean; focusVisibleInside: boolean; dragging: boolean;
  lingering: boolean; suppressed: boolean }): boolean {
  return s.dragging || (!s.suppressed && (s.hovered || s.focusVisibleInside || s.lingering));
}
