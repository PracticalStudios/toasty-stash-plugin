/**
 * IV-02 controller.ts: the state of one open image viewer, without drawing: the list it walks (an ImagePagedList), the
 * current position, the current image's full detail for the overlay, and the image writes (rating, O-counter, tags,
 * performers), each shown at once and rolled back when the server refuses it. Plus the gallery like.
 *
 * Port of the app's lib/features/image/state/image_viewer_controller.dart (ImageViewerController, lines 24-345):
 *   constructor 25-32; index 47-51; current 54; detail 57-61; detailLoading / detailFailure / detailReads 63-69; writing 72;
 *   currentRef 75; sort 77; start 79; rebind 82-87; settle 90-96; resort 99-104; _onImages 123-126; reloadDetail 129-132;
 *   _loadDetail 134-153; _card 158-163; _apply 165-172; _optimistic 176-215; setRating 218-230; changeO 233-249;
 *   restoreO 254-273; setTags 276-293; setPerformers 296-325; _notLoaded 327-330; _notify 332-334; dispose 337-344.
 * The like is state/gallery_like_post.dart:11-35 and ui/image_overlay_parts.dart:128-147 (`_toggleLike`).
 * NOT ported: removeImage (106-121): delete is not built (IV-229, IV-235).
 *
 * Rules (PLAN-GALLERY), each named at its code:
 *   IV-011 / IV-012  the list is read from the page of the opened image first; rebind and resort replace it.
 *   IV-222 / IV-223  rating (only null clears; a rating that is not a whole number 1 to 100 is refused, nothing sent) and O-counter (+1, -1 never below 0, reset) shown at once, one request.
 *   IV-224           Undo of an O change steps one request at a time and stops early when the count does not move.
 *   IV-225 / IV-226  tags and performers replace the whole list in one write.
 *   IV-227           a write on an image that is not in memory returns "Not loaded" and sends no request.
 *   IV-228           shown in the card before the server answers; back to the previous value when refused; not queued.
 *   IV-236           `writing` is true while any write is in flight (the overlay's controls are off).
 *   IV-107 / IV-237  the like is the shared like of the gallery; it carries the gallery's studio, performers and tags when
 *                    they are ready within 1 s (the injected scheduler), else the id alone; the like is never lost.
 *
 * No setTimeout / Date.now here: the like's 1 s goes through the injected Scheduler. Results never reject.
 * Memory: the paged list's window plus one ImageDetailView; each settle costs at most one detail read.
 */

import type { Logger, Result, Scheduler, SharedLikes, ToastyError } from "../core/api";
import { toastyError } from "../core/errors";
import { dartUtcIsoOfText } from "../engine/foryou";
import { FeedPost, NamedRef, feedItemKey } from "../engine/models";
import type { GallerySource } from "../gallery/source";
import type { GallerySort } from "../gallery/sorts";
import type { GalleryDetailView, GalleryPersonRef, GalleryTagRef } from "../gallery/types";
import { listAt, listWithSort } from "./imageList";
import type { ImageListRef, ImageListSort, NextSeed } from "./imageList";
import { ImagePagedList } from "./pagedList";
import type { ImageCard, ImageListSource } from "./pagedList";
import type { ImageDetailView, ImageReads } from "./source";
import type { EntityRef, ImageWrites, OCountChange } from "./writes";
import { isValidRating } from "./writes";

export type { EntityRef, OCountChange } from "./writes";

/** The answer of a write (the app's DetailChange): kept, or refused with the value that was there before. */
export type ImageChange<V> =
  | { readonly saved: true; readonly value: V; readonly previous: V }
  | { readonly saved: false; readonly error: ToastyError; readonly previous: V };

/** How long the like waits for the gallery's studio, performers and tags (gallery_like_post / _toggleLike: 1 second). */
export const LIKE_GALLERY_WAIT_MS = 1000;

/** What a viewer reads and writes through; replaced as a whole by `rebind` (server switch). */
export interface ViewerSources {
  readonly listSource: ImageListSource;
  readonly reads: Pick<ImageReads, "detail" | "forget">;
  readonly writes: ImageWrites;
}

export interface ImageViewerControllerOptions extends ViewerSources {
  readonly list: ImageListRef;
  /** The one clock of the logic (the 1 s of the like). */
  readonly scheduler: Scheduler;
  /** The shared like (src/core/likes.ts). */
  readonly likes: Pick<SharedLikes, "isLiked" | "setLiked">;
  /** The gallery data layer: one read of the gallery when its page is not alive. */
  readonly gallery: Pick<GallerySource, "detail">;
  /** The detail of gallery `id` when the gallery page is alive and has it (no request), else null. Default: none. */
  readonly aliveGalleryDetail?: (galleryId: string) => GalleryDetailView | null;
  /** Window of the list (default VIEWER_WINDOW_PAGES). */
  readonly window?: number;
  /** Passed to the list (default queueMicrotask). */
  readonly defer?: (fn: () => void) => void;
  /** Where a listener's error is reported (the core's Logger); default: nowhere. */
  readonly log?: Pick<Logger, "error">;
  /** After the pager settles on another image, its detail is read only when no further settle comes within this many ms
   *  (a burst of next / previous presses reads only the image it lands on). Default 0: read at once. */
  readonly detailSettleMs?: number;
  /** Random seed source for `resort` to "random". */
  readonly nextSeed?: NextSeed;
}

function notLoaded<V>(previous: V): Promise<ImageChange<V>> {
  return Promise.resolve({ saved: false, error: toastyError("unknown", "Not loaded"), previous });
}

function thrown(e: unknown): ToastyError {
  return toastyError("unknown", e instanceof Error ? e.message : String(e));
}

/** The post a like of gallery `id` carries when only its id is known (feed_likes.dart:84 feedLikePostOfGallery). */
export function idOnlyGalleryPost(id: string): FeedPost {
  return new FeedPost({ type: "gallery", id });
}

/**
 * The post of a gallery with its studio, performers and tags (feed_items.dart feedPostOfGallery over the gallery
 * detail): title, else the folder's or first file's name, else "Gallery {id}". Media addresses are not part of a liked post.
 */
export function feedPostOfGalleryView(g: GalleryDetailView): FeedPost {
  const title = g.title !== null && g.title.trim() !== "" ? g.title : null;
  return new FeedPost({
    type: "gallery",
    id: g.id,
    title: title ?? g.fallbackName ?? "Gallery " + g.id,
    studio: g.studio === null ? null : new NamedRef(g.studio.id, g.studio.name),
    performers: g.performers.map((p) => new NamedRef(p.id, p.name)),
    tags: g.tags.map((t) => new NamedRef(t.id, t.name)),
    createdAt: dartUtcIsoOfText(g.createdAt) ?? g.createdAt,
    rating100: g.rating100,
    imageCount: g.imageCount,
  });
}

interface FieldState<V> {
  confirmed: V;
  readonly pending: Array<{ readonly value: V }>;
}

export class ImageViewerController {
  readonly images: ImagePagedList;
  private sources: ViewerSources;
  private indexValue: number;
  private detailValue: ImageDetailView | null = null;
  private detailId: string | null = null;
  private detailLoadingValue = false;
  private detailFailureValue: ToastyError | null = null;
  private detailEpoch = 0;
  private detailHeld = false;
  private detailAbort: AbortController | null = null;
  private detailReadsValue = 0;
  private writesInFlight = 0;
  /** Per image and field: the last server-confirmed value and the unanswered optimistic writes in order. */
  private readonly fieldStates = new Map<string, FieldState<unknown>>();
  /** One pending like per gallery (the 1 s wait). */
  private readonly pendingLikes = new Map<string, { readonly promise: Promise<void>; readonly cancel: () => void }>();
  private disposedValue = false;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeImages: () => void;

  constructor(private readonly opts: ImageViewerControllerOptions) {
    this.sources = { listSource: opts.listSource, reads: opts.reads, writes: opts.writes };
    this.indexValue = opts.list.index;
    this.images = new ImagePagedList({ source: opts.listSource, list: opts.list, window: opts.window, defer: opts.defer, log: opts.log });
    this.unsubscribeImages = this.images.subscribe(() => this.onImages());
  }

  // -- listeners (ChangeNotifier) --

  /** Called after every change (synchronously). Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** A listener that throws never breaks the controller or the other listeners; it is logged with the log detail
   *  String(error) (one line, no error object or object graph; the pattern of src/core/store.ts:
   *  `log.error("store: a subscriber threw", String(e))`). */
  private notify(): void {
    if (this.disposedValue) return;
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch (e) {
        this.opts.log?.error("viewer: a listener threw", String(e));
      }
    }
  }

  // -- getters --

  /** Current position (0-based), within the list once it is known (image_viewer_controller.dart:47-51). */
  get index(): number {
    const n = this.images.length;
    if (n === 0) return this.indexValue < 0 ? 0 : this.indexValue;
    return Math.min(Math.max(this.indexValue, 0), n - 1);
  }

  /** Current image card, or null while its page loads. */
  get current(): ImageCard | null {
    return this.images.itemAt(this.index);
  }

  /** Full detail of the current image, once read. */
  get detail(): ImageDetailView | null {
    const d = this.detailValue;
    const c = this.current;
    return d !== null && c !== null && d.card.id === c.id ? d : null;
  }

  get detailLoading(): boolean {
    return this.detailLoadingValue;
  }

  get detailFailure(): ToastyError | null {
    return this.detailFailureValue;
  }

  /** Detail reads the server answered so far (a quiet retry's backoff starts over when this changed since its failure). */
  get detailReads(): number {
    return this.detailReadsValue;
  }

  /** Rule IV-236: a write is in flight. */
  get writing(): boolean {
    return this.writesInFlight > 0;
  }

  /** The list at the current position (what the address keeps). */
  get currentRef(): ImageListRef {
    return listAt(this.images.list, this.index, this.current?.id ?? null);
  }

  get sort(): ImageListSort {
    return this.images.list.sort;
  }

  get disposed(): boolean {
    return this.disposedValue;
  }

  // -- the list and the detail --

  /** Rule IV-011: reads the page of the opened image. */
  start(): Promise<void> {
    return this.images.start();
  }

  /** New session (server switch): same list, new sources (rule IV-012). */
  rebind(next: ViewerSources): Promise<void> {
    if (next.listSource === this.sources.listSource && next.reads === this.sources.reads && next.writes === this.sources.writes) {
      return Promise.resolve();
    }
    this.sources = next;
    this.detailId = null;
    return this.images.replace(this.currentRef, next.listSource);
  }

  /** The pager settled on `i`. */
  settle(i: number): void {
    if (i === this.indexValue) return;
    this.indexValue = i;
    this.images.focus(i);
    this.notify();
    void this.loadDetail(this.opts.detailSettleMs ?? 0);
  }

  /** The same images in `next` order, from the first one (rule IV-009 / IV-012). */
  resort(next: GallerySort & { readonly seed?: number | null }): Promise<void> {
    this.indexValue = 0;
    this.detailId = null;
    this.detailValue = null;
    return this.images.replace(listWithSort(this.images.list, next, this.opts.nextSeed));
  }

  private onImages(): void {
    void this.loadDetail();
    this.notify();
  }

  /** IV-15: while the grid is on screen no photo's detail is wanted (no detail request starts); letting go reads the current photo's detail. */
  holdDetail(on: boolean): void {
    if (this.detailHeld === on) return;
    this.detailHeld = on;
    if (!on) void this.loadDetail();
  }

  /** Reads the current image's detail again (overlay retry). */
  reloadDetail(): void {
    this.detailId = null;
    void this.loadDetail();
  }

  private async loadDetail(waitMs: number = 0): Promise<void> {
    if (this.detailHeld) return;
    const c = this.images.itemAt(this.index);
    if (c === null || this.detailId === c.id) return;
    this.detailId = c.id;
    this.detailValue = null;
    this.detailFailureValue = null;
    this.detailLoadingValue = true;
    const epoch = ++this.detailEpoch;
    this.detailAbort?.abort();
    const abort = new AbortController();
    this.detailAbort = abort;
    if (waitMs > 0) {
      // The image shows at once; its detail waits until the presses stop (a newer settle bumps the epoch and drops this one).
      await new Promise<void>((resolve) => {
        const t = this.opts.scheduler.setTimeout(resolve, waitMs);
        abort.signal.addEventListener("abort", () => { this.opts.scheduler.clearTimeout(t); resolve(); });
      });
      if (this.disposedValue || epoch !== this.detailEpoch) return;
      if (this.detailHeld) {
        // the grid came up during the wait: no read now; letting go of the hold reads this photo
        this.detailId = null;
        this.detailLoadingValue = false;
        return;
      }
    }
    const reads = this.sources.reads;
    let r: Result<{ readonly image: ImageDetailView | null; readonly fromMemory: boolean }>;
    try {
      r = await reads.detail(c.id, { signal: abort.signal });
    } catch (e) {
      r = { ok: false, error: thrown(e) };
    }
    if (this.disposedValue || epoch !== this.detailEpoch) return;
    this.detailLoadingValue = false;
    if (r.ok) {
      if (!r.value.fromMemory) this.detailReadsValue++;
      this.detailValue = r.value.image;
    } else {
      this.detailFailureValue = r.error;
    }
    this.notify();
  }

  // -- writes --

  /** Card of `id` as currently known: the detail's first, then the current card (image_viewer_controller.dart:158-163). */
  private card(id: string): ImageCard | null {
    const d = this.detailValue;
    if (d !== null && d.card.id === id) return d.card;
    const c = this.current;
    return c !== null && c.id === id ? c : null;
  }

  /** The card of `id` in the pages the list holds in memory, or null (O(window * perPage), only after a write answers). */
  private cardInList(id: string): ImageCard | null {
    const per = this.images.list.perPage;
    for (const page of this.images.residentPageList()) {
      const start = this.images.startOfPage(page);
      if (start === null) continue;
      for (let i = start; i < start + per; i++) {
        const c = this.images.peekAt(i); // never itemAt: a write's answer must not start a page read
        if (c !== null && c.id === id) return c;
      }
    }
    return null;
  }

  private apply(updated: ImageCard): void {
    this.images.patch(updated);
    const d = this.detailValue;
    if (d !== null && d.card.id === updated.id) this.detailValue = { ...d, card: updated };
    this.notify();
  }

  /**
   * Rule IV-228: shows `apply(card, next)` at once, runs `write`, then keeps the stored value or goes back to `previous`.
   * Rule IV-227: a card that is not in memory answers "Not loaded" and sends nothing.
   * Rule IV-236: `writing` is true from here until the answer. Not queued: two writes run side by side.
   */
  private async optimistic<V>(args: {
    readonly id: string;
    /** Which field of the card this write changes ("rating", "o", "tags", "performers"). */
    readonly field: string;
    readonly previous: V;
    readonly next: V;
    readonly apply: (card: ImageCard, value: V) => ImageCard;
    readonly write: () => Promise<Result<V>>;
  }): Promise<ImageChange<V>> {
    const { id, previous, next } = args;
    const before = this.card(id);
    if (before === null) return { saved: false, error: toastyError("unknown", "Not loaded"), previous };
    // Overlap rule (beyond the Dart): per image and per field the card shows the newest unanswered optimistic value,
    // else the last value the SERVER confirmed; an answer touches only its own field and a refusal never restores an
    // unconfirmed optimistic value.
    const key = id + "\u0000" + args.field;
    const st = (this.fieldStates.get(key) as FieldState<V> | undefined) ?? { confirmed: previous, pending: [] };
    this.fieldStates.set(key, st);
    const mine = { value: next };
    st.pending.push(mine);
    const shown = (): V => (st.pending.length > 0 ? st.pending[st.pending.length - 1]!.value : st.confirmed);
    let r: Result<V>;
    this.writesInFlight++;
    try {
      this.apply(args.apply(before, next));
      try {
        r = await args.write();
      } catch (e) {
        r = { ok: false, error: thrown(e) };
      }
    } finally {
      this.writesInFlight--;
      st.pending.splice(st.pending.indexOf(mine), 1);
    }
    if (r.ok) {
      st.confirmed = r.value;
      this.sources.reads.forget(id); // the server holds the new value: a kept copy of the detail is stale
    }
    const value = shown();
    if (st.pending.length === 0) this.fieldStates.delete(key);
    if (!this.disposedValue) {
      // The card as it is now (detail, current, else the list's copy); a card that left memory is read again from the
      // server, so there is nothing to update (the stale copy taken before the write is never applied).
      const now = this.card(id) ?? this.cardInList(id);
      if (now !== null) this.apply(args.apply(now, value));
    }
    return r.ok ? { saved: true, value: r.value, previous } : { saved: false, error: r.error, previous };
  }

  /** Rule IV-222: sets the current (or given) image's rating. null and any number <= 0 is the CLEAR (as the app's
   *  controller, which maps <= 0 to null; the rating control hands over 0). Anything else that is not a whole number
   *  from 1 to 100 (NaN, a fraction, over 100) is refused: saved false, no request, no change shown. (The source level,
   *  writes.ts, takes only 1 to 100 or null.) */
  setRating(rating100: number | null, opts?: { readonly imageId?: string }): Promise<ImageChange<number | null>> {
    const id = opts?.imageId ?? this.current?.id ?? null;
    const next = rating100 !== null && rating100 <= 0 ? null : rating100;
    const previous = id === null ? null : this.card(id)?.rating100 ?? null;
    if (id === null) return notLoaded(previous);
    if (next !== null && !isValidRating(next)) {
      return Promise.resolve({ saved: false, error: toastyError("unknown", "the rating is not a whole number from 1 to 100"), previous });
    }
    const writes = this.sources.writes;
    return this.optimistic<number | null>({
      id, field: "rating", previous, next,
      apply: (c, v) => ({ ...c, rating100: v }),
      write: () => writes.setRating(id, next),
    });
  }

  /** Rule IV-223: increments, decrements (never below 0) or resets the O-counter. */
  changeO(change: OCountChange, opts?: { readonly imageId?: string }): Promise<ImageChange<number>> {
    const id = opts?.imageId ?? this.current?.id ?? null;
    const previous = id === null ? 0 : this.card(id)?.oCounter ?? 0;
    if (id === null) return notLoaded(previous);
    const next = change === "increment" ? previous + 1 : change === "decrement" ? (previous > 0 ? previous - 1 : 0) : 0;
    const writes = this.sources.writes;
    return this.optimistic<number>({
      id, field: "o", previous, next,
      apply: (c, v) => ({ ...c, oCounter: v }),
      write: () => writes.changeO(id, change),
    });
  }

  /**
   * Rule IV-224 (Undo of an O change): brings image `imageId`'s O-counter back to `target`, one increment or decrement
   * per step, O(|difference|) requests (Stash has no "set the O-counter" for images). Stops early, saved, when the
   * server's count did not move; a refused step ends it with that step's answer.
   */
  async restoreO(imageId: string, target: number): Promise<ImageChange<number>> {
    const start = this.card(imageId)?.oCounter ?? 0;
    let count = start;
    while (count !== target) {
      const step = await this.changeO(count < target ? "increment" : "decrement", { imageId });
      if (!step.saved) return step;
      if (step.value === count) return { saved: true, value: step.value, previous: start };
      count = step.value;
    }
    return { saved: true, value: count, previous: start };
  }

  /** Rule IV-225: replaces the image's tags with `next` in one write. */
  setTags(next: ReadonlyArray<EntityRef>, opts?: { readonly imageId?: string }): Promise<ImageChange<ReadonlyArray<EntityRef>>> {
    const id = opts?.imageId ?? this.current?.id ?? null;
    const before: ReadonlyArray<GalleryTagRef> = id === null ? [] : this.card(id)?.tags ?? [];
    const previous: ReadonlyArray<EntityRef> = before.map((t) => ({ id: t.id, name: t.name }));
    if (id === null) return notLoaded(previous);
    const known = new Map(before.map((t) => [t.id, t] as [string, GalleryTagRef]));
    const writes = this.sources.writes;
    return this.optimistic<ReadonlyArray<EntityRef>>({
      id, field: "tags", previous, next,
      apply: (c, v) => ({ ...c, tags: v.map((r) => known.get(r.id) ?? { id: r.id, name: r.name, imageUrl: null }) }),
      write: () => writes.setTags(id, next.map((t) => t.id)),
    });
  }

  /** Rule IV-226: replaces the image's performers with `next` in one write. */
  setPerformers(next: ReadonlyArray<EntityRef>, opts?: { readonly imageId?: string }): Promise<ImageChange<ReadonlyArray<EntityRef>>> {
    const id = opts?.imageId ?? this.current?.id ?? null;
    const before: ReadonlyArray<GalleryPersonRef> = id === null ? [] : this.card(id)?.performers ?? [];
    const previous: ReadonlyArray<EntityRef> = before.map((p) => ({ id: p.id, name: p.name }));
    if (id === null) return notLoaded(previous);
    const known = new Map(before.map((p) => [p.id, p] as [string, GalleryPersonRef]));
    const writes = this.sources.writes;
    return this.optimistic<ReadonlyArray<EntityRef>>({
      id, field: "performers", previous, next,
      apply: (c, v) => ({
        ...c,
        performers: v.map((r) => known.get(r.id) ?? { id: r.id, name: r.name, disambiguation: null, favorite: false, imageUrl: null }),
      }),
      write: () => writes.setPerformers(id, next.map((p) => p.id)),
    });
  }

  // -- the like --

  /** True when gallery `galleryId` is in the shared liked set. */
  isGalleryLiked(galleryId: string): boolean {
    return this.opts.likes.isLiked(feedItemKey("gallery", galleryId));
  }

  /** The heart: unlikes a liked gallery, likes one that is not (image_overlay_parts.dart:128-147). */
  toggleGalleryLike(galleryId: string): Promise<void> {
    return this.setGalleryLike(galleryId, !this.isGalleryLiked(galleryId));
  }

  /**
   * Rules IV-107 / IV-237: likes (`like` true) or unlikes the gallery in the shared like (a plugin store write, not a Stash
   * mutation). An unlike is made at once with the id-only post. A like waits for the gallery's studio, performers and
   * tags: the gallery page's own detail when it is alive (no request), else one read; if the data is not ready before the
   * injected clock has run 1000 ms (LIKE_GALLERY_WAIT_MS) or the read fails or finds nothing, the like goes out with the
   * id alone. The like is made in any case, also when the viewer has been closed meanwhile.
   */
  setGalleryLike(galleryId: string, like: boolean): Promise<void> {
    const pending = this.pendingLikes.get(galleryId);
    if (!like) {
      // Last tap wins (beyond the Dart): an unlike during the wait cancels the pending like; nothing is sent.
      if (pending !== undefined) {
        this.pendingLikes.delete(galleryId); // at once: a like made in the same tick starts a fresh pending like
        pending.cancel();
        return pending.promise;
      }
      this.opts.likes.setLiked(idOnlyGalleryPost(galleryId), false);
      return Promise.resolve();
    }
    // One pending like per gallery: a second like during the wait starts no second read and makes no second like.
    if (pending !== undefined) return pending.promise;
    const wait = this.galleryPostWithin(galleryId, LIKE_GALLERY_WAIT_MS);
    const promise = wait.promise.then(
      (post) => post,
      () => idOnlyGalleryPost(galleryId),
    ).then((post) => {
      if (this.pendingLikes.get(galleryId)?.promise === promise) this.pendingLikes.delete(galleryId);
      if (post !== null) this.opts.likes.setLiked(post, true);
    });
    this.pendingLikes.set(galleryId, { promise, cancel: wait.cancel });
    return promise;
  }

  /** The post to like with, or null when cancelled; `cancel` clears the timer. */
  private galleryPostWithin(galleryId: string, ms: number): { readonly promise: Promise<FeedPost | null>; readonly cancel: () => void } {
    const alive = this.opts.aliveGalleryDetail?.(galleryId) ?? null;
    if (alive !== null) return { promise: Promise.resolve(feedPostOfGalleryView(alive)), cancel: () => undefined };
    const idOnly = idOnlyGalleryPost(galleryId);
    const scheduler = this.opts.scheduler;
    const gallery = this.opts.gallery;
    let cancel: () => void = () => undefined;
    const promise = new Promise<FeedPost | null>((resolve) => {
      let done = false;
      let timer: number | null = null;
      const finish = (p: FeedPost | null): void => {
        if (done) return;
        done = true;
        if (timer !== null) scheduler.clearTimeout(timer);
        resolve(p);
      };
      cancel = () => finish(null);
      timer = scheduler.setTimeout(() => {
        timer = null;
        finish(idOnly);
      }, ms);
      let read: Promise<Result<{ readonly gallery: GalleryDetailView | null }>>;
      try {
        read = gallery.detail(galleryId);
      } catch {
        finish(idOnly);
        return;
      }
      read.then(
        (r) => finish(r.ok && r.value.gallery !== null ? feedPostOfGalleryView(r.value.gallery) : idOnly),
        () => finish(idOnly),
      );
    });
    return { promise, cancel: () => cancel() };
  }

  // -- end --

  dispose(): void {
    if (this.disposedValue) return;
    this.disposedValue = true;
    this.detailEpoch++;
    this.detailAbort?.abort();
    this.unsubscribeImages();
    this.images.dispose();
    this.listeners.clear();
  }
}
