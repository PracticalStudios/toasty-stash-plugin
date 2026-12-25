/**
 * IV-08 preloader.ts: neighbour preloading of the image viewer, with a hard bound on held decodes.
 *
 * Port of the app's lib/features/image/ui/viewer_preloader.dart (ViewerPreloader, lines 1-227) as PLAN-GALLERY IV-039,
 * IV-043 .. IV-046 changed it for a browser (the browser has no "evict this decode" call: dropping the reference to the
 * `Image` and cancelling a download that is still running is all that can be done):
 *
 *  - the FULL pictures at -1 and +1 are fetched and decoded ahead (`new Image()` + `decode()`) and held by reference, so a
 *    move either way shows the full picture on its first frame. The page on screen decodes its own: the preloader holds
 *    only its KEY (no second element). At rest at most 3 full decodes are held (PRELOAD_FULL_HELD_MAX): the current page
 *    and its two neighbours;
 *  - the THUMBNAILS at -1 and +1 are decoded ahead the same way (PRELOAD_THUMB_HELD_MAX = 2);
 *  - the full picture two pages ahead in the direction of travel and the thumbnails at -2 and +2 are fetched at LOW
 *    priority only (`fetchPriority = "low"`, no decode): bytes into the browser's cache, nothing else;
 *  - every decode-ahead is low priority too, and the page on screen asks for its own picture at high priority, so no
 *    warm-up ever delays the page on screen (the app: "read-ahead is a low-priority want, never a canceller");
 *  - on each settle every reference the new set does not keep is released and its download, if still running, is
 *    cancelled. Work both settles want goes on (compared by URL, not by page index; after a re-sort the same picture at a
 *    new index is kept).
 *
 * `neighbors` false (the app's "Off") keeps only the current key and cancels everything else; the plugin's constant is
 * true (PLAN IV-047: the Off choice has no home).
 *
 * Cost per settle: O(K) map operations with K <= 9 tracked URLs; at most 4 new requests when travelling steadily (the
 * full and the thumbnail at +2, plus the full and the thumbnail now at +1 were warmed one settle earlier, so they upgrade
 * to a decode without a new request). Memory at rest: 3 display decodes of full pictures + 2 thumbnail decodes (measured
 * in the browser: see the IV-08 hand-back).
 *
 * No DOM at import; `makeImage` is injected (default `new Image()`), so a test passes a fake.
 */

import type { GalleryImageItem } from "../gallery/types";

/** Most full decodes held at rest: the current page and its two neighbours (viewer_preloader.dart:7-9). */
export const PRELOAD_FULL_HELD_MAX = 3;
/** Most thumbnail decodes the preloader makes ahead: the thumbnails at -1 and +1. */
export const PRELOAD_THUMB_HELD_MAX = 2;
/** Pages ahead whose bytes are warmed (low priority, no decode). */
export const PRELOAD_WARM_DISTANCE = 2;

/** What the preloader needs of an image entry (the viewer's list item). */
export type PreloadEntry = Pick<GalleryImageItem, "id" | "thumbnailUrl" | "imageUrl" | "isVideo">;

/** A settle's work starts this long after the call (see ViewerPreloader.settle). */
export const PRELOAD_START_DELAY_MS = 50;

export interface PreloaderEnv {
  /** Makes an image element (default: `new Image()`). */
  readonly makeImage?: () => HTMLImageElement;
  /** Runs `fn` after `ms` and returns a function that cancels it (default: window.setTimeout / clearTimeout). */
  readonly defer?: (fn: () => void, ms: number) => () => void;
}

export interface PreloadSettle {
  /** The settled page. */
  readonly index: number;
  /** The direction of the last move: negative = backward, else forward (the likelier next page queues first). */
  readonly direction: number;
  /** The entry at a position, or null / undefined when that page is not in memory (nothing is asked for it). */
  readonly entryAt: (index: number) => PreloadEntry | null | undefined;
  /** False = Off (the app's setting): only the current key is kept. Default true. */
  readonly neighbors?: boolean;
}

/** What the preloader holds now (tests and the measurements read this; the page never needs it). */
export interface PreloaderStats {
  /** Positions whose full decode is held (the current one counts: its key is held). */
  readonly fullIndexes: ReadonlyArray<number>;
  /** Positions whose thumbnail decode-ahead is held. */
  readonly thumbIndexes: ReadonlyArray<number>;
  /** URLs whose bytes are being warmed. */
  readonly warmUrls: ReadonlyArray<string>;
  /** Decode-aheads that finished (decode() resolved) among the held ones. */
  readonly decodedFull: number;
  readonly decodedThumbs: number;
  /** Totals since the preloader was made. */
  readonly requested: number;
  readonly cancelled: number;
}

export interface ViewerPreloader {
  /**
   * Records the settle; its work (new requests, releases) starts PRELOAD_START_DELAY_MS later and a newer settle inside that
   * time replaces it (pages flipped past quickly ask for nothing). The delay also puts every request of the preloader AFTER the
   * page's own <img> elements of this render: measured in Chromium, preloader requests made BEFORE the page's own (6 low-priority
   * requests on the 6 connections) delayed the page on screen by the full latency of those requests (2 s of 2 s in the test).
   */
  settle(args: PreloadSettle): void;
  /** Runs a waiting settle now (tests; a close). */
  flush(): void;
  /** Drops every reference and cancels every running download (viewer closed, list replaced). */
  clear(): void;
  stats(): PreloaderStats;
}

interface Held {
  index: number;
  readonly url: string;
  /** Null for the current page's key (the page decodes its own). */
  img: HTMLImageElement | null;
  decoded: boolean;
}

function defaultMakeImage(): HTMLImageElement {
  return new Image();
}

/** Stops an image's download and drops its source; listeners are gone with the element's reference. */
function release(img: HTMLImageElement | null): boolean {
  if (img === null) return false;
  try {
    img.onload = null;
    img.onerror = null;
    // an empty src stops the download; removeAttribute("src") on an element that is not in the page leaves it held by the browser for the life of the tab (a leak)
    img.src = "";
  } catch {
    /* a fake element */
  }
  return true;
}

export function createViewerPreloader(env: PreloaderEnv = {}): ViewerPreloader {
  const make = env.makeImage ?? defaultMakeImage;
  const defer = env.defer ?? ((fn: () => void, ms: number): (() => void) => {
    const h = window.setTimeout(fn, ms);
    return () => window.clearTimeout(h);
  });
  let cancelPending: (() => void) | null = null;
  let waiting: PreloadSettle | null = null;
  let full = new Map<string, Held>();
  let thumbs = new Map<string, Held>();
  let warm = new Map<string, HTMLImageElement>();
  let requested = 0;
  let cancelled = 0;

  /** A background fetch of `url`: low priority, started now. */
  function fetchLow(url: string): HTMLImageElement {
    const img = make();
    try {
      img.decoding = "async";
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
    } catch {
      /* a fake element */
    }
    img.src = url;
    requested++;
    return img;
  }

  /** Starts the decode of an image already fetching or loaded; a failure only leaves it undecoded. */
  function decodeAhead(h: Held): void {
    const img = h.img;
    if (img === null) return;
    try {
      const p = img.decode();
      void p.then(() => { if (h.img === img) h.decoded = true; }, () => undefined);
    } catch {
      /* a fake element without decode() */
    }
  }

  function apply(args: PreloadSettle): void {
    const neighbors = args.neighbors !== false;
    const travel = args.direction < 0 ? -1 : 1;
    const nextFull = new Map<string, Held>();
    const nextThumbs = new Map<string, Held>();
    const nextWarm = new Map<string, HTMLImageElement>();

    /** Keeps the decode-ahead of `url` for page `at`: the one already held, a warmed element upgraded, or a new fetch. */
    function hold(held: Map<string, Held>, into: Map<string, Held>, url: string | null | undefined, at: number, ahead: boolean): void {
      if (url === null || url === undefined || url === "" || into.has(url)) return;
      const was = held.get(url);
      if (was !== undefined && (was.img !== null || !ahead)) {
        was.index = at;
        into.set(url, was);
        return;
      }
      if (!ahead) {
        into.set(url, { index: at, url, img: null, decoded: false });
        return;
      }
      const warmed = warm.get(url);
      const h: Held = { index: at, url, img: warmed ?? fetchLow(url), decoded: false };
      if (warmed !== undefined) warm.delete(url);
      into.set(url, h);
      decodeAhead(h);
    }

    function warmUp(url: string | null | undefined): void {
      if (!neighbors || url === null || url === undefined || url === "" || nextWarm.has(url)) return;
      if (nextFull.has(url) || nextThumbs.has(url)) return;
      const have = warm.get(url);
      if (have !== undefined) {
        nextWarm.set(url, have);
        warm.delete(url);
        return;
      }
      const was = full.get(url)?.img ?? thumbs.get(url)?.img ?? null;
      nextWarm.set(url, was ?? fetchLow(url));
    }

    const cur = args.entryAt(args.index);
    if (cur !== null && cur !== undefined && !cur.isVideo) hold(full, nextFull, cur.imageUrl, args.index, false);
    if (neighbors) {
      for (const d of [travel, -travel]) {
        const c = args.entryAt(args.index + d);
        if (c === null || c === undefined) continue;
        hold(thumbs, nextThumbs, c.thumbnailUrl, args.index + d, true);
        if (!c.isVideo) hold(full, nextFull, c.imageUrl, args.index + d, true);
      }
      const far = args.entryAt(args.index + PRELOAD_WARM_DISTANCE * travel);
      if (far !== null && far !== undefined && !far.isVideo) warmUp(far.imageUrl);
      for (const d of [PRELOAD_WARM_DISTANCE * travel, -PRELOAD_WARM_DISTANCE * travel]) {
        warmUp(args.entryAt(args.index + d)?.thumbnailUrl);
      }
    }

    // Released after the new set was made, so work both settles want goes on (an element that moved between the maps
    // is in a "next" map and is skipped here).
    const keep = new Set<HTMLImageElement>();
    for (const h of nextFull.values()) if (h.img !== null) keep.add(h.img);
    for (const h of nextThumbs.values()) if (h.img !== null) keep.add(h.img);
    for (const img of nextWarm.values()) keep.add(img);
    const drop = (img: HTMLImageElement | null): void => {
      if (img !== null && !keep.has(img) && release(img)) cancelled++;
    };
    for (const h of full.values()) if (nextFull.get(h.url) !== h) drop(h.img);
    for (const h of thumbs.values()) if (nextThumbs.get(h.url) !== h) drop(h.img);
    for (const img of warm.values()) drop(img);
    full = nextFull;
    thumbs = nextThumbs;
    warm = nextWarm;
  }

  function flush(): void {
    if (cancelPending !== null) cancelPending();
    cancelPending = null;
    const a = waiting;
    waiting = null;
    if (a !== null) apply(a);
  }

  return {
    settle(args) {
      if (cancelPending !== null) cancelPending();
      waiting = args;
      cancelPending = defer(() => { cancelPending = null; flush(); }, PRELOAD_START_DELAY_MS);
    },
    flush,
    clear() {
      if (cancelPending !== null) cancelPending();
      cancelPending = null;
      waiting = null;
      const all = new Set<HTMLImageElement>();
      for (const h of full.values()) if (h.img !== null) all.add(h.img);
      for (const h of thumbs.values()) if (h.img !== null) all.add(h.img);
      for (const img of warm.values()) all.add(img);
      for (const img of all) if (release(img)) cancelled++;
      full = new Map();
      thumbs = new Map();
      warm = new Map();
    },
    stats() {
      const idx = (m: Map<string, Held>): number[] => [...m.values()].map((h) => h.index).sort((a, b) => a - b);
      return {
        fullIndexes: idx(full),
        thumbIndexes: idx(thumbs),
        warmUrls: [...warm.keys()],
        decodedFull: [...full.values()].filter((h) => h.img !== null && h.decoded).length,
        decodedThumbs: [...thumbs.values()].filter((h) => h.decoded).length,
        requested,
        cancelled,
      };
    },
  };
}
