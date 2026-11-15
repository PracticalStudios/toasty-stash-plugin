// FEED PAGER (P3): the details of the videos next to the shown one are read ahead and the last few kept, so a move to the next
// or the previous video (or back) asks the server for nothing (app: player_pager.dart:124 detailCache 8 and the warm neighbours).
// Pure: the reader is given. A failed read is not kept (a later move asks again).
import type { Result } from "../core/api";
import { PAGER_DETAIL_CACHE } from "./list";

export interface DetailCache<T> {
  /** The read of `id`: the kept one, else a new one (which is kept when it succeeds). */
  get(id: string): Promise<Result<T | null>>;
  /** Reads `id` ahead (no-op when kept or running). */
  warm(id: string): void;
  /** How many reads are kept. */
  size(): number;
}

export function createDetailCache<T>(read: (id: string) => Promise<Result<T | null>>, max: number = PAGER_DETAIL_CACHE): DetailCache<T> {
  const kept = new Map<string, Promise<Result<T | null>>>();
  const get = (id: string): Promise<Result<T | null>> => {
    const had = kept.get(id);
    if (had !== undefined) {
      kept.delete(id);
      kept.set(id, had); // most recently used last
      return had;
    }
    const p = read(id);
    kept.set(id, p);
    void p.then((r) => { if (!r.ok && kept.get(id) === p) kept.delete(id); }, () => { if (kept.get(id) === p) kept.delete(id); });
    while (kept.size > max) {
      const oldest = kept.keys().next().value as string;
      kept.delete(oldest);
    }
    return p;
  };
  return {
    get,
    warm(id) { if (!kept.has(id)) void get(id); },
    size: () => kept.size,
  };
}
