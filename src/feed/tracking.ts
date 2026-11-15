/**
 * FD-01 tracking.ts: dwell and watch tracking of the Feed's cards. A straight port of StashTV-Flutter
 * lib/features/feed/domain/feed_tracking.dart (FeedEngagementTracker, FeedCardExit, feedTrackerMaxTotals,
 * feedIntersectionThreshold), plus the web's input: the windowed list reports a visible RANGE (src/ui/props.ts
 * VirtualListProps.onVisibleRange), turned here into the per-card visibility the tracker takes
 * (FeedRangeVisibility). Pure: times come in as arguments; no timer, no clock, no global.
 *
 * Interface: src/feed/api.ts FeedTracker (createFeedTracker below) and FeedCardVisibility.
 */
import type { FeedItem, ItemKey } from "../core/api";
import { InteractionSignals } from "../engine/api";
import type { FeedPost, InteractionSignal } from "../engine/api";
import type { FeedCardVisibility, FeedTracker } from "./api";

/** A card counts as seen at half visible (feed_tracking.dart:11). */
export const FEED_INTERSECTION_THRESHOLD = 0.5;
/** Most cards whose dwell total the tracker remembers (feed_tracking.dart:121, R09). */
export const FEED_TRACKER_MAX_TOTALS = 1000;

/** One card leaving the screen (FeedCardExit, feed_tracking.dart:104-116). */
export interface FeedCardExit {
  readonly key: ItemKey;
  readonly dwellMs: number;
  /** The largest watched fraction when the card was played, else null (then consumed). */
  readonly maxWatchFraction: number | null;
}
/** The overlay nudge of an exit, or null (InteractionSignals.cardExit). */
export function feedExitSignal(e: FeedCardExit): InteractionSignal | null {
  return InteractionSignals.cardExit({ dwellMs: e.dwellMs, maxWatchFraction: e.maxWatchFraction });
}

/** FeedEngagementTracker (feed_tracking.dart:129-193): dwell starts at >= 50 % visible, reports when the card leaves
 *  entirely (ratio <= 0) or is removed; dwell adds up across visits; watch keeps the largest fraction and is reported
 *  with the next exit only. */
export class FeedEngagementTracker {
  private readonly since = new Map<string, number>();
  private readonly total = new Map<string, number>();
  private readonly watch = new Map<string, number>();

  /** Cards whose dwell timer runs now. */
  timing(): ReadonlySet<string> {
    return new Set(this.since.keys());
  }
  /** Cards whose dwell total is remembered. */
  remembered(): number {
    return this.total.size;
  }
  /** `key` is `ratio` visible at `nowMs`; an exit when it just left the screen. */
  visibility(key: ItemKey, ratio: number, nowMs: number): FeedCardExit | null {
    if (ratio >= FEED_INTERSECTION_THRESHOLD) {
      if (!this.since.has(key)) this.since.set(key, nowMs);
      return null;
    }
    if (ratio <= 0) return this.exit(key, nowMs);
    return null;
  }
  /** `key` was removed from the list (or the Feed closed). */
  removed(key: ItemKey, nowMs: number): FeedCardExit | null {
    return this.exit(key, nowMs);
  }
  private exit(key: ItemKey, nowMs: number): FeedCardExit | null {
    const start = this.since.get(key);
    if (start === undefined) return null;
    this.since.delete(key);
    const total = (this.total.get(key) ?? 0) + (nowMs - start);
    this.total.delete(key);
    // Re-inserted last: the map's order is least recently exited first.
    this.total.set(key, total);
    if (this.total.size > FEED_TRACKER_MAX_TOTALS) this.total.delete(this.total.keys().next().value as string);
    const w = this.watch.get(key);
    this.watch.delete(key);
    return { key, dwellMs: total, maxWatchFraction: w ?? null };
  }
  /** The card was played (first unmute): an exit now reports a watch, even at 0 %. */
  played(key: ItemKey): void {
    if (!this.watch.has(key)) this.watch.set(key, 0);
  }
  /** Watch progress 0..1 (keeps the largest; non-finite = 0). */
  progress(key: ItemKey, fraction: number): void {
    const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    const had = this.watch.get(key);
    if (had === undefined || f > had) this.watch.set(key, f);
  }
  /** Largest watched fraction of `key` not yet reported (the like strength). */
  watched(key: ItemKey): number | null {
    return this.watch.get(key) ?? null;
  }
  /** The page went hidden (fix 1, finding 1): every running dwell timer stops WITHOUT an exit and without counting the
   *  time of that visit; the keys are returned so the caller can start them again from zero when the page is visible.
   *  Totals of earlier, finished visits and the watch progress stay. */
  suspend(): ItemKey[] {
    const keys = [...this.since.keys()];
    this.since.clear();
    return keys;
  }
  /** Every running timer as an exit (the Feed closing). */
  flushAll(nowMs: number): FeedCardExit[] {
    const out: FeedCardExit[] = [];
    for (const k of [...this.since.keys()]) {
      const e = this.exit(k, nowMs);
      if (e !== null) out.push(e);
    }
    return out;
  }
  /** Watch progress of cards not on screen, reported and cleared (page unmount). */
  flushWatch(): FeedCardExit[] {
    const out: FeedCardExit[] = [];
    for (const [k, v] of this.watch) if (v > 0) out.push({ key: k, dwellMs: this.total.get(k) ?? 0, maxWatchFraction: v });
    this.watch.clear();
    return out;
  }
}

/**
 * The windowed list's visible range as card visibility (web input; the ruling of the brief): cards inside
 * [first, last] are fully visible (ratio 1); cards that were inside the last range and are not now report ratio 0 (they
 * left the screen). One per list; `reset` when the list is replaced (a new generation).
 */
export class FeedRangeVisibility {
  private shown = new Set<ItemKey>();

  update(items: ReadonlyArray<FeedItem>, first: number, last: number): FeedCardVisibility[] {
    const indexes: number[] = [];
    for (let i = Math.max(0, first); i <= Math.min(items.length - 1, last); i++) indexes.push(i);
    return this.updateIndexes(items, indexes);
  }
  /** The set form (interface batch 6 item 15): exactly the cards at `indexes` are visible (VirtualListProps.onVisibleItems
   *  in masonry, where the range can hold off-screen cards); indexes outside the list are skipped. */
  updateIndexes(items: ReadonlyArray<FeedItem>, indexes: ReadonlyArray<number>, ratioOf?: (index: number) => number): FeedCardVisibility[] {
    const now = new Set<ItemKey>();
    const out: FeedCardVisibility[] = [];
    for (const i of indexes) {
      if (i < 0 || i >= items.length) continue;
      const it = items[i] as FeedItem;
      now.add(it.post.key);
      // `ratioOf`: the card's measured visible share (the app counts a card as seen from 50 %, feed_tracking.dart:11);
      // without it every card of the set is fully visible.
      out.push({ key: it.post.key, ratio: ratioOf === undefined ? 1 : ratioOf(i), topPx: 0, isScene: it.post.type === "scene" });
    }
    for (const k of this.shown) {
      if (!now.has(k)) out.push({ key: k, ratio: 0, topPx: 0, isScene: k.startsWith("scene-") });
    }
    this.shown = now;
    return out;
  }
  reset(): void {
    this.shown = new Set<ItemKey>();
  }
}

/** One exit as the interface's outcome: the card's post with its signal (deliberate kept as an extra field). */
export interface FeedTrackerOutcome {
  readonly post: FeedPost;
  readonly strength: number;
  readonly deliberate: boolean;
}

/**
 * src/feed/api.ts FeedTracker over FeedEngagementTracker. The interface's `visible` returns nothing although a card
 * can leave the screen there (ratio <= 0): those exits go to `onExit`. `removed` returns the outcome (and does not
 * call onExit). `postOf` finds a card's post; a card with no post is skipped (FS-124).
 */
export function createFeedTracker(deps: {
  readonly postOf: (key: ItemKey) => FeedPost | null;
  readonly onExit?: (outcome: FeedTrackerOutcome) => void;
  readonly tracker?: FeedEngagementTracker;
}): FeedTracker & { readonly engine: FeedEngagementTracker } {
  const t = deps.tracker ?? new FeedEngagementTracker();
  const outcome = (e: FeedCardExit | null): FeedTrackerOutcome | null => {
    if (e === null) return null;
    const s = feedExitSignal(e);
    if (s === null) return null;
    const post = deps.postOf(e.key);
    return post === null ? null : { post, strength: s.strength, deliberate: s.deliberate };
  };
  return {
    engine: t,
    visible(key, ratio, nowMs) {
      const o = outcome(t.visibility(key, ratio, nowMs));
      if (o !== null) deps.onExit?.(o);
    },
    removed: (key, nowMs) => outcome(t.removed(key, nowMs)),
    played: (key) => t.played(key),
    watched: (key, fraction) => t.progress(key, fraction),
  };
}
