/**
 * SR-01 state.ts: the pure rules of search (no React, no PluginApi, no I/O, no timers).
 * Interface: src/search/api.ts (re-exports everything exported here that the field and the page call).
 * App: lib/features/search/domain/search_rank.dart (name ranking, top pick, the scene filters), state/search_controller.dart
 * (minimum characters), settings_catalog_app.dart:294 (minimum 2). Gap rows G-SHELL-004, 005, 006, 011, 027.
 *
 * Addresses are built under the page's base (DATA-CONTRACT rule 1) the way src/home/itemOpen.ts and src/watch/address.ts do:
 * the relative path is resolved against `baseHref` (default document.baseURI) and the result is path + query + hash.
 */
import type { FindFilterType, SceneFilterType } from "../core/contract";
import { TOASTY_ROUTES } from "../shell/routeTable";
import type { SearchEntity, SearchEntityKind, SearchRoute } from "./api";

// =====================================================================================================================
// Constants
// =====================================================================================================================

/** Cards per results page: the app's page size (APP_DEFAULTS.pageSize = 24; kept as a literal here so this file stays a leaf;
 *  a test compares it with APP_DEFAULTS). */
export const SEARCH_PAGE_SIZE = 24;
/** Fewest characters (after trimming) that run a search: Settings > Advanced default, settings_catalog_app.dart:294. */
export const SEARCH_MIN_CHARS = 2;
/** The first page has been loading this long: the stalled line (search_state.dart:42, 4 s). */
export const SEARCH_STALL_MS = 4000;
/** Names read per kind for the name-to-scenes pick (search_state.dart searchGroupSize = 8). */
export const SEARCH_NAME_READ_SIZE = 8;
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

function baseOf(baseHref?: string): string {
  if (baseHref !== undefined) return baseHref;
  return typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://localhost/";
}

function underBase(relative: string, baseHref?: string): string {
  const u = new URL(relative, baseOf(baseHref));
  return u.pathname + u.search + u.hash;
}

/** Reads the query string of an address. Takes `location.search` ("?q=a%20b"), a bare query ("q=a"), or a whole href. Trimmed;
 *  a missing or unreadable `q` is "". */
export function searchRouteOf(search: string): SearchRoute {
  let s = search;
  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);
  const mark = s.indexOf("?");
  if (mark >= 0) s = s.slice(mark + 1);
  let q = "";
  try {
    q = new URLSearchParams(s).get("q") ?? "";
  } catch {
    q = "";
  }
  return { q: q.trim() };
}

/** The page's address for a route: `<base>plugins/toasty/search` with `?q=<encodeURIComponent(q)>` when q is not empty. */
export function searchHref(route: SearchRoute, baseHref?: string): string {
  const q = route.q.trim();
  const path = TOASTY_ROUTES.search.path.replace(/^\//, "");
  return underBase(path + (q === "" ? "" : "?q=" + encodeURIComponent(q)), baseHref);
}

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

/** The scene criterion "linked to entity": performers / studios / tags / groups INCLUDES its id; studio, tag and group at
 *  depth 0 (only that one), as their pages' default (search_rank.dart:79-94). */
export function searchEntityCriterion(entity: SearchEntity): SceneFilterType {
  const value = [entity.id];
  switch (entity.kind) {
    case "performer": return { performers: { value, modifier: "INCLUDES" } };
    case "studio": return { studios: { value, modifier: "INCLUDES", depth: 0 } };
    case "tag": return { tags: { value, modifier: "INCLUDES", depth: 0 } };
    case "group": return { groups: { value, modifier: "INCLUDES", depth: 0 } };
  }
}

/** "Scenes with X": the entity's scenes read by id (search_rank.dart:102-108). */
export function searchScenesWithFilter(entity: SearchEntity): SceneFilterType {
  return searchEntityCriterion(entity);
}

/** The union (search_rank.dart:124-163): scenes whose title has the word(s) of `q`, or that are linked to `entity`.
 *  One word: title INCLUDES word OR path INCLUDES word OR the entity. More words: the entity OR the title having EVERY word
 *  (each word its own INCLUDES, ANDed; Stash's INCLUDES matches ANY word of one value, and a level cannot carry both AND and
 *  OR, so the plain text read's "title or path has all words" is not part of the multi-word union). */
export function searchUnionFilter(q: string, entity: SearchEntity): SceneFilterType {
  const words = q.trim().split(/\s+/).filter((w) => w !== "");
  const text = (field: "title" | "path", value: string): SceneFilterType =>
    ({ [field]: { value, modifier: "INCLUDES" } } as SceneFilterType);
  if (words.length < 2) {
    const word = words.length === 0 ? q.trim() : words[0]!;
    return { ...text("title", word), OR: { ...text("path", word), OR: searchEntityCriterion(entity) } };
  }
  const titleAllWords = (i: number): SceneFilterType =>
    i + 1 < words.length ? { ...text("title", words[i]!), AND: titleAllWords(i + 1) } : text("title", words[i]!);
  return { ...searchEntityCriterion(entity), OR: titleAllWords(0) };
}

// =====================================================================================================================
// The reads' filters (G-SHELL-005: newest first)
// =====================================================================================================================

/** The scenes' order in search: newest first, `date desc` (search_rank.dart:97). */
export const SEARCH_SCENE_SORT = { sort: "date", direction: "DESC" } as const;

/** The text read of scenes: Stash's `q`, newest first. Page from 1. */
export function searchTextFind(q: string, page: number): FindFilterType {
  return { q: q.trim(), page, per_page: SEARCH_PAGE_SIZE, ...SEARCH_SCENE_SORT };
}

/** The union read (and "Scenes with X"): no `q`, the filter carries the words, newest first. */
export function searchUnionFind(page: number): FindFilterType {
  return { page, per_page: SEARCH_PAGE_SIZE, ...SEARCH_SCENE_SORT };
}

/** The name read of one kind: the server's `q`, most scenes first (search_rank.dart:168-174), a small first page. */
export function searchNameFind(q: string): FindFilterType {
  return { q: q.trim(), page: 1, per_page: SEARCH_NAME_READ_SIZE, sort: "scenes_count", direction: "DESC" };
}
