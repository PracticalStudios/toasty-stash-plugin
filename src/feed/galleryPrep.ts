/**
 * FD-08: the Feed gallery card's logic without any drawing. Pure TypeScript: no DOM, no React, and no timer except
 * through the platform's scheduler that the caller passes in, so a test drives it with a fake clock.
 *
 * Three parts (line references "dart:N" are the app's lib/features/feed/):
 *  1. The reveal rule of the collage (decisions D211, D214; ui/feed_gallery_card.dart `_CollageState`, 438-).
 *  2. Gallery preparation (inventory rows FS-104 to FS-111; state/feed_gallery_prep.dart): the first pictures of every
 *     gallery of a page are read before the page shows, and each collage is laid out at the card width, so the card
 *     has its final height on its first draw. Rows FS-104..FS-111 are THIS piece's (plan row FD-08).
 *  3. A small cache of card layouts (state/feed_collage_cache.dart), so the layout runs once per card and width.
 * The layout itself is never computed here: every number comes from feedGalleryCard (albumLayout.ts, FD-07).
 */
import type { FeedItem, Result, Scheduler } from "../core/api";
import type { ImageCardFields } from "../core/contract";
import { feedGalleryCard, effectiveBatchSize, feedGalleryReadSize, feedGridSizes } from "./albumLayout";
import type { GalleryCardLayout, WindowSize } from "./api";

// ---------------------------------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------------------------------

/** The longest a collage waits for its last picture before it shows anyway (dart: ui/feed_gallery_card.dart:403
 *  feedGalleryRevealCap, 3 s; decision D211). */
export const GALLERY_REVEAL_CAP_MS = 3000;
/** The collage's fade-in (StashTokens.durImageFade = token --ts-dur-image-fade, 260 ms; dart: _CollageState._fade). */
export const GALLERY_FADE_MS = 260;
/**
 * WEB ADAPTATION of the app's "first build" (dart: `_firstBuild` in _CollageState, true until the first frame ends):
 * the app's pictures report "already decoded" during the first frame. In a browser a cached picture is reported a
 * moment later (the picture is created when its frame is seen by the observer), so the first-build window is this long.
 * A picture reported inside it counts as already decoded; if all of them do, the reveal has no fade.
 */
export const GALLERY_FIRST_BUILD_MS = 100;
/** Galleries per batch request (dart: state/feed_gallery_prep.dart:103 feedGalleryPrepBatch). */
export const GALLERY_PREP_BATCH = 16;
/** Prepared galleries kept, the least recently stored dropped first (dart: feed_gallery_prep.dart:66 cap, FS-108). */
export const PREPARED_GALLERIES_CAP = 400;
/** The longest the page waits for its galleries' first pictures (dart: feed_gallery_prep.dart galleryPrepCap, FS-110). */
export const GALLERY_PREP_CAP_MS = 2500;
/** Card layouts kept (the app's collage cache; same size as the prepared galleries). */
export const COLLAGE_CACHE_CAP = 400;

// ---------------------------------------------------------------------------------------------------------------------
// 1. The reveal rule
// ---------------------------------------------------------------------------------------------------------------------

export type GalleryRevealState = "waiting" | "revealing" | "revealed";

export interface GalleryRevealOptions {
  /** How many pictures the collage has (its cells). */
  readonly cells: number;
  readonly scheduler: Scheduler;
  /** Default GALLERY_REVEAL_CAP_MS. */
  readonly capMs?: number;
  /** Default GALLERY_FADE_MS. */
  readonly fadeMs?: number;
  /** Default GALLERY_FIRST_BUILD_MS. */
  readonly firstBuildMs?: number;
  /** Reduced motion: the reveal has no fade (dart: `_reduced`). */
  readonly reducedMotion?: boolean;
}

export interface GalleryReveal {
  state(): GalleryRevealState;
  /** Cell `index`'s picture is decoded (a repeated call for the same cell does nothing; a late call after the cap
   *  changes nothing: the cell shows its own picture). May be called before `start()`. */
  cellDecoded(index: number): void;
  setReducedMotion(on: boolean): void;
  /** Arms the 3 s cap and the first-build window. Call once, when the collage is first drawn (dart: initState). */
  start(): void;
  subscribe(listener: (state: GalleryRevealState) => void): () => void;
  /** Cancels both timers. */
  dispose(): void;
}

/**
 * The rule (dart: _CollageState, feed_gallery_card.dart:438-): the collage's pictures load hidden under the placeholder.
 *  - The cap starts when the collage is first drawn (initState: Timer(feedGalleryRevealCap, _reveal)). A collage with no
 *    cells has nothing to wait for and is revealed at once (dart: no loader).
 *  - When every cell has reported its picture decoded, the reveal starts at once (`_onShown`). If that happened inside
 *    the first build and every picture was already decoded then (`_firstBuild && _allSync`), the reveal has no fade
 *    (also under reduced motion): the state goes straight to "revealed". Otherwise the state is "revealing" (the
 *    placeholder fades out) for the fade, then "revealed" (the placeholder is gone).
 *  - When the cap passes first, the reveal starts the same way (with a fade); a picture still missing keeps its own
 *    loading look and shows itself when it arrives (the card does that, not this rule).
 *  - Scrolling away and back builds a new collage, so a new reveal: pictures the browser still has report inside the
 *    first-build window, and the reveal is instant.
 */
export function createGalleryReveal(opts: GalleryRevealOptions): GalleryReveal {
  const sched = opts.scheduler;
  const capMs = opts.capMs ?? GALLERY_REVEAL_CAP_MS;
  const fadeMs = opts.fadeMs ?? GALLERY_FADE_MS;
  const firstBuildMs = opts.firstBuildMs ?? GALLERY_FIRST_BUILD_MS;
  const total = Math.max(0, Math.floor(opts.cells));
  let reduced = opts.reducedMotion === true;
  let state: GalleryRevealState = total === 0 ? "revealed" : "waiting";
  let started = false;
  let disposed = false;
  let firstBuild = true;
  let allSync = true;
  let revealing = total === 0;
  const shown = new Set<number>();
  let capTimer: number | null = null;
  let firstTimer: number | null = null;
  let fadeTimer: number | null = null;
  const listeners = new Set<(s: GalleryRevealState) => void>();

  const set = (next: GalleryRevealState): void => {
    if (state === next) return;
    state = next;
    for (const l of Array.from(listeners)) l(state);
  };
  const clear = (h: number | null): null => {
    if (h !== null) sched.clearTimeout(h);
    return null;
  };
  const reveal = (instant: boolean): void => {
    if (disposed || revealing) return;
    revealing = true;
    capTimer = clear(capTimer);
    if (instant || reduced) {
      set("revealed");
      return;
    }
    set("revealing");
    fadeTimer = sched.setTimeout(() => { fadeTimer = null; if (!disposed) set("revealed"); }, fadeMs);
  };
  const allIn = (): boolean => shown.size >= total;

  return {
    state: () => state,
    cellDecoded(index) {
      if (disposed || !Number.isInteger(index) || index < 0 || index >= total) return;
      if (!firstBuild) allSync = false;
      // `has` then `add`: a JS Set's add returns the Set, never false (the Dart form `!shown.add(i)` does not port).
      const repeat = shown.has(index);
      shown.add(index);
      if (repeat || revealing) return;
      // Reports before start() are inside the first build; the check waits for start().
      if (started && allIn()) reveal(firstBuild && allSync);
    },
    setReducedMotion(on) { reduced = on; },
    start() {
      if (started || disposed) return;
      started = true;
      if (revealing) return;
      capTimer = sched.setTimeout(() => { capTimer = null; reveal(false); }, capMs);
      firstTimer = sched.setTimeout(() => { firstTimer = null; firstBuild = false; }, firstBuildMs);
      if (allIn()) reveal(firstBuild && allSync);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      disposed = true;
      capTimer = clear(capTimer);
      firstTimer = clear(firstTimer);
      fadeTimer = clear(fadeTimer);
      listeners.clear();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Pictures as the card knows them
// ---------------------------------------------------------------------------------------------------------------------

/** One picture of a gallery as the card draws it. */
export interface PreparedPicture {
  readonly id: string;
  /** The thumbnail address (null: no thumbnail: the cell keeps its loading look). */
  readonly url: string | null;
  /** Size of the primary file; null when unknown (the layout counts an unknown side as 1, dart: collageSizesOf). */
  readonly width: number | null;
  readonly height: number | null;
  /** The picture's display title (spoken name of its cell). */
  readonly title: string;
}

/** Title, else the last segment of the first file name (dart: entity_common.dart displayTitleFrom). */
export function imageDisplayTitle(title: string | null | undefined, basenames: ReadonlyArray<string | null | undefined>): string {
  if (typeof title === "string" && title.trim() !== "") return title;
  for (const f of basenames) {
    if (typeof f !== "string" || f.trim() === "") continue;
    const parts = f.split(/[\\/]/).filter((s) => s.length > 0);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "";
}

/** An image of the gallery batch read as the card's picture. `mediaUrl` is StashData.mediaUrl (DATA-CONTRACT rule 6). */
export function preparedPictureOf(img: ImageCardFields, mediaUrl: (u: string | null | undefined) => string | null = (u) => u ?? null): PreparedPicture {
  const f = img.visual_files.length > 0 ? img.visual_files[0] : null;
  return {
    id: img.id,
    url: mediaUrl(img.paths.thumbnail),
    width: f ? f.width : null,
    height: f ? f.height : null,
    title: imageDisplayTitle(img.title, img.visual_files.map((v) => v.basename)),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Preparation (FS-104 .. FS-111)
// ---------------------------------------------------------------------------------------------------------------------

/** The Feed list's card width and the browser window, noted by the Feed on every layout (dart: FeedGalleryGeometry). */
export interface GalleryGeometry {
  readonly cardWidth: number;
  readonly window: WindowSize;
}

/** A gallery post as preparation needs it. */
export interface PrepGallery {
  readonly id: string;
  /** "gallery-12". */
  readonly key: string;
  readonly hydrated: boolean;
  /** The gallery's picture count (its own, else the post's, else 0; dart: _countOf). */
  readonly count: number;
  /** The two counts the badge rule reads (feedGalleryCard), and the cover's size for the waiting height. */
  readonly galleryCount: number | null;
  readonly postCount: number | null;
  readonly coverWidth: number | null;
  readonly coverHeight: number | null;
}

/** The gallery of a Feed item, or null for a scene (dart: feed_gallery_prep.dart `!i.isScene`). */
export function prepGalleryOf(item: FeedItem): PrepGallery | null {
  if (item.post.type !== "gallery") return null;
  return {
    id: item.post.id,
    key: item.post.key,
    hydrated: item.scene !== null || item.gallery !== null,
    count: item.gallery?.image_count ?? item.post.imageCount ?? 0,
    galleryCount: item.gallery?.image_count ?? null,
    postCount: item.post.imageCount,
    coverWidth: item.gallery?.cover?.visual_files[0]?.width ?? null,
    coverHeight: item.gallery?.cover?.visual_files[0]?.height ?? null,
  };
}

/** Prepared first pictures per gallery (dart: FeedPreparedGalleries). The plugin has one picture order (Stash's
 *  default), so the key is the gallery id alone. */
export interface PreparedGalleries {
  /** FS-107: gallery `id`'s pictures when at least `need` of them were prepared, or all the gallery has (`count`), or
   *  the read came back shorter than it asked for; null otherwise. */
  batch(id: string, need: number, count: number): ReadonlyArray<PreparedPicture> | null;
  /** The pictures last stored for gallery `id`, however many they are (null: never read). A card that has drawn a collage keeps these until
   *  the larger batch it now needs has arrived (galleryPicturesFor). */
  latest(id: string): ReadonlyArray<PreparedPicture> | null;
  /** FS-108: stores a read; the least recently stored go first past 400. */
  put(id: string, pictures: ReadonlyArray<PreparedPicture>, asked: number): void;
  readonly size: number;
}

export function createPreparedGalleries(cap: number = PREPARED_GALLERIES_CAP): PreparedGalleries {
  const lists = new Map<string, { pictures: ReadonlyArray<PreparedPicture>; asked: number }>();
  return {
    batch(id, need, count) {
      const e = lists.get(id);
      if (e === undefined) return null;
      const n = e.pictures.length;
      if (n >= need || n >= count || n < e.asked) return e.pictures;
      return null;
    },
    latest(id) {
      const e = lists.get(id);
      return e === undefined ? null : e.pictures;
    },
    put(id, pictures, asked) {
      lists.delete(id);
      lists.set(id, { pictures, asked });
      while (lists.size > cap) {
        const first = lists.keys().next();
        if (first.done) break;
        lists.delete(first.value);
      }
    },
    get size() { return lists.size; },
  };
}

/**
 * The pictures a gallery card is drawn from, for the card AND for the list's estimate of it (one function, so the two cannot differ): the
 * batch the current need is met by (`exact`), else the pictures read earlier, however few (a card that showed a collage keeps it until the
 * larger batch arrives; it never falls back to the waiting placeholder), else none. The store holds pictures only for galleries that were read
 * hydrated, so no hydration test is needed here: nothing is stored for a gallery whose data was not there.
 */
export function galleryPicturesFor(prepared: PreparedGalleries, g: { readonly id: string; readonly count: number }, need: number):
  { readonly pictures: ReadonlyArray<PreparedPicture> | null; readonly exact: boolean } {
  const exact = prepared.batch(g.id, need, g.count);
  if (exact !== null) return { pictures: exact, exact: true };
  return { pictures: prepared.latest(g.id), exact: false };
}

/** The inputs of one card's layout. */
export interface GalleryLayoutInput {
  readonly itemKey: string;
  readonly pictures: ReadonlyArray<PreparedPicture>;
  readonly galleryCount: number | null | undefined;
  readonly postCount: number | null | undefined;
  readonly hydrated: boolean;
  readonly cardWidth: number;
  readonly gridSize: number;
  readonly window: WindowSize;
  readonly coverWidth?: number | null;
  readonly coverHeight?: number | null;
}

/** Card layouts, one per card, width and picture shapes (dart: state/feed_collage_cache.dart). */
export interface CollageCache {
  /** The layout for `input`; computed on the first call, the same object after that. */
  layoutFor(input: GalleryLayoutInput): GalleryCardLayout;
  /** True when `layoutFor(input)` would not compute. */
  has(input: GalleryLayoutInput): boolean;
  readonly size: number;
}

function layoutKey(i: GalleryLayoutInput): string {
  const size = effectiveBatchSize(i.gridSize, i.cardWidth, i.window);
  const shapes = i.pictures.slice(0, Math.max(0, size)).map((p) => `${p.width ?? 1}x${p.height ?? 1}`).join(",");
  return [i.itemKey, Math.floor(i.cardWidth), i.cardWidth, i.gridSize, i.window.width, i.window.height, i.galleryCount ?? "-", i.postCount ?? "-",
    i.hydrated ? 1 : 0, i.coverWidth ?? "-", i.coverHeight ?? "-", shapes].join("|");
}

export function createCollageCache(cap: number = COLLAGE_CACHE_CAP): CollageCache {
  const map = new Map<string, GalleryCardLayout>();
  return {
    layoutFor(input) {
      const k = layoutKey(input);
      const hit = map.get(k);
      if (hit !== undefined) {
        map.delete(k);
        map.set(k, hit);
        return hit;
      }
      const made = feedGalleryCard({
        pictures: input.pictures, galleryCount: input.galleryCount, postCount: input.postCount, hydrated: input.hydrated,
        cardWidth: input.cardWidth, gridSize: input.gridSize, window: input.window, coverWidth: input.coverWidth, coverHeight: input.coverHeight,
      });
      map.set(k, made);
      while (map.size > cap) {
        const first = map.keys().next();
        if (first.done) break;
        map.delete(first.value);
      }
      return made;
    },
    has: (input) => map.has(layoutKey(input)),
    get size() { return map.size; },
  };
}

/** FS-106: pictures a card reads: the larger of its batch and the grid size; with unknown geometry (no layout yet) the
 *  largest grid size (dart: feed_gallery_prep.dart:117-122). */
export function galleryReadSize(gridSize: number, geometry: GalleryGeometry | null): number {
  return geometry !== null && geometry.cardWidth > 0
    ? feedGalleryReadSize(gridSize, geometry.cardWidth, geometry.window)
    : feedGridSizes[feedGridSizes.length - 1];
}

/** StashData.galleryImages without its options (DATA-CONTRACT: FeedGalleryImagesBatch, at most 16 galleries a request).
 *  Rows FS-105's second half (one request per gallery when the source cannot batch) has no web counterpart: the
 *  plugin's data layer always batches. */
export type ReadGalleryImages = (galleryIds: ReadonlyArray<string>, perGallery: number) =>
  Promise<Result<ReadonlyMap<string, ReadonlyArray<ImageCardFields>>>>;

export interface PrepareArgs {
  readonly readImages: ReadGalleryImages;
  readonly prepared: PreparedGalleries;
  readonly collages: CollageCache;
  readonly items: ReadonlyArray<PrepGallery>;
  readonly gridSize: number;
  readonly geometry: GalleryGeometry | null;
  readonly scheduler: Scheduler;
  readonly mediaUrl?: (u: string | null | undefined) => string | null;
}

const turn = (s: Scheduler): Promise<void> => new Promise<void>((resolve) => { s.setTimeout(resolve, 0); });

/**
 * FS-104, 105, 106, 107, 109, 111 (dart: prepareFeedGalleries, 109-189): reads the first pictures of the hydrated
 * galleries with at least one picture that are not prepared yet, one request per 16 galleries, then lays each collage
 * out at the noted card width, one per scheduler turn (never inside a frame), skipping the ones already laid out.
 * NEVER rejects: a failed read or any error leaves the cards to read their own pictures.
 */
export async function prepareFeedGalleries(a: PrepareArgs): Promise<void> {
  try {
    const geometry = a.geometry !== null && a.geometry.cardWidth > 0 ? a.geometry : null;
    const read = galleryReadSize(a.gridSize, geometry);
    const galleries = a.items.filter((g) => g.hydrated && g.count > 0);
    const missing = galleries.filter((g) => a.prepared.batch(g.id, read, g.count) === null).map((g) => g.id);
    if (missing.length > 0) {
      const reads: Array<ReturnType<ReadGalleryImages>> = [];
      for (let s = 0; s < missing.length; s += GALLERY_PREP_BATCH) reads.push(a.readImages(missing.slice(s, s + GALLERY_PREP_BATCH), read));
      const answers = await Promise.all(reads);
      for (const r of answers) {
        if (!r.ok) continue;
        r.value.forEach((images, id) => a.prepared.put(id, images.map((i) => preparedPictureOf(i, a.mediaUrl)), read));
      }
    }
    if (geometry === null) return;
    const size = effectiveBatchSize(a.gridSize, geometry.cardWidth, geometry.window);
    for (const g of galleries) {
      const l = a.prepared.batch(g.id, size, g.count);
      if (l === null || l.length === 0) continue;
      const input: GalleryLayoutInput = {
        itemKey: g.key, pictures: l, galleryCount: g.galleryCount, postCount: g.postCount, hydrated: g.hydrated,
        cardWidth: geometry.cardWidth, gridSize: a.gridSize, window: geometry.window,
        coverWidth: g.coverWidth, coverHeight: g.coverHeight,
      };
      if (a.collages.has(input)) continue;
      await turn(a.scheduler); // one layout per turn: frames run in between
      a.collages.layoutFor(input);
    }
  } catch {
    // Nothing (more) prepared: the cards read their own.
  }
}

/**
 * FS-110 (dart: prepareFeedGalleriesOf, 207-223): `prepareFeedGalleries`, but the returned promise resolves after at most
 * 2.5 s; the preparation runs on and still fills the caches. Never rejects.
 */
export function prepareFeedGalleriesWithin(a: PrepareArgs, capMs: number = GALLERY_PREP_CAP_MS): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = a.scheduler.setTimeout(resolve, capMs);
    prepareFeedGalleries(a).then(() => { a.scheduler.clearTimeout(timer); resolve(); }, () => { a.scheduler.clearTimeout(timer); resolve(); });
  });
}

/** The height (px) of a card's frame for the list's estimate: final from the first draw when the layout is known. */
export function galleryFrameHeight(collages: CollageCache, input: GalleryLayoutInput): number {
  return collages.layoutFor(input).frameHeight;
}
