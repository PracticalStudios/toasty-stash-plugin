/**
 * Signal weights from library coverage and slider settings: a straight port of feed_weights.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_weights.dart, read-only reference; spec section 9.6,
 * AO:src/features/algorithm/scoring.ts:24-68).
 *
 * Imports of the Dart files: feed_knobs.dart is src/engine/knobs.ts; feed_math.dart is src/engine/math.ts;
 * feed_models.dart is src/engine/models.ts; feed_settings.dart is src/engine/settings.ts.
 */
import { jsRoundInt } from "./math";
import { ForYouAutoInputs, ForYouSlider, feedKnobsCodec, forYouSliderFactor } from "./knobs";
import { DbState, SignalWeights } from "./models";
import { FeedSettings } from "./settings";

/** 0 when coverage is under 10 %, else maxWeight x coverage. */
export function coverageScale(coverage: number, maxWeight: number): number {
  return coverage < 0.1 ? 0 : maxWeight * coverage;
}

/** Weights of the three D77 signals at Normal (x1). */
export class ForYouSignalWeights {
  static readonly favorite: number = 0.15;
  static readonly unwatched: number = 0.1;
  static readonly rating: number = 0.12;
}

/** Auto inputs known from db alone (no favorites, no O-counts by default). */
export function forYouAutoOf(
  db: DbState,
  favorites: number = 0,
  oCountShare: number = 0,
  known: number = 0,
): ForYouAutoInputs {
  return new ForYouAutoInputs({
    favorites,
    ratedShare: db.ratingCoverage,
    playedShare: db.playDataCoverage,
    oCountShare,
    known,
  });
}

/**
 * Raw weights scaled by coverage; freshness comes from the Discover slider (0.05 + dvf/100 x 0.20) and has no override.
 * The result is normalized to sum 1 (0.2 each when every raw weight is 0).
 */
export function computeWeights(db: DbState, settings: FeedSettings, auto?: ForYouAutoInputs | null): SignalWeights {
  // Dart: auto ?? forYouAutoOf(db)
  const a: ForYouAutoInputs = auto ?? forYouAutoOf(db);
  const k = settings.forYou;
  const similar = forYouSliderFactor(k, ForYouSlider.similar, a);
  const performer = coverageScale(db.performerCoverage, 0.35) * similar;
  const tag = coverageScale(db.tagCoverage, 0.25) * similar;
  const studio = coverageScale(db.studioCoverage, 0.15) * similar;
  const recency = 0.1 * forYouSliderFactor(k, ForYouSlider.recent, a);
  // Dart: 0.05 + (settings.discoverVsFamiliar / 100) * 0.20
  const freshness = 0.05 + (settings.discoverVsFamiliar / 100) * 0.2;

  const extras = {
    favorite: ForYouSignalWeights.favorite * forYouSliderFactor(k, ForYouSlider.favorites, a),
    unwatched: ForYouSignalWeights.unwatched * forYouSliderFactor(k, ForYouSlider.unwatched, a),
    rating: ForYouSignalWeights.rating * forYouSliderFactor(k, ForYouSlider.rating, a),
  };
  // Dart: performer + tag + studio + recency + freshness, left to right.
  const total = performer + tag + studio + recency + freshness;
  if (!(total > 0)) {
    return new SignalWeights({ performer: 0.2, tag: 0.2, studio: 0.2, recency: 0.2, freshness: 0.2 }).withExtras({
      favorite: extras.favorite,
      unwatched: extras.unwatched,
      rating: extras.rating,
    });
  }
  return new SignalWeights({
    performer: performer / total,
    tag: tag / total,
    studio: studio / total,
    recency: recency / total,
    freshness: freshness / total,
    favorite: extras.favorite,
    unwatched: extras.unwatched,
    rating: extras.rating,
  });
}

/** Weights with Discover = 50 and no overrides, for the settings display. */
export function computeAutoWeights(db: DbState): SignalWeights {
  return computeWeights(db, FeedSettings.defaults(feedKnobsCodec));
}

/** The "auto: N" marker shown next to an advanced slider: round(autoWeight x 100 / (1/4)). */
export function autoWeightMarker(autoWeight: number): number {
  // Dart feed_weights.dart:95: (1 / 4) is a double division (0.25), kept as written.
  return jsRoundInt((autoWeight * 100) / (1 / 4));
}
