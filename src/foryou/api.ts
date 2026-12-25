/**
 * Interface file of the For you service (W0-TYPES-A; interface follow-up 2026-11-13). What is built is re-exported
 * from its file (seam S1); what is not built is a stub whose body throws `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   E-07 (built):  src/foryou/service.ts (createForYouService), run.ts (scope helpers), plainPick.ts
 *          (forYouPlainPick, forYouPlainPage), feedback.ts (createForYouFeedback), pool.ts
 *   FY-01 (built): src/foryou/settings.ts, edits.ts (ForYouSettings, forYouEditKinds)
 *   FY-06: src/foryou/cardFeedback.ts (ForYouFolds: the in-place card folds)
 * Called by: HM-01 / HM-04 (Home For you list), RL-03 (Reels For you pages and scope), FD-01 (Feed's hooks: penalty
 *   of other screens' picks), IN-01 (the pager's pick, consumer "pager"), FY-02..FY-07 (controls, quick window, never
 *   show, card feedback), HM-07 and FD-13 (card menus), T-E-07, T-FY-*.
 * Mirrors: app lib/features/foryou/state/foryou_service.dart (ForYouService, ForYouRelatedService,
 *   ForYouScopedService), foryou_scope.dart, foryou_feedback.dart, foryou_folds.dart, foryou_settings.dart,
 *   foryou_plain_pick.dart; research/inv-foryou-service.md rows YS-001..YS-104.
 *
 * Rules:
 * - Pages are Promise<Result<FeedItem[]>>; an empty list means the list is exhausted (YS-002). Kinds that arrive:
 *   "timeout" (the 30 s page limit, YS-015: the late page is not used), "cancelled", "offline", "unknown".
 * - One ForYouService per page load, shared by every screen (one ForYouSession inside). Screens never construct it:
 *   the assembly pieces do, through createForYouService.
 * - Every unseeded draw (the page seed, the session seed: foryou_service.dart:89) comes from deps.platform.random.
 * - The service reads likes, never-show and the saved Feed state from the UserStore and SharedLikes; it never writes
 *   the store except through ForYouFeedback (state edits with ids).
 */

import type {
  BackendClient,
  FeedItem,
  LibraryIndex,
  Platform,
  RequestOptions,
  Result,
  SharedLikes,
  StashData,
  StateEditKinds,
  Unsubscribe,
  UserStore,
} from "../core/api";
import type { GalleryFilterType, SceneFilterType } from "../core/contract";
import type {
  FeedPost,
  FeedSettings,
  ForYouConsumer,
  ForYouFavorites,
  ForYouRelated,
  ForYouSession,
  HomeForYouContent,
  NamedRef,
  NeverShowKind,
  NeverShowList,
} from "../engine/api";
import type { ForYouKnobs } from "../engine/api";

export type { ForYouConsumer, ForYouRelated } from "../engine/api";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// ---------------------------------------------------------------------------------------------------------------------
// Scope (foryou_scope.dart): scene criteria a screen puts on its list (Reels filters, Favorites ids).
// ---------------------------------------------------------------------------------------------------------------------

export interface ForYouScope {
  /** SceneFilterType input (already converted from a saved filter by the caller), or null. */
  readonly sceneFilter: SceneFilterType | null;
  /** Only these scene ids (Favorites), or null. */
  readonly ids: ReadonlyArray<string> | null;
  /** A Home row sorted by For you (consumer "homeRow"): the one kind the list holds. Set, the scope is always active, even with no filter. */
  readonly kind?: "scene" | "gallery" | null;
  /** That row's gallery criteria (GalleryFilterType), for a gallery row. */
  readonly galleryFilter?: GalleryFilterType | null;
  /** That row's text query. */
  readonly q?: string | null;
  /** That row's identity (position and content key): two rows with the same filter and text each keep their own run. */
  readonly rowKey?: string | null;
}
export const FOR_YOU_SCOPE_NONE: ForYouScope = { sceneFilter: null, ids: null };
/** Built (E-07 run.ts): scopeActive(s): boolean; scopeMatchesNothing(s): boolean (Favorites with no liked scene:
 *  nothing can match); scopeEquals(a, b): boolean (equal when sceneFilter and ids encode to the same JSON; a changed
 *  scope starts a new run). */
export { scopeActive, scopeMatchesNothing, scopeEquals } from "./run";

// ---------------------------------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------------------------------

export interface PageRequest extends RequestOptions {
  /** K; the caller's page size (Home 20). */
  readonly pageSize: number;
  /** Start the list over: new order, inputs read again (not for the pager, which reuses the session's inputs). */
  readonly restart?: boolean;
}

export interface ForYouService {
  next(consumer: ForYouConsumer, req: PageRequest): Promise<Result<FeedItem[]>>;
  /** The pager / Up next: `related` nudges the order towards an opened scene (D45.5). */
  nextRelated(consumer: ForYouConsumer, req: PageRequest & { readonly related?: ForYouRelated | null }):
    Promise<Result<FeedItem[]>>;
  /** Reels with filters on: drawn from the server with the scope; never from the index (YS-052). */
  nextScoped(consumer: ForYouConsumer, req: PageRequest & { readonly scope: ForYouScope }): Promise<Result<FeedItem[]>>;
  /** Keys the pager must not show (the Feed's cards and history at the tap); applies to the pager only. The opened
   *  scene must be in the list (the app drops it separately, feed_pager_up_next.dart:114). */
  avoid(consumer: ForYouConsumer, keys: Iterable<string>): void;
  /** Whether Home's last page was a plain pick (D195; the "not personalized yet" label). Synchronous. */
  homePlain(): boolean;
  subscribeHomePlain(listener: (plain: boolean) => void): Unsubscribe;
  /** The saved state arrived AFTER pages were served without it (the backend was slow or missing and the browser had no local copy): the keys
   *  of those served posts that the saved state hides or blocks (Never show), so each screen can drop them from the positions the reader has not
   *  reached. Optional: a service without it never serves without the saved state. */
  subscribeBlocked?(listener: (keys: ReadonlySet<string>) => void): Unsubscribe;
  /** A screen painted cards the service did not serve (Home's own saved page): while the saved state is missing they count as served, so the
   *  late state removes the blocked ones too (subscribeBlocked). Optional. */
  noteShownCards?(cards: ReadonlyArray<{ readonly kind: string; readonly card: unknown }>): void;
  /** The session shared by every screen (FD-01 reads othersOf("feed") for the -0.35 penalty, YS-025). */
  readonly session: ForYouSession;
  /** The favorites as last read for the session (ForYouFavorites.none until the first read answers or when it failed):
   *  the Feed's Favorites slider input, read synchronously as the app does (feed_controller.dart:647-648,
   *  `ref.read(forYouFavoritesProvider).value ?? ForYouFavorites.none`). Interface batch 5 item 13. Optional until E-07
   *  implements it (its service has a private async `favorites()`, hence the other name); callers write
   *  `forYou.currentFavorites?.() ?? ForYouFavorites.none`. */
  currentFavorites?(): ForYouFavorites;
}

export interface ForYouServiceDeps {
  readonly stash: StashData;
  readonly backend: BackendClient;
  readonly index: LibraryIndex;
  readonly store: UserStore;
  readonly likes: SharedLikes;
  readonly settings: ForYouSettings;
  readonly platform: Platform;
  /** Increases on every change of the user's For you state: a saved like or unlike, more like this, less like this,
   *  never show, show again, undo. The assembly wires it to `ForYouFeedback.stateRevision`. */
  readonly stateRevision: () => number;
  /** Favorites, read once per session start (YS-036); defaults to the three id reads through `stash`. */
  readonly favorites?: (opts?: RequestOptions) => Promise<ForYouFavorites>;
}
/** Built (E-07 service.ts): createForYouService(deps: ForYouServiceDeps): ForYouService. */
export { createForYouService } from "./service";

/** Built (E-07 plainPick.ts): forYouPlainPick(args: { indexed; firstCopyDone; consumer }): boolean (foryou_plain_pick.dart:
 *  is a Home page plain, no complete index and the first copy not done?); forYouPlainPage(candidates, pageSize):
 *  FeedPost[] (interleave kinds by their share of the candidates, server order, up to pageSize). */
export { forYouPlainPick, forYouPlainPage } from "./plainPick";

// ---------------------------------------------------------------------------------------------------------------------
// Feedback (foryou_feedback.dart): More / Less like this, Undo, Never show, Show again. Each is a state edit with an
// id through the UserStore, and bumps the revision so the next page re-reads the saved state (YS-014).
// ---------------------------------------------------------------------------------------------------------------------

/** One More / Less action; Undo works once per token (YS-096). */
export interface FeedbackToken {
  readonly id: string;
  readonly kind: "more" | "less";
  readonly key: string;
}
export interface NeverShowView {
  readonly list: NeverShowList;
  /** True while the store is still loading (YS-099). */
  readonly loading: boolean;
}
export interface ForYouFeedback {
  moreLikeThis(post: FeedPost): FeedbackToken;
  lessLikeThis(post: FeedPost): FeedbackToken;
  undo(token: FeedbackToken): void;
  neverShow(refs: ReadonlyArray<{ readonly kind: NeverShowKind; readonly ref: NamedRef }>): void;
  showAgain(refs: ReadonlyArray<{ readonly kind: NeverShowKind; readonly id: string }>): void;
  neverShowView(): NeverShowView;
  subscribeNeverShow(listener: (view: NeverShowView) => void): Unsubscribe;
  /** Bumped by every edit above and every saved like / unlike (D231). Synchronous. */
  stateRevision(): number;
}
/** Built (E-07 feedback.ts): createForYouFeedback(store: UserStore, likes: SharedLikes, platform: Platform). */
export { createForYouFeedback } from "./feedback";

// ---------------------------------------------------------------------------------------------------------------------
// Settings (FY-01: foryou_settings.dart, foryou_state_edits.dart).
// ---------------------------------------------------------------------------------------------------------------------

export interface ForYouSettingsView {
  /** The live settings (a save that has not landed yet still ranks, YS-010). */
  readonly feed: FeedSettings;
  readonly knobs: ForYouKnobs;
  readonly home: HomeForYouContent;
  readonly paused: boolean;
  /** Number of actions saved while learning is paused. */
  readonly pausedCount: number;
  /** Hidden cards (keys). */
  readonly hidden: ReadonlyArray<string>;
  /** Bumped by every settings edit: a list re-ranks (YS-009). */
  readonly revision: number;
}
export interface ForYouSettings {
  view(): ForYouSettingsView;
  subscribe(listener: (view: ForYouSettingsView) => void): Unsubscribe;
  /** The settings one consumer ranks with (forYouSettings of the engine on the live settings). */
  settingsFor(consumer: ForYouConsumer): FeedSettings;
  setKnobs(change: (k: ForYouKnobs) => ForYouKnobs): void;
  setHome(content: HomeForYouContent): void;
  /** Pause or resume learning; resume counts what was saved meanwhile (D77). */
  setPaused(paused: boolean): void;
  reset(): void;
  showHidden(keys: ReadonlyArray<string> | "all"): void;
}
/** Built (FY-01 settings.ts). createForYouSettings(store: UserStore, platform: Platform): ForYouSettings (the built
 *  object also has the named operations of settings.ts `ForYouSettingsOps`: to be declared here by the next batch). */
export { createForYouSettings } from "./settings";
/** Built (FY-01 edits.ts). The For you state edit kinds (foryou_state_edits.dart forYouEditFromData), passed to
 *  createUserStore together with the Feed's kinds. */
export { forYouEditKinds } from "./edits";

// ---------------------------------------------------------------------------------------------------------------------
// Folds (FY-06: foryou_folds.dart, D77, D85.5): a card folded in place on every list that shows it.
// ---------------------------------------------------------------------------------------------------------------------

export type FoldSurface = "home" | "feed" | "reels" | "pager";
export interface CardFold {
  readonly key: string;
  /** Strings-table key of the fold's text. */
  readonly textKey: string;
  readonly undo: (() => void) | null;
  readonly surface: FoldSurface | null;
}
export interface ForYouFolds {
  foldOf(key: string): CardFold | null;
  fold(fold: CardFold): void;
  unfold(key: string): void;
  foldAll(folds: ReadonlyArray<CardFold>): void;
  unfoldAll(keys: ReadonlyArray<string>): void;
  /** A surface left and entered again, or refreshed: its folds go (D85.5). */
  surfaceReset(surface: FoldSurface): void;
  subscribe(listener: () => void): Unsubscribe;
}
export function createForYouFolds(): ForYouFolds {
  return notBuilt("FY-06");
}
