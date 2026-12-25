/**
 * Covers and counts of playlists (the app's playlist_state.dart:40-62): the cover of a playlist is the picture of its most recently added
 * video (the highest number). Page 1 of size 1 gives the count; the last page of size 1 gives the cover. Kept in memory per tab; a write that
 * touched a playlist refreshes that playlist's entry.
 */
import type { GqlClient, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import { scenesOf } from "./layout";

export interface PlaylistCover {
  readonly count: number;
  /** The screenshot address of the newest video, or null when the playlist is empty or the video has none. */
  readonly picture: string | null;
}

export interface CoverCache {
  /** The cached cover, or null when not read yet. */
  peek(listId: string): PlaylistCover | null;
  /** Reads (or re-reads when `force`) one playlist's cover. */
  load(listId: string, force?: boolean): Promise<Result<PlaylistCover>>;
  invalidate(listId: string): void;
  clear(): void;
  subscribe(l: () => void): () => void;
}

export function createCoverCache(gql: GqlClient): CoverCache {
  const cache = new Map<string, PlaylistCover>();
  const inflight = new Map<string, Promise<Result<PlaylistCover>>>();
  const listeners = new Set<() => void>();
  const tell = (): void => { for (const l of Array.from(listeners)) { try { l(); } catch { /* ignore */ } } };
  async function read(listId: string): Promise<Result<PlaylistCover>> {
    const first = await scenesOf(gql, listId, 1, 1);
    if (!first.ok) return fail(first.error);
    const count = first.value.count;
    if (count === 0) return ok({ count: 0, picture: null });
    const last = count === 1 ? first : await scenesOf(gql, listId, count, 1);
    if (!last.ok) return fail(last.error);
    return ok({ count, picture: last.value.scenes[0]?.paths?.screenshot ?? null });
  }
  return {
    peek: (id) => cache.get(id) ?? null,
    load(listId, force = false) {
      const hit = cache.get(listId);
      if (hit && !force) return Promise.resolve(ok(hit));
      const pending = inflight.get(listId);
      if (pending) return pending;
      const p = read(listId).then((r) => {
        inflight.delete(listId);
        if (r.ok) { cache.set(listId, r.value); tell(); }
        return r;
      });
      inflight.set(listId, p);
      return p;
    },
    invalidate(id) { cache.delete(id); },
    clear() { cache.clear(); },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}
