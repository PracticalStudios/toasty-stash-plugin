/**
 * What this tab knows of which playlists each video is in (the app's PlaylistMembership): one store shared by every Save button, so a save
 * made anywhere in the tab changes every button at once. A video not in the map is "unknown" (the button then asks the server, or shows the
 * card's own group links); a Set of ids once known. It only holds what a read or a write of this tab told it; it can lag another client until
 * the next read.
 */
export type MembershipListener = () => void;

export interface MembershipStore {
  /** Known playlist ids of the video, or null when not read yet. */
  get(sceneId: string): ReadonlySet<string> | null;
  /** True when the video is known to be in at least one playlist. */
  isSaved(sceneId: string): boolean;
  set(sceneId: string, listIds: Iterable<string>): void;
  add(sceneId: string, listId: string): void;
  remove(sceneId: string, listId: string): void;
  /** A playlist was deleted: take it out of every video. */
  forgetList(listId: string): void;
  clear(): void;
  /** A counter that grows on every change (a React external-store snapshot). */
  version(): number;
  subscribe(l: MembershipListener): () => void;
}

export function createMembershipStore(): MembershipStore {
  const map = new Map<string, Set<string>>();
  const listeners = new Set<MembershipListener>();
  let v = 0;
  const bump = (): void => {
    v++;
    for (const l of Array.from(listeners)) {
      try { l(); } catch { /* a listener must not stop the others */ }
    }
  };
  return {
    get: (id) => map.get(id) ?? null,
    isSaved: (id) => (map.get(id)?.size ?? 0) > 0,
    set(id, ids) {
      const next = new Set(ids);
      const cur = map.get(id);
      if (cur && cur.size === next.size && Array.from(next).every((x) => cur.has(x))) return;
      map.set(id, next);
      bump();
    },
    add(id, listId) {
      const cur = map.get(id);
      if (cur && cur.has(listId)) return;
      map.set(id, new Set(cur ?? []).add(listId));
      bump();
    },
    remove(id, listId) {
      const cur = map.get(id);
      if (!cur || !cur.has(listId)) return;
      const n = new Set(cur);
      n.delete(listId);
      map.set(id, n);
      bump();
    },
    forgetList(listId) {
      let changed = false;
      for (const [id, s] of map) {
        if (s.has(listId)) {
          const n = new Set(s);
          n.delete(listId);
          map.set(id, n);
          changed = true;
        }
      }
      if (changed) bump();
    },
    clear() { if (map.size > 0) { map.clear(); bump(); } },
    version: () => v,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}
