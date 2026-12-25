/**
 * Interface file of the Feed (W0-TYPES-B): the Feed's view state, its controller, its filters in memory, its own saves
 * as store edits (part A's open question Q4: `feedEditKinds`), the playing-card rule, the saved place, and the entry
 * point of the full-screen pager. Types and signatures only; every body throws `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   FD-01 (built; re-exported in interface batch 5): src/feed/controller.ts (createFeedController, feedVerifyRowOf,
 *          feedViewSort), pipeline.ts (parseFeedSort, the FeedFilters helpers; feedOwnEditKinds: "set", "hide",
 *          "reset", "unhideAll" and "passive" with its four steps), tracking.ts (dwell and watch tracking:
 *          FeedTracker); constants in the leaf ./constants. FD-13 joins feedOwnEditKinds into feedEditKinds.
 *   FD-13: src/feed/actions.ts (feedEditKinds as the one exported table; the kinds "like" (with SharedLikes, part A)
 *          and "meh"; feedEdit; the card actions FeedActions).
 *   FD-06 (built; re-exported in interface batch 6): src/feed/previews.ts (pickPlayingCard, the playing-card rule;
 *          createFeedPreviews: FeedPreviews on the PreviewPool; the hook useFeedPreviews stays in previews.ts).
 *   FD-07 (built; re-exported in interface batch 6): src/feed/albumLayout.ts (the gallery card's layout: feedGalleryCard
 *          and three helpers; the types are declared here).
 *   IN-01: src/fullscreen/pagerSource.ts (createFeedPagerSource, createPagerHandoff, resolvePagerStart, openFeedPager),
 *          src/fullscreen/Pager.tsx (the watch route's screen).
 *   IN-03: src/feed/urlState.ts (feedRouteState <-> the address).
 * Called by: FD-02..FD-14L (screen parts read FeedViewState and call the controller's methods through props), IN-01,
 *   IN-02, IN-03, ST-01 (createUserStore gets feedEditKinds together with forYouEditKinds), FY-01 (Feed settings
 *   shared with For you), T-FD-*.
 * Mirrors: app lib/features/feed/state/feed_view_state.dart (FeedPhase, FeedViewState, feedWindowItems),
 *   feed_controller.dart and feed_controller_actions.dart (the public methods), feed_state_edits.dart and
 *   feed_pending_codec.dart (the `{k: ...}` edit data), feed_likes.dart, feed_previews.dart, feed_play_record.dart;
 *   feed/domain/feed_items.dart (FeedSort, FeedFilters), feed_tracking.dart; research inv-feed-state.md;
 *   BACKEND-CONTRACT 6.0 (documents) and 7 (edits replayed); PLAN B11 (addresses), D194 / D205 / D206 (the pager).
 *
 * RULES (binding; a type cannot say them):
 * FE1 Every write of the Feed is an edit (BACKEND-CONTRACT 7). The app saves its whole FeedAlgorithmState; the plugin
 *     expresses each save as a StateEditEntry whose `d` is a FeedEditData below, applied by feedEditKinds to the
 *     latest state. Appliers are pure functions of (state, d): no closure, no clock, no random (core StateEditApplier).
 *     Anything an applier needs that the app took from the controller's memory (the recorder's re-blend counter) is
 *     decided when the edit is CREATED and stored in `d` (see the "interaction" step), so a replay after a reload gives
 *     the same state. After store.edit the controller takes the state from store.feedState(), NEVER from an engine
 *     outcome's `state` (otherwise every change is applied twice; core S7).
 * FE2 What is never an edit: coldCache, cachedProfile, dbState, lastUpdated and the scroll place stay in the browser
 *     (BACKEND-CONTRACT 6.0); the controller keeps them in Platform.kv / FeedInstantCache.
 * FE3 Tags as the app (feed_pending_cap.dart): "set" edits carry `t` = the settings tag of their keys (a newer edit of
 *     the same keys supersedes in a queue past its cap); "hide" `t` = "hide:<key>"; reset and Show hidden carry their
 *     Feed tags and `o: true` (Feed-own group); like / meh carry `i` = the item key.
 * FE4 Likes go through SharedLikes (core/api.ts), never a separate Feed write: FeedActions.toggleLike calls
 *     SharedLikes.setLiked, which writes the "like" edit of this table.
 * FE5 Screens never hold the store or a client (core R1); the controller's methods are passed as callbacks in props.
 * FE6 One rule for opening a scene (PLAN B16): a Feed video opens the plugin's full-screen pager (openFeedPager,
 *     /plugins/toasty/watch/<id>?t=<s>); a scene on Home or in search opens Stash's own scene page (home/api.ts
 *     itemOpenTarget). A gallery opens Stash's lightbox in place everywhere.
 * FE7 Batching (review ruling Q-B11; core S7, PASSIVE_EDIT_KIND). Deliberate edits (like, meh, set, hide, reset,
 *     unhideAll) are one edit each, `store.edit(e, { immediate: true })`. The passive steps (interaction, commitPage,
 *     seedShown) are collected by the controller in memory, in order, and written as ONE "passive" edit per save-policy
 *     window (FeedSavePolicy's debounce), at once before any deliberate edit, and at once in the controller's
 *     Platform.lifecycle listener on "hidden" and "leaving" (with `immediate: true`; rule R9).
 * FE8 Connection back (rule R9): the controller subscribes to `online`; when it turns online while the view is in
 *     "error" (or a load-more failed) it retries once, as the user's Reload would.
 * FE9 Data actions are Stash tasks (scope correction 1 item 6), with ONE exception inside the Feed: the settings sheet's
 *     "Verify index" row, as the app has it (BACKEND-CONTRACT 5.4; C-F44). It starts the verify task (deep, force)
 *     through LibraryIndex.verify and shows the job's state (FeedVerifyRow, from IndexView.verifyRun); the sheet being
 *     open drives LibraryIndex.watchVerify. Otherwise the Feed reads `IndexView` only (the first-load line).
 */

import type {
  BackendErrorCode, JobRunState, FeedItem, IndexView, ItemKey, Platform, SharedLikes, StashData, StateEditEntry,
  StateEditApplier, ToastyError, Unsubscribe, UserStore, BackendClient, LibraryIndex, AnswerMeta, Online,
  PassiveEditData, PASSIVE_EDIT_KIND,
} from "../core/api";
import type { DbState, FeedFilterMode, FeedPost, FeedSettings } from "../engine/api";
import type { ForYouFolds, ForYouService, ForYouFeedback } from "../foryou/api";
import type { PlayerPhase, PreviewPool } from "../player/api";
import type { ObjectFilter, SavedFilter } from "../filters/api";
import type { ReelsSource } from "../reels/types";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Sort and filters in memory (feed_items.dart)
// =====================================================================================================================

/** FeedSort: the stored settings.sortValue. "smart" is For you (ranked). */
export type FeedSort = "smart" | "created_at" | "updated_at" | "play_count" | "title" | "random";
export const FEED_SORTS: ReadonlyArray<FeedSort> = ["smart", "created_at", "updated_at", "play_count", "title", "random"];
/** Built (FD-01 pipeline.ts; interface batch 5 item 14): parseFeedSort(v: string | null | undefined): FeedSort,
 *  FeedSort.parse (unknown = smart). */
export { parseFeedSort } from "./pipeline";

/** feed_items.dart FeedFilters: what the stream shows besides the saved settings (kept for the page load, D47). */
export interface FeedFilters {
  /** The typed search of the filter window (C-F46). */
  readonly search: string;
  readonly scenes: ObjectFilter;
  readonly galleries: ObjectFilter;
  /** D255: a picked saved filter's search text per type (trimmed), or null. */
  readonly sceneChip: string | null;
  readonly galleryChip: string | null;
}
/** Built (FD-01 pipeline.ts):
 *  emptyFeedFilters(): FeedFilters;
 *  feedFiltersBadgeCount(f): number, criteria of both types plus the typed search and each chip (the toolbar badge,
 *    C-F06);
 *  feedFiltersConstrained(f): boolean;
 *  feedFiltersEqual(a, b): boolean, FeedFilters ==: search, chips, and both filters by objectFilterEquals;
 *  feedFiltersWithSaved(f, saved: SavedFilter): FeedFilters, one type's saved-filter pick (C-F49): the filter replaces
 *    only its own type's criteria and chip. */
export { emptyFeedFilters, feedFiltersBadgeCount, feedFiltersConstrained, feedFiltersEqual, feedFiltersWithSaved }
  from "./pipeline";

// =====================================================================================================================
// View state (feed_view_state.dart)
// =====================================================================================================================

export type FeedPhase = "idle" | "starting" | "building" | "loading" | "ready" | "empty" | "error";
/** FEED_WINDOW_ITEMS (200): most cards kept in memory (B2-4): older cards leave from the head. FEED_PLACE_KEY_PREFIX:
 *  see FeedPlace below. Both declared in the leaf ./constants (seam S1, batch 5 item 14). */
export { FEED_WINDOW_ITEMS, FEED_PLACE_KEY_PREFIX } from "./constants";

export interface FeedViewState {
  readonly phase: FeedPhase;
  readonly items: ReadonlyArray<FeedItem>;
  readonly loadingMore: boolean;
  readonly exhausted: boolean;
  readonly failure: ToastyError | null;
  readonly moreFailure: ToastyError | null;
  /** The library copy's progress while "building" (C-F56), from LibraryIndex. */
  readonly build: IndexView | null;
  readonly settings: FeedSettings;
  readonly filters: FeedFilters;
  readonly liked: ReadonlySet<ItemKey>;
  readonly meh: ReadonlySet<ItemKey>;
  readonly hidden: ReadonlySet<ItemKey>;
  readonly dbState: DbState | null;
  /** Cards painted from the saved page, not yet refreshed. */
  readonly fromCache: boolean;
  readonly hydrating: boolean;
  /** Bumped on every reset (the list scrolls to the top). */
  readonly generation: number;
  /** Card index to show after a reload (FeedPlace). */
  readonly restoreIndex: number | null;
  readonly droppedHead: number;
  /** The saved state could not be read (store phase read_failed): defaults are shown, not the user's values. */
  readonly stateUnverified: boolean;
  /** "sorted by X instead" (AnswerMeta.sortReplaced of the last page). */
  readonly sortReplaced: AnswerMeta["sortReplaced"] | null;
  /** Always null from the controller (batch 5 item 12): the playing card is FeedPreviews' (playingKey() and
   *  subscribe), which the Feed screen holds anyway (it feeds visibility() and openFeedPager); screens read it there,
   *  never here. Kept so built code compiles; no new code reads it. */
  readonly playingKey: ItemKey | null;
  /** The settings sheet's "Verify index" row (FE9). */
  readonly verify: FeedVerifyRow;
}

/**
 * The "Verify index" row (BACKEND-CONTRACT 5.4), from IndexView.verifyRun (core JobRunState). Lines are drawn in the row
 * (no toast); the button is enabled in every state except queued and running.
 *  idle           the button (webFeedVerifyAction)
 *  queued         spinner, disabled, webFeedVerifyQueued (no time-out)
 *  running        spinner, disabled, webDataCheckRunning
 *  done           webDataCheckDone { removed, added } (extras_pruned and missing_added of the record's details; 0 when absent)
 *  failed         webFeedVerifyFailedReason { reason } from webReasonKey(code); webFeedVerifyFailed when code is null
 *                 (a TaskResult's code is null only on success, so this cannot arise from a record: kept for safety)
 *  couldNotCheck  "ended without a result": webFeedVerifyEnded
 *  stopped        CANCELLED on Stash's Tasks page: webFeedVerifyStopped
 * An outcome stays until the next press or until the sheet closes: D-02 sets verifyRun to idle on watchVerify(false)
 * unless the job is still queued or running. Following a RUNNING job stops after 30 minutes: idle.
 */
export type FeedVerifyRow =
  | { readonly kind: "idle" }
  | { readonly kind: "queued" }
  | { readonly kind: "running" }
  | { readonly kind: "done"; readonly removed: number; readonly added: number }
  | { readonly kind: "failed"; readonly code: BackendErrorCode | null }
  | { readonly kind: "couldNotCheck" }
  | { readonly kind: "stopped" };
/** Built (FD-01 controller.ts): feedVerifyRowOf(run: JobRunState): FeedVerifyRow, IndexView.verifyRun to the row
 *  (removed = extras_pruned, added = missing_added of the result's details); feedViewSort(v: FeedViewState): FeedSort. */
export { feedVerifyRowOf, feedViewSort } from "./controller";

// =====================================================================================================================
// The Feed's own saves as edits (FE1..FE4; part A Q4)
// =====================================================================================================================

/** One passive step (FE7), applied in order inside a "passive" edit. `post` is the light post JSON
 *  (FeedPost.light().toJson()). */
export type FeedPassiveStep =
  /** NEW (no app counterpart as an edit): one interaction (dwell, watch share, gallery browse) as
   *  FeedInteractionRecorder.record makes it. Applied with the engine's applyInteractionStep(state, post, strength,
   *  { deliberate, reblend }) (engine/api.ts, E-04). `reblend` is the recorder's decision at creation (its
   *  passiveSinceReblend counter is memory, FE1); its only state effect is decayOverlay: the blended profile is
   *  session memory the controller recomputes, never part of the state. */
  | { readonly k: "interaction"; readonly post: Readonly<Record<string, unknown>>; readonly strength: number;
      readonly deliberate: boolean; readonly reblend: boolean }
  /** NEW: commitPage(state, shown): a page of cards was shown (recentlyShown, capped by settings.maxRecentlyShown). */
  | { readonly k: "commitPage"; readonly shown: ReadonlyArray<ItemKey> }
  /** NEW: seedRecentlyShown(state, ids) (a cold-cache page painted, F-247). */
  | { readonly k: "seedShown"; readonly ids: ReadonlyArray<ItemKey> }
  /** NEW (batch 5 item 10): the "recently shown" history emptied: `state.copyWith({ recentlyShown: [] })`. Written by
   *  the controller where the app empties it in its saved state: every control change (FS-041 reset), the
   *  small-library recycle (D53) and an instant paint whose signature no longer matches (FS-009). A STEP of the
   *  existing "passive" kind, not an edit kind of its own: the store and the backend never see a new kind, and code that
   *  does not know the step leaves the state as it is (applyFeedPassiveStep's default), so an older tab never stops its
   *  sender for it (BACKEND-CONTRACT 6.7 ruling 2 does not apply). */
  | { readonly k: "clearShown" };
export type FeedPassiveStepKind = FeedPassiveStep["k"];

/** The `d` of every Feed state edit. `post` is the light post JSON (FeedPost.light().toJson()). */
export type FeedEditData =
  /** SharedLikes (FD-13): like / unlike with its strength (InteractionSignals.likeStrength x watched share). */
  | { readonly k: "like"; readonly post: Readonly<Record<string, unknown>>; readonly add: boolean; readonly strength: number }
  /** feed_state_edits.dart feedMehStep: Not for me, learning included; idempotent. */
  | { readonly k: "meh"; readonly post: Readonly<Record<string, unknown>>; readonly add: boolean }
  /** feedSettingsStep: persistSettings(state, p); p is saved FeedSettings JSON (playback speed and volume included). */
  | { readonly k: "set"; readonly p: Readonly<Record<string, unknown>> }
  /** feedHideStep: idempotent. */
  | { readonly k: "hide"; readonly key: ItemKey; readonly hidden: boolean }
  /** resetAll. */
  | { readonly k: "reset" }
  /** feedUnhideAllEdit. */
  | { readonly k: "unhideAll" }
  /** FE7: the passive steps of one save-policy window, in order (core PassiveEditData). The store may join two
   *  ADJACENT passive edits by concatenating `steps`; never across a deliberate edit. */
  | { readonly k: typeof PASSIVE_EDIT_KIND; readonly steps: ReadonlyArray<FeedPassiveStep> };
export type FeedEditKind = FeedEditData["k"];
export type FeedEditOf<K extends FeedEditKind> = Extract<FeedEditData, { readonly k: K }>;

/** The Feed's state edit kinds, given to createUserStore together with forYouEditKinds (their keys never overlap:
 *  the For you kinds start with "fy" or are the style editor's names, foryou_state_edits.dart). One applier per kind;
 *  "passive" applies its steps in order: interaction -> applyInteractionStep, commitPage -> commitPage, seedShown ->
 *  seedRecentlyShown (engine), clearShown -> recentlyShown emptied; an unknown step leaves the state unchanged.
 *  Built (FD-13: src/feed/actions.ts; the table itself lives in src/feed/editKinds.ts). */
export { feedEditKinds, feedEdit, createFeedActions, feedCardMenu, feedFoldStateOf, feedNeverFoldKeys, feedNeverChoices } from "./actions";
export type { FeedActionsDeps, FeedFoldState, FeedCardFold, NeverChoice } from "./actions";

// ---- type-level checks (no run-time code) ---------------------------------------------------------------------------
type Assert<T extends true> = T;
/** Every Feed edit's data fits the store's StateEditEntry["d"]. */
export type _CheckFeedEditData = Assert<FeedEditData extends StateEditEntry["d"] ? true : false>;
/** The "passive" edit is the store's PassiveEditData (core S7). */
export type _CheckPassive = Assert<FeedEditOf<"passive"> extends PassiveEditData ? true : false>;
/** Builds the StateEditEntry with its id, time and tags (FE3). `store.newEditId()` gives the id. */

// =====================================================================================================================
// The playing-card rule (FD-06 previews.ts; feed_previews.dart, D68: one playing preview at a time)
// =====================================================================================================================

/** One card's visibility, as the list measures it (IntersectionObserver; Playwright, not happy-dom). */
export interface FeedCardVisibility {
  readonly key: ItemKey;
  /** 0..1 of the card's media frame inside the viewport. */
  readonly ratio: number;
  /** Media frame top relative to the viewport, px. */
  readonly topPx: number;
  readonly isScene: boolean;
}
/** Which card plays: the app's pickCurrentCard (feed_tracking.dart 15-26): the scene card whose media frame shows the
 *  largest visible share, at least 0.5; a tie goes to the card higher on screen. The app has no keep threshold:
 *  `current` is not read (batch 6 item 10). Pure.
 *  Built (FD-06 previews.ts; batch 6 item 13): pickPlayingCard(cards: ReadonlyArray<FeedCardVisibility>,
 *  current: ItemKey | null): ItemKey | null. */
export { pickPlayingCard } from "./previews";
/** What FD-05's media frame needs of a card (C-F17, C-F19, C-F23; batch 6 item 11). */
export interface FeedPreviewCardState {
  /** The pool's phase of the card's element ("loading", "ready", "playing", "buffering", "paused", "failed"). */
  readonly phase: PlayerPhase;
  /** True for the card that plays (only it shows the playing strip and the mute toggle). */
  readonly playing: boolean;
  readonly muted: boolean;
  /** Failed and a quiet retry is waiting (the loading look, no failure text: D150). */
  readonly retrying: boolean;
}
export interface FeedPreviews {
  /** Called by the list on each visibility change; claims and releases PreviewPool handles. */
  visibility(cards: ReadonlyArray<FeedCardVisibility>): void;
  playingKey(): ItemKey | null;
  subscribe(listener: (key: ItemKey | null) => void): Unsubscribe;
  /** The page hid, a sheet opened, the pager took over: stop (and say the position for the pager). */
  suspend(reason: "hidden" | "overlay" | "pager"): { key: ItemKey; positionSec: number } | null;
  resume(): void;
  setMuted(muted: boolean): void;
  dispose(): void;
  /** The scene cards in feed order: which card is next (batch 6 item 11). */
  setScenes(keys: ReadonlyArray<ItemKey>): void;
  /** A new list (generation change): every element given back. */
  listReplaced(): void;
  /** False: nothing plays by itself (more than one column, reduced motion, Home previews off). */
  setAllowed(allowed: boolean): void;
  /** Playback speed of the previews. */
  setSpeed(speed: number): void;
  /** Preload next videos: 0 Off, 1 Normal, 2 More. */
  setPreloadNext(value: 0 | 1 | 2): void;
  /** The card's preview state, or null when it holds no element (FD-05 draws from it). */
  stateOf(key: ItemKey): FeedPreviewCardState | null;
  /** True when the playing card is muted (always true when none plays). */
  muted(): boolean;
}
/** createFeedPreviews' inputs (batch 6 item 12: the five optional ones as built). */
export interface FeedPreviewsDeps {
  readonly pool: PreviewPool;
  readonly platform: Platform;
  readonly mediaFor: (key: ItemKey) => { src: string; fallbackSrc: string | null; startSec: number } | null;
  /** A STABLE element inside the card's media frame that holds the video (FD-05's); null while the card is not
   *  drawn. A new element is a new claim. */
  readonly containerFor: (key: ItemKey) => HTMLElement | null;
  /** The cap the PreviewPool was made with (1..3). Default 3. */
  readonly maxPlayers?: number;
  /** Preload next videos (ScreenSettings.preloadNext). Default 1 (Normal). */
  readonly preloadNext?: 0 | 1 | 2;
  /** The scene's length in seconds (server data), for watch progress. Pass only when `mediaFor` gives the scene's own
   *  stream, not Stash's preview clip. */
  readonly durationFor?: (key: ItemKey) => number | null;
  /** FeedController.watchProgress (same condition as durationFor). */
  readonly onProgress?: (key: ItemKey, fraction: number) => void;
  /** FeedController.cardPlayed: the user unmuted the card. */
  readonly onPlayed?: (key: ItemKey) => void;
}
/** Built (FD-06 previews.ts; batch 6 item 13): createFeedPreviews(deps: FeedPreviewsDeps): FeedPreviews. The screen
 *  uses the hook useFeedPreviews of previews.ts (an implementation file, S18), which makes one. */
export { createFeedPreviews } from "./previews";

// =====================================================================================================================
// The gallery card's layout (FD-07 albumLayout.ts; feed_album_layout.dart, feed_gallery_card.dart, feed_collage_cache.dart)
// =====================================================================================================================

/** One placed picture (dart:36 AlbumCell). */
export interface AlbumCell {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** dart:61 AlbumLayout: cells in picture order, total height, offset that centers a scaled-down theater layout. */
export interface AlbumLayout {
  readonly cells: ReadonlyArray<AlbumCell>;
  readonly total: number;
  readonly offsetX: number;
}

/** dart:74 AlbumImageSize: the pixel size of a picture; width or height may be 0, negative or not finite. */
export interface AlbumImageSize {
  readonly width: number;
  readonly height: number;
}

/** dart:336 AlbumCollage: the Feed card's cells placed in a frame `height` tall. */
export interface AlbumCollage {
  readonly cells: ReadonlyArray<AlbumCell>;
  readonly height: number;
  /** dart:347: left edge of the cells' bounding box, 0 with no cells. */
  readonly boxLeft: number;
  /** dart:358: width of the bounding box, 0 with no cells. */
  readonly boxWidth: number;
}

/** A window size (dart:ui Size) for the batch rules. */
export interface WindowSize {
  readonly width: number;
  readonly height: number;
}

/** A picture of a gallery as the card knows it: its primary file's size, either part may be missing. */
export interface GalleryPicture {
  readonly width?: number | null;
  readonly height?: number | null;
}

/** What the gallery card draws. */
export interface GalleryCardLayout {
  /** The pictures that are laid out: the first `shown` of the ones given (the batch size, feed_gallery_card.dart:182-208). */
  readonly shown: number;
  /** The collage for those pictures at the whole-pixel width; empty cells when none are given. */
  readonly collage: AlbumCollage;
  /** The number on the count badge (the gallery's own count, else the post's, else 0). */
  readonly badge: number;
  /** True when the app draws nothing for this card: no pictures counted and the item is hydrated (feed_gallery_card.dart:92). */
  readonly hidden: boolean;
  /** The frame height: the collage's, or the cover placeholder's while there are no pictures to lay out. */
  readonly frameHeight: number;
}
/** Built (FD-07 albumLayout.ts; batch 6 item 32). The surface for the card (FD-08), the list (FD-03) and the read side:
 *  - feedGalleryCard(args: { pictures; galleryCount; postCount; hydrated; cardWidth; gridSize; window?; coverWidth?;
 *    coverHeight? }): GalleryCardLayout: the whole card rule in one call (feed_gallery_card.dart 80-217);
 *  - feedGalleryPlaceholderHeight(coverWidth, coverHeight, cardWidth): number: the frame height before pictures are
 *    known (feed_root_screen.dart uses it for the list's height estimate);
 *  - feedGalleryReadSize(gridSize: number, width: number, window: WindowSize): number: how many pictures to read for one
 *    card (feed_gallery_prep.dart);
 *  - resolvedGridSize(gridSize: number, window: WindowSize): number: the "by device" grid size (feed_sheets.dart).
 *  Not in the interface (internals of these four, or with no plugin caller: galleries open Stash's lightbox, FE6):
 *  feedAlbumLayout, inlineAlbumLayout, theaterAlbumLayout, theaterMaxHeight, effectiveBatchSize, galleryBadgeCount,
 *  collageSizesOf, albumRatio, uniformityPenaltyFor, batchStartFor, nextSlideshowStart, imagePageFor; tests import them
 *  from albumLayout.ts. */
export { feedGalleryCard, feedGalleryPlaceholderHeight, feedGalleryReadSize, resolvedGridSize } from "./albumLayout";

// =====================================================================================================================
// The saved place (FE2; the app's scrollIndex, F-248): per device, per list, in Platform.kv.
// =====================================================================================================================

export interface FeedPlace {
  /** Card index (of the whole list, droppedHead included). */
  readonly index: number;
  /** Key of that card, so a changed list can find it again. */
  readonly key: ItemKey | null;
}
/** FEED_PLACE_KEY_PREFIX ("toasty.feed.place."): the Platform.kv key prefix of the Feed's place; one per Feed list
 *  signature (mode, sort, filters). Re-exported above from ./constants. */

// =====================================================================================================================
// The controller (FD-01 controller.ts; feed_controller.dart and feed_controller_actions.dart)
// =====================================================================================================================

export interface FeedController {
  view(): FeedViewState;
  subscribe(listener: (v: FeedViewState) => void): Unsubscribe;
  /** The Feed screen mounted (first page, instant cache, index trigger "page_open"). */
  start(): void;
  /** Error block's Reload (C-F57). */
  retry(): Promise<void>;
  /** The list reached its end (paging). */
  loadMore(): Promise<void>;
  /** The Refresh button (C-W11; pull to refresh in the app): a new For you run. Controller methods resolve void and
   *  put any failure in the view state (core S2). */
  refresh(): Promise<void>;
  // ---- toolbar and sheets (FD-02, FD-10)
  setSort(sort: FeedSort): void;
  setMode(mode: FeedFilterMode): void;
  shuffle(): void;
  setSearch(search: string): void;
  /** The filter window's Apply (C-F45): the draft becomes the filters; a reload follows. */
  setFilters(filters: FeedFilters): void;
  /** The settings sheet's draft, applied on close ("set" edit). */
  applySettings(partial: Readonly<Record<string, unknown>>): void;
  setPlayback(args: { speed?: number; volume?: number }): void;
  /** The settings sheet opened or closed: LibraryIndex.watchVerify(open) (polling only while open, FE9). */
  settingsSheetOpen(open: boolean): void;
  /** The sheet's "Verify index" row: LibraryIndex.verify({ force: true }); state in view().verify. */
  verifyIndex(): void;
  resetAllPreferences(): void;
  // ---- card actions (FD-13 delegates here for the state parts)
  toggleMeh(item: FeedItem): void;
  hide(item: FeedItem, index: number): void;
  /** Undo of a hide: the card returns at its old index. */
  unhide(item: FeedItem, index: number): void;
  unhideAll(): void;
  // ---- tracking (FD-01 tracking.ts)
  visibility(cards: ReadonlyArray<FeedCardVisibility>): void;
  cardRemoved(key: ItemKey): void;
  cardPlayed(key: ItemKey): void;
  watchProgress(key: ItemKey, fraction: number): void;
  galleryOpened(item: FeedItem): void;
  galleryBrowsed(item: FeedItem, browsed: number): void;
  /** The pager showed a Feed item (it counts as shown). */
  pagerShown(key: ItemKey): void;
  // ---- place
  saveScrollIndex(place: FeedPlace): void;
  /** The list's saved place (the Feed's one place store: Platform.kv, per list), index relative to the shown cards; null when none. */
  savedPlace(): FeedPlace | null;
  /** The windowed list took the saved place and is bringing it back: saves are ignored until restored(), so the first paint at the top cannot overwrite it. */
  holdPlace(): void;
  /** The saved place's card is not in the list the windowed list shows yet (the first paint is a part of the list): saves are held, and when the card's page
   *  arrives the controller tells the list to scroll to it (restoreIndex). When the list ends or grows well past the place's index without
   *  the card, the list scrolls to the saved index instead; the reader moving (releasePlace) or 20 s ends the wait with no scroll. */
  awaitPlace(place: FeedPlace): void;
  /** Ends any hold or wait for a saved place (the reader moved, or a new mount of the list starts over). */
  releasePlace(dropIndex?: boolean): void;
  /** The list scrolled to restoreIndex. */
  restored(): void;
  /** The Feed screen is shown or not inside the shell (route change). The PAGE's hidden / leaving comes from
   *  Platform.lifecycle, which the controller subscribes itself (FE7). */
  setVisible(visible: boolean): void;
  // ---- from other screens (IN-02)
  /** Keys the Feed shows or has shown, for the pager's avoid list (ForYouService.avoid). */
  shownKeys(): ReadonlyArray<ItemKey>;
  /** Writes the collected passive steps, unsubscribes from Online and Platform.lifecycle. */
  dispose(): void;
}
export interface FeedControllerDeps {
  /** `platform.lifecycle`: FE7 (rule R9). */
  readonly platform: Platform;
  /** FE8 (rule R9). */
  readonly online: Online;
  readonly stash: StashData;
  readonly backend: BackendClient;
  readonly index: LibraryIndex;
  readonly store: UserStore;
  readonly likes: SharedLikes;
  readonly forYou: ForYouService;
  readonly feedback: ForYouFeedback;
  readonly folds: ForYouFolds;
}
/** Built (FD-01 controller.ts): createFeedController(deps: FeedControllerDeps): FeedController. */
export { createFeedController } from "./controller";

/** One card's exit as an interaction (InteractionSignals.cardExit): what an "interaction" step needs (FeedPassiveStep:
 *  post, strength, deliberate; batch 5 item 11). */
export interface FeedTrackerExit {
  readonly post: FeedPost;
  readonly strength: number;
  readonly deliberate: boolean;
}
/** Built (FD-01 tracking.ts; batch 6 item 15): class FeedRangeVisibility, the windowed list's visible cards as
 *  FeedCardVisibility for FeedController.visibility (one per list; `reset()` on a new generation).
 *  `updateIndexes(items, indexes)`: exactly the cards at `indexes` (VirtualListProps.onVisibleItems) get ratio 1, cards
 *  of the last call that are not in it ratio 0; the Feed's masonry list passes this one. `update(items, first, last)`:
 *  the same for every index of [first, last] (onVisibleRange; over-counts in masonry, batch 5 item 35). */
export { FeedRangeVisibility } from "./tracking";
/** FD-01 tracking.ts (feed_tracking.dart): dwell and watch tracking; its outcomes are "interaction" edits. */
export interface FeedTracker {
  /** Returns nothing (batch 5 item 11, kept as built): a card that leaves the screen here (ratio <= 0) is reported to
   *  the `onExit` callback given to tracking.ts createFeedTracker, as a FeedTrackerExit. */
  visible(key: ItemKey, ratio: number, nowMs: number): void;
  removed(key: ItemKey, nowMs: number): FeedTrackerExit | null;
  played(key: ItemKey): void;
  watched(key: ItemKey, fraction: number): void;
}

/** FD-13 actions.ts: what a card's buttons and menu do (the props of FD-04 / FD-08 call these). */
export interface FeedActions {
  /** FE4. watchedFraction: the preview's share watched (like strength). */
  toggleLike(item: FeedItem, watchedFraction: number | null): void;
  toggleMeh(item: FeedItem): void;
  /** Hide with the Undo toast (C-F37). */
  hide(item: FeedItem, index: number): void;
  /** Never show from this post (C-F54, FY-06). */
  neverShowFrom(item: FeedItem): void;
  moreLikeThis(item: FeedItem): void;
  lessLikeThis(item: FeedItem): void;
  /** Stash's page of the item (A5): "Open page" (C-F36). */
  openPage(item: FeedItem): void;
  info(item: FeedItem): void;
}

// =====================================================================================================================
// The full-screen pager's entry point (IN-01; D194 "Feed only", D205, D206; FE6)
// =====================================================================================================================

/** What a click on a Feed video hands the pager. */
export interface FeedPagerOpen {
  readonly item: FeedItem;
  /** The preview's position (the pager starts there), seconds. */
  readonly startSec: number;
  /** Feed card index to return to on Close / Escape / Back. */
  readonly returnIndex: number;
  /** ForYouService.avoid list: the Feed's cards and history at the click (S14 of part A). */
  readonly avoid: ReadonlyArray<ItemKey>;
}
/** The pager's address: /plugins/toasty/watch/<sceneId>?t=<seconds> (B11; shell/api.ts TOASTY_ROUTES.watch). */
export function feedPagerHref(sceneId: string, startSec: number): string {
  return notBuilt("IN-01");
}

/**
 * Review B-4: the hand-off from the Feed to the watch route's screen. The Feed puts the FeedPagerOpen, then navigates;
 * the watch screen takes it once (in memory, this page load only; nothing is stored).
 */
export interface PagerHandoff {
  put(open: FeedPagerOpen): void;
  /** The open for this scene id, removed on read; null when none (a reload, a pasted address, Back / Forward). */
  take(sceneId: string): FeedPagerOpen | null;
}
/** One per page load, made by the assembly and passed to openFeedPager and to the watch screen. */
export function createPagerHandoff(): PagerHandoff {
  return notBuilt("IN-01");
}

/** How the watch screen starts. */
export type FeedPagerStart =
  | { readonly kind: "handoff"; readonly open: FeedPagerOpen }
  /** The reload rule (review B-4): no hand-off. The scene of the address is loaded and opened at `?t=`; the avoid list
   *  is the Feed controller's shownKeys() when one exists, else empty; Close / Escape / Back go to the Feed
   *  (TOASTY_ROUTES.feed), at its saved place (FeedPlace). */
  | { readonly kind: "reload"; readonly sceneId: string; readonly startSec: number; readonly avoid: ReadonlyArray<ItemKey> };
/** The watch screen's first step: the hand-off if there is one for this scene id, else the reload rule. Pure apart
 *  from `take`. */
export function resolvePagerStart(args: { readonly handoff: PagerHandoff; readonly sceneId: string;
  readonly startSec: number; readonly feed: FeedController | null }): FeedPagerStart {
  return notBuilt("IN-01");
}

/** The pager's list: the opened scene (loaded first for a "reload" start), then ForYouService.nextRelated("pager", ...)
 *  pages. A ReelsSource, so the Reels player component runs it unchanged (C-W05). */
export function createFeedPagerSource(deps: { readonly forYou: ForYouService; readonly stash: StashData },
  start: FeedPagerStart): ReelsSource {
  return notBuilt("IN-01");
}
/** Opens the pager from a Feed card: suspends the Feed's previews ("pager", taking the position over), puts the open
 *  into the hand-off, then navigates to feedPagerHref (a history entry, so Back returns to the Feed). */
export function openFeedPager(deps: { readonly navigate: (href: string) => void; readonly previews: FeedPreviews;
  readonly handoff: PagerHandoff }, open: FeedPagerOpen): void {
  return notBuilt("IN-01");
}

/** IN-03 urlState.ts: the Feed's address state (?mode, ?sort, ?filter=<saved filter id>). */
export interface FeedRouteState {
  readonly mode: FeedFilterMode | null;
  readonly sort: FeedSort | null;
  readonly filterId: string | null;
}
