/**
 * The five ranking signals and the item score: a straight port of feed_signals.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_signals.dart, read-only reference; spec section 9.5,
 * AO:src/features/algorithm/signals.ts, scoring.ts:5-21).
 *
 * Imports of the Dart files: feed_constants.dart is src/engine/constants.ts; feed_math.dart is src/engine/math.ts;
 * feed_models.dart is src/engine/models.ts. Dart's `dart:math` min is Math.min (exact for these values).
 *
 * Map lookups only (no iteration over a Map in a sum), so the Map iteration order does not matter here; the item's
 * performers, tags and the list order are arrays, iterated in order as in Dart.
 */
import { FeedConstants } from "./constants";
import { clampNum, daysSince, exponentialDecay, safeDivide } from "./math";
import {
  AffinityProfile,
  FeedItemType,
  FeedPost,
  ForYouFavorites,
  SessionPrecomputed,
  SignalWeights,
} from "./models";

/** Largest affinity among the item's performers (unknown = 0), clamped to -1..1; no performers -> 0. */
export function performerSignal(item: FeedPost, profile: AffinityProfile): number {
  if (item.performers.length === 0) return 0;
  let max = Number.NEGATIVE_INFINITY;
  for (const p of item.performers) {
    const aff = profile.performerAffinities.get(p.id) ?? 0;
    if (aff > max) max = aff;
  }
  return clampNum(max, -1, 1);
}

/**
 * Largest, over the item's tags, of clamp(share x min(lift / maxTagLift, 1) + affinity, -1, 1), where share is the
 * profile's historyShare (1 until the first deliberate interaction, D231); no tags -> 0.
 */
export function tagSignal(
  item: FeedPost,
  tagLifts: Map<string, number>,
  profile: AffinityProfile,
  maxTagLift: number = 1,
): number {
  if (item.tags.length === 0) return 0;
  let max = Number.NEGATIVE_INFINITY;
  for (const t of item.tags) {
    const lift = tagLifts.get(t.id) ?? 0;
    const liftNorm = Math.min(safeDivide(lift, maxTagLift), 1.0);
    // Dart: profile.historyShare * liftNorm + (profile.tagAffinities[t.id] ?? 0), then clamp.
    const value = clampNum(profile.historyShare * liftNorm + (profile.tagAffinities.get(t.id) ?? 0), -1, 1);
    if (value > max) max = value;
  }
  return max;
}

/** Studio affinity clamped to -1..1; no studio id -> 0. */
export function studioSignal(item: FeedPost, profile: AffinityProfile): number {
  const studio = item.studio;
  if (studio === null || studio.id === "") return 0;
  return clampNum(profile.studioAffinities.get(studio.id) ?? 0, -1, 1);
}

/** How recently the item was added: 0.5^(days/90); empty or unparseable date -> 0.5. */
export function recencySignal(item: FeedPost, nowMs: number): number {
  if (item.createdAt === "") return 0.5;
  const days = daysSince(item.createdAt, nowMs);
  if (days === null) return 0.5;
  return clampNum(exponentialDecay(days, FeedConstants.recencyHalfLifeDays), 0, 1);
}

/** Play fatigue: galleries 0.5; never played 1.0; played with a missing or unparseable last-played date 0.5; else 1 - 0.5^(days/14). */
export function freshnessSignal(item: FeedPost, nowMs: number): number {
  if (item.type === FeedItemType.gallery) return 0.5;
  if ((item.playCount ?? 0) === 0) return 1.0;
  const last = item.lastPlayedAt;
  if (last === null || last === "") return 0.5;
  const days = daysSince(last, nowMs);
  if (days === null) return 0.5;
  return 1 - exponentialDecay(days, FeedConstants.fatigueHalfLifeDays);
}

/** Favorites (D77): 1 when a performer of the item is a favorite, else 0.8 for a favorite studio, 0.6 for a favorite tag, else 0. */
export function favoriteSignal(item: FeedPost, favorites: ForYouFavorites): number {
  if (favorites.isEmpty) return 0;
  for (const p of item.performers) {
    if (favorites.performers.has(p.id)) return 1;
  }
  const studio = item.studio;
  if (studio !== null && favorites.studios.has(studio.id)) return 0.8;
  for (const t of item.tags) {
    if (favorites.tags.has(t.id)) return 0.6;
  }
  return 0;
}

/** Unwatched (D77): a scene never played 1, played 0; galleries 0. */
export function unwatchedSignal(item: FeedPost): number {
  return item.type === FeedItemType.scene && (item.playCount ?? 0) === 0 ? 1 : 0;
}

/** Rating (D77): rating100 / 100; unrated 0.4. */
export function ratingSignal(item: FeedPost): number {
  const r = item.rating100;
  return r === null ? 0.4 : clampNum(r / 100, 0, 1);
}

/**
 * Weighted sum of the five signals, plus the D77 Favorites, Unwatched and Rating signals when their weights are on.
 * Dart evaluates the five-term sum left to right; the same order is kept.
 */
export function scoreItem(
  item: FeedPost,
  profile: AffinityProfile,
  weights: SignalWeights,
  precomputed: SessionPrecomputed,
  nowMs: number,
  favorites: ForYouFavorites = ForYouFavorites.none,
): number {
  let score =
    weights.performer * performerSignal(item, profile) +
    weights.tag * tagSignal(item, precomputed.tagLifts, profile, precomputed.maxTagLift) +
    weights.studio * studioSignal(item, profile) +
    weights.recency * recencySignal(item, nowMs) +
    weights.freshness * freshnessSignal(item, nowMs);
  if (weights.favorite !== 0) {
    score += weights.favorite * favoriteSignal(item, favorites);
  }
  if (weights.unwatched !== 0) {
    score += weights.unwatched * unwatchedSignal(item);
  }
  if (weights.rating !== 0) score += weights.rating * ratingSignal(item);
  return score;
}
