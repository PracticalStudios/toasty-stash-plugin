/**
 * In-memory candidate pool for the unfiltered ranked feed (spec 9.9, AO:src/features/algorithm/pool.ts). The
 * server/index call itself belongs to the data layer; this class only decides what to ask for and what to keep.
 * A straight port of feed_pool.dart (StashTV-Flutter/lib/features/feed/engine/feed_pool.dart, read-only reference).
 *
 * Imports of the Dart file: feed_constants.dart is constants.ts, feed_models.dart is models.ts, feed_settings.dart is
 * settings.ts, feed_signature.dart is signature.ts. Dart's LinkedHashSet is a JavaScript Set (insertion order).
 *
 * The constraints parameters take signature.ts's FeedConstraints class: the pool reads its `active` getter, which the
 * interface file's FeedConstraints shape does not declare.
 */
import type { PoolFillRequest as PoolFillRequestShape } from "./api";
import { FeedConstants } from "./constants";
import { FeedItemType, FeedPost, IndexCandidate } from "./models";
import { FeedFilterMode } from "./settings";
import { FeedConstraints, computePoolKey } from "./signature";

/** What the data layer should fetch to fill the pool. */
export class PoolFillRequest implements PoolFillRequestShape {
  /** Always 600. */
  readonly perPage: number;
  /** `all`, `scenes`, or `galleries`. */
  readonly type: "all" | "scenes" | "galleries";
  /** `random_<sessionSeed>`. */
  readonly sort: string;
  /** Shown history plus every key already in the pool. */
  readonly excludedIds: string[];

  constructor(init: {
    perPage: number;
    type: "all" | "scenes" | "galleries";
    sort: string;
    excludedIds: string[];
  }) {
    this.perPage = init.perPage;
    this.type = init.type;
    this.sort = init.sort;
    this.excludedIds = init.excludedIds;
  }
}

/** Candidate buffer served across several pages (one fill per ~3 pages). */
export class CandidatePool {
  private _candidates: FeedPost[] = [];
  private _key: string = "";
  /** Keys already taken into the pool for this key, oldest first. Capped at seenCap (E17). */
  private _seen: Set<string> = new Set<string>();

  /** Pool fetch size plus the shown-history limit (600 + 500). */
  static readonly seenCap: number = FeedConstants.poolFetchSize + FeedConstants.maxRecentlyShownDefault;

  /** Keys remembered for de-duplication (bounded by seenCap). */
  get seenCount(): number {
    return this._seen.size;
  }

  /** Current pool key ('' when empty/invalidated). */
  get key(): string {
    return this._key;
  }

  /** Candidates held now (Dart List.unmodifiable: a frozen copy). */
  get candidates(): ReadonlyArray<FeedPost> {
    return Object.freeze(this._candidates.slice());
  }

  /** Pool minus recentlyShown; null when constraints are active, the key changed, the pool is empty, or nothing is left. */
  getPoolCandidates(constraints: FeedConstraints, recentlyShown: ReadonlyArray<string>): FeedPost[] | null {
    if (constraints.active) return null;
    if (this._key !== computePoolKey(constraints) || this._candidates.length === 0) return null;
    const excluded = new Set<string>(recentlyShown);
    const out = this._candidates.filter((c) => !excluded.has(c.key));
    return out.length === 0 ? null : out;
  }

  /** Constraints active -> false; key changed -> true; else fewer than 400 left. */
  needsRefill(constraints: FeedConstraints): boolean {
    if (constraints.active) return false;
    if (this._key !== computePoolKey(constraints)) return true;
    return this._candidates.length < FeedConstants.poolRefillThreshold;
  }

  /** Clear everything (control changes). */
  invalidate(): void {
    this._candidates = [];
    this._key = "";
    this._seen = new Set<string>();
  }

  /** Remove items just committed to a page. */
  drain(shownIds: ReadonlyArray<string>): void {
    if (this._candidates.length === 0) return;
    const shown = new Set<string>(shownIds);
    this._candidates = this._candidates.filter((c) => !shown.has(c.key));
  }

  /** Start a fill: null when constraints are active; a key change clears the pool first. Returns what to fetch. */
  beginFill(args: {
    constraints: FeedConstraints;
    recentlyShown: ReadonlyArray<string>;
    sessionSeed: number;
  }): PoolFillRequest | null {
    const constraints = args.constraints;
    if (constraints.active) return null;
    const current = computePoolKey(constraints);
    if (this._key !== current) {
      this._candidates = [];
      this._seen = new Set<string>();
      this._key = current;
    }
    // Dart `<String>{...recentlyShown, for (c in _candidates) c.key}`: insertion order, first occurrence kept.
    const excluded = new Set<string>(args.recentlyShown);
    for (const c of this._candidates) excluded.add(c.key);
    let type: "all" | "scenes" | "galleries";
    switch (constraints.filterMode) {
      case FeedFilterMode.scenes:
        type = "scenes";
        break;
      case FeedFilterMode.galleries:
        type = "galleries";
        break;
      default:
        type = "all";
        break;
    }
    return new PoolFillRequest({
      perPage: FeedConstants.poolFetchSize,
      type,
      // Dart '$sessionSeed' of an int: its decimal digits (seeds are below 1e8 here).
      sort: `random_${args.sessionSeed}`,
      excludedIds: [...excluded],
    });
  }

  /**
   * Finish a fill with the fetched rows: galleries under galleryMinImages dropped, rows converted to scoring posts,
   * keys already seen skipped. Returns how many were added.
   */
  completeFill(rows: ReadonlyArray<IndexCandidate>, opts: { galleryMinImages: number }): number {
    let added = 0;
    for (const row of rows) {
      if (row.type === FeedItemType.gallery && (row.imageCount ?? 0) < opts.galleryMinImages) {
        continue;
      }
      const post = row.toScoringPost();
      // Dart `if (!_seen.add(post.key)) continue;`: add returns false when the key was already there.
      if (this._seen.has(post.key)) continue;
      this._seen.add(post.key);
      this._candidates.push(post);
      added++;
    }
    while (this._seen.size > CandidatePool.seenCap) {
      // Dart `_seen.remove(_seen.first)`: the oldest key.
      const first = this._seen.values().next().value as string;
      this._seen.delete(first);
    }
    return added;
  }
}
