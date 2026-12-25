/**
 * SG-01 stored.ts: the earlier searches and the recently opened scenes, kept in the plugin's OWN store (the user store of
 * src/core/store.ts: the `home_prefs` document's keys `search_history` and `search_recent`, per-key edits, like `watch_theater` in
 * `reels_prefs`). Nothing is written to Stash (not its settings, not its Custom CSS). "Delete all data" removes the document and every
 * queued edit older than the delete (store.ts adoptEpoch: reason "deleted" clears the queue), so these lists go with everything else.
 *
 * Rules:
 *  T1 A stored value that is damaged (null, a number, a huge text, a list of junk) reads as empty (rules.ts readHistory / readRecent).
 *  T2 A save is made from the list as it is NOW in the store's view, and only when the store has read its documents (phase "ready").
 *     A per-key edit replaces the whole list, so saving from a list that was not read yet would overwrite the stored one. While the
 *     store is still reading the saves wait (at most 20 of them, oldest dropped) and run when it is ready; after a failed read
 *     (phase "read_failed") they are dropped: nothing is written over a document that could not be read (store.ts IX-186).
 *  T3 Twenty earlier searches and twenty scenes at most (the app's numbers), newest first.
 */
import type { PrefsEditEntry, StoreChange, UserStore } from "../../core/api";
import { SEARCH_HISTORY_KEY, SEARCH_RECENT_KEY, readHistory, readRecent, recentForStore, withRecentScene, withSearch } from "./rules";
import type { RecentScene } from "./rules";

export type StoredStore = Pick<UserStore, "prefs" | "status" | "subscribe" | "edit" | "newEditId">;

export interface StoredSearch {
  history(): string[];
  recent(): RecentScene[];
  /** Records a text as the newest earlier search (the app: search_history.dart add). */
  addSearch(text: string): void;
  /** Takes one earlier search out (the app: search_history.dart remove; equal text ignoring case). */
  removeSearch(text: string): void;
  /** Forgets every earlier search (the app: search_history.dart clear). */
  clearSearches(): void;
  /** Records a scene as the newest opened one (the app: recent_scenes.dart record). */
  addScene(scene: RecentScene): void;
  /** Called when the stored lists may have changed (loaded, another tab, our own save). */
  subscribe(l: () => void): () => void;
}

const WAITING_MAX = 20;

function docOf(store: StoredStore): Readonly<Record<string, unknown>> {
  try {
    const d: unknown = store.prefs("home_prefs");
    // T1: a missing, null or non-object document reads as empty
    return typeof d === "object" && d !== null && !Array.isArray(d) ? (d as Readonly<Record<string, unknown>>) : {};
  } catch {
    return {};
  }
}

function phaseOf(store: StoredStore): string {
  try { return store.status().phase; } catch { return "read_failed"; }
}

export function createStoredSearch(store: StoredStore, nowMs: () => number): StoredSearch {
  const listeners = new Set<() => void>();
  const waiting: Array<() => void> = [];
  const save = (key: string, value: unknown): void => {
    const e: PrefsEditEntry = { target: "prefs", doc: "home_prefs", set: { [key]: value }, id: store.newEditId(), at: nowMs() };
    try { store.edit(e); } catch { /* the list stays as it was */ }
  };
  /** Settings > Search > Remember searches (home_prefs `ui_search_history`, settings/prefs.ts): only an explicit false stops the saving. */
  const remembering = (): boolean => docOf(store)["ui_search_history"] !== false;
  const history = (): string[] => readHistory(docOf(store)[SEARCH_HISTORY_KEY]);
  const recent = (): RecentScene[] => readRecent(docOf(store)[SEARCH_RECENT_KEY]);
  const later = (fn: () => void): void => {
    const ph = phaseOf(store);
    if (ph === "ready") { fn(); return; }
    if (ph !== "loading") return; // T2: a failed read writes nothing
    waiting.push(fn);
    if (waiting.length > WAITING_MAX) waiting.shift();
  };
  try {
    store.subscribe((c: StoreChange) => {
      if (c.kind === "status" && c.status.phase !== "loading") {
        const run = waiting.splice(0);
        if (c.status.phase === "ready") for (const fn of run) fn();
      }
      if ((c.kind === "prefs" && c.doc === "home_prefs") || c.kind === "status") for (const l of [...listeners]) l();
    });
  } catch { /* a store that cannot be listened to is read when asked */ }
  return {
    history,
    recent,
    addSearch(text) {
      if (!remembering()) return;
      later(() => {
        if (!remembering()) return;
        const cur = history();
        const next = withSearch(cur, text);
        if (next.length === cur.length && next.every((x, i) => x === cur[i])) return;
        save(SEARCH_HISTORY_KEY, next);
      });
    },
    removeSearch(text) {
      later(() => {
        const cur = history();
        const lower = text.trim().toLowerCase();
        const next = cur.filter((h) => h.toLowerCase() !== lower);
        if (next.length !== cur.length) save(SEARCH_HISTORY_KEY, next);
      });
    },
    clearSearches() {
      later(() => { if (history().length > 0) save(SEARCH_HISTORY_KEY, []); });
    },
    addScene(scene) {
      // a scene without an id or a title is ignored before anything is sent (rules.ts withRecentScene)
      if (scene.id === "" || scene.title.trim() === "") return;
      if (!remembering()) return;
      later(() => {
        if (!remembering()) return;
        const cur = recentForStore(recent());
        const next = recentForStore(withRecentScene(recent(), scene));
        if (JSON.stringify(cur) === JSON.stringify(next)) return; // nothing would change: no edit
        save(SEARCH_RECENT_KEY, next);
      });
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}
