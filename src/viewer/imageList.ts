/**
 * IV-01 imageList.ts: the image list reference ("open image N of this list") and its address token. Pure: no DOM, no
 * timers, no reads.
 *
 * Port of the app's lib/features/image/data/image_list_ref.dart (ImageListRef, lines 22-191) with:
 *   imageListPerPage ............ 22-24   -> IMAGE_LIST_PER_PAGE (the gallery data layer's GALLERY_IMAGES_PER_PAGE)
 *   ImageListRef fields ......... 26-94   -> ImageListRef (filter / q are not ported: the plugin's lists are a gallery
 *                                            or an id list, PLAN-GALLERY IV-001; grid flag and grid title are added:
 *                                            the app carries them as separate route arguments, the plugin's ONE token
 *                                            carries them, IV-001 / IV-F01)
 *   ImageListRef.gallery ........ 41-54   -> galleryList
 *   ImageListRef.single ......... 56-61   -> singleList
 *   galleryImageSort ............ 63-65   -> GALLERY_DEFAULT_SORT (src/gallery/sorts.ts)
 *   _resolved (random seed) ..... 98-99   -> resolveRandomSort (sort.dart:99-102 withResolvedRandom)
 *   at .......................... 101-111 -> listAt
 *   withSort .................... 113-122 -> listWithSort
 *   toJson / encode ............. 127-139 -> encodeImageList (JSON, then base64url: see TOKEN below)
 *   decode ...................... 141-183 -> parseImageList
 *   operator == ................. 185-190 -> sameImageList
 * and the ONE random-seed rule of a gallery's default order: lib/features/browse/state/sort_memory.dart:285-299
 * (galleryImagesDefaultSortProvider) -> createGalleryDefaultSort / galleryDefaultSort (rule GV-100).
 *
 * TOKEN (rule IV-F01, IV-001): `encodeImageList(ref)` is the value of `list=` in the viewer's address
 * `<opener path>?<opener query>&image=<id>&list=<token>`. It is base64url (A-Z a-z 0-9 - _, no padding) of a small
 * JSON object, so URLSearchParams writes it unescaped and the string in the address IS the token, byte for byte.
 * `parseImageList(token, { imageId })` never throws; it returns null for anything malformed and for a token made for
 * another image (the app's handoff id check, rule IV-008).
 *
 * Cost: encode / parse O(size of the reference): a gallery list is about 100 characters; an id list grows with its ids.
 */

import {
  GALLERY_DEFAULT_SORT,
  GALLERY_IMAGES_PER_PAGE,
  isImageSortKey,
  wireSortKey,
} from "../gallery/sorts";
import type { GallerySort, ImageSortKey, SortDirection } from "../gallery/sorts";

/** Images per page the viewer and the gallery grid read (rule IV-005: 40; image_list_ref.dart:22-24). */
export const IMAGE_LIST_PER_PAGE = GALLERY_IMAGES_PER_PAGE;

/** Exclusive upper bound for random seeds (sort.dart:93-94, as Kotlin getRandomSort()). */
export const RANDOM_SEED_LIMIT = 100000000;

/** Address query keys of the viewer (rule IV-F01): `image=<id>&list=<token>`. A strip removes only these two. */
export const VIEWER_QUERY_IMAGE = "image";
export const VIEWER_QUERY_LIST = "list";

/** Token format version; a token of another version is rejected. */
export const IMAGE_LIST_TOKEN_VERSION = 1;

/** Longest token parse accepts (characters); longer is rejected as malformed (an address this long is not ours). */
export const IMAGE_LIST_TOKEN_MAX_LENGTH = 65536;

/** Draws a seed in [0, limit). Injected so tests are deterministic. */
export type NextSeed = (limit: number) => number;

export const defaultNextSeed: NextSeed = (limit) => Math.floor(Math.random() * limit);

/** A sort of an image list. `seed` is set exactly when `key` is "random" (rule IV-010); null otherwise. */
export interface ImageListSort {
  readonly key: ImageSortKey;
  readonly direction: SortDirection;
  readonly seed: number | null;
}

/**
 * A list of images and the position of the opened image in it (image_list_ref.dart:26-94).
 * Exactly one of `galleryId` / `ids` is set: a gallery's images (filter galleries INCLUDES [id], rule IV-007) or an
 * id list (a single image is an id list of one, rule IV-006).
 */
export interface ImageListRef {
  readonly galleryId: string | null;
  readonly ids: ReadonlyArray<string> | null;
  readonly sort: ImageListSort;
  readonly perPage: number;
  /** Position of the opened image (0-based, rule IV-008). */
  readonly index: number;
  /** Id of the opened image when known; parse checks it (rule IV-008). */
  readonly imageId: string | null;
  /** Opened in grid mode (a Feed gallery post set to Grid, rule IV-016 / F-182). */
  readonly grid: boolean;
  /** The grid's title (the Feed post title), or null. */
  readonly title: string | null;
}

/** True for a list of ids (the app's isSingle, image_list_ref.dart:96). */
export function isIdList(ref: ImageListRef): boolean {
  return ref.ids !== null;
}

function validSeed(seed: unknown): seed is number {
  return typeof seed === "number" && Number.isInteger(seed) && seed >= 0 && seed < RANDOM_SEED_LIMIT;
}

/**
 * Gives a random sort a seed (rule IV-010: "a random sort gets a seed when the list is made"; sort.dart:99-102).
 * A sort that is not random gets seed null; a random sort that already has a valid seed keeps it.
 */
export function resolveRandomSort(
  sort: GallerySort & { readonly seed?: number | null },
  nextSeed: NextSeed = defaultNextSeed,
): ImageListSort {
  if (sort.key !== "random") return { key: sort.key, direction: sort.direction, seed: null };
  if (validSeed(sort.seed)) return { key: sort.key, direction: sort.direction, seed: sort.seed };
  const drawn = Math.floor(nextSeed(RANDOM_SEED_LIMIT));
  const seed = validSeed(drawn) ? drawn : 0;
  return { key: "random", direction: sort.direction, seed };
}

/** The `sort` string the server gets for this list (`random_<seed>` for random; src/gallery/sorts.ts wireSortKey). */
export function listWireSort(ref: ImageListRef): string {
  return wireSortKey(ref.sort, ref.sort.seed);
}

/** The list's sort as the gallery data layer takes it (key and direction; the seed goes as `randomSeed`). */
export function listGallerySort(ref: ImageListRef): GallerySort {
  return { key: ref.sort.key, direction: ref.sort.direction };
}

export interface GalleryListOptions {
  /** Default: the gallery order, path ascending (image_list_ref.dart:49, 63-65). Callers pass the visit's sort. */
  readonly sort?: GallerySort & { readonly seed?: number | null };
  readonly index?: number;
  readonly imageId?: string | null;
  readonly perPage?: number;
  readonly grid?: boolean;
  readonly title?: string | null;
  readonly nextSeed?: NextSeed;
}

/** The images of gallery `galleryId` in `sort` order (image_list_ref.dart:41-54; rules IV-007, IV-010). */
export function galleryList(galleryId: string, opts: GalleryListOptions = {}): ImageListRef {
  return {
    galleryId,
    ids: null,
    sort: resolveRandomSort(opts.sort ?? GALLERY_DEFAULT_SORT, opts.nextSeed),
    perPage: opts.perPage ?? IMAGE_LIST_PER_PAGE,
    index: opts.index ?? 0,
    imageId: opts.imageId ?? null,
    grid: opts.grid ?? false,
    title: opts.title ?? null,
  };
}

/** Just one image, opened from a place that has no list (image_list_ref.dart:56-61; rule IV-006). */
export function singleList(imageId: string): ImageListRef {
  return {
    galleryId: null,
    ids: [imageId],
    sort: { key: GALLERY_DEFAULT_SORT.key, direction: GALLERY_DEFAULT_SORT.direction, seed: null },
    perPage: IMAGE_LIST_PER_PAGE,
    index: 0,
    imageId,
    grid: false,
    title: null,
  };
}

/**
 * A list of these ids in this order, opened at `index` (the plugin's id list: rule IV-001 "gallery id or id list").
 * The order is the ids' order (see pagedList.ts imageListSourceFromGallery).
 */
export function idList(
  ids: ReadonlyArray<string>,
  opts: { readonly index?: number; readonly imageId?: string | null; readonly perPage?: number } = {},
): ImageListRef {
  return {
    galleryId: null,
    ids: [...ids],
    sort: { key: GALLERY_DEFAULT_SORT.key, direction: GALLERY_DEFAULT_SORT.direction, seed: null },
    perPage: opts.perPage ?? IMAGE_LIST_PER_PAGE,
    index: opts.index ?? 0,
    imageId: opts.imageId ?? null,
    grid: false,
    title: null,
  };
}

/** The same list at another position (image_list_ref.dart:101-111). The seed, grid flag and title stay. */
export function listAt(ref: ImageListRef, index: number, imageId: string | null = null): ImageListRef {
  return { ...ref, index, imageId };
}

/**
 * The same images in `next` order, from the first one (image_list_ref.dart:113-122; rule IV-009: a sort change
 * restarts at position 0; rule IV-010: a random sort gets a NEW seed unless `next` carries one).
 */
export function listWithSort(
  ref: ImageListRef,
  next: GallerySort & { readonly seed?: number | null },
  nextSeed: NextSeed = defaultNextSeed,
): ImageListRef {
  return { ...ref, sort: resolveRandomSort(next, nextSeed), index: 0, imageId: null };
}

// ---- the ONE random-seed rule of a gallery's default order (rule GV-100; sort_memory.dart:285-299) ------------------

/**
 * Resolves the gallery default order's random seed ONCE PER DEFAULT VALUE (rule GV-100, the app's
 * galleryImagesDefaultSortProvider): while the default (key and direction) stays the same, every caller (the gallery
 * page, the viewer's grid, a Feed card's collage) gets the same seed, so they read the same order, random included.
 * A new default value ("Use as default") draws a new seed; going back to an earlier value draws a new one too (the
 * app's provider recomputes on every change; it keeps no history). A seed carried by `sort` itself is ignored: the
 * default is stored without its seed (sort_memory.dart:52 "random without its seed").
 */
export interface GalleryDefaultSort {
  resolve(defaultSort: GallerySort): ImageListSort;
}

export function createGalleryDefaultSort(nextSeed: NextSeed = defaultNextSeed): GalleryDefaultSort {
  let lastKey: string | null = null;
  let last: ImageListSort | null = null;
  return {
    resolve(defaultSort) {
      const key = defaultSort.key + "|" + defaultSort.direction;
      if (last !== null && key === lastKey) return last;
      lastKey = key;
      last = resolveRandomSort({ key: defaultSort.key, direction: defaultSort.direction }, nextSeed);
      return last;
    },
  };
}

/** The one shared instance of this page load: the gallery page and the viewer both call it (rule GV-100, IV-01). */
export const sharedGalleryDefaultSort: GalleryDefaultSort = createGalleryDefaultSort();

/** The gallery default order with its seed, from the shared instance. */
export function galleryDefaultSort(defaultSort: GallerySort): ImageListSort {
  return sharedGalleryDefaultSort.resolve(defaultSort);
}

// ---- token (rule IV-F01, IV-001, IV-008) -----------------------------------------------------------------------------

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_INDEX: ReadonlyMap<string, number> = new Map([...B64URL].map((c, i) => [c, i] as [string, number]));

function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]! + B64URL[(n >> 6) & 63]! + B64URL[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]! + B64URL[(n >> 6) & 63]!;
  }
  return out;
}

/** Null for a character outside base64url or an impossible length. */
function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (const c of text) {
    const v = B64URL_INDEX.get(c);
    if (v === undefined) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  // Leftover bits must be zero (a canonical encoding), else the token was altered.
  if ((acc & ((1 << bits) - 1)) !== 0) return null;
  return out.subarray(0, o);
}

/**
 * The address token of `ref` (rule IV-F01; image_list_ref.dart:127-139). Deterministic: the same reference gives the
 * same string. Fields: v version, g gallery id | ids, s sort key, d direction, r seed (random only), pp per page,
 * i index, id opened image, gr grid flag, t grid title.
 */
export function encodeImageList(ref: ImageListRef): string {
  // Insertion order fixes the field order, so one reference always gives one string.
  const ordered: Record<string, unknown> = { v: IMAGE_LIST_TOKEN_VERSION };
  if (ref.galleryId !== null) ordered.g = ref.galleryId;
  if (ref.ids !== null) ordered.ids = [...ref.ids];
  ordered.s = ref.sort.key;
  ordered.d = ref.sort.direction;
  if (ref.sort.key === "random" && ref.sort.seed !== null) ordered.r = ref.sort.seed;
  ordered.pp = ref.perPage;
  ordered.i = ref.index;
  if (ref.imageId !== null) ordered.id = ref.imageId;
  if (ref.grid) ordered.gr = true;
  if (ref.title !== null) ordered.t = ref.title;
  return toBase64Url(new TextEncoder().encode(JSON.stringify(ordered)));
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

function isIndex(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

export interface ParseImageListOptions {
  /** The image the address opens (`image=`): a token whose recorded id differs is rejected (rule IV-008). */
  readonly imageId?: string | null;
  /** Draws a seed for a random token that carries none (rule IV-010). */
  readonly nextSeed?: NextSeed;
}

/**
 * Reads a token back (image_list_ref.dart:141-183). Never throws. Null when:
 *  - it is not a string, empty, too long, not base64url, not UTF-8, not JSON, not an object, of another version;
 *  - it has neither or both of a gallery id and an id list, an empty id list, or an id that is not a non-empty string;
 *  - the sort key is not an image sort key the plugin knows (src/gallery/sorts.ts), the direction is not ASC / DESC;
 *  - a seed is present and is not an integer in [0, RANDOM_SEED_LIMIT), or is present on a sort that is not random;
 *  - per page is not a positive integer, the index is not a non-negative integer;
 *  - the recorded image id is present and not a string, the grid flag is not true, the title is not a string;
 *  - `opts.imageId` is given and the token records ANOTHER image id (rule IV-008, the handoff id check).
 * A token without a recorded id takes `opts.imageId` (as the app). A random token without a seed gets one (IV-010).
 */
export function parseImageList(token: unknown, opts: ParseImageListOptions = {}): ImageListRef | null {
  try {
    if (typeof token !== "string" || token.length === 0 || token.length > IMAGE_LIST_TOKEN_MAX_LENGTH) return null;
    const bytes = fromBase64Url(token);
    if (bytes === null) return null;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
    const o = json as Record<string, unknown>;
    if (o.v !== IMAGE_LIST_TOKEN_VERSION) return null;
    const hasGallery = o.g !== undefined;
    const hasIds = o.ids !== undefined;
    if (hasGallery === hasIds) return null;
    if (hasGallery && !isNonEmptyString(o.g)) return null;
    let ids: string[] | null = null;
    if (hasIds) {
      if (!Array.isArray(o.ids) || o.ids.length === 0) return null;
      if (!o.ids.every(isNonEmptyString)) return null;
      ids = [...(o.ids as string[])];
    }
    if (typeof o.s !== "string" || !isImageSortKey(o.s)) return null;
    if (o.d !== "ASC" && o.d !== "DESC") return null;
    if (o.r !== undefined && (o.s !== "random" || !validSeed(o.r))) return null;
    if (typeof o.pp !== "number" || !Number.isSafeInteger(o.pp) || o.pp <= 0) return null;
    if (!isIndex(o.i)) return null;
    if (o.id !== undefined && !isNonEmptyString(o.id)) return null;
    if (o.gr !== undefined && o.gr !== true) return null;
    if (o.t !== undefined && typeof o.t !== "string") return null;
    const recorded = o.id as string | undefined;
    const asked = opts.imageId ?? null;
    // Rule IV-008: a token made for another image is rejected (image_list_ref.dart:165).
    if (asked !== null && recorded !== undefined && recorded !== asked) return null;
    return {
      galleryId: hasGallery ? (o.g as string) : null,
      ids,
      sort: resolveRandomSort(
        { key: o.s, direction: o.d, seed: o.r as number | undefined },
        opts.nextSeed,
      ),
      perPage: o.pp,
      index: o.i,
      imageId: recorded ?? asked,
      grid: o.gr === true,
      title: (o.t as string | undefined) ?? null,
    };
  } catch {
    return null;
  }
}

/** Same list, same position: equal tokens (image_list_ref.dart:185-190). */
export function sameImageList(a: ImageListRef, b: ImageListRef): boolean {
  return encodeImageList(a) === encodeImageList(b);
}

/**
 * The two address values of the viewer for `ref` (rule IV-F01): `image` is the opened image's id, `list` the token.
 * Null when the reference records no image id (an address needs one). On a settle of paging BOTH must be rewritten
 * from `listAt(ref, index, id)`: the token records the index and the id, and a token whose id differs from `image=`
 * is rejected on the next parse (rule IV-008).
 *
 * The token is capped when it is WRITTEN (IMAGE_LIST_TOKEN_MAX_LENGTH, the same length parseImageList accepts), so this
 * never returns a token that a reload would refuse. A list too long for the address gives instead the token of a window
 * of the ids around the opened image (the largest window, halved step by step, that fits; order kept, `index` counted
 * inside the window), and when no window fits (or the opened image is not at `index`) the token of the single image
 * (`singleList`). The places outside the window are not in the address: after a reload the list is that window.
 *
 * RULE: NOTHING LONGER THAN THE CAP IS EVER WRITTEN, THE FALLBACK INCLUDED. The cap also covers the id: `image=` is the
 * same id as the one inside the token, so an id whose single-image token is over the cap (about 49,000 characters or
 * more) cannot be written either way. Then this returns null: NO viewer address at all (no `image=`, no `list=`; the
 * callers write the opener's own query). The viewer still opens and works; Back still closes it; a reload lands on the
 * opener without a viewer. Null is also the answer for a reference without an image id.
 */
export function viewerQueryValues(ref: ImageListRef): { readonly image: string; readonly list: string } | null {
  const full = encodeImageList(ref);
  // A theater (grid) on a gallery whose first photo is not known yet: the token alone (no `image=`), so Back then Forward can reopen it.
  if (ref.imageId === null) return ref.grid && ref.galleryId !== null && full.length <= IMAGE_LIST_TOKEN_MAX_LENGTH ? { image: "", list: full } : null;
  if (full.length <= IMAGE_LIST_TOKEN_MAX_LENGTH) return { image: ref.imageId, list: full };
  const ids = ref.ids;
  if (ids !== null && ids.length > 1 && ids[ref.index] === ref.imageId) {
    for (let n = Math.floor(ids.length / 2); n >= 1; n = Math.floor(n / 2)) {
      const start = Math.min(Math.max(ref.index - Math.floor(n / 2), 0), ids.length - n);
      const token = encodeImageList({ ...ref, ids: ids.slice(start, start + n), index: ref.index - start });
      if (token.length <= IMAGE_LIST_TOKEN_MAX_LENGTH) return { image: ref.imageId, list: token };
    }
  }
  const single = encodeImageList(singleList(ref.imageId));
  return single.length <= IMAGE_LIST_TOKEN_MAX_LENGTH ? { image: ref.imageId, list: single } : null;
}

/**
 * Reads `image=` and `list=` from an address query (rule IV-F01). `imageId` is null without `image=`; `list` is null
 * when `list=` is missing or rejected (for another id, or malformed). What to open then is the host's call (IV-19a).
 */
export function readViewerQuery(
  search: URLSearchParams | string,
  opts: { readonly nextSeed?: NextSeed } = {},
): { readonly imageId: string | null; readonly list: ImageListRef | null } {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const image = params.get(VIEWER_QUERY_IMAGE);
  const imageId = image !== null && image.length > 0 ? image : null;
  const token = params.get(VIEWER_QUERY_LIST);
  const parsed = token === null ? null : parseImageList(token, { imageId, nextSeed: opts.nextSeed });
  // without `image=` only a token that records no id either (the theater's address before its first photo is known, hasViewerImage) is a list
  const list = imageId === null && parsed !== null && parsed.imageId !== null ? null : parsed;
  return { imageId, list };
}
