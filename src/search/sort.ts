/**
 * The sort of the search results page (app: lib/features/search/domain/search_rank.dart searchNewestFirst; the Sort pill of
 * ui/search_kind_list.dart). Pure leaf: no React, no PluginApi, no strings. Used by the page, the controller, the source and the
 * watch page's Up next of a search list (src/watch/searchList.ts); it is NOT part of the start-up files.
 *
 * The pick rides in the page's address, `?q=<words>&sort=<key>&dir=<asc|desc>` and `&seed=<n>` for Random, so Back, a reload and a
 * copied link keep it; an address without `sort` is the default, newest first (the app keeps no search sort memory: a new search
 * starts newest first).
 */

export interface SearchSortPick {
  /** Stash's sort key ("date", "title", "random", ...). */
  readonly key: string;
  readonly direction: "asc" | "desc";
  /** Random only: the seed that makes one order across pages; null for every other key. */
  readonly seed: number | null;
}

/** Newest first: date, descending (search_rank.dart:97). */
export const SEARCH_DEFAULT_SORT: SearchSortPick = { key: "date", direction: "desc", seed: null };

export function isDefaultSearchSort(p: SearchSortPick): boolean {
  return p.key === SEARCH_DEFAULT_SORT.key && p.direction === SEARCH_DEFAULT_SORT.direction;
}

export function sameSearchSort(a: SearchSortPick, b: SearchSortPick): boolean {
  return a.key === b.key && a.direction === b.direction && a.seed === b.seed;
}

/** The `sort` string sent to Stash: `random_<seed>` for a seeded Random, else the key. */
export function searchSortWire(p: SearchSortPick): string {
  return p.key === "random" && p.seed !== null ? "random_" + p.seed : p.key;
}

/** A new seed for a Random pick (a whole number of 1 or more). */
export function newSearchSeed(): number {
  return 1 + Math.floor(Math.random() * 999_999_998);
}

/** A pick with its seed settled: Random gets `seed` (or a new one), every other key none. */
export function settledSearchSort(p: { readonly key: string; readonly direction: "asc" | "desc" }, seed?: number | null): SearchSortPick {
  if (p.key !== "random") return { key: p.key, direction: p.direction, seed: null };
  return { key: "random", direction: p.direction, seed: seed ?? newSearchSeed() };
}

/** Reads the pick of an address's query string (`sort`, `dir`, `seed`); null when the address names no usable sort. Never throws. */
export function searchSortOfQuery(params: URLSearchParams): SearchSortPick | null {
  const key = (params.get("sort") ?? "").trim();
  if (!/^[a-z_]{1,40}$/.test(key) || key.startsWith("random_")) return null;
  const direction = params.get("dir") === "asc" ? "asc" : "desc";
  if (key === "random") {
    const raw = params.get("seed");
    const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
    return { key, direction, seed: Number.isInteger(n) && n >= 1 ? n : newSearchSeed() };
  }
  return { key, direction, seed: null };
}

/** The pick of a `location.search` string; null when absent or unreadable. */
export function searchSortOf(search: string): SearchSortPick | null {
  try {
    return searchSortOfQuery(new URLSearchParams(search));
  } catch {
    return null;
  }
}

/** Writes the pick into a query: nothing for the default (so the address stays `?q=<words>`), else `sort`, `dir`, and `seed` for Random. */
export function setSearchSortParams(params: URLSearchParams, p: SearchSortPick): void {
  params.delete("sort");
  params.delete("dir");
  params.delete("seed");
  if (isDefaultSearchSort(p)) return;
  params.set("sort", p.key);
  params.set("dir", p.direction);
  if (p.key === "random" && p.seed !== null) params.set("seed", String(p.seed));
}
