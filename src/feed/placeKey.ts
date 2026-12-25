/** The Platform.kv key of the Feed's saved place for one list (sort, mode, search, chips, criteria). A pure function with no imports beyond the
 *  engine's JSON writer and the prefix: the Feed's controller and the first-visit peek (home/feedPeek.ts, which reads the place the Feed will open at)
 *  both build the key here, so the two cannot drift. `search` is trimmed here; an empty sort is the ranked ("smart") one. */
import { jsJsonEncode } from "../engine/math";
import { FEED_PLACE_KEY_PREFIX } from "./constants";

export function feedPlaceKeyOf(
  sortValue: string, filterMode: string, search: string, sceneChip: unknown, galleryChip: unknown, sceneCriteria: unknown, galleryCriteria: unknown,
): string {
  try {
    return FEED_PLACE_KEY_PREFIX + jsJsonEncode([
      sortValue.length === 0 ? "smart" : sortValue, filterMode, search.trim(), sceneChip, galleryChip, sceneCriteria, galleryCriteria,
    ]);
  } catch {
    return FEED_PLACE_KEY_PREFIX + sortValue + "|" + filterMode;
  }
}
