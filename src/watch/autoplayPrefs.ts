// WATCH-04 (G-WATCH-025): the autoplay choice, kept in the plugin's own store beside the sound choice: the `reels_prefs` document's key
// `watch_autoplay` (a per-key edit saved at once, like the sound choice; the document has no schema for it, so it is read untyped).
// App: player_session_prefs.dart autoplayNext (default true; stored as the preference `autoplayNext`, :104-107).
import type { PrefsEditEntry, StoreChange, UserStore } from "../core/api";

export const WATCH_AUTOPLAY_KEY = "watch_autoplay";

/** The stored choice; true (on) when nothing is stored or the store cannot be read (the app's default, player_session_prefs.dart:17). */
export function readAutoplay(store: Pick<UserStore, "prefs">): boolean {
  try {
    const d = store.prefs("reels_prefs") as unknown as Readonly<Record<string, unknown>>;
    return d[WATCH_AUTOPLAY_KEY] !== false;
  } catch {
    return true;
  }
}

export function autoplayEdit(on: boolean, id: string, at: number): PrefsEditEntry {
  return { target: "prefs", doc: "reels_prefs", id, at, set: { [WATCH_AUTOPLAY_KEY]: on } };
}

export interface AutoplayState {
  get(): boolean;
  /** The user flipped the switch: kept now and saved. */
  set(on: boolean): void;
  subscribe(l: (on: boolean) => void): () => void;
}

/** The autoplay state over the store: reads what is stored (again when the store's first read lands), saves a change at once. */
export function createAutoplayState(store: Pick<UserStore, "prefs" | "status" | "subscribe" | "edit" | "newEditId">, nowMs: () => number): AutoplayState {
  let on = readAutoplay(store);
  let chosen = false;
  const ls = new Set<(on: boolean) => void>();
  const put = (v: boolean): void => { if (v === on) return; on = v; for (const l of [...ls]) l(on); };
  try {
    store.subscribe((ch: StoreChange) => {
      // The store's first read arrived after the page began: what is stored wins unless the user already chose on this page.
      if (!chosen && ch.kind === "status" && ch.status.phase !== "loading") put(readAutoplay(store));
    });
  } catch { /* a store that cannot be subscribed to keeps the value read at the start */ }
  return {
    get: () => on,
    set(v) {
      chosen = true;
      put(v);
      try { store.edit(autoplayEdit(v, store.newEditId(), nowMs()), { immediate: true }); } catch { /* the choice holds for this page */ }
    },
    subscribe(l) { ls.add(l); return () => { ls.delete(l); }; },
  };
}
