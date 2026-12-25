/**
 * locate.ts (owner 2026-11-19, item 5, review D3): where a photo sits in a gallery's list once the list is put in another order, for a
 * viewer that opens with the remembered sort on a photo the person chose (a Feed collage, a reload, a photo that is not the first).
 * The server has no "position of this image" read, so the pages of the new order are read from the first until the photo is on one; a
 * cap on pages and on time gives up (null: the viewer then starts at the first photo of the new order). Pure over a gallery source.
 * Lazy: it is imported by the viewer layer only (not a start-up file).
 */
import type { GallerySource } from "../gallery/source";
import type { ImageListRef } from "./imageList";
import { listGallerySort } from "./imageList";

/** Most pages read to find the photo (40 photos a page: 1,000 photos), and the longest the search runs (ms). */
export const LOCATE_MAX_PAGES = 25;
export const LOCATE_MAX_MS = 3000;

/** The id of the photo at `from.index` in `from`'s own order: `from.imageId`, else one page read. Null when it cannot be read. */
async function idAtStart(gallery: Pick<GallerySource, "images">, from: ImageListRef, signal: AbortSignal): Promise<string | null> {
  if (from.imageId !== null) return from.imageId;
  if (from.galleryId === null) return null;
  const page = Math.floor(from.index / from.perPage) + 1;
  const r = await gallery.images(from.galleryId, page, listGallerySort(from), { randomSeed: from.sort.seed, perPage: from.perPage, signal });
  if (!r.ok) return null;
  const item = r.value.items[from.index % from.perPage];
  return item === undefined ? null : item.id;
}

/**
 * The 0-based position in `to`'s order of the photo `from` opens at (from.imageId, else the photo at from.index in from's order), or null
 * (not found within the caps, a read failed, or the search was aborted).
 */
export async function locatePhoto(gallery: Pick<GallerySource, "images">, from: ImageListRef, to: ImageListRef, signal: AbortSignal): Promise<number | null> {
  if (to.galleryId === null) return null;
  const id = await idAtStart(gallery, from, signal);
  if (id === null || signal.aborted) return null;
  for (let page = 1; page <= LOCATE_MAX_PAGES; page++) {
    if (signal.aborted) return null;
    const r = await gallery.images(to.galleryId, page, listGallerySort(to), { randomSeed: to.sort.seed, perPage: to.perPage, withTotal: page === 1, signal });
    if (!r.ok) return null;
    const at = r.value.items.findIndex((c) => c.id === id);
    if (at >= 0) return (page - 1) * to.perPage + at;
    if (!r.value.hasMore && r.value.items.length < to.perPage) return null;
    if (r.value.total !== null && page * to.perPage >= r.value.total) return null;
  }
  return null;
}
