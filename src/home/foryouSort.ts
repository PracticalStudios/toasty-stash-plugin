/**
 * "For you" as a Home Sort option (owner 2026-12-01; plan HOME-PARITY-AND-FORYOU-SORT.md section 2.2): which rows offer it, and the
 * pick key it is remembered under. Pure: no browser, no storage, no network.
 *
 * The rule: a row gets the For you sort when it lists scenes or galleries and its order is not the point of the row, meaning its
 * STORED sort is not a time order, or it narrows the library with a content filter or text. The check uses the stored sort, never the
 * current pick, so the Sort window shows the same entries whatever is picked.
 */
import { criterionHasValue } from "../filters/api";
import type { Criterion } from "../filters/api";
import type { BrowseKind, HomeRowQuery } from "./api";
import { DEFAULT_SORT_OF_KIND } from "./rows";

/** The pick key of the For you sort (stored as `{k:"foryou", d:"desc"}`; the direction is ignored). */
export const FOR_YOU_SORT_KEY = "foryou";

const FOR_YOU_KINDS: ReadonlySet<BrowseKind> = new Set<BrowseKind>(["scene", "gallery"]);

/** Sorts that are a time order: a row stored with one of these is "about" its order. */
export const TIME_SORTS: ReadonlySet<string> = new Set([
  "date", "created_at", "updated_at", "last_played_at", "last_o_at", "file_mod_time", "resume_time",
]);

/** Criteria that do not say what the row is about (time and play history): they never count as a content filter. */
export const HISTORY_FIELDS: ReadonlySet<string> = new Set([
  "date", "created_at", "updated_at", "last_played_at", "last_o_at", "file_mod_time", "resume_time",
  "play_count", "play_duration", "o_counter",
]);

/** The pick is the For you sort. */
export function isForYouKey(key: string): boolean {
  return key === FOR_YOU_SORT_KEY;
}

/** A criterion with a value that is not a history field; a nested AND / OR / NOT group counts by what is inside it. */
function hasContentCriterion(criteria: ReadonlyArray<Criterion>): boolean {
  return criteria.some((c) => {
    if (c.type === "sub_filter") return hasContentCriterion(c.filter.criteria);
    return !HISTORY_FIELDS.has(c.id) && criterionHasValue(c);
  });
}

/** The row has a text query or a criterion with a value that is not a history field. */
export function rowNarrows(query: HomeRowQuery): boolean {
  const q = query.find.q;
  if (typeof q === "string" && q.trim() !== "") return true;
  const f = query.filter;
  if (f === null) return false;
  return hasContentCriterion(f.criteria);
}

/** allowsForYouSort(row): scenes and galleries only; a time-ordered row only when it narrows the library. */
export function allowsForYouSort(query: HomeRowQuery): boolean {
  if (!FOR_YOU_KINDS.has(query.kind)) return false;
  const sort = query.find.sort ?? DEFAULT_SORT_OF_KIND[query.kind];
  return !TIME_SORTS.has(sort.key) || rowNarrows(query);
}
