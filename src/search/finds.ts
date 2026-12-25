/**
 * The scene reads' filters of search (split from state.ts so the watch page's Up next of a search list can use them without pulling in
 * the address rules, which the start-up script shares: one more shared chunk there would grow the start-up files). Pure: no React, no PluginApi.
 * state.ts re-exports everything here, so every other importer is unchanged.
 */
import type { FindFilterType, SceneFilterType } from "../core/contract";
import type { SearchEntity } from "./api";
import type { SearchSortPick } from "./sort";
import { searchSortWire } from "./sort";

/** Cards per results page: the app's page size (24). state.ts re-exports it. */
export const SEARCH_PAGE_SIZE = 24;
/** Cards of "Scenes with X" under the top card (the app: whole rows of its grid, search_results.dart searchSectionCap; "All N" opens the rest). */
export const SEARCH_TOP_SCENES_SHOWN = 8;
/** Names read per kind for the name-to-scenes pick (search_state.dart searchGroupSize = 8). */
export const SEARCH_NAME_READ_SIZE = 8;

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

/** The scenes' order in search: newest first, `date desc` (search_rank.dart:97). */
export const SEARCH_SCENE_SORT = { sort: "date", direction: "DESC" } as const;

/** The order of a read: the page's Sort pick (default newest first). */
function sortOfFind(sort: SearchSortPick | undefined): { readonly sort: string; readonly direction: "ASC" | "DESC" } {
  if (sort === undefined) return SEARCH_SCENE_SORT;
  return { sort: searchSortWire(sort), direction: sort.direction === "asc" ? "ASC" : "DESC" };
}

/** The text read of scenes: Stash's `q`, in the page's order (default newest first). Page from 1; `perPage` defaults to the page size. */
export function searchTextFind(q: string, page: number, sort?: SearchSortPick, perPage: number = SEARCH_PAGE_SIZE): FindFilterType {
  return { q: q.trim(), page, per_page: perPage, ...sortOfFind(sort) };
}

/** The union read (and "Scenes with X"): no `q`, the filter carries the words, in the page's order (default newest first). */
export function searchUnionFind(page: number, sort?: SearchSortPick, perPage: number = SEARCH_PAGE_SIZE): FindFilterType {
  return { page, per_page: perPage, ...sortOfFind(sort) };
}

/** The name read of one kind: the server's `q`, most scenes first (search_rank.dart:168-174), a small first page. */
export function searchNameFind(q: string): FindFilterType {
  return { q: q.trim(), page: 1, per_page: SEARCH_NAME_READ_SIZE, sort: "scenes_count", direction: "DESC" };
}
