/**
 * IV-01 pagedList.ts: the images of one ImageListRef, read a page at a time and kept in a bounded window of pages.
 * Shared by the image viewer (window 4) and the gallery page's image grid (window 8) (plan A11). Pure logic and async
 * state: no drawing, no timers (the quiet retry of a failed page is listRetry.ts, driven by the view).
 *
 * Port of the app's:
 *   lib/features/browse/domain/windowed_pages.dart (WindowedPages, lines 3-235)        -> class WindowedPages
 *   lib/features/image/state/image_paged_list.dart (ImagePagedList, lines 11-348)      -> class ImagePagedList
 *     phase enum 11-12; page listeners 49-77; getters 79-127; start 129-130; replace 132-138; retry 140-149;
 *     retryFailedIn 151-179; _load 181-233; itemAt 238-246; ensure 248-262; _fetch 264-285; focus 287-292;
 *     remove 294-318; patch 320-336; dispose 342-347.
 * The reading side (`ImageListSource`) is the app's ImageSource.page (features/image/data/image_source.dart); the
 * plugin's one is `imageListSourceFromGallery`, over src/gallery/source.ts.
 *
 * Rules (PLAN-GALLERY): IV-011 / IV-031 the first read is the page that holds the opened image (opening image 30,000
 * reads one page); IV-031 / IV-032 a position not in memory asks for its page ONCE, a failed page waits for a retry;
 * IV-012 a replaced list (new sort, server switch) is read again from its own position, answers of the old one are
 * dropped (generation and epoch); IV-030 / A11 the window (4 viewer, 8 gallery grid), the farthest pages drop on
 * settle (focus); IV-213..IV-218 phases loading / ready / empty / error, a list that got shorter restarts at the first,
 * the first load failure is kept for a retry; IV-220 a failed list is read again quietly (listRetry.ts).
 *
 * Cost, with L = list length, P = page size, W = window: memory O(W*P) cards plus O(L/P) page offsets (500,000 images
 * at P = 40: 12,500 numbers in two arrays) and the ids of pages seen; itemAt O(log(L/P)); each page read O(P).
 */

import type { Logger, RequestOptions, Result, ToastyError } from "../core/api";
import { fail, ok, toastyError } from "../core/errors";
import type { GallerySource } from "../gallery/source";
import type { GalleryImageItem } from "../gallery/types";
import { listAt, listGallerySort } from "./imageList";
import type { ImageListRef } from "./imageList";

/** The card type the list holds (the app's ImageCard). */
export type ImageCard = GalleryImageItem;

/** Pages the viewer's list keeps (rule IV-030, plan A11; image_paged_list.dart:29 `window = 4`). */
export const VIEWER_WINDOW_PAGES = 4;
/** Pages the gallery page's grid keeps (plan A11; gallery_detail_view.dart:165-168 `window: 8`). */
export const GALLERY_GRID_WINDOW_PAGES = 8;

// ---- WindowedPages (windowed_pages.dart:8-235) -----------------------------------------------------------------------

/**
 * Paged store with a bounded window of pages in memory. Every known page has a length (the real one once read, else
 * perPage, or the remainder for the last page) and a start index (prefix sums), so the list keeps its full length when
 * most pages are not in memory. At most `window` pages are resident; `trim` drops the pages farthest from a centre.
 * Duplicates: an item whose id belongs to another page is dropped ("items already shown are never shown again"); a page
 * read again keeps its own ids. Pages are 1-based.
 */
export class WindowedPages<T> {
  readonly perPage: number;
  readonly window: number;
  private readonly idOf: (item: T) => string;
  private countValue = 0;
  private readonly lengths: number[] = [];
  private readonly starts: number[] = [];
  private readonly fetched: boolean[] = [];
  private readonly pages: Array<ReadonlyArray<T> | null> = [];
  private readonly owner = new Map<string, number>();
  /** Insertion-ordered (the app's LinkedHashSet): a page put again moves to the end. */
  private readonly resident = new Set<number>();

  constructor(opts: { readonly perPage: number; readonly idOf: (item: T) => string; readonly window: number }) {
    if (!(opts.perPage > 0) || !(opts.window > 0)) throw new RangeError("perPage and window must be positive");
    this.perPage = opts.perPage;
    this.idOf = opts.idOf;
    this.window = opts.window;
  }

  /** Server total of the listing (last answer). */
  get count(): number {
    return this.countValue;
  }
  /** Pages with a known position (read, dropped or not yet read). */
  get pagesKnown(): number {
    return this.lengths.length;
  }
  /** Positions in the list (items in memory plus placeholders). */
  get length(): number {
    const n = this.lengths.length;
    return n === 0 ? 0 : this.starts[n - 1]! + this.lengths[n - 1]!;
  }
  /** Pages currently in memory. */
  get residentPages(): number {
    return this.resident.size;
  }
  /** The resident page numbers, oldest first (tests check the window). */
  residentList(): number[] {
    return [...this.resident];
  }
  isResident(page: number): boolean {
    return this.resident.has(page);
  }
  isFetched(page: number): boolean {
    return page >= 1 && page <= this.fetched.length && this.fetched[page - 1] === true;
  }
  /** Index of the first item of `page`. */
  startOf(page: number): number {
    return this.starts[page - 1]!;
  }

  private assumed(page: number): number {
    const rest = this.countValue - (page - 1) * this.perPage;
    return Math.min(Math.max(rest, 0), this.perPage);
  }

  /** Makes pages up to `pages` known (placeholders for pages not read). */
  extendTo(pages: number, count?: number): void {
    if (count !== undefined) this.countValue = count;
    while (this.lengths.length < pages) {
      const page = this.lengths.length + 1;
      const n = this.lengths.length;
      this.starts.push(n === 0 ? 0 : this.starts[n - 1]! + this.lengths[n - 1]!);
      this.lengths.push(this.assumed(page));
      this.fetched.push(false);
      this.pages.push(null);
    }
  }

  /** Stores the answer for `page` and returns the items kept (a partial page shortens the list after it). */
  put(page: number, items: ReadonlyArray<T>, count: number): T[] {
    this.countValue = count;
    this.extendTo(page);
    const kept: T[] = [];
    const inPage = new Set<string>();
    for (const item of items) {
      const id = this.idOf(item);
      const owner = this.owner.get(id);
      if (owner !== undefined && owner !== page) continue;
      if (inPage.has(id)) continue;
      inPage.add(id);
      this.owner.set(id, page);
      kept.push(item);
    }
    const i = page - 1;
    this.pages[i] = kept;
    this.fetched[i] = true;
    this.resident.delete(page);
    this.resident.add(page);
    if (this.lengths[i] !== kept.length) {
      this.lengths[i] = kept.length;
      for (let p = i + 1; p < this.starts.length; p++) this.starts[p] = this.starts[p - 1]! + this.lengths[p - 1]!;
    }
    return kept;
  }

  /** Page holding position `index` (binary search over the starts). */
  pageOfIndex(index: number): number {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  /** Item at `index`, or null when its page is not in memory. */
  itemAt(index: number): T | null {
    if (index < 0 || index >= this.length) return null;
    const page = this.pageOfIndex(index);
    const items = this.pages[page - 1];
    if (items === null || items === undefined) return null;
    const at = index - this.starts[page - 1]!;
    return at < items.length ? items[at]! : null;
  }

  /** Position of the item with `id` when its page is in memory. */
  indexOfId(id: string): number | null {
    const page = this.owner.get(id);
    if (page === undefined) return null;
    const items = this.pages[page - 1];
    if (items === null || items === undefined) return null;
    for (let i = 0; i < items.length; i++) if (this.idOf(items[i]!) === id) return this.starts[page - 1]! + i;
    return null;
  }

  /** The items of `page` in memory, or null. */
  pageItems(page: number): ReadonlyArray<T> | null {
    return this.pages[page - 1] ?? null;
  }

  /** True when `page` is in memory but misses its tail (a remove left the server's next cards unknown). */
  hasGap(page: number): boolean {
    const items = this.pages[page - 1];
    return items !== null && items !== undefined && items.length < this.lengths[page - 1]!;
  }

  /** Replaces the item with `item`'s id in place (no length or position change). False when it is not in memory. */
  replaceItem(item: T): boolean {
    const id = this.idOf(item);
    const page = this.owner.get(id);
    if (page === undefined) return false;
    const items = this.pages[page - 1];
    if (items === null || items === undefined) return false;
    const at = items.findIndex((t) => this.idOf(t) === id);
    if (at < 0) return false;
    const next = [...items];
    next[at] = item;
    this.pages[page - 1] = next;
    // As put() (the app's patch puts the page again): the page counts as the newest resident one.
    this.resident.delete(page);
    this.resident.add(page);
    return true;
  }

  /**
   * The item with `id` was deleted on the server (windowed_pages.dart:161-207): it leaves its page, the count drops by
   * one, the page takes the next page's first item when that page is in memory (`complete`), every later page is
   * dropped (read anew by page number) and its ids forgotten. Null when the item is not in memory.
   */
  removeId(id: string): { index: number; page: number; complete: boolean } | null {
    const page = this.owner.get(id);
    if (page === undefined) return null;
    const items = this.pages[page - 1];
    if (items === null || items === undefined) return null;
    const at = items.findIndex((t) => this.idOf(t) === id);
    if (at < 0) return null;
    const index = this.starts[page - 1]! + at;
    const kept = [...items];
    kept.splice(at, 1);
    this.owner.delete(id);
    this.countValue = this.countValue > 0 ? this.countValue - 1 : 0;
    const oldLength = this.lengths[page - 1]!;
    // A page that already misses its tail (an earlier remove) must not take the next page's first card: the cards
    // the server moved into it first are not in memory, so that card's place there is unknown.
    const hadGap = items.length < oldLength;
    if (!hadGap && page < this.lengths.length) {
      const next = this.pages[page];
      if (next !== null && next !== undefined && next.length > 0) kept.push(next[0]!);
    }
    for (const [k, p] of [...this.owner]) if (p > page) this.owner.delete(k);
    for (const t of kept) this.owner.set(this.idOf(t), page);
    this.pages[page - 1] = kept;
    // POSITION RULE (IV-01 fix a): after a remove a page keeps the length the server's page now has (its old length,
    // capped by what the new count leaves for it), never the number of cards in memory, so every place after it is
    // the server's place; places the server filled with cards not in memory read as not loaded (null) until the page
    // is read again.
    const length = Math.max(kept.length, Math.min(oldLength, this.assumed(page)));
    this.lengths[page - 1] = length;
    const complete = kept.length >= length;
    for (let p = page + 1; p <= this.lengths.length; p++) {
      this.pages[p - 1] = null;
      this.fetched[p - 1] = false;
      this.resident.delete(p);
      this.lengths[p - 1] = this.assumed(p);
    }
    for (let p = page; p < this.starts.length; p++) this.starts[p] = this.starts[p - 1]! + this.lengths[p - 1]!;
    return { index, page, complete };
  }

  /**
   * Drops resident pages farthest from `center` until at most `window` remain (ties: the oldest goes first). `center`
   * is never dropped; `keep` (the page that just arrived) is dropped only when nothing else is left to drop, so with a
   * window of 1 the centre goes before it and a page asked for is never thrown away on arrival while others exist.
   */
  trim(center: number, keep?: number): void {
    while (this.resident.size > this.window) {
      let far: number | null = null;
      for (const p of this.resident) {
        if (p === center || p === keep) continue;
        if (far === null || Math.abs(p - center) > Math.abs(far - center)) far = p;
      }
      if (far === null) far = this.resident.has(center) && center !== keep ? center : (keep ?? center);
      if (!this.resident.has(far)) break;
      this.resident.delete(far);
      this.pages[far - 1] = null;
    }
  }
}

// ---- the reading side ------------------------------------------------------------------------------------------------

/** One page of a list as the source answers it. `count` is the list's total (needed on the first read only). */
export interface ImageListPage {
  readonly items: ReadonlyArray<ImageCard>;
  readonly count: number;
}

export interface ImageListPageOptions {
  /** Aborted when the answer can no longer be used (replace, remove, dispose). */
  readonly signal: AbortSignal;
  /** True on the list's first read (start, replace, retry with no index): the answer must carry the true count. */
  readonly withCount: boolean;
}

/** The app's ImageSource.page. Must resolve (a rejection is taken as a failed read of kind "unknown"). */
export interface ImageListSource {
  page(list: ImageListRef, page: number, opts: ImageListPageOptions): Promise<Result<ImageListPage>>;
}

/** Reads the cards of these ids (any order; missing ids are left out). Not in src/gallery/source.ts yet. */
export type ReadImagesByIds = (ids: ReadonlyArray<string>, opts: RequestOptions) => Promise<Result<ReadonlyArray<ImageCard>>>;

/**
 * The plugin's ImageListSource over the gallery data layer:
 *  - a gallery list reads `gallery.images(galleryId, page, sort, { randomSeed, perPage, withTotal, signal })`; the
 *    count is the answer's `total`; when the count read failed (`total` null) it is known only from a last page
 *    (`hasMore` false: (page - 1) * perPage + items); otherwise the read counts as failed (kind "unknown") so the
 *    quiet retry reads it again instead of guessing a length;
 *  - an id list pages the ids in their own order (count = ids), reading each slice with `readIds`; without `readIds`
 *    it fails (src/gallery/source.ts has no read of images by id).
 */
export function imageListSourceFromGallery(gallery: GallerySource, readIds?: ReadImagesByIds): ImageListSource {
  return {
    async page(list, page, opts) {
      if (list.ids !== null) {
        const slice = list.ids.slice((page - 1) * list.perPage, page * list.perPage);
        if (slice.length === 0) return ok({ items: [], count: list.ids.length });
        if (readIds === undefined) return fail(toastyError("unknown", "no reader of images by id"));
        const r = await readIds(slice, { signal: opts.signal });
        if (!r.ok) return fail(r.error);
        const byId = new Map(r.value.map((c) => [c.id, c] as [string, ImageCard]));
        const items: ImageCard[] = [];
        for (const id of slice) {
          const c = byId.get(id);
          if (c !== undefined) items.push(c);
        }
        return ok({ items, count: list.ids.length });
      }
      if (list.galleryId === null) return fail(toastyError("unknown", "image list has neither a gallery nor ids"));
      const r = await gallery.images(list.galleryId, page, listGallerySort(list), {
        randomSeed: list.sort.seed,
        perPage: list.perPage,
        withTotal: opts.withCount,
        signal: opts.signal,
      });
      if (!r.ok) return fail(r.error);
      const v = r.value;
      let count: number;
      if (v.total !== null) count = v.total;
      else if (!v.hasMore) count = (page - 1) * list.perPage + v.items.length;
      else if (!opts.withCount) count = -1; // later pages: the list keeps its own count (image_paged_list.dart:277)
      else return fail(toastyError("unknown", "the count of the gallery's images could not be read"));
      return ok({ items: v.items, count });
    },
  };
}

// ---- ImagePagedList (image_paged_list.dart:11-348) -------------------------------------------------------------------

/** Where an ImagePagedList is (rule IV-213). */
export type ImageListPhase = "loading" | "ready" | "empty" | "error";

export type PageListener = (start: number, items: ReadonlyArray<ImageCard>) => void;

export interface ImagePagedListOptions {
  readonly source: ImageListSource;
  readonly list: ImageListRef;
  /** VIEWER_WINDOW_PAGES (default) or GALLERY_GRID_WINDOW_PAGES (plan A11). */
  readonly window?: number;
  /** Runs a callback after the current call returns (default queueMicrotask; the app's scheduleMicrotask). */
  readonly defer?: (fn: () => void) => void;
  /** Where a throwing listener is reported (the platform's log, as the core's stores do; the detail is String(error)); default: the console. */
  readonly log?: Pick<Logger, "error">;
}

const consoleLog: Pick<Logger, "error"> = {
  error: (message, data) => console.error(message, data),
};

/** Most positions a list may claim (G8): a larger count is a malformed answer (one entry per page would be built). */
export const IMAGE_LIST_COUNT_MAX = 10_000_000;

function pageCount(count: number, perPage: number): number {
  return count <= 0 ? 0 : Math.ceil(count / perPage);
}

function thrownToFailure(e: unknown): ToastyError {
  return toastyError("unknown", e instanceof Error ? e.message : String(e));
}

function isCard(c: unknown): c is ImageCard {
  return typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "string";
}

/**
 * GARBAGE RULE (IV-01 fixes b, c): whatever the source resolves with, the list gets a well-formed Result. Anything
 * that is not `{ ok: true, value: { items: array, count } }` or `{ ok: false, error }` is a failed read of kind
 * "unknown" (a load goes to the error phase, a page is marked failed, and the quiet retry takes both). The count must
 * be a finite number not above IMAGE_LIST_COUNT_MAX (10,000,000) on a load (withCount) and is ignored on a page read. Items that are not cards (no string id)
 * are left out. A failure whose error is not an object becomes kind "unknown".
 */
function normalizeAnswer(answer: unknown, withCount: boolean): Result<ImageListPage> {
  const garbage = (what: string): Result<ImageListPage> => fail(toastyError("unknown", "malformed page answer: " + what));
  if (typeof answer !== "object" || answer === null) return garbage("not an object");
  const r = answer as { ok?: unknown; value?: unknown; error?: unknown };
  if (r.ok === false) {
    const e = r.error as { kind?: unknown; message?: unknown } | null | undefined;
    if (typeof e === "object" && e !== null && typeof e.kind === "string" && typeof e.message === "string") {
      return fail(r.error as ToastyError);
    }
    return garbage("failure without an error");
  }
  if (r.ok !== true) return garbage("no ok flag");
  const v = r.value as { items?: unknown; count?: unknown } | null | undefined;
  if (typeof v !== "object" || v === null) return garbage("no value");
  if (!Array.isArray(v.items)) return garbage("items is not an array");
  const count = typeof v.count === "number" && Number.isFinite(v.count) && v.count <= IMAGE_LIST_COUNT_MAX ? v.count : null;
  if (withCount && count === null) return garbage("no count");
  return ok({ items: (v.items as unknown[]).filter(isCard), count: count ?? -1 });
}

/**
 * The images of one list, read a page at a time (image_paged_list.dart:14-28).
 *  - start() reads the page holding list.index first (rule IV-011).
 *  - itemAt(i) of a position whose page is not in memory returns null and asks for that page once; a failed page waits
 *    for retry (IV-031).
 *  - Answers that arrive after replace(), remove() or dispose() are dropped (IV-012); their reads are aborted.
 */
export class ImagePagedList {
  readonly window: number;
  private source: ImageListSource;
  private listValue: ImageListRef;
  private readonly defer: (fn: () => void) => void;
  private store: WindowedPages<ImageCard> | null = null;
  private phaseValue: ImageListPhase = "loading";
  private failureValue: ToastyError | null = null;
  /** Bumped by every (re)load, remove and dispose: an answer of an older epoch is dropped. */
  private epoch = 0;
  private generationValue = 0;
  private disposedValue = false;
  private abort: AbortController = new AbortController();
  private readonly fetching = new Set<number>();
  private readonly failed = new Map<number, ToastyError>();
  private readsValue = 0;
  /** Successful reads per page, only for pages that failed once (image_paged_list.dart:45-48). */
  private readonly pageReads = new Map<number, number>();
  private readonly listeners = new Set<() => void>();
  private readonly pageListeners: PageListener[] = [];

  constructor(opts: ImagePagedListOptions) {
    this.source = opts.source;
    this.listValue = opts.list;
    this.window = opts.window ?? VIEWER_WINDOW_PAGES;
    this.defer = opts.defer ?? ((fn) => queueMicrotask(fn));
    this.log = opts.log ?? consoleLog;
    this.focusIndex = opts.list.index;
  }

  private readonly log: Pick<Logger, "error">;
  /** The position on screen (last focus(), else the list's start index): the window's centre (WINDOW RULE). */
  private focusIndex: number;

  /** LISTENER RULE: a listener that throws never breaks the list or the other listeners; it is logged, not rethrown.
   *  The log detail is String(error) (one line; never the error object itself). */
  private guarded(what: string, call: () => void): void {
    try {
      call();
    } catch (e) {
      try {
        this.log.error("pagedList: a " + what + " threw", String(e));
      } catch {
        // A broken logger must not break the list either.
      }
    }
  }

  /** The page holding the focused position (the window's centre). */
  private focusPage(p: WindowedPages<ImageCard>): number {
    return p.pageOfIndex(Math.min(Math.max(this.focusIndex, 0), Math.max(p.length - 1, 0)));
  }

  // -- listeners (ChangeNotifier) --

  /** Called after every change (synchronously, as ChangeNotifier). Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Hears every page as it arrives (its first position and its cards) and at once every page in memory. */
  addPageListener(l: PageListener): void {
    this.pageListeners.push(l);
    const p = this.store;
    if (p === null) return;
    for (let page = 1; page <= p.pagesKnown; page++) {
      if (!p.isResident(page)) continue;
      const start = p.startOf(page);
      const items = p.pageItems(page) ?? [];
      this.guarded("page listener", () => l(start, items));
    }
  }

  removePageListener(l: PageListener): void {
    const i = this.pageListeners.indexOf(l);
    if (i >= 0) this.pageListeners.splice(i, 1);
  }

  private heard(p: WindowedPages<ImageCard>, page: number, kept: ReadonlyArray<ImageCard>): void {
    if (this.pageListeners.length === 0) return;
    const start = p.startOf(page);
    for (const l of [...this.pageListeners]) this.guarded("page listener", () => l(start, kept));
  }

  private notify(): void {
    if (this.disposedValue) return;
    for (const l of [...this.listeners]) this.guarded("listener", l);
  }

  // -- getters --

  get list(): ImageListRef {
    return this.listValue;
  }
  get phase(): ImageListPhase {
    return this.phaseValue;
  }
  get failure(): ToastyError | null {
    return this.failureValue;
  }
  /** Changes on every replace and remove, so views keyed on it start over (IV-012). */
  get generation(): number {
    return this.generationValue;
  }
  /** Positions in the list (0 until the first page arrived). */
  get length(): number {
    return this.store?.length ?? 0;
  }
  /** Server total. */
  get count(): number {
    return this.store?.count ?? 0;
  }
  /** Pages in memory (the window bound, IV-030). */
  get residentPages(): number {
    return this.store?.residentPages ?? 0;
  }
  /** The resident page numbers (for tests and the window check). */
  residentPageList(): number[] {
    return this.store?.residentList() ?? [];
  }
  get disposed(): boolean {
    return this.disposedValue;
  }
  /** Pages being read now (for tests: ask-once). */
  inFlightPages(): number[] {
    return [...this.fetching].sort((a, b) => a - b);
  }

  isFailedAt(index: number): boolean {
    const p = this.store;
    return p !== null && this.failed.has(p.pageOfIndex(index));
  }

  /** Why the page holding `index` failed, or null. */
  failureAt(index: number): ToastyError | null {
    const p = this.store;
    return p === null ? null : this.failed.get(p.pageOfIndex(index)) ?? null;
  }

  /** Reads that succeeded so far (the list retry's `reads`, image_paged_list.dart:108-111). */
  get reads(): number {
    return this.readsValue;
  }

  /**
   * Successful reads of the page holding `index` since it first failed (0 for a page that never failed); a successful
   * (re)load counts as one for every such page. A read of another page never changes it (the page retry's `reads`).
   */
  readsAt(index: number): number {
    const p = this.store;
    return p === null ? 0 : this.pageReads.get(p.pageOfIndex(index)) ?? 0;
  }

  /** The list page holding `index` (1-based), or null before the first page arrived. */
  pageAt(index: number): number | null {
    return this.store?.pageOfIndex(index) ?? null;
  }

  /** The first position of `page` (1-based), or null before the first page arrived. */
  startOfPage(page: number): number | null {
    const p = this.store;
    return p === null || page < 1 || page > p.pagesKnown ? null : p.startOf(page);
  }

  // -- reads --

  /** Reads the page holding the opened image first (rule IV-011). */
  start(): Promise<void> {
    return this.load(this.listValue, this.listValue.index);
  }

  /** Same source (or `source`), new list: sort change, server switch (rule IV-012). Old answers are dropped. */
  replace(next: ImageListRef, source?: ImageListSource): Promise<void> {
    if (this.disposedValue) return Promise.resolve();
    if (source !== undefined) this.source = source;
    this.listValue = next;
    this.generationValue++;
    return this.load(next, next.index);
  }

  /**
   * Reads the list again after an error (no index, or before the first page arrived), or the page holding `index`
   * (not when it is being read already) (rule IV-033, IV-218).
   */
  retry(index?: number): Promise<void> {
    if (this.disposedValue) return Promise.resolve();
    // A load is in flight (start, replace, the shorter-list restart): it answers; a retry now would restart it, and a
    // page retry left over from the old list (its timer fired before the view dropped it) would reload the NEW list
    // at the OLD position. Not in the app (image_paged_list.dart:142-149 reloads); see the IV-01 report.
    if (this.phaseValue === "loading") return Promise.resolve();
    const p = this.store;
    if (p === null || index === undefined) return this.load(this.listValue, index ?? this.listValue.index);
    const page = p.pageOfIndex(index);
    if (this.fetching.has(page)) return Promise.resolve();
    this.failed.delete(page);
    return this.fetch(page, this.epoch);
  }

  /**
   * Reads again every FAILED page holding a position in [start, end), each once; pages in memory or in flight are not
   * read (a grid page can span two list pages: its retry must ask the page that failed).
   */
  retryFailedIn(start: number, end: number): Promise<void> {
    const p = this.store;
    if (this.disposedValue || p === null || p.length === 0) return Promise.resolve();
    const from = Math.min(Math.max(start, 0), p.length - 1);
    const to = Math.min(Math.max(end, 0), p.length);
    if (to <= from) return Promise.resolve();
    const epoch = this.epoch;
    const reads: Promise<void>[] = [];
    for (let page = p.pageOfIndex(from); page <= p.pageOfIndex(to - 1); page++) {
      if (this.failed.has(page) && !this.fetching.has(page)) {
        this.failed.delete(page);
        reads.push(this.fetch(page, epoch));
      }
    }
    return Promise.all(reads).then(() => undefined);
  }

  /** A new epoch: old answers are dropped and their reads aborted. */
  private nextEpoch(): number {
    this.abort.abort();
    this.abort = new AbortController();
    return ++this.epoch;
  }

  private async read(list: ImageListRef, page: number, withCount: boolean, signal: AbortSignal): Promise<Result<ImageListPage>> {
    let answer: unknown;
    try {
      answer = await this.source.page(list, page, { signal, withCount });
    } catch (e) {
      // A source that throws must not leave an endless spinner: it is a failed read.
      return fail(thrownToFailure(e));
    }
    return normalizeAnswer(answer, withCount);
  }

  private async load(list: ImageListRef, index: number): Promise<void> {
    if (this.disposedValue) return;
    const epoch = this.nextEpoch();
    const signal = this.abort.signal;
    this.fetching.clear();
    this.failed.clear();
    this.store = null;
    this.phaseValue = "loading";
    this.failureValue = null;
    this.focusIndex = index; // WINDOW RULE: a (re)loaded list centres on its own start position until focus() moves it
    this.notify();
    // Rule IV-011: only the page that holds the opened image (opening image 30,000 reads page 751 only).
    const page = Math.floor(index / list.perPage) + 1;
    const r = await this.read(list, page, true, signal);
    if (this.disposedValue || epoch !== this.epoch) return; // rule IV-012: a stale answer is dropped
    if (r.ok) {
      const value = r.value;
      this.readsValue++;
      // A (re)load counts as a successful read of every page that failed before (image_paged_list.dart:195-202).
      for (const [k, n] of this.pageReads) this.pageReads.set(k, n + 1);
      if (value.count <= 0 || (page === 1 && value.items.length === 0)) {
        this.phaseValue = "empty"; // rule IV-214
        this.notify();
        return;
      }
      if (value.items.length === 0) {
        // Rule IV-216: the list got shorter since the position was taken: start at the first image instead.
        this.listValue = listAt(list, 0);
        return this.load(this.listValue, 0);
      }
      const store = new WindowedPages<ImageCard>({ perPage: list.perPage, idOf: (c) => c.id, window: this.window });
      store.extendTo(pageCount(value.count, list.perPage), value.count);
      const kept = store.put(page, value.items, value.count);
      this.store = store;
      this.phaseValue = "ready";
      this.heard(store, page, kept);
      this.notify();
    } else {
      // Rule IV-218: the first load failure is kept for a retry (listRetry.ts reads it again quietly, IV-220).
      this.phaseValue = "error";
      this.failureValue = r.error;
      this.notify();
    }
  }

  /** The card at `index`, or null while its page is not in memory (the page is then asked for, rule IV-031). */
  itemAt(index: number): ImageCard | null {
    const p = this.store;
    if (p === null || index < 0 || index >= p.length) return null;
    const c = p.itemAt(index);
    if (c === null) this.ensure(index);
    return c;
  }

  /** The card at `index` when its page is in memory, else null; never asks for a page (no read starts from here). */
  peekAt(index: number): ImageCard | null {
    const p = this.store;
    if (p === null || index < 0 || index >= p.length) return null;
    return p.itemAt(index);
  }

  /**
   * Asks for the page holding `index` unless it is in memory, in flight or failed (rule IV-031: ask once; IV-032: a
   * failed page waits for retry). Safe to call during a render: the read starts after the current call (defer).
   */
  ensure(index: number): void {
    const p = this.store;
    if (this.disposedValue || p === null || index < 0 || index >= p.length) return;
    const page = p.pageOfIndex(index);
    // A resident page with an unknown tail (fix a) is read again when one of its missing places is asked for (its
    // read after the remove may have been aborted by a later remove).
    if ((p.isResident(page) && !p.hasGap(page)) || this.fetching.has(page) || this.failed.has(page)) return;
    this.fetching.add(page);
    const epoch = this.epoch;
    this.defer(() => {
      void this.fetch(page, epoch);
    });
  }

  private async fetch(page: number, epoch: number): Promise<void> {
    if (this.disposedValue || epoch !== this.epoch) return;
    this.fetching.add(page);
    const r = await this.read(this.listValue, page, false, this.abort.signal);
    // Only this epoch's marker is ours: a stale answer must not clear the marker of a newer read of the same page
    // (the app clears it unconditionally, which could let ensure() ask the page twice; ask-once, rule IV-031).
    if (epoch !== this.epoch || this.disposedValue) return;
    this.fetching.delete(page);
    const p = this.store;
    if (p === null) return;
    if (r.ok) {
      this.readsValue++;
      const n = this.pageReads.get(page);
      if (n !== undefined) this.pageReads.set(page, n + 1);
      const kept = p.put(page, r.value.items, p.count);
      // WINDOW RULE (beyond the app on purpose: image_paged_list.dart:278 trims around the ARRIVING page, so a late
      // far page could evict the page on screen): trim around the focused page; the arrival itself is kept.
      p.trim(this.focusPage(p), page);
      this.heard(p, page, kept);
    } else {
      this.failed.set(page, r.error);
      if (!this.pageReads.has(page)) this.pageReads.set(page, 0);
    }
    this.notify();
  }

  /**
   * Records the position on screen and keeps the pages around it (rule IV-030: on each settle). WINDOW RULE: every
   * later trim (on each page arrival) centres on this position, never on the page that arrived; before any focus()
   * the centre is the list's start index. Works before the first page arrived too (it is only recorded then).
   */
  focus(index: number): void {
    if (this.disposedValue) return;
    this.focusIndex = Math.max(index, 0);
    const p = this.store;
    if (p === null || p.length === 0) return;
    p.trim(this.focusPage(p));
  }

  /**
   * The image with `id` was deleted on the server: it leaves the list where it is in memory, the positions after it
   * move up by one, views keyed on `generation` start over. Returns the image's position, or null when it is not in
   * memory (nothing changes).
   *
   * REMOVE RULE (IV-01 fix g): "A remove aborts the reads in flight. Afterwards every page that is in memory and has
   * a gap is read again by the list itself in the new epoch (once each, ask-once holds); pages not in memory are read
   * when asked." The re-read is started here, once per page per epoch (a page already failed waits for retry), never
   * in a loop: its own answer starts nothing further.
   */
  remove(id: string): number | null {
    const p = this.store;
    if (this.disposedValue || p === null || this.phaseValue !== "ready") return null;
    const r = p.removeId(id);
    if (r === null) return null;
    const epoch = this.nextEpoch();
    this.generationValue++;
    this.fetching.clear();
    for (const page of [...this.failed.keys()]) if (page >= r.page) this.failed.delete(page);
    if (p.length === 0) {
      this.phaseValue = "empty";
    } else {
      for (let page = 1; page <= p.pagesKnown; page++) {
        if (!p.isResident(page) || !p.hasGap(page) || this.failed.has(page) || this.fetching.has(page)) continue;
        this.fetching.add(page);
        this.defer(() => {
          void this.fetch(page, epoch);
        });
      }
    }
    this.notify();
    return r.index;
  }

  /** Replaces the card with `updated`'s id where it is in memory (after a rating, O or tag write). */
  patch(updated: ImageCard): void {
    const p = this.store;
    if (this.disposedValue || p === null || !isCard(updated)) return;
    // In place: a put() of a page with an unknown tail would shorten it and move every later place (fix a).
    if (p.replaceItem(updated)) this.notify();
  }

  /** Stops everything: reads in flight are aborted and their answers dropped; no listener is called again. */
  dispose(): void {
    if (this.disposedValue) return;
    this.disposedValue = true;
    this.abort.abort();
    this.epoch++;
    this.fetching.clear();
    this.listeners.clear();
    this.pageListeners.length = 0;
  }
}
