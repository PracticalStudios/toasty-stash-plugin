/**
 * FL-01 equal.ts: the one equality of criteria and filters, used by the saved-filter highlight (C-F49, C-RF28) and the
 * Feed's FeedFilters equality. Pure.
 *
 * Port of StashTV-Flutter lib/features/feed/domain/feed_items.dart:263-281 (FeedFilters.== compares
 * `f.toSavedJson().toString()` of the scene and gallery filters) and lib/features/feed/ui/feed_saved_filters.dart:115-128
 * (_pickKey = jsonEncode of the saved JSON, then text equality). So, as in the app, two filters are equal when their
 * saved (web UI) JSON is the same text: same criteria, same values, and the SAME ORDER of criteria and of keys
 * (research inv-feed-filter-criteria.md Unsure 8, settled from the code: order matters).
 */

import type { Criterion, ObjectFilter } from "./api";
import { criterionToSaved, objectFilterToSaved } from "./encode";

/** Same field id and the same saved JSON text (criterionToSaved). */
export function criterionEquals(a: Criterion, b: Criterion): boolean {
  return a.id === b.id && JSON.stringify(criterionToSaved(a)) === JSON.stringify(criterionToSaved(b));
}

/** Same entity and the same saved JSON text of the whole filter (objectFilterToSaved), order included. */
export function objectFilterEquals(a: ObjectFilter, b: ObjectFilter): boolean {
  return a.entity === b.entity && JSON.stringify(objectFilterToSaved(a)) === JSON.stringify(objectFilterToSaved(b));
}
