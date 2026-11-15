/** Constants of the Reels interface (seam S1, interface batch 5 item 15). A leaf (type-only imports, plus the core leaf
 *  core/constants.ts): reels/types.ts re-exports them; an implementation imports them from here, never from types.ts
 *  (no run-time cycle) and never as a copy. Doc comments of each are in types.ts beside the re-export. */
import { APP_DEFAULTS } from "../core/constants";
import type { SortSpec } from "../filters/api";
import type { ReelsFilter, ReelsPicks, ReelsSkipAmounts } from "./types";

/** ReelsFilter.defaultName. */
export const REELS_FILTER_DEFAULT_NAME = "All Scenes";
export const REELS_ALL_SCENES: ReelsFilter = { name: REELS_FILTER_DEFAULT_NAME, objectFilter: null, savedFilterId: null };

/** Forward 10 s and Back 10 s, from APP_DEFAULTS (review B-1; see types.ts). */
export const REELS_SKIP_AMOUNTS: ReelsSkipAmounts = {
  forwardMs: APP_DEFAULTS.skipForwardSeconds * 1000,
  backMs: APP_DEFAULTS.skipBackSeconds * 1000,
};

export const REELS_PAGE_SIZE = 20;
export const REELS_LOAD_MORE_THRESHOLD = 5;

export const REELS_FOR_YOU_KEY = "for_you";
/** Random ascending, no seed. */
export const REELS_INITIAL_SORT: SortSpec = { key: "random", direction: "asc", randomSeed: null };

export const REELS_PICKS_NONE: ReelsPicks = {
  titles: [], performers: [], studios: [], groups: [], tags: [], matches: {}, length: null, orientation: null,
  recentDays: null, favorites: false, unwatched: false, rating: null, flags: {}, resolution: null,
};
