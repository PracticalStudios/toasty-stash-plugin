/**
 * PL-03: the quiet retry and the endless-load rule (app: reels_players_retry.dart _scheduleRetry / _endRetry;
 * player/domain/stream_fallback.dart quietRetryDelays, quietRetryLimit; decision D150).
 * Times come only from Platform.scheduler.
 *
 * Rules:
 *  Q1  delays before try number n+1 (n tries done): 5, 15, 30, 60 s, then 60 s every time.
 *  Q2  at most 10 tries per slot: schedule() does nothing once 10 tries have run (the "endless load" ends; the reel
 *      keeps its loading look and a swipe back opens it again, R-160, which is the pool's job).
 *  Q3  schedule(slot, fn) replaces a timer already waiting for that slot (one timer per slot). The try is counted when
 *      the timer FIRES (as the app does), then fn runs once; a throwing fn is logged, not rethrown.
 *  Q4  reset(slot): cancel the timer and set the count to 0 (the reel played, _endRetry).
 *  Q5  cancel(slot): cancel the timer only; the count stays.
 *  Q6  cancelAll(): cancel every timer and zero every count (the whole pool was cleared; slots get new scenes).
 */
import type { Platform } from "../core/api";
import type { QuietRetry } from "./api";

export const QUIET_RETRY_DELAYS_MS: ReadonlyArray<number> = [5000, 15000, 30000, 60000];
export const QUIET_RETRY_LIMIT = 10;

export function quietRetryDelayMs(done: number): number {
  const i = Math.min(Math.max(0, Math.floor(done)), QUIET_RETRY_DELAYS_MS.length - 1);
  return QUIET_RETRY_DELAYS_MS[i]!;
}

export function createQuietRetry(platform: Platform): QuietRetry {
  const timers = new Map<number, number>();
  const tries = new Map<number, number>();

  /** R2-N2: slots whose timer fired while the tab was hidden: the try waits (uncounted) for the tab to be shown; the value removes the listener. */
  const waits = new Map<number, () => void>();
  const isHidden = (): boolean => typeof document !== "undefined" && document.visibilityState === "hidden";

  function stop(slot: number): void {
    const h = timers.get(slot);
    if (h !== undefined) {
      platform.scheduler.clearTimeout(h);
      timers.delete(slot);
    }
    const w = waits.get(slot);
    if (w !== undefined) {
      waits.delete(slot);
      w();
    }
  }

  return {
    schedule(slot, attempt) {
      stop(slot);
      const done = tries.get(slot) ?? 0;
      if (done >= QUIET_RETRY_LIMIT) return false;
      const handle = platform.scheduler.setTimeout(() => {
        if (timers.get(slot) !== handle) return;
        timers.delete(slot);
        const fire = (): void => {
          tries.set(slot, (tries.get(slot) ?? 0) + 1);
          try {
            attempt();
          } catch (err) {
            platform.log.warn("[toasty] quiet retry attempt threw", err instanceof Error ? err.message : String(err));
          }
        };
        if (!isHidden()) {
          fire();
          return;
        }
        // R2-N2: no request while the tab is hidden: the try runs (and is counted) when the tab is shown again.
        const onShow = (): void => {
          if (isHidden()) return;
          document.removeEventListener("visibilitychange", onShow);
          if (waits.get(slot) !== release) return;
          waits.delete(slot);
          fire();
        };
        const release = (): void => document.removeEventListener("visibilitychange", onShow);
        waits.set(slot, release);
        document.addEventListener("visibilitychange", onShow);
      }, quietRetryDelayMs(done));
      timers.set(slot, handle);
      return true;
    },
    reset(slot) {
      stop(slot);
      tries.delete(slot);
    },
    cancel(slot) {
      stop(slot);
    },
    cancelAll() {
      for (const slot of [...timers.keys(), ...waits.keys()]) stop(slot);
      tries.clear();
    },
  };
}
