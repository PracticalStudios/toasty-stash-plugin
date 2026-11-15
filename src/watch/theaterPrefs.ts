// P5 (WATCH-PLAYER-DESKTOP-DESIGN.md 5): the theater choice, kept in the plugin's own store beside the autoplay and sound choices: the `reels_prefs`
// document's key `watch_theater` (a per-key edit saved at once; the document has no schema for it, so it is read untyped). Off by default.
import type { PrefsEditEntry, StoreChange, UserStore } from "../core/api";
import type { AutoplayState } from "./autoplayPrefs";

export const WATCH_THEATER_KEY = "watch_theater";

/** The stored choice; false (off) when nothing is stored or the store cannot be read. */
export function readTheater(store: Pick<UserStore, "prefs">): boolean {
  try {
    const d = store.prefs("reels_prefs") as unknown as Readonly<Record<string, unknown>>;
    return d[WATCH_THEATER_KEY] === true;
  } catch {
    return false;
  }
}

export function theaterEdit(on: boolean, id: string, at: number): PrefsEditEntry {
  return { target: "prefs", doc: "reels_prefs", id, at, set: { [WATCH_THEATER_KEY]: on } };
}

/** The same shape as the autoplay state (get, set, subscribe). */
export type TheaterState = AutoplayState;

export function createTheaterState(store: Pick<UserStore, "prefs" | "status" | "subscribe" | "edit" | "newEditId">, nowMs: () => number): TheaterState {
  let on = readTheater(store);
  let chosen = false;
  const ls = new Set<(on: boolean) => void>();
  const put = (v: boolean): void => { if (v === on) return; on = v; for (const l of [...ls]) l(on); };
  try {
    store.subscribe((ch: StoreChange) => {
      if (!chosen && ch.kind === "status" && ch.status.phase !== "loading") put(readTheater(store));
    });
  } catch { /* a store that cannot be subscribed to keeps the value read at the start */ }
  return {
    get: () => on,
    set(v) {
      chosen = true;
      put(v);
      try { store.edit(theaterEdit(v, store.newEditId(), nowMs()), { immediate: true }); } catch { /* the choice holds for this page */ }
    },
    subscribe(l) { ls.add(l); return () => { ls.delete(l); }; },
  };
}
