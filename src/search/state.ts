/**
 * SR-01 state.ts: the pure rules of search (no React, no PluginApi, no I/O, no timers).
 * Interface: src/search/api.ts (re-exports everything exported here that the field and the page call).
 * App: lib/features/search/domain/search_rank.dart (name ranking, top pick, the scene filters), state/search_controller.dart
 * (minimum characters), settings_catalog_app.dart:294 (minimum 2). Gap rows G-SHELL-004, 005, 006, 011, 027.
 *
 * Addresses are built under the page's base (DATA-CONTRACT rule 1) the way src/home/itemOpen.ts and src/watch/address.ts do:
 * the relative path is resolved against `baseHref` (default document.baseURI) and the result is path + query + hash.
 */
import { SEARCH_MIN_CHARS, searchHref, searchRouteOf, underBase } from "./address";
import type { SearchEntity, SearchEntityKind, SearchRoute } from "./api";

// The address rules (searchRouteOf, searchHref) and the minimum live in ./address (the start-up script needs only those; see there).
export { SEARCH_MIN_CHARS, searchHref, searchRouteOf };
export { SEARCH_NAME_READ_SIZE, SEARCH_PAGE_SIZE, SEARCH_TOP_SCENES_SHOWN, searchEntityCriterion, searchNameFind, searchScenesWithFilter, searchTextFind, searchUnionFilter,
  searchUnionFind, SEARCH_SCENE_SORT } from "./finds";

// =====================================================================================================================
// Constants
// =====================================================================================================================

/** The first page has been loading this long: the stalled line (search_state.dart:42, 4 s). */
export const SEARCH_STALL_MS = 4000;
/** The kinds of the links row, in order (DATA-CONTRACT "Search (item 10)"; Stash 0.31.1 routes). Scenes are the results page
 *  itself. "markers" is Stash's /scenes/markers (G-SHELL-011). */
export const SEARCH_LINK_KINDS = ["performers", "studios", "tags", "galleries", "images", "groups", "markers"] as const;
export type SearchLinkKind = (typeof SEARCH_LINK_KINDS)[number];
/** The kinds whose names can lead to scenes, in tie-break order (search_rank.dart:19-24). */
export const SEARCH_ENTITY_KINDS: ReadonlyArray<SearchEntityKind> = ["performer", "studio", "tag", "group"];

const LIST_PATH: Readonly<Record<SearchLinkKind, string>> = {
  performers: "performers", studios: "studios", tags: "tags", galleries: "galleries", images: "images", groups: "groups",
  markers: "scenes/markers",
};

// =====================================================================================================================
// The address (G-SHELL-027, B16)
// =====================================================================================================================

/** Stash's own list page of a kind with the words filled in (`?q=`, the way its list pages read them):
 *  `<base>performers?q=...`; markers: `<base>scenes/markers?q=...`. An empty q gives the list without a query. */
export function stashListHref(kind: SearchLinkKind, q: string, baseHref?: string): string {
  const t = q.trim();
  return underBase(LIST_PATH[kind] + (t === "" ? "" : "?q=" + encodeURIComponent(t)), baseHref);
}

// =====================================================================================================================
// The minimum (G-SHELL-006)
// =====================================================================================================================

/** True when `text` (trimmed) is long enough to search (search_controller.dart:123, 279). Counts UTF-16 units as Dart's
 *  String.length does. */
export function searchLongEnough(text: string): boolean {
  return text.trim().length >= SEARCH_MIN_CHARS;
}

// =====================================================================================================================
// Names to scenes (G-SHELL-004; search_rank.dart:26-74)
// =====================================================================================================================

/** How well `name` matches `q`, ignoring case: 0 the same name, 1 the name starts with it, 2 a later word of the name starts
 *  with it; null otherwise (search_rank.dart:29-39). Words split at white space and - _ . , & / */
export function searchNameRank(name: string, q: string): number | null {
  const n = name.trim().toLowerCase();
  const t = q.trim().toLowerCase();
  if (t === "" || n === "") return null;
  if (n === t) return 0;
  if (n.startsWith(t)) return 1;
  for (const w of n.split(/[\s\-_.,&/]+/).slice(1)) {
    if (w.startsWith(t)) return 2;
  }
  return null;
}

/** The top result among the performer, studio, tag and group answers: the best name match; ties go to SEARCH_ENTITY_KINDS
 *  order, then the server's order. null when no name matches (search_rank.dart:61-74). */
export function searchTopPick(byKind: Partial<Readonly<Record<SearchEntityKind, ReadonlyArray<SearchEntity>>>>, q: string):
  SearchEntity | null {
  let best: SearchEntity | null = null;
  let bestRank = 3;
  for (const k of SEARCH_ENTITY_KINDS) {
    for (const it of byKind[k] ?? []) {
      const r = searchNameRank(it.name, q);
      if (r !== null && r < bestRank) {
        best = it;
        bestRank = r;
      }
    }
  }
  return best;
}

/** `items` with the names matching `q` first (exact, then prefix, then a later word's prefix), the rest after them; the server's order is
 *  kept inside each band (search_rank.dart:44-54). */
export function searchRanked<T extends { readonly name: string }>(items: ReadonlyArray<T>, q: string): T[] {
  return items.map((it, i) => ({ it, i, r: searchNameRank(it.name, q) ?? 3 })).sort((a, b) => (a.r !== b.r ? a.r - b.r : a.i - b.i)).map((x) => x.it);
}

/** The names band under the top result (search_results.dart:157-169): the performers, then the studios, groups and tags as one list, each
 *  ranked by the words; the top result itself is left out. */
export function searchBandNames(answers: Partial<Readonly<Record<SearchEntityKind, ReadonlyArray<SearchEntity>>>>, q: string, top: SearchEntity | null):
  { readonly performers: ReadonlyArray<SearchEntity>; readonly others: ReadonlyArray<SearchEntity> } {
  const names = (k: SearchEntityKind): SearchEntity[] =>
    searchRanked(answers[k] ?? [], q).filter((e) => !(top !== null && top.kind === k && top.id === e.id));
  return { performers: names("performer"), others: [...names("studio"), ...names("group"), ...names("tag")] };
}

// =====================================================================================================================
// The reads' filters (G-SHELL-005: newest first)
// =====================================================================================================================

