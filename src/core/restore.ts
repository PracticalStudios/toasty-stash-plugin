/**
 * RT-01: a list's place to return to (Back to a list, a reload), kept per device in Platform.kv (localStorage in the
 * browser: shared by the tabs of this browser profile, so two tabs using one listId share one slot; screens choose
 * listIds that include what makes the list one list, e.g. "feed:<sort>:<filter>").
 * `take` removes what it reads, so a place is used once. Anything stored that is not a valid place reads as none.
 */

import type { Platform } from "../core/api";
import type { ListPlace, ListRestore } from "../shell/api";

const PREFIX = "toasty.listPlace.";

export function createListRestore(kv: Platform["kv"]): ListRestore {
  const keyOf = (listId: string) => PREFIX + listId;
  return {
    save(listId, place) {
      if (!Number.isInteger(place.index) || place.index < 0) return;
      const v: ListPlace = { index: place.index, key: place.key ?? null };
      try {
        kv.setString(keyOf(listId), JSON.stringify(v));
      } catch {
        /* storage full or blocked: a lost place is not an error */
      }
    },
    take(listId) {
      let raw: string | null = null;
      try {
        raw = kv.getString(keyOf(listId));
        if (raw === null) return null;
        kv.remove(keyOf(listId));
      } catch {
        return null;
      }
      try {
        const p = JSON.parse(raw) as unknown;
        if (!p || typeof p !== "object") return null;
        const r = p as Record<string, unknown>;
        if (typeof r.index !== "number" || !Number.isInteger(r.index) || r.index < 0) return null;
        if (r.key !== null && typeof r.key !== "string") return null;
        return { index: r.index, key: r.key };
      } catch {
        return null;
      }
    },
  };
}
