/**
 * Home chip sort, Q5 B of the decision page: a chip's sort pick is remembered per chip, in this browser only (localStorage);
 * it never reaches Stash and never touches Browse's own sort memory. A chip is known by its row's stable identity
 * (rows.ts ResolvedHomeRow.memoryKey: kind, stored sort, text, filter, saved filter; not its position, so removing, adding or moving other
 * rows keeps the pick), so editing a row in Stash or in Customize
 * rows makes it a new chip with its stored sort. "Reset to default" removes the record. Every access is guarded: storage may
 * be blocked or full, and Home then simply forgets between visits.
 */
import type { HomeSortPick } from "./sortCatalog";

export const HOME_SORT_MEMORY_KEY = "toasty.home.sorts.v1";

function readAll(): Record<string, unknown> {
  try {
    const raw = window.localStorage.getItem(HOME_SORT_MEMORY_KEY);
    if (raw === null) return {};
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function pickOf(v: unknown): HomeSortPick | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as { k?: unknown; d?: unknown };
  if (typeof o.k !== "string" || o.k === "") return null;
  return { key: o.k, direction: o.d === "asc" ? "asc" : "desc" };
}

/** The remembered picks of the given chip identities (one read of the store). `accepts` (when given) turns a pick down for a chip that
 *  no longer allows it (a remembered For you pick on a row that does not offer it): that pick is left out. */
export function readSortMemory(stableKeys: ReadonlyArray<string>,
  accepts?: (stableKey: string, pick: HomeSortPick) => boolean): ReadonlyMap<string, HomeSortPick> {
  const all = readAll();
  const out = new Map<string, HomeSortPick>();
  for (const k of stableKeys) {
    if (!Object.prototype.hasOwnProperty.call(all, k)) continue;
    const p = pickOf(all[k]);
    if (p !== null && (accepts === undefined || accepts(k, p))) out.set(k, p);
  }
  return out;
}

/** Called when the front page was read. A pick kept under an older key (`legacy`, the row's key with its position in front) moves to the
 *  row's `key`; with `prune`, every entry that belongs to no row any more is dropped. One write, only when something changed. */
export function reconcileSortMemory(rows: ReadonlyArray<{ readonly key: string; readonly legacy: string }>, prune: boolean): void {
  try {
    const all = readAll();
    const next: Record<string, unknown> = {};
    const liveKeys = new Set<string>();
    const byLegacy = new Map<string, string>();
    for (const r of rows) { liveKeys.add(r.key); byLegacy.set(r.legacy, r.key); }
    let changed = false;
    for (const k of Object.keys(all)) {
      const moved = byLegacy.get(k);
      if (moved !== undefined) {
        changed = true;
        if (!Object.prototype.hasOwnProperty.call(all, moved)) next[moved] = all[k];
      } else if (prune && !liveKeys.has(k)) changed = true;
      else next[k] = all[k];
    }
    if (changed) window.localStorage.setItem(HOME_SORT_MEMORY_KEY, JSON.stringify(next));
  } catch { /* blocked or full: nothing moves */ }
}

/** Remembers a pick for a chip identity, or forgets it (null). */
export function writeSortMemory(stableKey: string, pick: HomeSortPick | null): void {
  try {
    const all = readAll();
    if (pick === null) delete all[stableKey];
    else all[stableKey] = { k: pick.key, d: pick.direction };
    window.localStorage.setItem(HOME_SORT_MEMORY_KEY, JSON.stringify(all));
  } catch { /* blocked or full: the pick lasts for this visit only */ }
}
