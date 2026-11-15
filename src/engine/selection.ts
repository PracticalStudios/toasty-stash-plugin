/**
 * Page selection: random vs ranked split, softmax sampling, scene/gallery slots with top-up, final shuffle, and the
 * diversity pass (spec 9.7, AO:src/features/algorithm/selection.ts). A straight port of feed_selection.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_selection.dart, read-only reference).
 *
 * Imports of the Dart file: feed_constants.dart is constants.ts, feed_math.dart is math.ts, feed_models.dart is
 * models.ts, feed_settings.dart is settings.ts, feed_signals.dart is signals.ts.
 *
 * Randomness always comes from an injected generator (one nextDouble per draw); with a seeded DartRandom every result
 * is reproducible and draw for draw equal to Dart's. The ORDER of draws is the order of the Dart code and must not
 * change: random scenes (one shuffle of the available scenes), random galleries (one shuffle), ranked scenes (one
 * softmax draw per pick), ranked galleries, the top-up, then one shuffle of the whole page.
 *
 * Dart math.max / math.min on doubles behave as Math.max / Math.min here (NaN wins, max(-0.0, 0.0) is 0.0), so they
 * are used directly. No sort is used in this file.
 */
import type { RandomSource, SelectFeedPageArgs } from "./api";
import { FeedConstants } from "./constants";
import { exp, jsRoundInt, log, shuffleInPlace } from "./math";
import { AffinityProfile, FeedItemType, FeedPost, ForYouFavorites, SessionPrecomputed, SignalWeights } from "./models";
import { DartRandom } from "./random";
import { FeedFilterMode } from "./settings";
import { scoreItem } from "./signals";

/** Share of random picks: `max(0.10 + dvf/100 x 0.20, 1 - 0.5 x ln(1 + interactions))`. */
export function computeRandomRate(feedInteractions: number, discoverVsFamiliar: number): number {
  const floor =
    FeedConstants.randomFloorMin +
    (discoverVsFamiliar / 100) * (FeedConstants.randomFloorMax - FeedConstants.randomFloorMin);
  return Math.max(floor, 1.0 - FeedConstants.convergenceRate * log(1 + feedInteractions));
}

/** Softmax temperature from the Discover slider: `0.15 + dvf/100 x 0.15`. */
export function selectionTemperature(discoverVsFamiliar: number): number {
  return 0.15 + (discoverVsFamiliar / 100) * FeedConstants.temperatureSpan;
}

/**
 * Pick one index with probability proportional to `exp((score - max) / max(T, 0.01))`. Empty -> -1; one item -> 0
 * (no draw). Walks the list subtracting each weight from `random x total` and returns the first index where the
 * remainder is <= 0 (fallback: last index). O(n).
 */
export function softmaxPick(scores: ReadonlyArray<number>, temperature: number, rng: RandomSource): number {
  if (scores.length === 0) return -1;
  if (scores.length === 1) return 0;
  // Dart scores.reduce(math.max): left to right.
  let maxScore = scores[0];
  for (let i = 1; i < scores.length; i++) maxScore = Math.max(maxScore, scores[i]);
  const t = Math.max(temperature, 0.01);
  const exps = scores.map((s) => exp((s - maxScore) / t));
  let sum = 0.0;
  for (const e of exps) {
    sum += e;
  }
  let r = rng.nextDouble() * sum;
  for (let i = 0; i < exps.length; i++) {
    r -= exps[i];
    if (r <= 0) return i;
  }
  return scores.length - 1;
}

/**
 * Reorder feed so that, within any run of windowSize placed items, no more than maxSame-1 share a performer or studio
 * with the next item and no more than tagMaxSame-1 share a tag. A clashing item is deferred; after each placement the
 * deferred list is scanned from the start (placed items removed, the scan continues at the same index). Remaining
 * deferred items are appended in order, so nothing is ever dropped.
 */
export function enforceDiversity(
  feed: ReadonlyArray<FeedPost>,
  opts: { windowSize?: number; maxSame?: number; tagMaxSame?: number } = {},
): FeedPost[] {
  const windowSize = opts.windowSize ?? FeedConstants.diversityWindow;
  const maxSame = opts.maxSame ?? FeedConstants.diversityMaxSame;
  const tagMaxSame = opts.tagMaxSame ?? FeedConstants.diversityTagMaxSame;
  const result: FeedPost[] = [];
  const deferred: FeedPost[] = [];
  const clash = (item: FeedPost): boolean => _hasClash(result, item, windowSize, maxSame, tagMaxSame);

  for (const item of feed) {
    if (clash(item)) {
      deferred.push(item);
      continue;
    }
    result.push(item);
    let i = 0;
    while (i < deferred.length) {
      if (!clash(deferred[i])) {
        // Dart deferred.removeAt(i)
        result.push(deferred.splice(i, 1)[0]);
      } else {
        i++;
      }
    }
  }
  result.push(...deferred);
  return result;
}

function _hasClash(
  result: FeedPost[],
  item: FeedPost,
  windowSize: number,
  maxSame: number,
  tagMaxSame: number,
): boolean {
  const start = Math.max(0, result.length - windowSize);
  let perf = 0;
  let studio = 0;
  let tag = 0;
  const itemStudio = item.studio;
  for (let i = start; i < result.length; i++) {
    const w = result[i];
    if (w.performers.some((p) => item.performers.some((ip) => ip.id === p.id))) {
      perf++;
    }
    if (itemStudio !== null && w.studio !== null && w.studio.id === itemStudio.id) studio++;
    if (w.tags.some((t) => item.tags.some((it) => it.id === t.id))) tag++;
  }
  return perf >= maxSame || (itemStudio !== null && studio >= maxSame) || (item.tags.length !== 0 && tag >= tagMaxSame);
}

/**
 * Select one page of up to pageSize items from candidates.
 *
 * 1. Slots: filter mode scenes -> all scenes; galleries -> all galleries; else
 *    `sceneSlots = round(pageSize x sceneMix / max(sceneMix + galleryMix, 1))` (negative or NaN mixes read as 0) and
 *    galleries get the rest.
 * 2. Each type's slots split into random (`round(slots x randomRate)`) and ranked.
 * 3. Order: random scenes, random galleries, ranked scenes, ranked galleries. Random picks skip used and meh'd items;
 *    ranked picks score every unused item once and softmax-sample `count` times.
 * 4. Short page -> ranked top-up from the allowed types (meh'd items allowed).
 * 5. Shuffle all picks, then enforceDiversity.
 *
 * Shared "For you" hooks (D36.3), empty by default: scoreAdjustments (item key -> value added to its score in ranked
 * picks) and avoidKeys (skipped by random picks like meh'd items, and by ranked picks and the top-up while enough
 * other candidates are left to fill them).
 */
export function selectFeedPage(args: SelectFeedPageArgs): FeedPost[] {
  const candidates = args.candidates;
  const profile: AffinityProfile = args.profile;
  const weights: SignalWeights = args.weights;
  const precomputed: SessionPrecomputed = args.precomputed;
  const settings = args.settings;
  const rng = args.rng;
  const nowMs = args.nowMs;
  const pageSize = args.pageSize ?? FeedConstants.candidatePageSize;
  const feedInteractions = args.feedInteractions ?? 0;
  const mehItems = args.mehItems ?? [];
  const scoreAdjustments: ReadonlyMap<string, number> = args.scoreAdjustments ?? new Map<string, number>();
  const avoidKeys: ReadonlySet<string> = args.avoidKeys ?? new Set<string>();
  const favorites = args.favorites ?? ForYouFavorites.none;

  if (candidates.length === 0) return [];
  // Membership only: the order of this set is never read.
  const mehSet: ReadonlySet<string> =
    avoidKeys.size === 0 ? new Set<string>(mehItems) : new Set<string>([...mehItems, ...avoidKeys]);
  const scenes = candidates.filter((c) => c.type === FeedItemType.scene);
  const galleries = candidates.filter((c) => c.type === FeedItemType.gallery);

  let sceneSlots: number;
  let gallerySlots: number;
  switch (settings.filterMode) {
    case FeedFilterMode.scenes:
      sceneSlots = pageSize;
      gallerySlots = 0;
      break;
    case FeedFilterMode.galleries:
      sceneSlots = 0;
      gallerySlots = pageSize;
      break;
    default: {
      // FeedFilterMode.all
      const sceneMix = Math.max(0.0, _orZero(settings.sceneMix));
      const galleryMix = Math.max(0.0, _orZero(settings.galleryMix));
      const totalMix = Math.max(sceneMix + galleryMix, 1.0);
      // Dart line 185: pageSize * (sceneMix / totalMix), the division first; int * double is a double multiply.
      sceneSlots = jsRoundInt(pageSize * (sceneMix / totalMix));
      gallerySlots = pageSize - sceneSlots;
      break;
    }
  }

  const rate = computeRandomRate(feedInteractions, settings.discoverVsFamiliar);
  // Dart lines 190-193: the single multiplication slots * rate, rounded with floor(x + 0.5). 30 * 0.15 is exactly 4.5.
  const randomScene = jsRoundInt(sceneSlots * rate);
  const scoredScene = sceneSlots - randomScene;
  const randomGallery = jsRoundInt(gallerySlots * rate);
  const scoredGallery = gallerySlots - randomGallery;
  const temperature = selectionTemperature(settings.discoverVsFamiliar);

  const used = new Set<string>();
  const ranked = (pool: FeedPost[], count: number): FeedPost[] => {
    let from = pool;
    if (avoidKeys.size !== 0 && count > 0) {
      const free = pool.filter((p) => !avoidKeys.has(p.key));
      let open = 0;
      for (const p of free) {
        if (!used.has(p.key)) open++;
      }
      if (open >= count) from = free;
    }
    return _pickScored(
      from, count, temperature, profile, weights, precomputed, nowMs, used, rng, scoreAdjustments, favorites,
    );
  };

  // The four calls run in this order (left to right in the Dart list literal); each draws from rng.
  const picks: FeedPost[] = [];
  picks.push(..._pickRandom(scenes, randomScene, used, mehSet, rng));
  picks.push(..._pickRandom(galleries, randomGallery, used, mehSet, rng));
  picks.push(...ranked(scenes, scoredScene));
  picks.push(...ranked(galleries, scoredGallery));

  if (picks.length < pageSize) {
    const deficit = pageSize - picks.length;
    const topUp: FeedPost[] = [
      ...(settings.filterMode !== FeedFilterMode.galleries ? scenes : []),
      ...(settings.filterMode !== FeedFilterMode.scenes ? galleries : []),
    ];
    picks.push(...ranked(topUp, deficit));
  }

  shuffleInPlace(picks, rng);
  return enforceDiversity(picks);
}

function _orZero(v: number): number {
  return Number.isNaN(v) ? 0 : v;
}

function _pickRandom(
  pool: FeedPost[],
  count: number,
  used: Set<string>,
  meh: ReadonlySet<string>,
  rng: RandomSource,
): FeedPost[] {
  const available = pool.filter((p) => !used.has(p.key) && !meh.has(p.key));
  // Shuffled even when count is 0: the draws are taken regardless (length - 1 of them).
  shuffleInPlace(available, rng);
  const picked = available.slice(0, Math.max(0, count));
  for (const p of picked) {
    used.add(p.key);
  }
  return picked;
}

function _pickScored(
  pool: FeedPost[],
  count: number,
  temperature: number,
  profile: AffinityProfile,
  weights: SignalWeights,
  precomputed: SessionPrecomputed,
  nowMs: number,
  used: Set<string>,
  rng: RandomSource,
  adjustments: ReadonlyMap<string, number>,
  favorites: ForYouFavorites,
): FeedPost[] {
  const items: FeedPost[] = [];
  const scores: number[] = [];
  for (const p of pool) {
    if (used.has(p.key)) continue;
    items.push(p);
    const score = scoreItem(p, profile, weights, precomputed, nowMs, favorites);
    const adjust = adjustments.get(p.key);
    scores.push(adjust === undefined || adjust === null ? score : score + adjust);
  }
  const selected: FeedPost[] = [];
  for (let i = 0; i < count && items.length !== 0; i++) {
    const availItems: FeedPost[] = [];
    const availScores: number[] = [];
    for (let j = 0; j < items.length; j++) {
      if (used.has(items[j].key)) continue;
      availItems.push(items[j]);
      availScores.push(scores[j]);
    }
    if (availItems.length === 0) break;
    const idx = softmaxPick(availScores, temperature, rng);
    if (idx >= 0) {
      const pick = availItems[idx];
      selected.push(pick);
      used.add(pick.key);
    }
  }
  return selected;
}

/** Everything rankFeedPage needs, as plain data. seed drives all randomness. Defaults as in Dart. */
export class FeedRankRequest {
  readonly candidates: ReadonlyArray<FeedPost>;
  readonly profile: AffinityProfile;
  readonly weights: SignalWeights;
  readonly precomputed: SessionPrecomputed;
  readonly settings: SelectFeedPageArgs["settings"];
  readonly seed: number;
  readonly nowMs: number;
  readonly pageSize: number;
  readonly feedInteractions: number;
  readonly mehItems: ReadonlyArray<string>;
  /** Shared-engine hooks (see selectFeedPage); empty for the Feed. */
  readonly scoreAdjustments: ReadonlyMap<string, number>;
  readonly avoidKeys: ReadonlySet<string>;
  /** Favorite performers / studios / tags (the Favorites slider, D77). */
  readonly favorites: ForYouFavorites;

  constructor(init: Omit<SelectFeedPageArgs, "rng"> & { seed: number }) {
    this.candidates = init.candidates;
    this.profile = init.profile;
    this.weights = init.weights;
    this.precomputed = init.precomputed;
    this.settings = init.settings;
    this.seed = init.seed;
    this.nowMs = init.nowMs;
    this.pageSize = init.pageSize ?? FeedConstants.candidatePageSize;
    this.feedInteractions = init.feedInteractions ?? 0;
    this.mehItems = init.mehItems ?? [];
    this.scoreAdjustments = init.scoreAdjustments ?? new Map<string, number>();
    this.avoidKeys = init.avoidKeys ?? new Set<string>();
    this.favorites = init.favorites ?? ForYouFavorites.none;
  }
}

/** Scoring entry point: plain data in, plain data out. Same result for the same request (a fresh DartRandom(seed)). */
export function rankFeedPage(request: Omit<SelectFeedPageArgs, "rng"> & { seed: number }): FeedPost[] {
  return selectFeedPage({
    candidates: request.candidates,
    profile: request.profile,
    weights: request.weights,
    precomputed: request.precomputed,
    settings: request.settings,
    rng: new DartRandom(request.seed),
    nowMs: request.nowMs,
    pageSize: request.pageSize,
    feedInteractions: request.feedInteractions,
    mehItems: request.mehItems,
    scoreAdjustments: request.scoreAdjustments,
    avoidKeys: request.avoidKeys,
    favorites: request.favorites,
  });
}
