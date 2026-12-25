/**
 * Interface file of Reels (W0-TYPES-B): the state, every intent and every effect of the app's pure state machine, the
 * rules the state uses (sort, picks, prefs, progress, pool policy, watch), the controller, the runtime and the input
 * helpers. Types and signatures only; every body throws `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   RL-01: src/reels/state.ts (initialReelsState, reelsInfoPanelOpen), intents.ts (the ReelsIntent union is data:
 *          nothing to implement), effects.ts (reelsEffectEquals), controller.ts (createReelsController). BUILT and
 *          re-exported (intents.ts and effects.ts in batch 5; state.ts and controller.ts once RL-02 was built and
 *          they stopped importing values from this file). The constants are in the leaf ./constants (batch 5 item 15).
 *   RL-02: src/reels/sort.ts (REELS_SORT_OPTIONS ...), picks.ts (ReelsPicks helpers, reelsPicksNarrow), prefs.ts
 *          (readReelsPrefs, reelsPrefsEdit, ReelsSkipAmounts helpers), watch.ts (reelsTrackingAllowed), progress.ts
 *          (reelsProgressView, formatReelsTime, reelsSeekFraction), pool.ts (pool policy: reelsSlotFor ...; review
 *          ruling Q-B6).
 *   RL-03: src/reels/runtime.ts (createReelsRuntime: runs the effects on ReelsPlayerPool, PlayTracker, StashData,
 *          the UserStore, SharedLikes, ForYouService; createReelsSceneDetails), source.ts (createReelsSource,
 *          reelsIntentOfPlayerEvent, reelsForYouScope). BUILT; re-exported in interface batch 6 (item 6): both files
 *          import only types from this file.
 *   RL-07: src/reels/Gestures.tsx (createClickArbiter: the single-click wait, rule B-KEYS / B18 "One click waits").
 *   WEB-01: src/core/keys.ts holds the key map (src/ui/props.ts KEY_MAP); it maps keys to ReelsInputAction, never to
 *          intents directly.
 * Called by: RL-03, RL-04..RL-16 (screen parts read ReelsViewState and send intents through the runtime), IN-01 (the
 *   Feed's full-screen pager runs the same player component with its own source), WEB-01 (media keys), T-RL-*.
 * Mirrors: app lib/features/reels/domain/reels_state.dart, reels_intents.dart, reels_effects.dart, reels_sort.dart,
 *   reels_picks.dart, reels_picks_query.dart, reels_prefs.dart, reels_progress.dart, reels_pool_policy.dart,
 *   reels_watch.dart, reels_controller*.dart; ui/reels_runtime.dart (ReelsScreenHost, ReelsForYouPages); research
 *   inv-reels-domain.md (Intents and Effects tables), inv-reels-playback.md; PLAN B5, B18.
 *
 * RULES (binding; a type cannot say them):
 * RS1 Pure. The controller has no browser call, no timer, no key name and no React (PLAN C4). Time comes in as
 *     `now()` and seeds as `nextSeed(limit)`; everything else arrives as an intent. `dispatch` returns the effects to
 *     perform in order; the runtime performs them and reports results back as intents.
 * RS2 Names kept. Intents and effects carry the app's class names as `type` (ReelsTap, ReelsPlay ...). Changes against
 *     the app, all for desktop (B18): ReelsKeyDown and the ReelsKey enum are REPLACED by the semantic desktop intents
 *     (ReelsStep, ReelsSkip, ReelsTap with a source, ReelsSystemBack); ReelsHaptic and ReelsAudioBecomingNoisy are
 *     DROPPED (touch / phone only: no haptics and no "becoming noisy" event in a browser); added: ReelsStep,
 *     ReelsSkip, ReelsSpeedLatchToggled, ReelsBarStep, ReelsBarJump, ReelsLike, ReelsToggleInfo, ReelsLayoutChanged,
 *     ReelsPlayerFailed and the effect ReelsSetLiked. Every added intent and effect is marked [desktop].
 *     ON HOLD: owner decision, scope correction 1 item 12 (Save, Save to: no intent, effect, input action or host hook).
 * RS3 One pool method per player effect (REELS_POOL_EFFECTS below, checked by the type system): ReelsPreloadPages ->
 *     preload, ReelsPrepareSettled -> prepareSettled, ReelsPlay -> play, ReelsPause -> pause, ReelsSetRepeat ->
 *     setRepeat, ReelsStopSlots -> stopSlots, ReelsStopAndClearAll -> stopAndClearAll, ReelsReleaseAll -> releaseAll,
 *     ReelsSeek -> seek, ReelsSetSpeed -> setSpeed, ReelsApplyVolume -> applyVolume. ReelsCancelPageWork is the
 *     runtime's: it aborts the AbortSignal it gave the pool's `loadScene` for that epoch (ReelsPoolDeps.loadScene).
 * RS4 Epochs (D17 fix 5). Page work carries the flow epoch; the runtime drops a result whose epoch the controller no
 *     longer accepts (`acceptsPageWork`) before it reaches a player, and reports the rest with the same epoch.
 * RS5 Inputs. The state machine never sees a key, a wheel delta or a timer. WEB-01's key map turns keys into
 *     ReelsInputAction; RL-04 turns a wheel notch into the same action; RL-07 turns pointer clicks into actions after
 *     the click wait (createClickArbiter, the only timer of the double-click rule, with the injected Scheduler);
 *     `reelsIntentOfAction` turns an action plus the live player values into one intent.
 * RS6 Watch time (DATA-CONTRACT play reporting). ReelsStartWatchTracker creates a PlayTracker (src/player/api.ts)
 *     only when `screen.trackingAllowed` (Stash's trackActivity, read through the settings source (src/core/settings.ts, created from StashData.playPolicy), false when that read fails; the app's "Save play
 *     history" is the constant APP_DEFAULTS.savePlayHistory, true; Reels is never a marker queue);
 *     ReelsReleaseWatchTracker calls releaseAt with the position of that page's player. The runtime also releases the
 *     tracker when Platform.lifecycle says "leaving" (rule R9, core/api.ts).
 * RS7 Preferences. ReelsPersistPrefs is written as ONE PrefsEditEntry on `reels_prefs` with the app's stored key names
 *     (reelsPrefsEdit; keys reels_sort, reels_sort_dir, reels_loop, reels_auto_advance, reels_fill_screen,
 *     reels_filter_name, reels_filter_id, reels_filter_criteria, reels_picks, reels_volume, reels_muted; the old quick
 *     filter and pin keys are written as null, which removes them).
 * RS8 Desktop details panel (owner ruling, round 4; design 3 decisions 5a to 5f): in the desktop form the panel is the stage's panel, on the column's inner side; it
 *     pushes the room while the room keeps 360 px (stageFit.ts reelsPanelPushes) and covers it otherwise; it is NOT an
 *     overlay (taps on the video still act); CLOSED until the user opens it, on every shape (owner 2026-11-14, rule A: "reels should have that
 *     information side menu as a clickable button"); the user's open / close choice (the Scene info button, the I key, the title, the X) holds
 *     while the Reels screen is shown, never stored (review ruling Q-B7).
 *     In the phone form (a window under 792 px wide, or a room under 348 px high) it is the app's info overlay, a window over the dimmed page (closed by its X, Escape or a click on the page) (ReelsOverlay "info").
 */

import type { RequestOptions, Result, SharedLikes, StashData, ToastyError, Unsubscribe, UserStore,
  PrefsEditEntry, ReelsPrefsDoc, Platform, PlayGate, Online, BackendClient } from "../core/api";
// APP_DEFAULTS (core/constants.ts) is read by the leaf ./constants (REELS_SKIP_AMOUNTS), batch 5 item 15.
import type { SceneCardFields, SceneDetailFields } from "../core/contract";
import type { ForYouScope, ForYouService } from "../foryou/api";
import type { PlayableScene, PlayerEvent, PrepareStep, ReelsPlayerPool, PlayTracker, SoundState } from "../player/api";
import type { IdLabel, ObjectFilter, SavedFilter, SortSpec, CriterionModifier } from "../filters/api";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// State (reels_state.dart)
// =====================================================================================================================

/** reels_state.dart ReelsOverlay. "info" is the details OVERLAY (792..1311 px); beside the frame it is not one (RS8). */
export type ReelsOverlay = "none" | "info" | "sort" | "filter";

/** reels_state.dart ReelsFilter: the scene filter Reels queries with. */
export interface ReelsFilter {
  /** null shows as "All Scenes" (ReelsFilter.defaultName). */
  readonly name: string | null;
  readonly objectFilter: ObjectFilter | null;
  /** Id of the saved filter this came from (D17). */
  readonly savedFilterId: string | null;
}
/** REELS_FILTER_DEFAULT_NAME ("All Scenes") and REELS_ALL_SCENES (that name, no filter, no saved filter): declared in
 *  the leaf ./constants (seam S1, batch 5 item 15), like REELS_SKIP_AMOUNTS, REELS_PAGE_SIZE,
 *  REELS_LOAD_MORE_THRESHOLD, REELS_FOR_YOU_KEY, REELS_INITIAL_SORT and REELS_PICKS_NONE below. */
export { REELS_FILTER_DEFAULT_NAME, REELS_ALL_SCENES, REELS_SKIP_AMOUNTS, REELS_PAGE_SIZE, REELS_LOAD_MORE_THRESHOLD,
  REELS_FOR_YOU_KEY, REELS_INITIAL_SORT, REELS_PICKS_NONE } from "./constants";
/** ReelsFilter.fromStored (D17 fix 1): unreadable criteria give all scenes under the default name. */
export { initialReelsState, reelsInfoPanelOpen, reelsChromeVisible, reelsEffectiveVolume, reelsNarrows, reelsIsSavedFilterSelected, reelsPrefsOf, reelsFilterFromStored, reelsFilterFromSaved, reelsFilterIsSaved, reelsFilterCriteriaJson } from "./state";
/** ReelsFilter.fromSaved: a blank name becomes null. */
/** ReelsFilter.isSaved: a name of its own or criteria. */
/** ReelsFilter.criteriaJson: the saved object_filter JSON text, `{}` for all scenes. */

/** reels_state.dart ReelsPageRequest: one findScenes request (or one For you page when the sort is For you). */
export interface ReelsPageRequest {
  readonly requestId: number;
  /** 1-based. */
  readonly page: number;
  readonly perPage: number;
  /** Resolved sort (a random sort carries its seed; the For you key means "ForYouService", see RL-03). */
  readonly sort: SortSpec;
  readonly sceneFilter: ObjectFilter | null;
  /** findScenes(ids:) limit (Favorites: the liked scene ids, sorted); null = every scene the filter matches. */
  readonly ids: ReadonlyArray<string> | null;
  /** false: full load (replaces the list); true: load more. */
  readonly append: boolean;
}

export type ReelsSettleStage = "awaitingPrepare" | "awaitingDetail";
export interface ReelsSettleJob {
  readonly page: number;
  readonly stage: ReelsSettleStage;
}

/** reels_prefs.dart ReelsSkipAmounts. Not a setting any more (scope correction 1 item 4): the constants below. */
export interface ReelsSkipAmounts {
  readonly forwardMs: number;
  readonly backMs: number;
}
/** Forward 10 s and Back 10 s: the app's EFFECTIVE defaults (review B-1: settings_catalog_app.dart lines 88-110 give 10
 *  and 10; reels_prefs.dart line 295's `defaultForwardSeconds = 30` is the Dart class's fallback that the app never
 *  reaches). Taken from the one defaults table, APP_DEFAULTS (core/constants.ts); nobody picks their own.
 *  REELS_SKIP_AMOUNTS: declared in ./constants, re-exported above. */
/** min(position + forward, max(duration, 0)). */
export { readReelsPrefs, reelsPrefsIsLegacyNameOnly, reelsPrefsEdit, reelsSkipForwardFrom, reelsSkipBackFrom } from "./prefs";
/** max(position - back, 0). */

/** reels_state.dart ReelsScreen: state that exists only while the screen is shown. */
export interface ReelsScreen {
  /** Always REELS_SKIP_AMOUNTS (kept as a field so the ported controller reads it where the app did). */
  readonly skip: ReelsSkipAmounts;
  /** Pager pages: heading to, at rest on, nearest to the snap position. */
  readonly targetPage: number;
  readonly settledPage: number;
  readonly currentPage: number;
  readonly isPaused: boolean;
  /** 2x is running: held (mouse button down on the video) OR latched [desktop: the latch]. chromeVisible uses it. */
  readonly fast: boolean;
  /** [desktop] 2x latched by Shift + . (the column has no 2x button since the owner removed it); a hold end does not clear it. */
  readonly speedLatched: boolean;
  readonly overlay: ReelsOverlay;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly markerPositionsMs: ReadonlyArray<number>;
  readonly scrubPositionMs: number;
  readonly barDragging: boolean;
  readonly barFocused: boolean;
  /** Scene id per slot (3 slots, page mod 3); null = no media. */
  readonly slotScene: readonly [string | null, string | null, string | null];
  readonly slotRepeatOne: readonly [boolean, boolean, boolean];
  readonly autoAdvancePage: number | null;
  readonly trackerPage: number | null;
  readonly trackingAllowed: boolean;
  readonly epoch: number;
  readonly flowsActive: boolean;
  readonly lastTarget: number | null;
  readonly preloadBusy: boolean;
  readonly lastSettled: number | null;
  readonly previousSettled: number;
  readonly settleJob: ReelsSettleJob | null;
  readonly generationKey: number | null;
  readonly autoAdvanceKey: readonly [boolean, number] | null;
  /** [desktop] RS8: the details are the stage's panel (the desktop form, design 3 decision 5a); false: the app's info overlay (phone form). */
  readonly panelBeside: boolean;
  /** [desktop] RS8 (design 3 decision 5d): the panel pushes the room (the room keeps 360 px or more); else it covers it. Only a change of it is noticed
   *  by the machine (ReelsLayoutChanged); the screen reads its own measure for the push class. */
  readonly panelPushes: boolean;
  /** [desktop] RS8: the user's choice for the beside panel; null = no choice yet (the panel is closed). */
  readonly infoPanelChoice: "open" | "closed" | null;
}
/** ReelsScreen.chromeVisible: !fast && !barDragging. */
/** RS8: whether the beside panel is open (false when not beside: then the overlay decides). */

/** reels_state.dart ReelsState: the view-model part (kept for the page load) plus the screen part. */
export interface ReelsState {
  readonly started: boolean;
  readonly sceneIds: ReadonlyArray<string>;
  readonly currentIndex: number;
  readonly filter: ReelsFilter;
  readonly sort: SortSpec;
  readonly resolvedSort: SortSpec | null;
  readonly isLoading: boolean;
  readonly generation: number;
  readonly loadedPage: number;
  readonly hasMore: boolean;
  readonly inFlight: ReelsPageRequest | null;
  readonly nextRequestId: number;
  /** Saved filters of mode SCENES. */
  readonly savedFilters: ReadonlyArray<SavedFilter>;
  readonly savedFiltersLoading: boolean;
  readonly savedFiltersFailure: ToastyError | null;
  readonly savedFiltersReads: number;
  readonly loop: boolean;
  readonly autoAdvance: boolean;
  readonly fillScreen: boolean;
  readonly picks: ReelsPicks;
  readonly likedSceneIds: ReadonlySet<string>;
  readonly sceneDetailId: string | null;
  readonly lastProcessedGeneration: number;
  readonly pendingFilterName: string | null;
  /** [desktop] The stored level, played by Reels (the app plays at 1, D191). */
  readonly volume: number;
  readonly muted: boolean;
  readonly screen: ReelsScreen | null;
}
/** REELS_PAGE_SIZE (20) and REELS_LOAD_MORE_THRESHOLD (5): declared in ./constants, re-exported above. */
/** ReelsState.effectiveVolume: 0 muted, else the stored level ([desktop]; the app plays at 1, D191). */
/** ReelsState.narrows: a saved filter or a pick is on (the Filter pill's dot). */
/** ReelsState.isSavedFilterSelected: same id when both known, else same name. */
/** ReelsState.prefs. */

// =====================================================================================================================
// Sort (reels_sort.dart; RL-02 sort.ts)
// =====================================================================================================================

/** reels_sort.dart ReelsSortOption. The label is the scene sort label (C-RF33); a strings-table key chosen by RL-11. */
export interface ReelsSortOption {
  readonly key: string;
  readonly defaultDirection: "asc" | "desc";
  /** "--", "DESC", "A-Z" while not selected. */
  readonly idleLabel: string;
}
/** REELS_FOR_YOU_KEY ("for_you"): declared in ./constants, re-exported above. */
/** The 12 server sorts in window order (random, created_at, updated_at, title, rating, duration, filesize, bitrate,
 *  path, play_count, date, last_played_at). */
export { REELS_SORT_OPTIONS, REELS_OVERLAY_SORT_OPTIONS, reelsSortIsSelected, reelsSortDirectionLabel, reelsSortOnTap, reelsSortIsForYou, reelsSortResolveForLoad } from "./sort";
/** For you first, then the 12. */
/** REELS_INITIAL_SORT: random ascending, no seed. Declared in ./constants, re-exported above. */
/** "--", "ASC", "DESC", "A-Z", "Z-A". */
/** ReelsSort.onTap: the selected row (not Random, not For you) flips; any other row gives its default direction. */
/** ReelsSort.resolveForLoad: a random sort always gets a new seed. */

// =====================================================================================================================
// Picks (reels_picks.dart, reels_picks_query.dart; RL-02 picks.ts): what the Filter window narrows by (D197, D229, D253)
// =====================================================================================================================

export type ReelsPickKind = "performer" | "studio" | "tag" | "group";
/** ReelsPickKind.field: the SceneFilterType field and the stored key. */
export { REELS_PICK_FIELD, REELS_LENGTH_PRESETS, REELS_RESOLUTION_SIZES, REELS_FLAG_FIELD, REELS_ORIENTATIONS, REELS_RECENT_CHOICES, reelsMatchesOf, reelsPicksIsEmpty, reelsPicksHasMore, reelsPicksEntries, reelsPicksEquals, reelsPicksFromStored, reelsPicksToStored, reelsPicksNarrow } from "./picks";
export type ReelsMatch = "includes" | "includesAll" | "excludes";
/** The conditions a kind offers: performers and tags all three; studios and groups includes / excludes. */
/** A preset (shorter than `under` seconds) or a custom range in whole seconds. */
export type ReelsLength =
  | { readonly under: number; readonly min?: undefined; readonly max?: undefined }
  | { readonly under?: undefined; readonly min: number | null; readonly max: number | null };
export type ReelsResolutionMatch = "atLeast" | "equals" | "notEquals" | "lessThan";
export interface ReelsResolutionSize {
  /** ResolutionEnum value. */
  readonly wire: string;
  readonly label: string;
  /** Shorter side, inclusive. */
  readonly min: number;
  readonly max: number;
  /** Listed first; the rest under More sizes. */
  readonly usual: boolean;
}
export interface ReelsResolution {
  readonly match: ReelsResolutionMatch;
  readonly size: ReelsResolutionSize;
}
export interface ReelsRating {
  /** GREATER_THAN (default), EQUALS, LESS_THAN. */
  readonly modifier: CriterionModifier;
  /** 20..100, 20 per star. */
  readonly value100: number;
}
export type ReelsFlag = "favoritePerformer" | "hasMarkers" | "interactive" | "organized";
/** reels_picks.dart ReelsPicks (immutable; every change makes a copy). */
export interface ReelsPicks {
  readonly titles: ReadonlyArray<string>;
  readonly performers: ReadonlyArray<IdLabel>;
  readonly studios: ReadonlyArray<IdLabel>;
  readonly groups: ReadonlyArray<IdLabel>;
  readonly tags: ReadonlyArray<IdLabel>;
  /** Condition per kind ("titles" or a REELS_PICK_FIELD value); absent = includes. */
  readonly matches: Readonly<Record<string, ReelsMatch>>;
  readonly length: ReelsLength | null;
  readonly orientation: "PORTRAIT" | "LANDSCAPE" | "SQUARE" | null;
  readonly recentDays: number | null;
  /** Only scenes liked in the plugin (D36.6). */
  readonly favorites: boolean;
  readonly unwatched: boolean;
  readonly rating: ReelsRating | null;
  /** Yes (true) / No (false); absent = Any. */
  readonly flags: Readonly<Partial<Record<ReelsFlag, boolean>>>;
  readonly resolution: ReelsResolution | null;
}
/** REELS_PICKS_NONE (no picks at all): declared in ./constants, re-exported above. */
/** Something under More filters is set (the row's dot). */
/** Every pick with its kind in chip order (C-RF09). */
/** ReelsPicks.fromStored (reels_prefs.reels_picks JSON text); unreadable = none. */
/** JSON text for reels_prefs.reels_picks; null when nothing is set (the key is removed). */
/** reels_picks_query.dart narrow: the saved filter's scene criteria as one block, narrowed by the picks (D197 Q3 A,
 *  D253 Q3 B). `nowMs` dates "recently added". Favorites is NOT here (it is the request's `ids`). */

// =====================================================================================================================
// Preferences (reels_prefs.dart; RL-02 prefs.ts). Stored as reels_prefs (RS7).
// =====================================================================================================================

export interface ReelsPrefs {
  readonly sort: SortSpec;
  readonly loop: boolean;
  readonly autoAdvance: boolean;
  readonly fillScreen: boolean;
  readonly filterName: string | null;
  readonly filterId: string | null;
  /** null only in stores written before D17. */
  readonly filterCriteriaJson: string | null;
  readonly picks: ReelsPicks;
  /** read() moved old quick toggles into picks (D253): write once so the old keys go. */
  readonly migratedQuickFilters: boolean;
  /** 0.01..1, legacy level. */
  readonly volume: number;
  readonly muted: boolean;
}
/** ReelsPrefs.read on the stored document (defaults for missing keys; quick-filter migration of D253). */
/** ReelsPrefs.isLegacyNameOnly: a name but no criteria (pre-D17): look the name up among the saved filters. */
/** RS7: ReelsPrefs.toStored as one per-key edit of reels_prefs (`id` from UserStore.newEditId, `at` = now). */

// =====================================================================================================================
// Scrub bar (reels_progress.dart; RL-02 progress.ts)
// =====================================================================================================================

export interface ReelsProgressView {
  /** thin 3 px; dragging 6 px. */
  readonly size: "thin" | "dragging";
  readonly showTimeRow: boolean;
  readonly showScrubber: boolean;
  readonly showBubble: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  /** 0..1. */
  readonly fraction: number;
  readonly markerFractions: ReadonlyArray<number>;
  readonly positionText: string;
  readonly durationText: string;
}
export { reelsProgressView, formatReelsTime, reelsSeekFraction, REELS_POSITION_POLL_MS } from "./progress";
/** `m:ss`, `h:mm:ss` from 60 minutes; <= 0 is "0:00". */
/** clamp(fraction, 0, 1) x duration, truncated; NaN is 0. */

// =====================================================================================================================
// Pool policy (reels_pool_policy.dart; RL-02 src/reels/pool.ts). Pure: which page goes to which slot.
// =====================================================================================================================

export { REELS_POOL_SIZE, reelsSlotFor, reelsKeptSlots, reelsDistantSlots, reelsPreloadPlan, reelsShowsSurface, reelsPagerPageCount, reelsInitialPage } from "./pool";
/** page mod 3 keeping the sign (page -1 -> -1, no slot). Equal to ReelsPlayerPool.slotFor. */
export interface ReelsPreloadStep {
  readonly page: number;
  readonly preCache: boolean;
}
/** A video element is shown for the page (|page - settled| <= 1, inside the list). */

// =====================================================================================================================
// Intents (reels_intents.dart). `type` = the app's class name (RS2).
// =====================================================================================================================

/** Where a play / pause, skip or like came from: only the flash (C-R11) and feedback (C-R12, C-R13) differ. */
export type ReelsInputSource = "click" | "double_click" | "key" | "button" | "wheel" | "media_key";

export type ReelsIntent =
  // ---- start and data results
  | { readonly type: "ReelsStart"; readonly storedPrefs: ReelsPrefsDoc }
  | { readonly type: "ReelsSavedFiltersLoaded"; readonly filters: ReadonlyArray<SavedFilter> }
  | { readonly type: "ReelsSavedFiltersFailed"; readonly failure: ToastyError | null }
  | { readonly type: "ReelsReloadSavedFilters" }
  | { readonly type: "ReelsScenesLoaded"; readonly requestId: number; readonly sceneIds: ReadonlyArray<string> }
  | { readonly type: "ReelsScenesFailed"; readonly requestId: number }
  | { readonly type: "ReelsRetryLoad" }
  /** The wait after the last sort / filter change is over (the runtime's timer): the list reloads only when its sort, filter or picks
   *  differ from what the list on screen was loaded with. */
  | { readonly type: "ReelsReloadDue" }
  // ---- screen lifecycle and pager
  /** The app's skip and savePlayHistory fields are gone (constants: REELS_SKIP_AMOUNTS, APP_DEFAULTS.savePlayHistory). */
  | { readonly type: "ReelsScreenEntered"; readonly serverTrackActivity: boolean;
      /** [desktop] RS8 */ readonly panelBeside: boolean; readonly panelPushes?: boolean }
  | { readonly type: "ReelsTrackingSettingsChanged"; readonly serverTrackActivity: boolean }
  | { readonly type: "ReelsScreenLeft" }
  | { readonly type: "ReelsTargetPageChanged"; readonly page: number }
  | { readonly type: "ReelsSettledPageChanged"; readonly page: number }
  | { readonly type: "ReelsCurrentPageChanged"; readonly page: number }
  /** [desktop] The details' fit changed (RS8, stageFit.ts). */
  | { readonly type: "ReelsLayoutChanged"; readonly panelBeside: boolean; readonly panelPushes?: boolean }
  // ---- page work results (RS4)
  | { readonly type: "ReelsPagePrepared"; readonly epoch: number; readonly page: number; readonly sceneId: string }
  | { readonly type: "ReelsPreloadFinished"; readonly epoch: number }
  | { readonly type: "ReelsSettlePrepareFinished"; readonly epoch: number }
  /** markerSeconds null when the scene was not found or the read failed. */
  | { readonly type: "ReelsSettledSceneLoaded"; readonly epoch: number; readonly page: number;
      readonly markerSeconds: ReadonlyArray<number> | null }
  // ---- player and clock (from PlayerEvent, see reelsIntentOfPlayerEvent)
  | { readonly type: "ReelsPlayerEnded"; readonly slot: number }
  | { readonly type: "ReelsPositionSample"; readonly isPlaying: boolean; readonly positionMs: number; readonly durationMs: number }
  /** [desktop] A player failed (the quiet retry may follow; the page keeps its loading look, no failure text). */
  | { readonly type: "ReelsPlayerFailed"; readonly page: number; readonly retrying: boolean }
  // ---- inputs (RS5). Each carries the settled player's live values where the app's did.
  /** Single click on the video (after the click wait), Space / K, a media key: play or pause. */
  | { readonly type: "ReelsTap"; readonly isPlaying: boolean; readonly source: ReelsInputSource }
  /** Mouse button held on the video: 2x while held (D51.2). */
  | { readonly type: "ReelsHoldStart" }
  | { readonly type: "ReelsHoldEnd" }
  /** [desktop] Shift + . : latch 2x on or off. */
  | { readonly type: "ReelsSpeedLatchToggled" }
  /** Double click on the left / right third (D71.9). */
  | { readonly type: "ReelsDoubleTapSeek"; readonly forward: boolean; readonly positionMs: number; readonly durationMs: number }
  /** [desktop] Arrow Left / Right (not while the scrub bar has focus): skip by the Forward / Back settings. Same rule
   *  as ReelsDoubleTapSeek; separate so the seek feedback (C-R12) can tell a key from a double click. */
  | { readonly type: "ReelsSkip"; readonly forward: boolean; readonly positionMs: number; readonly durationMs: number }
  /** [desktop] Next / previous reel: Arrow Down / Up, Page Down / Up, one wheel notch, the rail's Next / Previous. */
  | { readonly type: "ReelsStep"; readonly direction: "next" | "previous"; readonly source: ReelsInputSource }
  | { readonly type: "ReelsBarDragStart" }
  /** 0..1 across the bar; a click on the bar is DragStart, DragMove, DragEnd. */
  | { readonly type: "ReelsBarDragMove"; readonly fraction: number }
  | { readonly type: "ReelsBarDragEnd" }
  | { readonly type: "ReelsBarFocusChanged"; readonly focused: boolean }
  /** [desktop] The bar as a slider: Arrow Left / Right step 5 s while it has focus. */
  | { readonly type: "ReelsBarStep"; readonly stepMs: number; readonly positionMs: number; readonly durationMs: number }
  /** [desktop] Home / End on the focused bar. */
  | { readonly type: "ReelsBarJump"; readonly to: "start" | "end"; readonly durationMs: number }
  /** Escape or the browser's Back: the top overlay closes, then the screen is left (rule B-BACK). */
  | { readonly type: "ReelsSystemBack" }
  /** [desktop] Like the settled reel: the Like button (C-R17), a double click on the middle third, L. The heart burst
   *  at the pointer is RL-07's (view only). `likeOnly` (plan RL-07, review B3 row): a double click on the middle
   *  third only ever likes (an already liked reel stays liked, the heart still shows); the button and L toggle.
   *  reelsIntentOfAction sets likeOnly = (source === "double_click"). */
  | { readonly type: "ReelsLike"; readonly source: ReelsInputSource; readonly likeOnly: boolean;
      readonly positionMs: number; readonly durationMs: number }
  // ON HOLD: owner decision, scope correction 1 item 12 (ReelsSave, ReelsSaveTo)
  // ---- top bar and overlays
  | { readonly type: "ReelsOpenSort" }
  | { readonly type: "ReelsOpenFilter" }
  | { readonly type: "ReelsOpenInfo" }
  /** [desktop] I key or the info row: toggles the overlay (narrow) or the beside panel (RS8). */
  | { readonly type: "ReelsToggleInfo" }
  | { readonly type: "ReelsSceneDetailLoaded"; readonly sceneId: string | null }
  | { readonly type: "ReelsOverlayDismissed" }
  | { readonly type: "ReelsInfoDismissed" }
  | { readonly type: "ReelsInfoNavigate"; readonly destination: ReelsDestination }
  | { readonly type: "ReelsInfoSeekToMarker"; readonly seconds: number }
  | { readonly type: "ReelsSortTapped"; readonly option: ReelsSortOption }
  | { readonly type: "ReelsSavedFilterSelected"; readonly filter: SavedFilter }
  | { readonly type: "ReelsAllScenesSelected" }
  | { readonly type: "ReelsToggleLoop" }
  | { readonly type: "ReelsToggleAutoAdvance" }
  /** The rail button (C-W13), F, the Filter window switch: fill or fit. */
  | { readonly type: "ReelsToggleFillScreen" }
  // ---- the Filter window's picks
  | { readonly type: "ReelsOpenSavedList" }
  | { readonly type: "ReelsSavedFilterSaved"; readonly filter: SavedFilter }
  | { readonly type: "ReelsSavedFilterDeleted"; readonly id: string }
  | { readonly type: "ReelsPicksChanged"; readonly picks: ReelsPicks }
  | { readonly type: "ReelsClearFilterBy" }
  | { readonly type: "ReelsLikesChanged"; readonly sceneIds: ReadonlySet<string> }
  /** The saved state (Never show, hidden) came after reels were listed without it: these scenes leave the list at the places after the one in view
   *  (the one in view and the ones before it stay; the reader is never moved). */
  | { readonly type: "ReelsHideLate"; readonly sceneIds: ReadonlySet<string> }
  // ---- mute (D51.2, D191)
  | { readonly type: "ReelsToggleMute" }
  /** [desktop] The sound control: the choice (level 0.01..1) from the slider, the wheel or a key; `commit` false = heard at once, not saved;
   *  true = saved (one write per drag / burst of steps). */
  | { readonly type: "ReelsSetSound"; readonly muted: boolean; readonly volume: number; readonly commit: boolean }
  /** [desktop] The stored sound choice read again on every open of Reels (the watch page may have changed it); applied, never saved. */
  | { readonly type: "ReelsSoundChoiceRead"; readonly muted: boolean; readonly volume: number; readonly loop?: boolean; readonly autoAdvance?: boolean }
  /** The stored prefs answered after the 3 s cap (the screen started on defaults): the sort, filter and picks the reader has not changed since take the saved values (controller lateSaved). */
  | { readonly type: "ReelsSavedPrefsLate"; readonly storedPrefs: ReelsPrefsDoc }
  // ---- present in the app, no UI calls them (kept for parity)
  | { readonly type: "ReelsSetFilter"; readonly filter: ReelsFilter; readonly name: string | null }
  | { readonly type: "ReelsSetQuickFilter"; readonly name: string; readonly filter: ReelsFilter };
export type ReelsIntentType = ReelsIntent["type"];
export type ReelsIntentOf<T extends ReelsIntentType> = Extract<ReelsIntent, { readonly type: T }>;

/** Performer / studio / tag / group opened from the details (A5: Stash's own page of it). */
export interface ReelsDestination {
  readonly kind: "performer" | "studio" | "tag" | "group";
  readonly id: string;
}

// =====================================================================================================================
// Effects (reels_effects.dart). `type` = the app's class name (RS2).
// =====================================================================================================================

/** reels_effects.dart ReelsPrepareStep; stays assignable to player/api.ts PrepareStep (checked below). */
export interface ReelsPrepareStep {
  readonly page: number;
  readonly sceneId: string;
  readonly preCache: boolean;
}

export type ReelsEffect =
  | { readonly type: "ReelsLoadSavedFilters" }
  /** findScenes (FindScenesCards with sort, direction, scene_filter, ids; no re-randomizing), or, when
   *  reelsSortIsForYou(request.sort), ForYouService.next("reels") / nextScoped("reels", scope) (RL-03; a full load
   *  restarts the list). Answer: ReelsScenesLoaded / ReelsScenesFailed with the same requestId. */
  | { readonly type: "ReelsFetchScenes"; readonly request: ReelsPageRequest }
  /** A sort / filter / picks change asks for a list reload: the runtime waits REELS_RELOAD_SETTLE_MS after the last such effect, then
   *  sends ReelsReloadDue (a burst of changes reloads once, and not at all when it ends where it began). */
  | { readonly type: "ReelsReloadSoon" }
  /** RS7. */
  /** `migrate`: the old quick-filter keys moved into picks, so the picks are written though this screen did not change them. */
  | { readonly type: "ReelsPersistPrefs"; readonly prefs: ReelsPrefs; readonly migrate?: true }
  | { readonly type: "ReelsPreloadPages"; readonly epoch: number; readonly steps: ReadonlyArray<ReelsPrepareStep> }
  | { readonly type: "ReelsPrepareSettled"; readonly epoch: number; readonly page: number; readonly sceneId: string }
  | { readonly type: "ReelsPlay"; readonly page: number }
  | { readonly type: "ReelsPause"; readonly page: number }
  | { readonly type: "ReelsSetRepeat"; readonly page: number; readonly repeatOne: boolean }
  | { readonly type: "ReelsStopSlots"; readonly slots: ReadonlyArray<number> }
  | { readonly type: "ReelsStopAndClearAll" }
  | { readonly type: "ReelsReleaseAll" }
  /** StashData.sceneDetail of the settled page; answer ReelsSettledSceneLoaded. */
  | { readonly type: "ReelsFetchSettledScene"; readonly epoch: number; readonly page: number; readonly sceneId: string }
  /** RS6. */
  | { readonly type: "ReelsStartWatchTracker"; readonly page: number; readonly sceneId: string }
  | { readonly type: "ReelsReleaseWatchTracker"; readonly page: number }
  /** RS3: the runtime aborts its scene loads of the old epoch. */
  | { readonly type: "ReelsCancelPageWork" }
  /** Animated move of the pager (RL-04; reduced motion: instant). */
  | { readonly type: "ReelsAnimateToPage"; readonly page: number }
  | { readonly type: "ReelsScrollToPage"; readonly page: number }
  | { readonly type: "ReelsSeek"; readonly page: number; readonly positionMs: number }
  | { readonly type: "ReelsSetSpeed"; readonly page: number; readonly speed: number }
  | { readonly type: "ReelsApplyVolume"; readonly volume: number }
  /** StashData.sceneDetail for the details; answer ReelsSceneDetailLoaded. */
  | { readonly type: "ReelsLoadSceneDetail"; readonly sceneId: string }
  /** Leave Reels: the browser's history back (RT-01), or Home when Reels was the first page. */
  | { readonly type: "ReelsNavigateBack" }
  /** Stash's own page of the item (A5). */
  | { readonly type: "ReelsNavigate"; readonly destination: ReelsDestination }
  /** [desktop] SharedLikes.setLiked on the scene; watchedFraction = position / duration (like strength). */
  | { readonly type: "ReelsSetLiked"; readonly sceneId: string; readonly liked: boolean; readonly watchedFraction: number | null };
// ON HOLD: owner decision, scope correction 1 item 12 (ReelsSaveToLast, ReelsOpenSaveTo)
export type ReelsEffectType = ReelsEffect["type"];
export type ReelsEffectOf<T extends ReelsEffectType> = Extract<ReelsEffect, { readonly type: T }>;
/** reels_effects.dart ==: same type and deep-equal props (tests compare effect lists). */
/** Built (RL-01 effects.ts; interface batch 5 item 17): reelsEffectEquals(a: ReelsEffect, b: ReelsEffect): boolean. */
export { reelsEffectEquals } from "./effects";

/** RS3: the player effects and the ONE pool method each maps to. The type checks that every name is a method of
 *  ReelsPlayerPool; RL-03's dispatcher is written against this table. */
export const REELS_POOL_EFFECTS = {
  ReelsPreloadPages: "preload",
  ReelsPrepareSettled: "prepareSettled",
  ReelsPlay: "play",
  ReelsPause: "pause",
  ReelsSetRepeat: "setRepeat",
  ReelsStopSlots: "stopSlots",
  ReelsStopAndClearAll: "stopAndClearAll",
  ReelsReleaseAll: "releaseAll",
  ReelsSeek: "seek",
  ReelsSetSpeed: "setSpeed",
  ReelsApplyVolume: "applyVolume",
} as const satisfies Partial<Record<ReelsEffectType, keyof ReelsPlayerPool>>;
export type ReelsPoolEffectType = keyof typeof REELS_POOL_EFFECTS;
/** The effects RL-03 performs itself (data, store, likes, trackers, pager moves, navigation). Together with the pool
 *  effects this is every effect (checked below). */
export type ReelsRuntimeEffectType = Exclude<ReelsEffectType, ReelsPoolEffectType>;

// ---- type-level checks (no run-time code) ---------------------------------------------------------------------------
type Assert<T extends true> = T;
/** ReelsPrepareStep stays assignable to the pool's PrepareStep (INTERFACES-CORE "For W0-TYPES-B"). */
export type _CheckPrepareStep = Assert<ReelsPrepareStep extends PrepareStep ? true : false>;
/** The steps of ReelsPreloadPages pass to ReelsPlayerPool.preload unchanged. */
export type _CheckPreloadArgs = Assert<
  ReelsEffectOf<"ReelsPreloadPages">["steps"] extends Parameters<ReelsPlayerPool["preload"]>[1] ? true : false>;

// =====================================================================================================================
// The controller (RL-01 controller.ts; reels_controller.dart)
// =====================================================================================================================

export interface ReelsController {
  readonly state: ReelsState;
  /** RS1: handles one intent, returns the effects in order. Synchronous. */
  dispatch(intent: ReelsIntent): ReadonlyArray<ReelsEffect>;
  /** RS4. */
  acceptsPageWork(epoch: number): boolean;
  /** Preparing `page` is still useful (within one page of the target, or the settled page). */
  wantsPreload(page: number): boolean;
  /** scene_filter of the next request (saved filter narrowed by the picks); null = all scenes. */
  effectiveSceneFilter(): ObjectFilter | null;
  /** ids of the next request (Favorites), else null. */
  effectiveSceneIds(): ReadonlyArray<string> | null;
}
export { createReelsController } from "./controller";

// =====================================================================================================================
// Inputs (RS5). The key map is WEB-01's (src/ui/props.ts KEY_MAP); the click wait is RL-07's.
// =====================================================================================================================

/** Everything the mouse, wheel and keyboard can ask of Reels and the pager (B18 table). */
export type ReelsInputAction =
  | "next" | "previous" | "playPause" | "speedLatch" | "skipBack" | "skipForward" | "fillFit" | "like"
  | "info" | "mute" | "back" | "barStepBack" | "barStepForward" | "barStart" | "barEnd";
// ON HOLD: owner decision, scope correction 1 item 12 ("save", "saveTo")
/** The settled player's live values an input needs (read from the pool's last position event). */
export interface ReelsLiveValues {
  readonly isPlaying: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
}
/** One action to one intent; null when the action does nothing here. Pure (RL-01, in intents.ts). */
/** Built (RL-01 intents.ts; batch 5 item 17): reelsIntentOfAction(action: ReelsInputAction, live: ReelsLiveValues,
 *  source: ReelsInputSource): ReelsIntent | null. */
export { reelsIntentOfAction } from "./intents";

/** Where on the video a click landed (thirds of the frame's width, B18 "One click waits"). */
export type ReelsClickZone = "left" | "middle" | "right";
/** What the click arbiter decided. `single` after the wait with no second click; `double` at once on the second. */
export type ReelsClickOutcome =
  | { readonly kind: "single" }
  | { readonly kind: "double"; readonly zone: ReelsClickZone; readonly x: number; readonly y: number };
/**
 * RL-07 Gestures.tsx: the single-click / double-click rule without the state machine knowing a timer. A click starts
 * the wait (`intervalMs`, 300 ms to be read against the app's reels_play_pause.dart); a second click inside it gives
 * `double` at once (left / right third: ReelsDoubleTapSeek; middle: ReelsLike plus the heart at x, y); otherwise
 * `single` after the wait (ReelsTap). A mouse hold (ReelsHoldStart) cancels the pending click. The timer is the
 * injected Scheduler (core Platform), so tests use a fake clock.
 */
export interface ClickArbiter {
  click(zone: ReelsClickZone, x: number, y: number): void;
  cancel(): void;
  dispose(): void;
}
/** Built (RL-07 gestureMath.ts; stub swapped by RL-16): createClickArbiter(args: { scheduler: Platform["scheduler"];
 *  intervalMs: number; onOutcome: (o: ReelsClickOutcome) => void }): ClickArbiter. */
export { createClickArbiter } from "./gestureMath";

// =====================================================================================================================
// The runtime (RL-03 runtime.ts, source.ts; ui/reels_runtime.dart)
// =====================================================================================================================

/** reels_runtime.dart ReelsScreenHost: what the pager does for the runtime. */
export interface ReelsScreenHost {
  jumpToPage(page: number): void;
  animateToPage(page: number): void;
  /** Back with no overlay open. */
  navigateBack(): void;
  /** A5: Stash's page of the item. */
  navigate(destination: ReelsDestination): void;
  // ON HOLD: owner decision, scope correction 1 item 12 (saveToLast, openSaveTo)
}

/** RL-03 source.ts: where the list's pages come from. Reels uses createReelsSource; the Feed's pager (IN-01) passes its
 *  own (its For you pick) to the same player component. */
export interface ReelsSource {
  findScenes(req: ReelsPageRequest, opts?: RequestOptions): Promise<Result<ReadonlyArray<SceneCardFields>>>;
  savedFilters(opts?: RequestOptions): Promise<Result<ReadonlyArray<SavedFilter>>>;
}
/** Built (RL-03 source.ts; batch 6 item 6): createReelsSource(deps: { stash: StashData; forYou: ForYouService;
 *  scopeOf: (req: ReelsPageRequest) => ForYouScope }): ReelsSource. reelsForYouScope(req: ReelsPageRequest): ForYouScope
 *  is the `scopeOf` the assembly passes for Reels. */
export { createReelsSource, reelsForYouScope } from "./source";

/** What the screen parts read (RL-04..RL-15), derived by the runtime from ReelsState and its caches. */
export interface ReelsViewState {
  readonly state: ReelsState;
  /** Card of a scene in the list (title, sub-line, poster); null until loaded. */
  card(sceneId: string): SceneCardFields | null;
  /** Full detail for the details panel; null shows the skeleton. */
  readonly detail: SceneDetailFields | null;
  /** Why the last full load failed (state pages, C-R32); null when none. */
  readonly loadFailure: ToastyError | null;
  readonly progress: ReelsProgressView | null;
  readonly liked: (sceneId: string) => boolean;
  /** The details' scene could not be loaded (reels_runtime.dart 150-151): the panel says so instead of the skeleton
   *  (batch 6 item 3). */
  readonly infoMissing: boolean;
  /** Reels is shown: true from the ReelsScreenEntered that the runtime sends for ReelsRuntime.enter (on the first
   *  visit only after the start has read the store, RT6) until leave (ReelsScreenLeft); the same as
   *  `state.screen !== null` (batch 6 item 3). */
  readonly onScreen: boolean;
  /** The settled reel's live values, as `input` adds them (RT12 of runtime.ts; batch 6 item 3). */
  readonly live: ReelsLiveValues;
}

/** Maps a pool event to an intent (RL-03 source.ts; review ruling Q-B1: the pool reports completion with the epoch,
 *  as reels_runtime.dart 317-349 does). Exhaustive over PlayerEvent:
 *  "prepared" -> ReelsPagePrepared(epoch, page, sceneId), except a report with `preCache` true -> null (source.ts
 *  today; the event's `held`, batch 6 item 4, lets RL-03 pass a pre-cache report whose page holds an element);
 *  "preload_finished" -> ReelsPreloadFinished(epoch); "settle_prepare_finished" -> ReelsSettlePrepareFinished(epoch);
 *  "position" -> ReelsPositionSample (settled page only, else null); "ended" -> ReelsPlayerEnded (slot =
 *  reelsSlotFor(page)); "failed" -> ReelsPlayerFailed; "phase", "first_frame" and "sound" go to the view, not the
 *  controller: null. No epoch bookkeeping in the runtime.
 *  Built (RL-03 source.ts; batch 6 item 6): reelsIntentOfPlayerEvent(e: PlayerEvent, ctx: { settledPage: number |
 *  null }): ReelsIntent | null. */
export { reelsIntentOfPlayerEvent } from "./source";

/** RL-03 runtime.ts: the one cache of full scenes (at most 8, reels_runtime.dart 110-111, 522-537), shared by the
 *  pool's loads, the settled reel's read and the details panel (batch 6 item 1). */
export interface ReelsSceneDetails {
  /** A kept full scene (synchronous), or null. */
  get(id: string): SceneDetailFields | null;
  /** Reads (or answers from the cache) a full scene. One network read per scene at a time; each caller can give up
   *  through its own signals (it gets kind "cancelled"); the read itself is aborted only when every caller gave up. */
  load(id: string, signals?: ReadonlyArray<AbortSignal | undefined>): Promise<Result<SceneDetailFields | null>>;
  /** ReelsPoolDeps.loadScene: the assembly passes this to createReelsPlayerPool (RT3 of runtime.ts). */
  loadPlayable(id: string, opts: RequestOptions): Promise<Result<PlayableScene | null>>;
  /** The epoch of the newest page work handed to the pool (the runtime sets it before preload / prepareSettled). */
  setWorkEpoch(epoch: number): void;
  /** The signal of the current page work (aborted by cancelWork). */
  workSignal(): AbortSignal | undefined;
  /** ReelsCancelPageWork (reels_players.dart 605-611): every load of the current page work gives up. */
  cancelWork(): void;
  dispose(): void;
}
/** Built (RL-03 runtime.ts; batch 6 item 6): createReelsSceneDetails(deps: { stash: StashData; log: Logger;
 *  toPlayable: (d: SceneDetailFields) => PlayableScene; accepts: (epoch: number) => boolean }): ReelsSceneDetails.
 *  `toPlayable` is PL-01's playableSceneOf with canPlayType and StashData.mediaUrl bound; `accepts` is
 *  ReelsController.acceptsPageWork. */
export { createReelsSceneDetails } from "./runtime";

export interface ReelsRuntimeDeps {
  /** `platform.lifecycle` (rule R9): on "leaving" the runtime calls releaseAt(position) on its PlayTracker; on
   *  "hidden" it pauses the settled player and the tracker's bookkeeping; on "visible" it resumes as the app does on
   *  resume (B-LIFECYCLE). Subscribed in createReelsRuntime, unsubscribed in dispose. */
  readonly platform: Platform;
  /** Rule R9: when the connection returns and the last full load failed, the runtime dispatches ReelsRetryLoad. */
  readonly online: Online;
  readonly pool: ReelsPlayerPool;
  readonly source: ReelsSource;
  readonly stash: StashData;
  readonly store: UserStore;
  readonly likes: SharedLikes;
  /** PlayTracker factory (createPlayTracker of src/player/api.ts with the sender and policy bound; the runtime takes
   *  neither itself: batch 6 item 1). */
  readonly tracker: (args: { sceneId: string; durationSec: number | null }) => PlayTracker;
  /** Read by `trackingChanged` (ReelsTrackingSettingsChanged with `serverTrackActivity`). */
  readonly gate: () => PlayGate;
  readonly host: ReelsScreenHost;
  /** The shared scene details (createReelsSceneDetails, the same object whose loadPlayable the pool got). Absent: the
   *  runtime makes its own; then the pool's loads do not share it and ReelsCancelPageWork reaches only the runtime's
   *  own reads (batch 6 item 1). */
  readonly scenes?: ReelsSceneDetails;
  /** The page's SoundState: its `muted` follows Reels' mute (ReelsApplyVolume), so a muted reel is not reported
   *  "blocked". Its persist callback must NOT write reels_prefs: ReelsPersistPrefs is the one writer (RS7; batch 6
   *  item 1). */
  readonly sound?: Pick<SoundState, "setMuted">;
  /** The backend client's state, read when the short first-paint cap ends: a backend whose ping has answered ok gets the longer wait for the
   *  store's first read (REELS_FIRST_PAINT_HEALTHY_CAP_MS), one whose ping is still in flight a short extra wait for that ping
   *  (REELS_PING_WAIT_CAP_MS), a failed, timed-out or absent one none. Absent: the short cap only. */
  readonly backend?: Pick<BackendClient, "state" | "firstPingFailed" | "subscribe">;
}
export interface ReelsRuntime {
  view(): ReelsViewState;
  subscribe(listener: (v: ReelsViewState) => void): Unsubscribe;
  /** Every intent goes through here (screen parts, the key layer, pool events); effects run in order. */
  dispatch(intent: ReelsIntent): void;
  /** Input from the key map, the wheel and the rail (RS5): the runtime adds the live player values. */
  input(action: ReelsInputAction, source: ReelsInputSource): void;
  /** The Reels screen is shown (route mounted and active); the first call starts Reels (RT6). `panelBeside`: the
   *  details panel stands beside the frame (RS8). Batch 6 item 2. */
  enter(args: { readonly panelBeside: boolean; readonly panelPushes?: boolean }): void;
  /** The Reels screen is left (route unmounted): every element released, watch time saved (R-006). */
  leave(): void;
  /** Try the failed first load again (reels_runtime.dart 255-261); before the start ran it starts instead. */
  retry(): void;
  /** Stash's trackActivity may have changed: sends ReelsTrackingSettingsChanged with `gate()` while shown. */
  trackingChanged(): void;
  /** Releases the tracker, unsubscribes from the pool, Online and Platform.lifecycle. */
  dispose(): void;
}
/** Built (RL-03 runtime.ts; batch 6 item 6): createReelsRuntime(deps: ReelsRuntimeDeps, controller: ReelsController):
 *  ReelsRuntime. Made ONCE per page load and kept across visits (the list, sort, filter and place survive leaving). */
export { createReelsRuntime } from "./runtime";

/** reels_watch.dart: watch time may be saved (D17 fix 6): APP_DEFAULTS.savePlayHistory (constant true) AND Stash's
 *  trackActivity. */
export { reelsTrackingAllowed } from "./watch";
