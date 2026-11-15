/**
 * GV-03 sorts.ts: the sort keys of a gallery's images (plan A18, GV-092, GV-096, GV-100).
 *
 * The lists are CONSTANTS, the result of a read-only measurement on the test instance (Stash v0.31.1, port 7777, one
 * page per key, ascending and descending, galleries 1, 3 and 5; 2026-11-15). Stash takes the sort as a free String
 * (`FindFilterType.sort`), so the schema cannot say which keys an image query honors; the server answers an unknown key
 * with "invalid sort: <key>".
 *
 * Result of the measurement (images of one gallery through `image_filter galleries INCLUDES [id]`):
 *  - ACCEPTED (no error): the 14 keys of IMAGE_SORT_KEYS, the same 14 the app lists (features/browse/domain/sort.dart,
 *    FilterEntity.image).
 *  - Of these, ten change the order of the fixture's images (ascending differs from descending): IMAGE_SORT_KEYS_REORDERING.
 *  - Four are accepted but every image of the fixture holds the same value, so the order did not change and the check
 *    cannot tell whether the key is honored: IMAGE_SORT_KEYS_TIED_ON_FIXTURE (date, tag_count, performer_count,
 *    o_counter; the fixture's 59 images have one date, one o count, no tags, no performers).
 *  - Refused with "invalid sort": code, organized, images_count, name, duration, last_o_at (image_count is refused for
 *    galleries too; for galleries the key is images_count).
 *  - "random" needs a seed to page: the wire key `random_<seed>` gives one order for one seed across pages (checked:
 *    same seed same order, another seed another order, pages 1 and 2 of 20 equal the slices of one page of 40).
 * Not a Stash-version promise: the plugin is also tested against 0.30 to 0.32 servers; a key a server refuses is
 * replaced by the client (AnswerMeta.sortReplaced) and the bubble then shows "Default order" (GV-092).
 */

/** A sort key of images, in the order of the app's catalog (the order of the sort window's "Sort by" list). */
export type ImageSortKey =
  | "filesize" | "file_count" | "date" | "title" | "path" | "rating" | "file_mod_time" | "tag_count"
  | "performer_count" | "random" | "o_counter" | "resolution" | "created_at" | "updated_at";

export type SortDirection = "ASC" | "DESC";

export interface GallerySort {
  readonly key: ImageSortKey;
  readonly direction: SortDirection;
}

/** The keys Stash 0.31.1 accepts for images, in the app's catalog order (measured, see the file header). */
export const IMAGE_SORT_KEYS: ReadonlyArray<ImageSortKey> = [
  "filesize", "file_count", "date", "title", "path", "rating", "file_mod_time", "tag_count",
  "performer_count", "random", "o_counter", "resolution", "created_at", "updated_at",
];

/** The accepted keys whose order differs, ascending against descending, on the fixture's gallery 3 (measured). */
export const IMAGE_SORT_KEYS_REORDERING: ReadonlyArray<ImageSortKey> = [
  "filesize", "file_count", "title", "path", "rating", "file_mod_time", "random", "resolution", "created_at",
  "updated_at",
];

/** The accepted keys whose order did not change on the fixture because all values are equal there (measured). */
export const IMAGE_SORT_KEYS_TIED_ON_FIXTURE: ReadonlyArray<ImageSortKey> = [
  "date", "tag_count", "performer_count", "o_counter",
];

/** Keys candidates the server refused with "invalid sort" in the measurement (kept so nobody adds them again). */
export const IMAGE_SORT_KEYS_REFUSED: ReadonlyArray<string> = [
  "code", "organized", "images_count", "name", "duration", "last_o_at",
];

/** The default order of a gallery's images: path ascending (GV-102: chapter starts count in this order). */
export const GALLERY_DEFAULT_SORT: GallerySort = { key: "path", direction: "ASC" };

/** Images per page (the app's gallery image list: 40). */
export const GALLERY_IMAGES_PER_PAGE = 40;

export function isImageSortKey(key: string): key is ImageSortKey {
  return (IMAGE_SORT_KEYS as ReadonlyArray<string>).includes(key);
}

/**
 * The `sort` string to send. "random" becomes `random_<seed>` (a decimal integer seed, GV-100: resolved once per
 * default value) so that pages of one visit agree; without a seed it is sent as "random" (a new order on every read).
 */
export function wireSortKey(sort: GallerySort, randomSeed?: number | null): string {
  if (sort.key === "random" && randomSeed !== undefined && randomSeed !== null) {
    if (!Number.isInteger(randomSeed) || randomSeed < 0) throw new RangeError("randomSeed must be a non-negative integer");
    return "random_" + randomSeed;
  }
  return sort.key;
}
