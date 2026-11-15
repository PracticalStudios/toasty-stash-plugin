/**
 * RL-02 sort.ts: the Reels sort rules (app: lib/features/reels/domain/reels_sort.dart; interface: src/reels/types.ts
 * "Sort"). Pure. Imports values only from leaf files (seam rule S18).
 */
import type { SortSpec } from "../filters/api";
import type { ReelsSortOption } from "./types";
import { reshuffled } from "../filters/encode";
import { REELS_FOR_YOU_KEY } from "./constants";

const opt = (key: string, defaultDirection: "asc" | "desc", idleLabel: string): ReelsSortOption =>
  Object.freeze({ key, defaultDirection, idleLabel });

/** ReelsSort.options: the 12 server sorts in overlay order. */
export const REELS_SORT_OPTIONS: ReadonlyArray<ReelsSortOption> = Object.freeze([
  opt("random", "asc", "--"),
  opt("created_at", "desc", "DESC"),
  opt("updated_at", "desc", "DESC"),
  opt("title", "asc", "A-Z"),
  opt("rating", "desc", "DESC"),
  opt("duration", "desc", "DESC"),
  opt("filesize", "desc", "DESC"),
  opt("bitrate", "desc", "DESC"),
  opt("path", "asc", "A-Z"),
  opt("play_count", "desc", "DESC"),
  opt("date", "desc", "DESC"),
  opt("last_played_at", "desc", "DESC"),
]);

/** ReelsSort.forYou: no direction. */
export const REELS_FOR_YOU_OPTION: ReelsSortOption = opt(REELS_FOR_YOU_KEY, "desc", "--");

/** ReelsSort.overlayOptions: For you first, then the 12. */
export const REELS_OVERLAY_SORT_OPTIONS: ReadonlyArray<ReelsSortOption> = Object.freeze([
  REELS_FOR_YOU_OPTION, ...REELS_SORT_OPTIONS,
]);

const isRandom = (o: ReelsSortOption): boolean => o.key === "random";
const isForYouOption = (o: ReelsSortOption): boolean => o.key === REELS_FOR_YOU_KEY;
const isAlphabetic = (o: ReelsSortOption): boolean => o.key === "title" || o.key === "path";

/** Selected when its key equals the current sort's key (a random sort with a seed is still key "random"). */
export function reelsSortIsSelected(current: SortSpec, option: ReelsSortOption): boolean {
  return current.key === option.key;
}

/** "--", "ASC", "DESC", "A-Z", "Z-A". */
export function reelsSortDirectionLabel(current: SortSpec, option: ReelsSortOption): string {
  if (!reelsSortIsSelected(current, option)) return option.idleLabel;
  if (isRandom(option) || isForYouOption(option)) return "--";
  if (current.direction === "asc") return isAlphabetic(option) ? "A-Z" : "ASC";
  return isAlphabetic(option) ? "Z-A" : "DESC";
}

/** ReelsSort.onTap: the selected row (not Random, not For you) flips direction and keeps the rest (the seed too); any
 *  other row, and Random always, gives the row's key with its default direction and no seed. */
export function reelsSortOnTap(current: SortSpec, option: ReelsSortOption): SortSpec {
  if (reelsSortIsSelected(current, option) && !isRandom(option) && !isForYouOption(option)) {
    return Object.freeze({
      key: current.key, direction: current.direction === "asc" ? "desc" : "asc", randomSeed: current.randomSeed,
    });
  }
  return Object.freeze({ key: option.key, direction: option.defaultDirection, randomSeed: null });
}

export function reelsSortIsForYou(sort: SortSpec): boolean {
  return sort.key === REELS_FOR_YOU_KEY;
}

/** ReelsSort.resolveForLoad: a random sort always gets a new seed; other sorts are unchanged. */
export function reelsSortResolveForLoad(sort: SortSpec, nextSeed: (limit: number) => number): SortSpec {
  return reshuffled(sort, nextSeed);
}
