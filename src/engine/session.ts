/**
 * Session start and cached-page reconciliation (spec 8 and 11.4, AO:src/features/algorithm/engine.ts:24-153,
 * AO:src/features/feed/hydrateUtils.ts:12-23). A straight port of feed_session.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_session.dart, read-only reference).
 *
 * Imports of the Dart file: feed_constants.dart is constants.ts, feed_math.dart is math.ts, feed_models.dart is
 * models.ts, feed_profile.dart is profile.ts, feed_state.dart is state.ts.
 * Dart Map<String, double> parameters are JavaScript Maps (insertion order); they are passed on as given, not copied,
 * as in Dart.
 */
import type { FeedSessionStart as FeedSessionStartShape, RandomSource, StartSessionArgs } from "./api";
import { FeedConstants } from "./constants";
import { isoFromMs } from "./math";
import { AffinityProfile, FeedPost, LibraryShares, ProfileRow, SessionPrecomputed } from "./models";
import { blendProfiles, buildBaseProfileFromData } from "./profile";
import { CachedProfile, FeedAlgorithmState, migrateState } from "./state";

/** `floor(random x 1e8)` (AO:src/shared/utils.ts:31-33). One rng.nextDouble(). */
export function generateSessionSeed(rng: RandomSource): number {
  // Dart `(x).floor()` to an int: x is in [0, 1e8), so Math.floor is exact and never non-finite.
  return Math.floor(rng.nextDouble() * FeedConstants.sessionSeedRange);
}

/** Everything a session starts with. */
export class FeedSessionStart implements FeedSessionStartShape {
  readonly state: FeedAlgorithmState;
  readonly baseProfile: AffinityProfile;
  readonly blendedProfile: AffinityProfile;
  readonly precomputed: SessionPrecomputed;

  constructor(init: {
    state: FeedAlgorithmState;
    baseProfile: AffinityProfile;
    blendedProfile: AffinityProfile;
    precomputed: SessionPrecomputed;
  }) {
    this.state = init.state;
    this.baseProfile = init.baseProfile;
    this.blendedProfile = init.blendedProfile;
    this.precomputed = init.precomputed;
  }
}

/**
 * Session start (spec 8 steps 2-6): migrate the saved state (or defaults), set its coverage, build the base profile
 * from profileRows, blend it with the overlay, compute `maxTagLift = max(1, all tag lifts)`, and store the profile
 * snapshot in the state.
 */
export function startSession(args: StartSessionArgs): FeedSessionStart {
  const savedState = args.savedState;
  const performerPlayRates = (args.performerPlayRates ?? new Map<string, number>()) as Map<string, number>;
  const studioPlayRates = (args.studioPlayRates ?? new Map<string, number>()) as Map<string, number>;
  const shares = args.shares ?? LibraryShares.none;
  const tagPlayRates = args.tagPlayRates as Map<string, number>;
  const nowMs = args.nowMs;

  // Dart `savedState == null`: undefined is null here.
  let state = savedState === null || savedState === undefined ? FeedAlgorithmState.initial : migrateState(savedState);
  const base = buildBaseProfileFromData(args.profileRows as ProfileRow[], nowMs).withLifts(
    performerPlayRates,
    studioPlayRates,
    shares,
  );
  const blended = blendProfiles(base, state.overlay, state.feedInteractions);
  let maxTagLift = 1.0;
  // Map order (insertion), as Dart's .values; the order does not change a maximum except for NaN, which `>` skips.
  for (const v of tagPlayRates.values()) {
    if (v > maxTagLift) maxTagLift = v;
  }
  const precomputed = new SessionPrecomputed({
    tagLifts: tagPlayRates,
    maxTagLift,
    basePlayRate: Number.isNaN(args.basePlayRate) ? 0 : args.basePlayRate,
    sessionSeed: args.sessionSeed,
  });
  state = state.copyWith({
    dbState: args.dbState,
    cachedProfile: new CachedProfile({
      baseProfile: base,
      precomputed,
      lastPlayTimestamp: isoFromMs(nowMs),
    }),
  });
  return new FeedSessionStart({
    state,
    baseProfile: base,
    blendedProfile: blended,
    precomputed,
  });
}

/**
 * Replace each painted item with its fresh version, drop items the fetch did not return, and remove pages left
 * empty. Matching is by item key, so a scene never matches a gallery with the same id.
 */
export function reconcilePages(
  pages: ReadonlyArray<ReadonlyArray<FeedPost>>,
  fresh: ReadonlyMap<string, FeedPost>,
): FeedPost[][] {
  const out: FeedPost[][] = [];
  for (const pg of pages) {
    const page: FeedPost[] = [];
    for (const p of pg) {
      // Dart `?fresh[p.key]`: the element is left out when the lookup is null.
      const f = fresh.get(p.key);
      if (f !== undefined && f !== null) page.push(f);
    }
    out.push(page);
  }
  return out.filter((pg) => pg.length !== 0);
}
