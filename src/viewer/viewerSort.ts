/**
 * Gallery viewer sort (owner 2026-11-19, item 5): the sorts the viewer's Sort window offers for a gallery's photos, the way the
 * Reels Sort window works (src/reels/SortWindow.tsx, src/reels/sort.ts) but for images and without "For you". Pure: no browser.
 *
 * The keys are the ones Stash 0.31.1 honors for images (src/gallery/sorts.ts IMAGE_SORT_KEYS, measured). Of its 14 keys the window
 * lists the ones a person looks a photo up by: Random, Created, Updated, Title, File size, Path, Date, Rating, Resolution, O count,
 * File modified. Left out as not useful in a viewer (they sort by a count of something that is not shown): file count, tag count,
 * performer count. File modified is not a duplicate of Updated: Stash's file_mod_time is the file's own time on the disk, updated_at
 * is the time the database row changed (a rescan or an edit moves one and not the other).
 *
 * The pick is remembered in the user store's `home_prefs` document as `gallery_sort` and `gallery_sort_dir` (a per-key edit, like the
 * Reels pick in `reels_prefs`; the key is the option key, never `random_<seed>`; Random has no remembered seed: a new one is drawn
 * each time a list starts with it, and on every pick of Random).
 */
import type { PrefsEditEntry } from "../core/api";
import type { StringKey } from "../core/strings";
import type { SortSpec } from "../filters/api";
import type { GallerySort, ImageSortKey, SortDirection } from "../gallery/sorts";
import { isImageSortKey } from "../gallery/sorts";
import type { ReelsSortOption } from "../reels/types";
import type { Text } from "../ui/props";
import { text } from "../ui/text";

const opt = (key: ImageSortKey, defaultDirection: "asc" | "desc", idleLabel: string): ReelsSortOption =>
  Object.freeze({ key, defaultDirection, idleLabel });

/** The window's rows, in order (the Reels window's order: Random first, then dates, then text and numbers). */
export const VIEWER_SORT_OPTIONS: ReadonlyArray<ReelsSortOption> = Object.freeze([
  opt("random", "asc", "--"),
  opt("created_at", "desc", "DESC"),
  opt("updated_at", "desc", "DESC"),
  opt("title", "asc", "A-Z"),
  opt("filesize", "desc", "DESC"),
  opt("path", "asc", "A-Z"),
  opt("date", "desc", "DESC"),
  opt("rating", "desc", "DESC"),
  opt("resolution", "desc", "DESC"),
  opt("o_counter", "desc", "DESC"),
  opt("file_mod_time", "desc", "DESC"),
]);

/** The strings key of a sort's name (the Browse texts the Reels window uses). */
export function viewerSortLabelKey(key: string): StringKey | null {
  switch (key.startsWith("random") ? "random" : key) {
    case "random": return "browseSortRandom";
    case "created_at": return "browseSortCreatedAt";
    case "updated_at": return "browseSortUpdatedAt";
    case "title": return "browseSortTitle";
    case "filesize": return "browseSortFileSize";
    case "path": return "browseSortPath";
    case "date": return "browseSortDate";
    case "rating": return "browseSortRating";
    case "resolution": return "browseSortResolution";
    case "o_counter": return "browseSortOCounter";
    case "file_mod_time": return "browseSortFileModTime";
    default: return null;
  }
}

/** A sort option's name as a Text (an unknown key shows as itself). */
export function viewerSortLabelOf(o: ReelsSortOption): Text | string {
  const k = viewerSortLabelKey(o.key);
  return k === null ? o.key : (text as unknown as (key: string) => Text)(k);
}

/** The window's SortSpec of a list's sort (the Reels rules work on lower-case directions). */
export function sortSpecOf(sort: GallerySort): SortSpec {
  return { key: sort.key, direction: sort.direction === "ASC" ? "asc" : "desc", randomSeed: null };
}

/** The list's sort of a window pick. A random pick carries no seed: the list draws a new one (listWithSort). */
export function gallerySortOf(spec: SortSpec): GallerySort | null {
  if (!isImageSortKey(spec.key)) return null;
  return { key: spec.key, direction: spec.direction === "asc" ? "ASC" : "DESC" };
}

/** True when the window offers the key. */
export function isViewerSortKey(key: string): key is ImageSortKey {
  return VIEWER_SORT_OPTIONS.some((o) => o.key === key);
}

// ---- the remembered pick (home_prefs) -------------------------------------------------------------------------------------

export const VIEWER_SORT_PREF_KEY = "gallery_sort";
export const VIEWER_SORT_PREF_DIR_KEY = "gallery_sort_dir";

/** The remembered pick of a home_prefs document, or null (none, or a key the window does not offer). */
export function readViewerSortPick(doc: { readonly [k: string]: unknown } | null | undefined): GallerySort | null {
  if (doc === null || doc === undefined) return null;
  const key = doc[VIEWER_SORT_PREF_KEY];
  if (typeof key !== "string" || !isViewerSortKey(key)) return null;
  const dir = doc[VIEWER_SORT_PREF_DIR_KEY];
  const direction: SortDirection = dir === "asc" || dir === "ASC" ? "ASC" : dir === "desc" || dir === "DESC" ? "DESC" : (VIEWER_SORT_OPTIONS.find((o) => o.key === key)?.defaultDirection === "asc" ? "ASC" : "DESC");
  return { key, direction };
}

/** The per-key edit of home_prefs that stores a pick (the seed is never stored). */
export function viewerSortPickEdit(sort: GallerySort, id: string, at: number): PrefsEditEntry & { readonly doc: "home_prefs" } {
  return {
    target: "prefs",
    doc: "home_prefs",
    id,
    at,
    set: { [VIEWER_SORT_PREF_KEY]: sort.key, [VIEWER_SORT_PREF_DIR_KEY]: sort.direction === "ASC" ? "asc" : "desc" },
  };
}
