/**
 * PL-03: the sound rule (interface: api.ts SoundState; app: reels_prefs reels_muted / reels_volume, R-070, R-071;
 * component C-W04; research/04-browser-video-rules.md).
 *
 * Browsers refuse audible play() until the user has acted on the page (and each browser decides on its own what that
 * means). A refused start is never an error: the element starts muted, `blocked` turns true (the UI shows the hint),
 * and the first user action (noteUserGesture) unlocks and clears `blocked`; every subscriber (the pool) is told and
 * unmutes the current element. What each browser did was measured in the PL-03 notes.
 *
 * Rules (each is tested through the public functions only):
 *  S1  volume is clamped to 0.05..1; a NaN or non-number is ignored. Initial values are clamped the same way.
 *  S2  persist() is called with {muted, volume} after every real change (never for a no-op, never for the initial
 *      values). A throwing persist is logged (platform.log.warn) and never reaches the caller.
 *  S3  subscribers are told after every real change; a throwing subscriber is logged and skipped.
 *  S4  unlocked starts false; noteUserGesture() sets it, clears `blocked` and tells subscribers; once unlocked and not
 *      blocked, further calls do nothing.
 *  S5  tryPlay(el) never rejects. "playing": started as wanted. "blocked": the user wants sound (not muted) but the
 *      element had to play muted (the pool had muted it because not unlocked, or the browser refused): `blocked` =
 *      true. "failed": the play did not start even muted, or an AbortError (the load was replaced).
 *  S6  setMuted(true) clears `blocked` (the user chose silence; nothing is being refused).
 *  S7  bindUserGesture(target, sound): the first TRUSTED pointerdown / mousedown / keydown (not Escape or a lone
 *      modifier key) / touchend / click on `target` calls sound.noteUserGesture() and removes the listeners.
 */
import type { Platform, Unsubscribe } from "../core/api";
import type { SoundState, SoundStateView } from "./api";

export const MIN_VOLUME = 0.05;
export const MAX_VOLUME = 1;

function clampVolume(v: unknown, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(MAX_VOLUME, Math.max(MIN_VOLUME, v));
}

function errName(err: unknown): string {
  return err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
}

export function createSoundState(deps: {
  platform: Platform;
  initial: { muted: boolean; volume: number };
  persist: (v: { muted: boolean; volume: number }) => void;
}): SoundState {
  const { platform, persist } = deps;
  const log = platform.log;
  let muted = deps.initial.muted === true;
  let volume = clampVolume(deps.initial.volume, MAX_VOLUME);
  let unlocked = false;
  let blocked = false;
  const listeners = new Set<(v: SoundStateView) => void>();

  const view = (): SoundStateView => ({ muted, volume, unlocked, blocked });

  function tell(): void {
    const v = view();
    for (const l of [...listeners]) {
      try {
        l(v);
      } catch (err) {
        log.warn("[toasty] sound listener threw", err instanceof Error ? err.message : String(err));
      }
    }
  }

  function save(): void {
    try {
      persist({ muted, volume });
    } catch (err) {
      log.warn("[toasty] sound preference was not saved", err instanceof Error ? err.message : String(err));
    }
  }

  /** play() that never throws synchronously and also copes with a browser that returns nothing. */
  function rawPlay(el: HTMLVideoElement): Promise<void> {
    try {
      const r = el.play() as Promise<void> | undefined;
      return r && typeof r.then === "function" ? r : Promise.resolve();
    } catch (err) {
      return Promise.reject(err);
    }
  }

  return {
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setMuted(m) {
      const next = m === true;
      const clears = next && blocked;
      if (next === muted && !clears) return;
      const changed = next !== muted;
      muted = next;
      if (next) blocked = false;
      if (changed) save();
      tell();
    },
    setVolume(v) {
      const next = clampVolume(v, volume);
      if (next === volume) return;
      volume = next;
      save();
      tell();
    },
    noteUserGesture() {
      if (unlocked && !blocked) return;
      unlocked = true;
      blocked = false;
      tell();
    },
    async tryPlay(el) {
      try {
        const wantSound = !muted && volume > 0;
        const finishMuted = async (): Promise<"playing" | "blocked" | "failed"> => {
          el.muted = true;
          try {
            await rawPlay(el);
          } catch (err) {
            const name = errName(err);
            if (name !== "AbortError") log.warn("[toasty] muted play did not start", { name });
            return "failed";
          }
          if (wantSound) {
            if (!blocked) {
              blocked = true;
              tell();
            }
            return "blocked";
          }
          return "playing";
        };
        if (el.muted === true) return await finishMuted();
        try {
          await rawPlay(el);
        } catch (err) {
          const name = errName(err);
          if (name === "NotAllowedError") return await finishMuted();
          if (name !== "AbortError") log.warn("[toasty] play did not start", { name });
          return "failed";
        }
        if (blocked) {
          blocked = false;
          tell();
        }
        return "playing";
      } catch (err) {
        log.warn("[toasty] tryPlay failed", err instanceof Error ? err.message : String(err));
        return "failed";
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The user-gesture listener (one of the two page-level listeners of this piece; a test passes its own target).
// ---------------------------------------------------------------------------------------------------------------------

export interface GestureTarget {
  addEventListener(type: string, listener: (e: Event) => void, options?: unknown): void;
  removeEventListener(type: string, listener: (e: Event) => void, options?: unknown): void;
}
const GESTURE_EVENTS = ["pointerdown", "mousedown", "keydown", "touchend", "click"] as const;
const NON_GESTURE_KEYS = new Set(["Escape", "Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

/** S7. Returns the function that removes the listeners (the first gesture calls it too). */
export function bindUserGesture(target: GestureTarget, sound: Pick<SoundState, "noteUserGesture">): Unsubscribe {
  let done = false;
  const handler = (e: Event): void => {
    if (done) return;
    if (e.isTrusted === false) return; // a script's synthetic event does not unlock the browser either
    if (e.type === "keydown" && NON_GESTURE_KEYS.has((e as KeyboardEvent).key)) return;
    stop();
    sound.noteUserGesture();
  };
  function stop(): void {
    if (done) return;
    done = true;
    for (const t of GESTURE_EVENTS) target.removeEventListener(t, handler, true);
  }
  for (const t of GESTURE_EVENTS) target.addEventListener(t, handler, true);
  return stop;
}
