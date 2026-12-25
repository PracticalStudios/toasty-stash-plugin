/**
 * IV-02 source.ts: what the image viewer READS besides the list pages (no drawing, no timers): the detail of one image
 * and the cards of images BY IDS. Writes are in writes.ts.
 *
 * Port of the app's lib/features/image/data/image_source.dart (ImageSource, lines 28-50; SessionImageSource.detail
 * 108-110 `session.runCached('image-detail:$id', ...)`; the page read 79-106 is pagedList.ts imageListSourceFromGallery).
 * Rule: only through StashData's gql client and contract operation names (core R1); every call takes the caller's
 * RequestOptions (AbortSignal); results never reject (a throw becomes a failed result of kind "unknown").
 *
 * Rules (PLAN-GALLERY):
 *   IV-027 / IV-220  the detail read goes through a plugin read memory (this page load only, never stored): a read that
 *                    fails with kind "offline" or "timeout" is answered from the copy of an earlier read of the same image,
 *                    when there is one (`fromMemory: true`); with no copy the read stays failed (quiet retry). The list
 *                    pages' own copies are in src/gallery/source.ts; a read by ids keeps no copy (it stays failed offline).
 *   IV-006 / IV-001  an id list (and a single image) reads its cards through FindImagesCards with `ids`, 40 per request,
 *                    answered in the order of the ids given (`readImagesByIds`, the shape of pagedList.ts ReadImagesByIds).
 *   G4 / G15         a success that lacks its data (no findImage field, no findImages.images list) is an unreadable answer
 *                    (kind "unknown", fixed text), not "no such image" and not "these ids do not exist".
 *   IV-228           `forget(id)` drops the kept detail of an image after a write that reached the server (the controller
 *                    calls it), so the next read is fresh and an offline read never shows the value from before the write.
 */

import type { Data, RequestOptions, Result, StashData, ToastyError, Variables } from "../core/api";
import type { FindImageDetailResult, GalleryRefFields, OperationName } from "../core/contract";
import { fail, isConnectivityError, isToastyError, ok, toastyError } from "../core/errors";
import { galleryFallbackName } from "../core/galleryTitle";
import { mapImage, mapImages } from "../gallery/mappers";
import type { GalleryImageItem } from "../gallery/types";
import type { ReadImagesByIds } from "./pagedList";

/** Images asked for in one request (the list's page size, IMAGE_LIST_PER_PAGE). */
export const IMAGES_BY_IDS_PER_REQUEST = 40;
/** Most detail copies kept in memory (the oldest is dropped first). */
export const IMAGE_DETAIL_MEMORY_MAX_ENTRIES = 120;

/** A file of an image as the overlay's file fields show it (ImageFile or VideoFile). */
export interface ImageFileView {
  readonly id: string;
  readonly path: string;
  readonly basename: string;
  readonly format: string;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** Text as Stash sent it. */
  readonly modTime: string;
  readonly isVideo: boolean;
  /** Seconds, video only. */
  readonly duration: number | null;
  /** Video codec text as Stash sent it; null for an ImageFile or when Stash sent none (the app's File info shows it, IV-104). */
  readonly videoCodec: string | null;
  /** Audio codec text as Stash sent it; null for an ImageFile or when Stash sent none (IV-104). */
  readonly audioCodec: string | null;
  /** Folder the file is in, or null. */
  readonly folderPath: string | null;
}

/** A gallery the image belongs to (GalleryRef). */
export interface ImageGalleryRef {
  readonly id: string;
  readonly title: string | null;
  readonly coverUrl: string | null;
  /** The name a page may show when `title` is empty: folder's last segment, else the first file's basename, else null. */
  readonly fallbackName: string | null;
}

/** The full detail of one image (the app's ImageDetail): the card plus what only the overlay shows. */
export interface ImageDetailView {
  readonly card: GalleryImageItem;
  readonly code: string | null;
  readonly date: string | null;
  readonly details: string | null;
  readonly photographer: string | null;
  readonly urls: ReadonlyArray<string>;
  readonly files: ReadonlyArray<ImageFileView>;
  readonly galleries: ReadonlyArray<ImageGalleryRef>;
}

/** What detail() resolves with. `image` is null when the image does not exist (the app's `Ok(null)`). */
export interface ImageDetailRead {
  readonly image: ImageDetailView | null;
  /** True when the server could not be reached and this is the copy kept from an earlier read. */
  readonly fromMemory: boolean;
}

/** The viewer's reads (the reading half of the app's ImageSource). */
export interface ImageReads {
  /** Full detail of one image; `image` null when it no longer exists. */
  detail(id: string, opts?: RequestOptions): Promise<Result<ImageDetailRead>>;
  /** The cards of these ids in the order given (a missing id is left out), 40 per request. Shape of ReadImagesByIds. */
  readImagesByIds: ReadImagesByIds;
  /** Drops the kept detail of image `id` (a write reached the server). */
  forget(id: string): void;
}

function list<T>(a: ReadonlyArray<T> | null | undefined): ReadonlyArray<T> {
  return Array.isArray(a) ? a : [];
}

/**
 * The answer was a success but lacks its data (G4 / G15): an unreadable answer, kind "unknown", never a real empty
 * result and never "not found" (only an explicit null for findImage means the image does not exist). The text is fixed:
 * nothing the server sent (no Stash error text, no path) is carried into it.
 */
function unreadable(operation: string): ToastyError {
  return toastyError("unknown", "the server's answer to " + operation + " could not be read", { operation });
}

function isObject(v: unknown): boolean {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** findImage answer into the view; null when Stash has no such image. Total: a missing optional field is null / empty. */
export function mapImageDetail(result: FindImageDetailResult, url: (u: string | null | undefined) => string | null): ImageDetailView | null {
  const d = result?.findImage;
  if (d === null || d === undefined) return null;
  const files: ImageFileView[] = list(d.visual_files as ReadonlyArray<Record<string, unknown>>).map((f) => {
    const video = f["__typename"] === "VideoFile";
    return {
      id: String(f["id"]),
      path: typeof f["path"] === "string" ? f["path"] : "",
      basename: typeof f["basename"] === "string" ? f["basename"] : "",
      format: typeof f["format"] === "string" ? f["format"] : "",
      width: typeof f["width"] === "number" ? f["width"] : 0,
      height: typeof f["height"] === "number" ? f["height"] : 0,
      size: typeof f["size"] === "number" ? f["size"] : 0,
      modTime: typeof f["mod_time"] === "string" ? f["mod_time"] : "",
      isVideo: video,
      duration: video && typeof f["duration"] === "number" ? f["duration"] : null,
      videoCodec: video && typeof f["video_codec"] === "string" ? f["video_codec"] : null,
      audioCodec: video && typeof f["audio_codec"] === "string" ? f["audio_codec"] : null,
      folderPath: (f["parent_folder"] as { path?: string } | null | undefined)?.path ?? null,
    };
  });
  return {
    card: mapImage(d, url),
    code: d.code ?? null,
    date: d.date ?? null,
    details: d.details ?? null,
    photographer: d.photographer ?? null,
    urls: list(d.urls),
    files,
    // The card and the detail fragment both select galleries (two array types in one intersection): use the detail's.
    galleries: list(d.galleries as unknown as ReadonlyArray<GalleryRefFields>).map((g) => ({
      id: g.id,
      title: g.title ?? null,
      coverUrl: url(g.paths?.cover ?? null),
      fallbackName: galleryFallbackName(list(g.files), g.folder?.path),
    })),
  };
}

/**
 * One contract request that never rejects. An answer that is not a result (a string, an array, {}, null) or a failed
 * result without a proper error becomes a failed result of kind "unknown" (the kind the plugin's data layers use for an
 * unreadable answer). Shared with writes.ts.
 */
export async function requestResult<N extends OperationName>(
  stash: StashData, name: N, variables: Variables<N>, opts?: RequestOptions,
): Promise<Result<Data<N>>> {
  let r: unknown;
  try {
    r = await stash.gql.request(name, variables, opts);
  } catch (e) {
    return fail(unexpected(e, name));
  }
  const o = r as { ok?: unknown; error?: unknown } | null;
  if (typeof o !== "object" || o === null || Array.isArray(o) || typeof o.ok !== "boolean") {
    return fail(toastyError("unknown", "the request answered something that is not a result", { operation: name }));
  }
  if (!o.ok && !isToastyError(o.error)) {
    return fail(toastyError("unknown", "the request failed without an error", { operation: name }));
  }
  return r as Result<Data<N>>;
}

export function unexpected(e: unknown, operation: string): ToastyError {
  return toastyError("unknown", e instanceof Error ? e.message : String(e), { operation });
}

export function createImageReads(stash: StashData): ImageReads {
  const url = (u: string | null | undefined): string | null => stash.mediaUrl(u);
  const kept = new Map<string, ImageDetailView | null>();
  const keep = (id: string, v: ImageDetailView | null): void => {
    kept.delete(id);
    kept.set(id, v);
    while (kept.size > IMAGE_DETAIL_MEMORY_MAX_ENTRIES) {
      const oldest = kept.keys().next().value;
      if (oldest === undefined) break;
      kept.delete(oldest);
    }
  };

  return {
    async detail(id, opts) {
      try {
        const r = await requestResult(stash, "FindImageDetail", { id }, opts);
        if (r.ok) {
          const top = (r.value as { findImage?: unknown } | null | undefined)?.findImage;
          if (top !== null && !isObject(top)) return fail(unreadable("FindImageDetail"));
          const image = mapImageDetail(r.value, url);
          keep(id, image);
          return ok({ image, fromMemory: false });
        }
        const copy = kept.get(id);
        if (copy !== undefined && isConnectivityError(r.error)) return ok({ image: copy, fromMemory: true });
        return fail(r.error);
      } catch (e) {
        return fail(unexpected(e, "FindImageDetail"));
      }
    },

    async readImagesByIds(ids, opts) {
      try {
        const wanted = [...ids];
        if (wanted.length === 0) return ok([]);
        const slices: string[][] = [];
        for (let i = 0; i < wanted.length; i += IMAGES_BY_IDS_PER_REQUEST) slices.push(wanted.slice(i, i + IMAGES_BY_IDS_PER_REQUEST));
        const answers = await Promise.all(slices.map((slice) =>
          requestResult(stash, "FindImagesCards", { ids: slice, filter: { page: 1, per_page: slice.length } }, opts)));
        const byId = new Map<string, GalleryImageItem>();
        for (const a of answers) {
          if (!a.ok) return fail(a.error);
          const top = (a.value as { findImages?: { images?: unknown } | null } | null | undefined)?.findImages;
          if (!isObject(top) || !Array.isArray(top!.images)) return fail(unreadable("FindImagesCards"));
          for (const c of mapImages(a.value, url)) byId.set(c.id, c);
        }
        const items: GalleryImageItem[] = [];
        const seen = new Set<string>();
        for (const id of wanted) {
          const c = byId.get(id);
          if (c !== undefined && !seen.has(id)) {
            seen.add(id);
            items.push(c);
          }
        }
        return ok(items);
      } catch (e) {
        return fail(unexpected(e, "FindImagesCards"));
      }
    },

    forget(id) {
      kept.delete(id);
    },
  };
}
