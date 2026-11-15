/**
 * Cache signature keys and saved-page freshness rules (spec 9.9, 11.1-11.2, AO:src/features/algorithm/signature.ts,
 * pool.ts:39-53). A straight port of feed_signature.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_signature.dart, read-only reference).
 *
 * Imports of the Dart file: feed_constants.dart is constants.ts, feed_math.dart is math.ts, feed_settings.dart is
 * settings.ts, feed_state.dart is state.ts.
 *
 * Dart `try { jsonEncode(...) } on Object`: any error thrown while writing becomes the error form. Note that
 * jsJsonEncode (math.ts) throws far less often than Dart's jsonEncode: Dart throws on any object that is not a
 * number, string, bool, null, List or Map and has no toJson; jsJsonEncode writes any JavaScript object as an object.
 */
import { FeedConstants } from "./constants";
import { ForYouKnobs as ForYouKnobsFull } from "./knobs";
import { jsJsonEncode, parseJsDateMs } from "./math";
import { FeedFilterMode, FeedSettings } from "./settings";
import type { ColdCacheRecord, FeedConstraints as FeedConstraintsShape } from "./api";

/**
 * JSON of everything that changes ranked output: `[sort, filterMode, search || "", discoverVsFamiliar, sceneMix,
 * galleryMix, galleryMinImages, advancedWeights, sceneFilter ?? null, galleryFilter ?? null, maxRecentlyShown ?? 500,
 * forYou ranking]`. When a filter cannot be written as JSON the result is `[sort, filterMode, search, "__sig_error__"]`.
 */
export function computeSignature(
  settings: FeedSettings,
  opts: { sort: string; filterMode: string; sceneFilter?: unknown; galleryFilter?: unknown; search?: string | null },
): string {
  const sort = opts.sort;
  const filterMode = opts.filterMode;
  // Dart `Object? sceneFilter` without default: absent is null.
  const sceneFilter = opts.sceneFilter === undefined ? null : opts.sceneFilter;
  const galleryFilter = opts.galleryFilter === undefined ? null : opts.galleryFilter;
  const s = opts.search ?? "";
  try {
    return jsJsonEncode([
      sort,
      filterMode,
      s,
      settings.discoverVsFamiliar,
      settings.sceneMix,
      settings.galleryMix,
      settings.galleryMinImages,
      settings.advancedWeights.toJson(),
      sceneFilter,
      galleryFilter,
      settings.maxRecentlyShown,
      // settings.ts types forYou minimally; the value is knobs.ts's ForYouKnobs.
      (settings.forYou as unknown as ForYouKnobsFull).rankingJson(),
    ]);
  } catch {
    return jsJsonEncode([sort, filterMode, s, "__sig_error__"]);
  }
}

/** Can record be painted for signature? It must exist, have a non-empty page, match the signature, and be 0..7 days old. */
export function isColdCacheUsable(record: ColdCacheRecord | null, signature: string, nowMs: number): boolean {
  if (record === null || record === undefined || record.pages.length === 0) return false;
  if (record.signature !== signature) return false;
  const created = parseJsDateMs(record.createdAt);
  if (created === null) return false;
  const age = nowMs - created;
  if (age < 0 || age > FeedConstants.coldCacheMaxAgeMs) return false;
  return record.pages.some((p) => p.length !== 0);
}

/**
 * Should the saved pages be regenerated in the background? Yes when not usable, when the index version changed, after
 * 3 or more deliberate interactions since they were made, or when older than 1 hour.
 */
export function coldCacheNeedsBackgroundRefresh(
  record: ColdCacheRecord | null,
  signature: string,
  opts: { indexVersion: string | null; feedInteractions: number; nowMs: number },
): boolean {
  if (!isColdCacheUsable(record, signature, opts.nowMs)) return true;
  const r = record as ColdCacheRecord;
  if (r.indexVersion !== (opts.indexVersion ?? "")) return true;
  if (opts.feedInteractions - r.profileVersion >= FeedConstants.profileDriftThreshold) {
    return true;
  }
  // Dart `parseJsDateMs(r.createdAt)!`: not null here, isColdCacheUsable checked it.
  const age = opts.nowMs - (parseJsDateMs(r.createdAt) as number);
  return age > FeedConstants.coldCacheRefreshAgeMs;
}

/** Hard constraints on the candidate set: filter mode, sidebar filters, search, and the gallery image minimum. */
export class FeedConstraints implements FeedConstraintsShape {
  readonly filterMode: FeedFilterMode;
  /** Server scene / gallery filter objects (JSON-like), or null. */
  readonly sceneFilter: unknown;
  readonly galleryFilter: unknown;
  readonly search: string;
  readonly galleryMinImages: number;

  constructor(
    init: {
      filterMode?: FeedFilterMode;
      sceneFilter?: unknown;
      galleryFilter?: unknown;
      search?: string;
      galleryMinImages?: number;
    } = {},
  ) {
    this.filterMode = init.filterMode ?? FeedFilterMode.all;
    this.sceneFilter = init.sceneFilter === undefined ? null : init.sceneFilter;
    this.galleryFilter = init.galleryFilter === undefined ? null : init.galleryFilter;
    this.search = init.search ?? "";
    this.galleryMinImages = init.galleryMinImages ?? FeedConstants.defaultGalleryMinImages;
  }

  /** Constraints from settings (filter mode and gallery minimum) plus the current sidebar filters and search. */
  static fromSettings(
    settings: FeedSettings,
    opts: { sceneFilter?: unknown; galleryFilter?: unknown; search?: string | null } = {},
  ): FeedConstraints {
    return new FeedConstraints({
      filterMode: settings.filterMode,
      sceneFilter: opts.sceneFilter,
      galleryFilter: opts.galleryFilter,
      search: opts.search ?? "",
      galleryMinImages: settings.galleryMinImages,
    });
  }

  /** True when a sidebar filter or a search is set; the ranked feed then reads candidates from the server. */
  get active(): boolean {
    return this.sceneFilter != null || this.galleryFilter != null || this.search.length !== 0;
  }
}

/** Candidate pool key: JSON of `[filterMode, sceneFilter, galleryFilter, search, galleryMinImages]`. */
export function computePoolKey(c: FeedConstraintsShape): string {
  try {
    return jsJsonEncode([c.filterMode, c.sceneFilter, c.galleryFilter, c.search, c.galleryMinImages]);
  } catch {
    return jsJsonEncode([c.filterMode, "__key_error__"]);
  }
}
