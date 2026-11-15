/** Constants of the Feed's interface (seam S1, interface batch 5 item 14). A leaf (no imports): feed/api.ts re-exports
 *  them; an implementation imports them from here, never from api.ts (no run-time cycle) and never as a copy. */

/** Most cards kept in memory (B2-4; feed_view_state.dart feedWindowItems): older cards leave from the head. */
export const FEED_WINDOW_ITEMS = 200;

/** Platform.kv key of the Feed's place; one per Feed list signature (mode, sort, filters). */
export const FEED_PLACE_KEY_PREFIX = "toasty.feed.place.";
