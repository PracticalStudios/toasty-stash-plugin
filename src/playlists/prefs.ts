/**
 * Per-server, per-browser conveniences of the playlists (the app's playlist_prefs.dart): the "last list used" (a tap on Save saves to it)
 * and the remembered ids of the tag, the root and Watch later (two small reads saved; discovery is by relation either way, so a rename never
 * breaks it). localStorage, every access in try/catch; without storage everything still works.
 * Keys: `toasty.playlists.last.<serverOrigin>` and `toasty.playlists.ids.<serverOrigin>` (the origin is the page's base address).
 */
import type { PlaylistIdStore, PlaylistIds } from "./types";

export interface PlaylistPrefs {
  /** The id of the list a tap on Save saves to; null = none (Watch later). */
  lastList(): string | null;
  setLastList(id: string | null): void;
  readonly ids: PlaylistIdStore;
}

/** The storage subset used (localStorage, or a fake in tests). */
export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function playlistKeys(origin: string): { last: string; ids: string } {
  return { last: "toasty.playlists.last." + origin, ids: "toasty.playlists.ids." + origin };
}

function browserStorage(): PrefsStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function createPlaylistPrefs(origin: string, storage: PrefsStorage | null = browserStorage()): PlaylistPrefs {
  const keys = playlistKeys(origin);
  const get = (k: string): string | null => {
    try { return storage ? storage.getItem(k) : null; } catch { return null; }
  };
  const set = (k: string, v: string | null): void => {
    try {
      if (!storage) return;
      if (v === null) storage.removeItem(k); else storage.setItem(k, v);
    } catch { /* storage full or blocked: the preference is lost, nothing else */ }
  };
  const ids: PlaylistIdStore = {
    read(): PlaylistIds | null {
      const raw = get(keys.ids);
      if (raw === null) return null;
      try {
        const o = JSON.parse(raw) as Record<string, unknown>;
        const s = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
        return { tagId: s(o.tagId), rootId: s(o.rootId), watchLaterId: s(o.watchLaterId) };
      } catch {
        return null;
      }
    },
    write(v: PlaylistIds): void {
      set(keys.ids, JSON.stringify(v));
    },
  };
  return {
    lastList: () => { const v = get(keys.last); return v === null || v === "" ? null : v; },
    setLastList: (id) => set(keys.last, id),
    ids,
  };
}
