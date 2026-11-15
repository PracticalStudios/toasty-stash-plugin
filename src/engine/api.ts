/**
 * Interface file of the engine (W0-TYPES-A, fix round 1). The one place later pieces import the ranking engine from.
 *
 * The engine is BUILT (E-01..E-06): this file is now a barrel of re-exports of the real code, plus
 *   - the few shapes the built files import FROM here (RandomSource, SelectFeedPageArgs, StartSessionArgs,
 *     FeedAlgorithmStatePatch): they are the contract the engine was built against and stay declared here;
 *
 * Who implements what (file):
 *   E-01 random.ts, math.ts; E-02 constants, models, settings, savePolicy, instantCache; E-03 knobs, styles, weights,
 *   signals; E-04 profile, interactions, feedback; E-05 selection, pool, session, signature, state; E-06 foryou.
 * Who calls it: E-07 (src/foryou), FY-01, FY-06, FD-01, FD-13, ST-01 (joins and splits the Feed state), IN-01, the
 *   edit kinds, T-E-*, E-INT.
 * Mirrors: StashTV-Flutter/lib/features/feed/engine/*.dart and lib/features/foryou/engine/foryou_engine.dart
 *   (research/inv-engine.md, "Public interface").
 *
 * Rules (binding for every implementer and caller):
 * 1. No browser code, no React, no I/O, no clock and no unseeded randomness. Time comes in as `nowMs` (or a
 *    FeedClock); randomness as a RandomSource (a DartRandom). Everything is synchronous.
 * 2. Every exp / log / pow goes through ./math.ts (C6). Never Math.random.
 * 3. Port shape: Dart positional parameters stay positional; Dart named parameters become ONE trailing object with the
 *    Dart names. Dart classes stay classes; Dart enums without data are string unions with a same-named const.
 * 4. Ids are strings, except IndexCandidate and ProfileRow, which keep the index's integers up to
 *    IndexCandidate.toScoringPost() (seam S3).
 * 5. Engine functions do not fail on bad data (they clamp and default, as Dart); they throw only on a programming
 *    error. No Result type here.
 * 6. JSON: the engine's toJson() methods build ordered maps (JsonOrderedMap, a Map) so key order equals Dart's; read
 *    them with `jget` / `jsonEntries` (both accept a Map or a plain object), never with obj[key] or Object.keys
 *    (seam S6a in ref/INTERFACES-CORE.md). Some toJson() methods are still typed Record<string, unknown> while they
 *    return a JsonOrderedMap: a fix for E-05 is listed; read them through jget / jsonEntries anyway.
 * 7. The Feed state functions of feedback.ts / interactions.ts are generic over the state type; callers pass and get
 *    the FeedAlgorithmState class of state.ts.
 */

import type { AffinityProfile, FeedPost, ForYouFavorites, LibraryShares, ProfileRow, SessionPrecomputed, SignalWeights, DbState } from "./models";
import type { FeedSettings } from "./settings";
import type { CachedProfile, ColdCacheRecord, FeedAlgorithmState } from "./state";

// ---------------------------------------------------------------------------------------------------------------------
// Shapes the built engine imports from this file (kept: they are the contract it was built against).
// ---------------------------------------------------------------------------------------------------------------------

/** Production: a DartRandom seeded once per page load (core/api.ts Platform.random); tests: a seeded DartRandom. */
export interface RandomSource {
  nextDouble(): number;
  /** 0 <= result < max, max >= 1. */
  nextInt(max: number): number;
  nextBool(): boolean;
}

/** Arguments of selectFeedPage; defaults as Dart (pageSize FeedConstants.candidatePageSize, the rest empty). */
export interface SelectFeedPageArgs {
  candidates: ReadonlyArray<FeedPost>;
  profile: AffinityProfile;
  weights: SignalWeights;
  precomputed: SessionPrecomputed;
  settings: FeedSettings;
  rng: RandomSource;
  nowMs: number;
  pageSize?: number;
  feedInteractions?: number;
  mehItems?: ReadonlyArray<string>;
  /** item key -> score nudge */
  scoreAdjustments?: ReadonlyMap<string, number>;
  avoidKeys?: ReadonlySet<string>;
  favorites?: ForYouFavorites;
}

export interface StartSessionArgs {
  /** The saved state JSON (FeedAlgorithmState.toJson shape) or null for the initial state. */
  savedState: unknown;
  profileRows: ReadonlyArray<ProfileRow>;
  tagPlayRates: ReadonlyMap<string, number>;
  performerPlayRates?: ReadonlyMap<string, number>;
  studioPlayRates?: ReadonlyMap<string, number>;
  shares?: LibraryShares;
  basePlayRate: number;
  dbState: DbState;
  sessionSeed: number;
  nowMs: number;
}

/** FeedAlgorithmState.copyWith argument: a key absent = keep; for the nullable fields, `null` sets null. */
export interface FeedAlgorithmStatePatch {
  version?: number;
  overlay?: AffinityProfile;
  feedInteractions?: number;
  recentlyShown?: string[];
  likedItems?: string[];
  mehItems?: string[];
  cachedProfile?: CachedProfile | null;
  coldCache?: ColdCacheRecord | null;
  lastUpdated?: string | null;
  dbState?: DbState | null;
  settings?: FeedSettings;
  extras?: Map<string, unknown>;
}

// ---------------------------------------------------------------------------------------------------------------------
// E-01, E-02, E-03 (built)
// ---------------------------------------------------------------------------------------------------------------------

export { DartRandom, dartShuffle } from "./random";
export {
  exp, log, pow, pow4, pow8, jsRound, jsRoundInt, clampNum, safeDivide, exponentialDecay, parseJsDateMs, daysSince,
  formatTime, shuffleInPlace, isoFromMs, jsSliceFromEnd, orderedRecord, recordEntries, jsJsonEncode, dartJsonDecode,
  jsonDouble, jsonInt,
} from "./math";
export { FeedConstants } from "./constants";
export {
  isDartMap, isJsonObject, jget, jsonEntries, isDartList, dartString, JsonOrderedMap, mapToJsonObject,
  FeedItemType, feedItemTypeTryParse, feedItemKey, NamedRef, FeedPost, LikeAction, LikeEvidence, LibraryShares,
  AffinityProfile, SessionPrecomputed, DbState, SignalWeights, ForYouFavorites, ProfileRow, IndexCandidate,
} from "./models";
export { FormatException } from "./math";
export type {
  FeedPostInit, LikeActionInit, LibrarySharesInit, AffinityProfileInit, SessionPrecomputedInit, DbStateInit,
  SignalWeightsInit, ProfileRowInit, IndexCandidateInit,
} from "./models";
export { FeedFilterMode, feedFilterModeParse, AdvancedWeights, FeedSettings } from "./settings";
export type { FeedKnobsCodec, AdvancedWeightsInit, AdvancedWeightsPatch, FeedSettingsInit, FeedSettingsPatch } from "./settings";
export { FeedSavePolicy, SystemFeedClock, FeedSaveReason } from "./savePolicy";
export type { FeedClock, FeedSavePolicyInit } from "./savePolicy";
export { FeedInstantCache, InstantCacheRecord, InMemoryFeedKeyValueStore } from "./instantCache";
export type { FeedKeyValueStore, InstantCacheRecordInit } from "./instantCache";
export {
  ForYouSlider, ForYouStops, ForYouLearning, ForYouStyle, forYouPresets, forYouSlidersJson, forYouSlidersOf,
  forYouSameSliders, ForYouKnobs, matchForYouStyle, HomeForYouContent, ForYouAutoInputs, forYouSliderFactor,
  feedKnobsCodec,
} from "./knobs";
export type { ForYouPreset, ForYouSliderValues, ForYouKnobsInit, ForYouKnobsPatch } from "./knobs";
export {
  forYouPresetJson, forYouPresetOf, forYouSamePreset, ForYouOwnStyle, ownOf, hasStyle, isEdited, valuesOf,
  activeValues, select, withValues, resetBuiltIn, nextOwnId, addOwn, renameOwn, removeOwn, restoreOwn,
} from "./styles";
export type { ForYouOwnStyleInit } from "./styles";
export {
  coverageScale, ForYouSignalWeights, forYouAutoOf, computeWeights, computeAutoWeights, autoWeightMarker,
} from "./weights";
export {
  performerSignal, tagSignal, studioSignal, recencySignal, freshnessSignal, favoriteSignal, unwatchedSignal,
  ratingSignal, scoreItem,
} from "./signals";

// ---------------------------------------------------------------------------------------------------------------------
// E-04 profile, interactions, feedback (built)
// ---------------------------------------------------------------------------------------------------------------------

export { buildBaseProfileFromData, blendAlpha, blendProfiles } from "./profile";
export {
  learningOf, InteractionSignal, InteractionSignals, clampAffinity, applyOverlayNudge, decayOverlay, FeedSaveRequest,
  ReactionList, FeedInteractionRecorder, InteractionOutcome, applyInteractionStep,
} from "./interactions";
export {
  feedHiddenItemsKey, neverShowKey, moreLikeThisKey, lessLikeThisKey, pausedSignalsKey, pausedCap, feedbackListCap,
  NeverShowKind, NeverShowList, withNeverShow, hiddenItemsOf, pausedSignalCount, queuePausedSignal,
  drainPausedSignals, ForYouFeedbackKind, moreLikeThisStrength, lessLikeThisStrength, ForYouFeedbackUndo,
  applyForYouFeedback, undoForYouFeedback,
} from "./feedback";

// ---------------------------------------------------------------------------------------------------------------------
// E-05 selection, pool, session, signature, state (built)
// ---------------------------------------------------------------------------------------------------------------------

export {
  computeRandomRate, selectionTemperature, softmaxPick, enforceDiversity, selectFeedPage, FeedRankRequest,
  rankFeedPage,
} from "./selection";
export { PoolFillRequest, CandidatePool } from "./pool";
export { generateSessionSeed, FeedSessionStart, startSession, reconcilePages } from "./session";
export {
  computeSignature, isColdCacheUsable, coldCacheNeedsBackgroundRefresh, FeedConstraints, computePoolKey,
} from "./signature";
export {
  ColdCacheRecord, CachedProfile, FeedAlgorithmState, initialFeedState, migrateState, encodeState, decodeState,
  commitPage, seedRecentlyShown, resetAll, SettingsUpdate, persistSettings, buildColdCacheRecord,
  coldCacheRecordFromJson,
} from "./state";
export type { FeedAlgorithmStateInit } from "./state";

// ---------------------------------------------------------------------------------------------------------------------
// E-06 the For you layer (built)
// ---------------------------------------------------------------------------------------------------------------------

export {
  consumerInPlayer, ForYouTuning, ForYouPlay, forYouPlayOfScene, ForYouRelated, forYouRelatedOfScene,
  forYouAdjustments, forYouInteractions, forYouSettings, forYouGlobalSettingKeys, forYouCoverage, forYouRankRequest,
  forYouOCountShare, ForYouSession,
} from "./foryou";
export type { ForYouConsumer, ForYouPlayInit } from "./foryou";
