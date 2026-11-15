// WATCH-02A: a tiny fan-out of the stage's events, so the controls layer follows the stage without re-rendering the page on
// every time update. The page makes one bus, feeds it from the stage's `onEvent` and hands it to the controls.
import type { WatchStageEvent } from "./Stage";

export interface WatchBus {
  emit(e: WatchStageEvent): void;
  subscribe(listener: (e: WatchStageEvent) => void): () => void;
}

export function createWatchBus(): WatchBus {
  const listeners = new Set<(e: WatchStageEvent) => void>();
  return {
    emit(e) {
      for (const l of [...listeners]) {
        try { l(e); } catch { /* a listener never breaks the others */ }
      }
    },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
  };
}
