/**
 * GV-03 source.ts: the gallery page's data layer (reads and writes, no drawing, no timers).
 * Rule: only through StashData's gql client and contract operation names (core R1), every call takes the caller's
 * RequestOptions (AbortSignal). Reads: FindGalleryDetail; FindImagesCards (+ CountImages when asked) with the page
 * the app asks for (per_page 40, image filter `galleries INCLUDES [id]`, the visit sort). Writes: GalleryUpdateRating,
 * GalleryUpdateTags, GalleryUpdatePerformers, GallerySetCover, GalleryResetCover, GalleryAddImages,
 * GalleryRemoveImages, GalleryChapterCreate, GalleryChapterUpdate, GalleryChapterDestroy.
 *
 * Offline reads: every successful read is kept in memory (this page load only, never stored); a read that fails with
 * kind "offline" or "timeout" is answered from that copy when there is one (`fromMemory: true`). A write that reached
 * the server drops the gallery's kept copies (detail and image pages), so the next read is fresh. Writes are never
 * answered from memory and never retried here (the client does not retry writes).
 */

import type { Data, RequestOptions, Result, StashData, ToastyError, Variables } from "../core/api";
import type { OperationName } from "../core/contract";
import { fail, isConnectivityError, isToastyError, ok, toastyError } from "../core/errors";
import { mapChapters, mapGalleryDetail, mapImages, mapPerson, mapTag } from "./mappers";
import { GALLERY_DEFAULT_SORT, GALLERY_IMAGES_PER_PAGE, wireSortKey } from "./sorts";
import type { GallerySort } from "./sorts";
import type { GalleryChapter, GalleryDetailRead, GalleryDetailView, GalleryImagePage, GalleryPersonRef,
  GalleryTagRef } from "./types";

export interface GalleryImagesOptions extends RequestOptions {
  /** Also read the count of the gallery's images (page 1 normally). A count that fails leaves `total` null. */
  readonly withTotal?: boolean;
  /** Seed of the random order (GV-100); used only when the sort key is "random". */
  readonly randomSeed?: number | null;
  /** Images per page; default GALLERY_IMAGES_PER_PAGE (40). */
  readonly perPage?: number;
}

export interface GallerySource {
  /** One gallery; `gallery` is null when it does not exist. */
  detail(id: string, opts?: RequestOptions): Promise<Result<GalleryDetailRead>>;
  /** One page (1-based) of the gallery's images in `sort` (default: path ascending). */
  images(galleryId: string, page: number, sort?: GallerySort, opts?: GalleryImagesOptions): Promise<Result<GalleryImagePage>>;
  /** Rating 1-100, or null to clear; resolves with the rating as stored. */
  setRating(id: string, rating100: number | null, opts?: RequestOptions): Promise<Result<number | null>>;
  /** Replaces the tags; resolves with them as stored. */
  setTags(id: string, tagIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<ReadonlyArray<GalleryTagRef>>>;
  /** Replaces the performers; resolves with them as stored. */
  setPerformers(id: string, performerIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<ReadonlyArray<GalleryPersonRef>>>;
  setCover(galleryId: string, imageId: string, opts?: RequestOptions): Promise<Result<true>>;
  resetCover(galleryId: string, opts?: RequestOptions): Promise<Result<true>>;
  addImages(galleryId: string, imageIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<true>>;
  removeImages(galleryId: string, imageIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<true>>;
  createChapter(galleryId: string, title: string, imageIndex: number, opts?: RequestOptions): Promise<Result<GalleryChapter>>;
  /** Changes the given fields of a chapter (a field left out stays). */
  updateChapter(id: string, change: { readonly title?: string; readonly imageIndex?: number }, opts?: RequestOptions): Promise<Result<GalleryChapter>>;
  deleteChapter(id: string, opts?: RequestOptions): Promise<Result<true>>;
}

/** Most image pages kept in memory (oldest dropped first); detail copies are few and kept up to the same bound. */
export const GALLERY_MEMORY_MAX_ENTRIES = 120;

class Memory<V> {
  private readonly map = new Map<string, V>();
  get(key: string): V | undefined {
    return this.map.get(key);
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > GALLERY_MEMORY_MAX_ENTRIES) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  deleteWhere(pred: (key: string) => boolean): void {
    for (const k of [...this.map.keys()]) if (pred(k)) this.map.delete(k);
  }
}

function unexpected(e: unknown, operation: string): ToastyError {
  return toastyError("unknown", e instanceof Error ? e.message : String(e), { operation });
}

export function createGallerySource(stash: StashData): GallerySource {
  const gql = stash.gql;
  const url = (u: string | null | undefined): string | null => stash.mediaUrl(u);
  const details = new Memory<GalleryDetailView | null>();
  const pages = new Memory<Omit<GalleryImagePage, "fromMemory">>();
  const pageKeyPrefix = (galleryId: string): string => galleryId + "|";

  /** A write reached the server: forget what was read of this gallery. */
  function forget(galleryId: string): void {
    details.deleteWhere((k) => k === galleryId);
    pages.deleteWhere((k) => k.startsWith(pageKeyPrefix(galleryId)));
  }

  /** One contract request. An answer that is not a result (a string, an array, {}, null) or a failed result without
   *  a proper error becomes a failed result of kind "unknown" (the kind the plugin's other data layers use for an
   *  unreadable answer: queries.ts, backend.ts). */
  async function call<N extends OperationName>(name: N, variables: Variables<N>, opts?: RequestOptions): Promise<Result<Data<N>>> {
    const r: unknown = await gql.request(name, variables, opts);
    const o = r as { ok?: unknown; error?: unknown } | null;
    if (typeof o !== "object" || o === null || Array.isArray(o) || typeof o.ok !== "boolean") {
      return fail(toastyError("unknown", "the request answered something that is not a result", { operation: name }));
    }
    if (!o.ok && !isToastyError(o.error)) {
      return fail(toastyError("unknown", "the request failed without an error", { operation: name }));
    }
    return r as Result<Data<N>>;
  }

  /** The answer was a success but lacks its data (a missing top field, or a shape that is not an object): an unreadable
   *  answer, kind "unknown" (never a real empty page and never "not found"; only an explicit null means "not found").
   *  The text is fixed: it carries nothing the server sent. */
  function unreadable(name: string): ToastyError {
    return toastyError("unknown", "the server's answer to " + name + " could not be read", { operation: name });
  }

  /** True when `v` is a plain object (not null, not an array). */
  function isObject(v: unknown): boolean {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }

  /** A write that answers true/false: false is a refusal that carries no text; a non-boolean is unreadable. */
  function truth(value: unknown, what: string): Result<true> {
    if (typeof value !== "boolean") return fail(unreadable(what));
    return value ? ok(true as const) : fail(toastyError("unknown", what + ": the server answered false"));
  }

  /** A stored list of tags or performers: an array whose entries are objects with a string id and name, else null. */
  function entries(list: unknown): Array<Record<string, unknown>> | null {
    if (!Array.isArray(list)) return null;
    for (const e of list) if (!isObject(e) || typeof (e as Record<string, unknown>)["id"] !== "string" || typeof (e as Record<string, unknown>)["name"] !== "string") return null;
    return list as Array<Record<string, unknown>>;
  }

  /** A chapter answer: an object with a string id and title and a whole-number image_index, else null. */
  function chapterOf(c: unknown): GalleryChapter | null {
    if (!isObject(c)) return null;
    const o = c as Record<string, unknown>;
    if (typeof o["id"] !== "string" || typeof o["title"] !== "string" || typeof o["image_index"] !== "number" || !Number.isFinite(o["image_index"])) return null;
    return mapChapters([{ id: o["id"], title: o["title"], image_index: o["image_index"] }])[0]!;
  }

  async function guarded<T>(operation: string, run: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await run();
    } catch (e) {
      return fail(unexpected(e, operation));
    }
  }

  return {
    detail(id, opts) {
      return guarded("FindGalleryDetail", async () => {
        const r = await call("FindGalleryDetail", { id }, opts);
        if (r.ok) {
          const top = (r.value as { findGallery?: unknown } | null | undefined)?.findGallery;
          if (top !== null && !isObject(top)) return fail(unreadable("FindGalleryDetail"));
          const gallery = mapGalleryDetail(r.value, url);
          details.set(id, gallery);
          return ok({ gallery, fromMemory: false });
        }
        const kept = details.get(id);
        if (kept !== undefined && isConnectivityError(r.error)) return ok({ gallery: kept, fromMemory: true });
        return fail(r.error);
      });
    },

    images(galleryId, page, sort = GALLERY_DEFAULT_SORT, opts) {
      return guarded("FindImagesCards", async () => {
        const perPage = opts?.perPage ?? GALLERY_IMAGES_PER_PAGE;
        const sortKey = wireSortKey(sort, opts?.randomSeed);
        // The kept copy's key says whether the total was asked for (IV-02 fix): a copy made without the total must not
        // answer an offline read that needs it. A copy WITH the total also answers a read that did not ask for it.
        const keyOf = (withTotal: boolean): string => pageKeyPrefix(galleryId) + [page, perPage, sortKey, sort.direction, withTotal ? "total" : "nototal"].join("|");
        const key = keyOf(opts?.withTotal === true);
        const imageFilter = { galleries: { value: [galleryId], modifier: "INCLUDES" as const } };
        const filter = { page, per_page: perPage, sort: sortKey, direction: sort.direction };
        const reqOpts: RequestOptions = { signal: opts?.signal, timeoutMs: opts?.timeoutMs };
        const [cards, count] = await Promise.all([
          call("FindImagesCards", { filter, image_filter: imageFilter }, reqOpts),
          opts?.withTotal === true
            ? call("CountImages", { filter: { per_page: 1 }, image_filter: imageFilter }, reqOpts).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!cards.ok) {
          const kept = pages.get(key) ?? (opts?.withTotal === true ? undefined : pages.get(keyOf(true)));
          if (kept !== undefined && isConnectivityError(cards.error)) return ok({ ...kept, fromMemory: true });
          return fail(cards.error);
        }
        const top = (cards.value as { findImages?: { images?: unknown } | null } | null | undefined)?.findImages;
        if (!isObject(top) || !Array.isArray(top!.images)) return fail(unreadable("FindImagesCards"));
        const items = mapImages(cards.value, url);
        const counted = count !== null && count.ok ? (count.value as { findImages?: { count?: unknown } | null } | null | undefined)?.findImages?.count : undefined;
        const total = typeof counted === "number" && Number.isFinite(counted) ? counted : null;
        const value: Omit<GalleryImagePage, "fromMemory"> = { items, page, perPage, total, hasMore: items.length >= perPage, sort };
        pages.set(total !== null ? keyOf(true) : keyOf(false), value); // a copy without a total is kept as one without
        return ok({ ...value, fromMemory: false });
      });
    },

    setRating(id, rating100, opts) {
      return guarded("GalleryUpdateRating", async () => {
        // Rule (G13), SOURCE level: a rating is sent only when it is a whole number 1 to 100, or null (the explicit clear). NaN,
        // fractions, 0, negatives and numbers over 100 are refused here, before any request. (A caller that has a rating control
        // maps 0 or less to null first, as the app's controllers do; the gallery page has no controller-level setRating.)
        if (rating100 !== null && !(Number.isInteger(rating100) && rating100 >= 1 && rating100 <= 100)) {
          return fail(toastyError("unknown", "the rating is not a whole number from 1 to 100", { operation: "GalleryUpdateRating" }));
        }
        const r = await call("GalleryUpdateRating", { id, rating100 }, opts);
        if (!r.ok) return fail(r.error);
        forget(id);
        const g = r.value.galleryUpdate;
        if (g === undefined || (g !== null && !isObject(g))) return fail(unreadable("GalleryUpdateRating"));
        if (g === null) return fail(toastyError("not_found", "gallery " + id + " does not exist", { missingIds: [id] }));
        // An answer object without rating100 is unreadable; an explicit null is cleared; a number must be 1 to 100.
        const stored: unknown = (g as { rating100?: unknown }).rating100;
        if (stored === null) return ok(null);
        return typeof stored === "number" && Number.isInteger(stored) && stored >= 1 && stored <= 100 ? ok(stored) : fail(unreadable("GalleryUpdateRating"));
      });
    },

    setTags(id, tagIds, opts) {
      return guarded("GalleryUpdateTags", async () => {
        const r = await call("GalleryUpdateTags", { id, tag_ids: [...tagIds] }, opts);
        if (!r.ok) return fail(r.error);
        forget(id);
        const g = r.value.galleryUpdate;
        if (g === undefined || (g !== null && !isObject(g))) return fail(unreadable("GalleryUpdateTags"));
        if (g === null) return fail(toastyError("not_found", "gallery " + id + " does not exist", { missingIds: [id] }));
        const tags = entries((g as { tags?: unknown }).tags);
        return tags === null ? fail(unreadable("GalleryUpdateTags")) : ok(tags.map((t) => mapTag(t as unknown as Parameters<typeof mapTag>[0], url)));
      });
    },

    setPerformers(id, performerIds, opts) {
      return guarded("GalleryUpdatePerformers", async () => {
        const r = await call("GalleryUpdatePerformers", { id, performer_ids: [...performerIds] }, opts);
        if (!r.ok) return fail(r.error);
        forget(id);
        const g = r.value.galleryUpdate;
        if (g === undefined || (g !== null && !isObject(g))) return fail(unreadable("GalleryUpdatePerformers"));
        if (g === null) return fail(toastyError("not_found", "gallery " + id + " does not exist", { missingIds: [id] }));
        const people = entries((g as { performers?: unknown }).performers);
        return people === null ? fail(unreadable("GalleryUpdatePerformers")) : ok(people.map((p) => mapPerson(p as unknown as Parameters<typeof mapPerson>[0], url)));
      });
    },

    setCover(galleryId, imageId, opts) {
      return guarded("GallerySetCover", async () => {
        const r = await call("GallerySetCover", { input: { gallery_id: galleryId, cover_image_id: imageId } }, opts);
        if (!r.ok) return fail(r.error);
        forget(galleryId);
        return truth(r.value.setGalleryCover, "setGalleryCover");
      });
    },

    resetCover(galleryId, opts) {
      return guarded("GalleryResetCover", async () => {
        const r = await call("GalleryResetCover", { input: { gallery_id: galleryId } }, opts);
        if (!r.ok) return fail(r.error);
        forget(galleryId);
        return truth(r.value.resetGalleryCover, "resetGalleryCover");
      });
    },

    addImages(galleryId, imageIds, opts) {
      return guarded("GalleryAddImages", async () => {
        const r = await call("GalleryAddImages", { input: { gallery_id: galleryId, image_ids: [...imageIds] } }, opts);
        if (!r.ok) return fail(r.error);
        forget(galleryId);
        return truth(r.value.addGalleryImages, "addGalleryImages");
      });
    },

    removeImages(galleryId, imageIds, opts) {
      return guarded("GalleryRemoveImages", async () => {
        const r = await call("GalleryRemoveImages", { input: { gallery_id: galleryId, image_ids: [...imageIds] } }, opts);
        if (!r.ok) return fail(r.error);
        forget(galleryId);
        return truth(r.value.removeGalleryImages, "removeGalleryImages");
      });
    },

    createChapter(galleryId, title, imageIndex, opts) {
      return guarded("GalleryChapterCreate", async () => {
        const r = await call("GalleryChapterCreate", { input: { gallery_id: galleryId, title, image_index: imageIndex } }, opts);
        if (!r.ok) return fail(r.error);
        forget(galleryId);
        const c = r.value.galleryChapterCreate;
        if (c === null) return fail(toastyError("unknown", "galleryChapterCreate answered null"));
        const chapter = chapterOf(c);
        return chapter === null ? fail(unreadable("GalleryChapterCreate")) : ok(chapter);
      });
    },

    updateChapter(id, change, opts) {
      return guarded("GalleryChapterUpdate", async () => {
        const input: { id: string; title?: string; image_index?: number } = { id };
        if (change.title !== undefined) input.title = change.title;
        if (change.imageIndex !== undefined) input.image_index = change.imageIndex;
        const r = await call("GalleryChapterUpdate", { input }, opts);
        if (!r.ok) return fail(r.error);
        // The chapter's gallery is not in the answer: drop every kept copy of galleries' details.
        details.deleteWhere(() => true);
        const c = r.value.galleryChapterUpdate;
        if (c === null) return fail(toastyError("not_found", "chapter " + id + " does not exist", { missingIds: [id] }));
        const chapter = chapterOf(c);
        return chapter === null ? fail(unreadable("GalleryChapterUpdate")) : ok(chapter);
      });
    },

    deleteChapter(id, opts) {
      return guarded("GalleryChapterDestroy", async () => {
        const r = await call("GalleryChapterDestroy", { id }, opts);
        if (!r.ok) return fail(r.error);
        details.deleteWhere(() => true);
        return truth(r.value.galleryChapterDestroy, "galleryChapterDestroy");
      });
    },
  };
}
