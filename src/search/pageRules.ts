/**
 * SR-03 / SR-04: the pure rules of the search results page (no React, no PluginApi). SearchPage.tsx draws them.
 *
 * What the page shows is decided by the ADDRESS first (the route's words), then by the controller's state, and only when the
 * state is for the same words: a module-level controller keeps the last search for the page load (so Back from the watch page
 * finds the list again), and its old answer must never flash under new words.
 */
import type { SearchEntity, SearchReadKind, SearchState } from "./api";
import { SEARCH_LINK_KINDS, SEARCH_MIN_CHARS, searchLongEnough } from "./state";
import type { SearchLinkKind } from "./state";
import type { StringKey } from "../core/strings";
import { sortDefOf } from "../home/sortCatalog";
import type { SearchSortPick } from "./sort";

/** What the page draws. "waiting" = the skeleton (with the stalled line when `stalled`). */
export type PageKind = "idle" | "tooShort" | "waiting" | "ready" | "empty" | "error";

export interface PageView {
  readonly kind: PageKind;
  /** The skeleton shows the "Couldn't search." line with Retry. */
  readonly stalled: boolean;
}

/** An error whose cause is the server being unreachable shows as the waiting page (the app's search_results.dart:98-125: an
 *  unreachable read keeps the skeleton and reloads by itself when the server answers). `connectivity` is the caller's test. */
export function pageViewOf(q: string, st: SearchState, connectivity: (st: SearchState) => boolean): PageView {
  const words = q.trim();
  if (words === "") return { kind: "idle", stalled: false };
  if (!searchLongEnough(words)) return { kind: "tooShort", stalled: false };
  // The state is for other words (the old search, or none yet): the new search is about to start.
  if (st.query !== words) return { kind: "waiting", stalled: false };
  switch (st.phase) {
    case "loading": return { kind: "waiting", stalled: st.stalled };
    case "ready": return { kind: "ready", stalled: false };
    case "empty": return { kind: "empty", stalled: false };
    case "error": return connectivity(st) ? { kind: "waiting", stalled: true } : { kind: "error", stalled: false };
    default: return { kind: "waiting", stalled: false };
  }
}

/** The app's heading of a top name's scenes (search_top_result.dart searchScenesOfTitle). */
export function topLineKey(kind: SearchEntity["kind"]): "searchScenesWith" | "searchScenesTagged" | "searchScenesFrom" | "searchScenesIn" {
  switch (kind) {
    case "tag": return "searchScenesTagged";
    case "studio": return "searchScenesFrom";
    case "group": return "searchScenesIn";
    default: return "searchScenesWith";
  }
}

/** The cards of a section: `phone` in one column, else whole rows of the grid, at least one row (the app's searchSectionCap, search_results.dart:62). */
export function searchSectionCap(columns: number, phone: number): number {
  return columns <= 1 ? phone : Math.max(columns, Math.floor(phone / columns) * columns);
}

/** How many scenes "Scenes with X" shows at first (the app: searchSectionCap(columns, 4)). */
export const SEARCH_TOP_PHONE_CARDS = 4;

/** The kind of a name in words, singular (the app's BrowseStrings.kindOne; the top card's sub line). */
export function kindOneKey(kind: SearchEntity["kind"]): StringKey {
  switch (kind) {
    case "studio": return "browseKindStudio";
    case "tag": return "browseKindTag";
    case "group": return "browseKindGroup";
    default: return "browseKindPerformer";
  }
}

/** The words of the Sort pill (the app's searchSortLabel, search_kind_list.dart:159): "Newest" / "Oldest" for a date order, else the sort's name. */
export function sortLabelKey(p: SearchSortPick): StringKey {
  if (p.key === "date" || p.key === "created_at" || p.key === "updated_at") return p.direction === "desc" ? "searchSortNewest" : "searchSortOldest";
  return sortDefOf("scene", p.key).label;
}

/** The plural kind word of a failed read (the app's BrowseStrings.kindPlural; "union" = the name's scenes). */
export function failedKindKey(k: SearchReadKind): StringKey {
  switch (k) {
    case "performer": return "browseKindPerformers";
    case "studio": return "browseKindStudios";
    case "tag": return "browseKindTags";
    case "group": return "browseKindGroups";
    default: return "browseKindScenes";
  }
}

/** The plural kind word of a link of the links row. */
export function linkKindKey(k: SearchLinkKind): StringKey {
  switch (k) {
    case "performers": return "browseKindPerformers";
    case "studios": return "browseKindStudios";
    case "tags": return "browseKindTags";
    case "galleries": return "browseKindGalleries";
    case "images": return "browseKindImages";
    case "groups": return "browseKindGroups";
    default: return "browseKindMarkers";
  }
}

export { SEARCH_LINK_KINDS, SEARCH_MIN_CHARS };

/** A plain left click on a link of ours moves inside Stash's single-page app; a middle or modified click is the browser's. */
export function isPlainClick(e: { readonly button: number; readonly ctrlKey: boolean; readonly metaKey: boolean;
  readonly shiftKey: boolean; readonly altKey: boolean; readonly defaultPrevented: boolean }): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}

/** The router path of a link of Stash's page (the links carry the page's base path; the router's paths do not). */
export function routerPathOf(href: string, baseHref: string): string {
  const u = new URL(href, baseHref);
  const base = new URL(baseHref).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}
