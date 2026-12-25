/**
 * E-07 run.ts: what one screen's For you list has used so far (ForYouRun), the page timeout with cancellation
 * (forYouTimed), the service's constants, and the scope helpers. Port of StashTV-Flutter
 * lib/features/foryou/state/foryou_run.dart, foryou_scope.dart and the constants of foryou_service.dart:127-150.
 *
 * Interface: src/foryou/api.ts (ForYouScope, scopeActive, scopeMatchesNothing, scopeEquals). The rest is internal to
 * E-07. No browser globals: timers come from the injected Scheduler, never setTimeout.
 */
import type { Result, Scheduler, ToastyError } from "../core/api";
import { fail, toastyError } from "../core/errors";
import type { FeedPost } from "../engine/api";
import type { ForYouScope } from "./api";

/** foryou_service.dart:127-150 and foryou_run.dart (YS constants table of research/inv-foryou-service.md). */
export const ForYouServiceConstants = {
  /** Keys remembered per run so later pages do not repeat. */
  shownCap: 1000,
  /** Cards kept for display (least recently used dropped first). */
  cardCacheCap: 500,
  /** Server cards read per kind per refill without the index. */
  serverScenePage: 120,
  serverGalleryPage: 40,
  /** Pool size under which the no-index path reads another server page (and the scoped pool's target). */
  poolLow: 60,
  /** A Home row sorted by For you: the window ranked, read as two parallel server pages of serverScenePage (owner plan 2.3). */
  rowWindowReads: 2,
  /** A Home row sorted by For you: further reads in one ask while the pool is still empty (so at most 1 + this, the first being the 2-page window). */
  rowEmptyRefills: 2,
  /** A page that takes longer is reported as failed (kind "timeout"); Retry asks again. */
  pageTimeoutMs: 30_000,
  /** Never show: at most this many draws when every candidate of a draw was blocked. */
  neverShowTries: 3,
  /** Scoped pool: at most this many server reads in one call. */
  scopedReads: 8,
  /** The pager's avoid filter: pages read again when every card of one was avoided (feed_pager_up_next.dart:90). */
  avoidRefills: 3,
  /** The backend's `excluded` list holds at most this many keys (BACKEND-CONTRACT 4.2; above it: too_large). */
  maxExcluded: 2000,
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Scope (foryou_scope.dart)
// ---------------------------------------------------------------------------------------------------------------------

/** Active when the scene filter is non-empty or ids are given (ids alone = the Favorites scope). */
export function scopeActive(s: ForYouScope): boolean {
  if (s.kind !== undefined && s.kind !== null) return true; // a Home row: scoped even with no criteria (its own kind, text and filter)
  const f = s.sceneFilter;
  return (f !== null && Object.keys(f as object).length > 0) || s.ids !== null;
}

/** Favorites with no liked scene: nothing can match. */
export function scopeMatchesNothing(s: ForYouScope): boolean {
  return s.ids !== null && s.ids.length === 0;
}

/** Equal when sceneFilter, ids, kind, text, gallery filter and row identity encode to the same JSON (Dart jsonEncode; key order matters, as in Dart). */
export function scopeEquals(a: ForYouScope, b: ForYouScope): boolean {
  if (a === b) return true;
  return JSON.stringify(a.sceneFilter) === JSON.stringify(b.sceneFilter) && JSON.stringify(a.ids) === JSON.stringify(b.ids)
    && (a.kind ?? null) === (b.kind ?? null) && (a.q ?? null) === (b.q ?? null) && (a.rowKey ?? null) === (b.rowKey ?? null)
    && JSON.stringify(a.galleryFilter ?? null) === JSON.stringify(b.galleryFilter ?? null);
}

// ---------------------------------------------------------------------------------------------------------------------
// The page timeout and cancellation (foryou_run.dart:9-25)
// ---------------------------------------------------------------------------------------------------------------------

/** A page load: `active()` turns false once the caller stopped waiting (timeout or abort). */
export type ForYouPageLoad<T> = (active: () => boolean) => Promise<Result<T>>;

/**
 * Runs load with the 30 s page limit and the caller's AbortSignal. The first of (load done, timeout, abort) answers the
 * caller; after a timeout or an abort, `active()` is false, so the load does not consume its page (the app's rule: a
 * timed-out caller must not consume the page's winners). onTimeout runs on timeout only (the app drops the session
 * inputs then). An abort answers kind "cancelled"; a timeout kind "timeout". A load that rejects (a bug) answers
 * kind "unknown"; never a rejection.
 */
export function forYouTimed<T>(
  load: ForYouPageLoad<T>,
  onTimeout: () => void,
  scheduler: Scheduler,
  signal?: AbortSignal,
): Promise<Result<T>> {
  if (signal?.aborted === true) return Promise.resolve(fail<T>(cancelledError()));
  let active = true;
  return new Promise<Result<T>>((resolve) => {
    let settled = false;
    const finish = (r: Result<T>): void => {
      if (settled) return;
      settled = true;
      scheduler.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(r);
    };
    const onAbort = (): void => {
      if (settled) return;
      active = false;
      finish(fail<T>(cancelledError()));
    };
    const timer = scheduler.setTimeout(() => {
      if (settled) return;
      active = false;
      onTimeout();
      finish(fail<T>(toastyError("timeout", "For you took too long", { operation: "foryou.page" })));
    }, ForYouServiceConstants.pageTimeoutMs);
    signal?.addEventListener("abort", onAbort);
    let started: Promise<Result<T>>;
    try {
      started = load(() => active);
    } catch (e) {
      started = Promise.reject(e);
    }
    started.then(finish, (e: unknown) =>
      finish(fail<T>(toastyError("unknown", "For you failed", { operation: "foryou.page", cause: e }))),
    );
  });
}

export function cancelledError(): ToastyError {
  return toastyError("cancelled", "For you page cancelled", { operation: "foryou.page" });
}

// ---------------------------------------------------------------------------------------------------------------------
// ForYouRun (foryou_run.dart:27-105)
// ---------------------------------------------------------------------------------------------------------------------

/** A position in the index's random window (the app's ShuffleCursor; the backend's opaque cursor text). */
export interface ShuffleCursor {
  value: string | null;
}

/** What a screen's list has used so far. One per consumer; a restart or a new scope makes a new one. */
export class ForYouRun {
  readonly seed: number;
  /** The criteria this list was started with (Reels quick filters and picks); a different one starts a new run. */
  readonly scope: ForYouScope;
  page = 0;
  /** Insertion order = least recently shown first (Dart LinkedHashSet). */
  readonly shown = new Set<string>();
  /** Pages drawn from a partial index (D58.3). */
  indexPage = 0;
  readonly indexCursor: ShuffleCursor = { value: null };
  readonly partialCursor: ShuffleCursor = { value: null };
  /** This page is a plain pick (D195). */
  plain = false;
  /** No-index pool: server cards not shown yet; the last server page read per kind (advanced only after a successful
   *  read, so a failed refill asks for the same page again); whether a kind ran out. */
  pool: FeedPost[] = [];
  scenePage = 0;
  galleryPage = 0;
  /** A Home row's two-page window was asked once for this run; a failed page is then asked again alone (never two pages again). */
  windowTried = false;
  scenesDone = false;
  galleriesDone = false;
  /** The refill in flight, if any (N3): a later refill waits for it, so two reads of one kind never share a page. */
  private filling: Promise<ToastyError | null> | null = null;

  constructor(seed: number, scope: ForYouScope) {
    this.seed = seed;
    this.scope = scope;
  }

  /** Runs fill once the refill in flight (if any) has finished. */
  one(fill: () => Promise<ToastyError | null>): Promise<ToastyError | null> {
    const before = this.filling;
    const mine = (async (): Promise<ToastyError | null> => {
      if (before !== null) {
        try {
          await before;
        } catch {
          // A failed refill before this one does not stop this one.
        }
      }
      return fill();
    })();
    this.filling = mine;
    return mine;
  }

  remember(keys: Iterable<string>): void {
    for (const k of keys) {
      this.shown.delete(k);
      this.shown.add(k);
    }
    while (this.shown.size > ForYouServiceConstants.shownCap) {
      this.shown.delete(this.shown.values().next().value as string);
    }
  }

  /** Drops the pool's cards whose key is in keys (Dart pool.removeWhere). */
  removeFromPool(keys: ReadonlySet<string>): void {
    this.pool = this.pool.filter((p) => !keys.has(p.key));
  }

  /** Candidates for a scoped list: reads server pages (never the index) until the pool holds `low` scenes or the
   *  server has no more (at most 8 reads per call). */
  async scopedPool(
    skip: ReadonlySet<string>,
    low: number,
    fill: () => Promise<ToastyError | null>,
  ): Promise<Result<FeedPost[]>> {
    if (scopeMatchesNothing(this.scope)) return { ok: true, value: [] };
    this.removeFromPool(skip);
    const kindDone = (): boolean => (this.scope.kind === "gallery" ? this.galleriesDone : this.scenesDone);
    // A Home row (scope.kind): the first fill asks for the window (fillRow reads two pages once); more fills happen only while the pool is
    // still EMPTY, at most rowEmptyRefills more (a high gallery minimum can empty a page), so one ask never chains 8 sequential reads.
    const row = this.scope.kind !== undefined && this.scope.kind !== null;
    const limit = row ? 1 + ForYouServiceConstants.rowEmptyRefills : ForYouServiceConstants.scopedReads;
    for (let i = 0; i < limit && !kindDone() && (i === 0 || !row ? this.pool.length < low : this.pool.length === 0); i++) {
      const f = await fill();
      if (f !== null && this.pool.length === 0) return { ok: false, error: f };
      if (f !== null) break;
    }
    return { ok: true, value: [...this.pool] };
  }
}
