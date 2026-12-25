/**
 * Interface file of search (W0-TYPES-B), as scope correction 1 item 10 leaves it: the search field in the top strip
 * and ONE results page that lists matching videos (scenes) with Home's scene card, plus a row of links to Stash's own
 * list pages of the other kinds with the query filled in. All of it is built: the query logic (SR-01), the field (SR-02) and the page (SR-03, SR-04).
 *
 * Built later (REFINE-E 6): the suggestion panel (SG-01, earlier searches on an empty focused field too) and the page before typing
 * (Discover.tsx: recent searches, "Search in", your performers, top tags). Still not built (scope correction 1 item 10): the names
 * band, grouped sections and the top result card.
 *
 * Implemented by (piece: file):
 *   SR-01: src/search/state.ts (pure rules: constants, address, ranking, scene filters), source.ts (createSearchSource),
 *          controller.ts (createSearchController). This file holds the types and re-exports the values.
 * Called by: SR-02 (the field in the top strip, mounted by SH-04), SR-03 (the results page: frame, states, the links
 *   row, the scene grid with Home's card), SR-INT, IN-03 (the address), T-SR-*.
 * Mirrors: app lib/features/search/state/search_controller.dart (submit and paging; the name-to-scenes union);
 *   domain/search_rank.dart; DATA-CONTRACT "Search (item 10)" (FindScenesCards with q, CountScenes; the link form
 *   `<Stash base>/<kind>?q=<encodeURIComponent(term)>`).
 *
 * RULES (binding; a type cannot say them):
 * S1  Reads only through StashData's gql client: FindScenesCards (+ CountScenes for the total) for scenes, Find<Kind>Cards
 *     with q for the four name kinds. Nothing runs while typing: the search runs on submit (Enter) only.
 * S2  Nothing is stored: no search history, no recent scenes.
 * S3  Every read takes an AbortSignal; a newer search aborts the older reads and a late answer is dropped by generation.
 * S4  A result opens as Home's items do (home/api.ts itemOpenTarget, origin "search": the plugin's watch page, a real
 *     link). The links row opens Stash's own list pages (stashListHref); they are plain links, nothing of ours runs
 *     on Stash's pages (scope correction 1 item 14).
 * S5  Controller methods resolve void and put a failure into the state (core S2). Rule R9: the controller subscribes to
 *     `online`; when it turns online, what failed because the server was unreachable (first page, load-more, a name read,
 *     the union read) reloads once.
 * S6  SR-02 imports from this file only what the field needs (searchHref, searchRouteOf); nothing of this file may import
 *     a value from core/api.ts.
 * S7  Scenes are ordered newest first (date desc), as the app's search (search_rank.dart:97), not by server rank.
 * S8  Fewer than SEARCH_MIN_CHARS (2) characters after trimming run nothing and clear the results (state.tooShort tells the
 *     page why it is empty).
 * S9  A performer's, studio's, tag's or group's NAME finds their scenes (G-SHELL-004): the scenes shown are the union of
 *     the scenes whose title has the words and the scenes linked to the best-matching name (state.top).
 */

import type { Online, Platform, RequestOptions, Result, StashData, ToastyError, Unsubscribe } from "../core/api";
import type { BrowseItem } from "../home/api";
import type { SearchLinkKind } from "./state";
import type { SearchSortPick } from "./sort";

export type { SearchSortPick } from "./sort";

export { SEARCH_PAGE_SIZE, SEARCH_TOP_SCENES_SHOWN, SEARCH_MIN_CHARS, SEARCH_STALL_MS, SEARCH_LINK_KINDS, SEARCH_ENTITY_KINDS } from "./state";
export type { SearchLinkKind } from "./state";

// =====================================================================================================================
// The address (B16): /plugins/toasty/search?q=<text>
// =====================================================================================================================

export interface SearchRoute {
  /** Trimmed; "" = nothing searched yet (the page shows its empty state). */
  readonly q: string;
  /** The page's Sort pick (the address's `sort`, `dir`, `seed`: src/search/sort.ts); absent = newest first. */
  readonly sort?: SearchSortPick;
}
/**
 * Built (state.ts), re-exported here:
 *  searchRouteOf(search: string): SearchRoute  reads the address's query string (`location.search`, a bare query, or a whole
 *    href); trimmed; no `q` gives "".
 *  searchHref(route: SearchRoute, baseHref?: string): string  the page's address under /plugins/toasty/search (TOASTY_ROUTES.search),
 *    under the page's base (`baseHref` defaults to document.baseURI); path + query, same origin.
 *  stashListHref(kind: SearchLinkKind, q: string, baseHref?: string): string  (S4) Stash's own list page of a kind with the query:
 *    `<base>performers?q=<encodeURIComponent(q)>`; markers are `<base>scenes/markers?q=...`.
 *  searchLongEnough(text: string): boolean  at least SEARCH_MIN_CHARS characters after trimming.
 */
export { searchRouteOf, searchHref, stashListHref, searchLongEnough } from "./state";

// =====================================================================================================================
// State
// =====================================================================================================================

export type SearchScene = BrowseItem & { readonly kind: "scene" };
/** One page of scenes and the server's count (null when not read). */
export interface SearchPage {
  readonly items: ReadonlyArray<SearchScene>;
  readonly total: number | null;
}
/** The kinds whose names are looked up for the name-to-scenes union. */
export type SearchEntityKind = "performer" | "studio" | "tag" | "group";
/** A name read from Stash (only what search needs). */
export interface SearchEntity {
  readonly kind: SearchEntityKind;
  readonly id: string;
  readonly name: string;
  /** Stage 2 (the top result card and the names band): the picture's path as Stash sent it (the page makes the address) and the scenes it has. */
  readonly imagePath?: string | null;
  readonly sceneCount?: number;
}
/** The names band (stage 2; search_results.dart:157-169): the other matching names, each kind ranked by the words, the top result left out. */
export interface SearchNames {
  readonly performers: ReadonlyArray<SearchEntity>;
  /** Studios, then groups, then tags. */
  readonly others: ReadonlyArray<SearchEntity>;
  /** The performers read came back full (SEARCH_NAME_READ_SIZE): there may be more, so the band links to the whole list. */
  readonly performersFull: boolean;
}
/** A read that can fail and be retried on its own: a name read, "union" (the matched name's scenes) or "text" (the scenes whose title has the words). */
export type SearchReadKind = SearchEntityKind | "union" | "text";
export type SearchPhase = "idle" | "loading" | "ready" | "empty" | "error";
export interface SearchState {
  /** The text the results are for (trimmed); "" = no search ("idle"). */
  readonly query: string;
  readonly phase: SearchPhase;
  /** Scenes, newest first (S7). */
  readonly items: ReadonlyArray<SearchScene>;
  readonly total: number | null;
  readonly loadingMore: boolean;
  /** The first page has been loading for 4 s or more: the stalled line (C-SE39) shows above the skeleton. */
  readonly stalled: boolean;
  readonly exhausted: boolean;
  /** The first page failed (the error block). */
  readonly failure: ToastyError | null;
  readonly moreFailure: ToastyError | null;
  /** The name whose scenes are in `items` besides the title matches ("Scenes with X"); null when none matched or its read
   *  failed. */
  readonly top: SearchEntity | null;
  /** Reads that failed and keep their own retry (retry(kind)); empty when none. */
  readonly failedKinds: ReadonlyArray<SearchReadKind>;
  /** The route's words are shorter than SEARCH_MIN_CHARS (S8): nothing ran; phase is "idle". */
  readonly tooShort: boolean;
  /** The order `items` are in (default newest first). */
  readonly sort: SearchSortPick;
  /** A new order was asked for and its first page is on its way: `items` are still the old order. */
  readonly reordering: boolean;
  /** The names band: the other names the four name reads found (empty while loading and in the error phase). */
  readonly names: SearchNames;
  /** "Scenes with X" (the app's top.page): the top name's OWN scenes only, the first SEARCH_TOP_SCENES_SHOWN of them in the page's order; empty
   *  without a top name or when it has none. `items` are the text matches (the app's "Scenes" section), without these. */
  readonly topScenes: ReadonlyArray<SearchScene>;
  /** The count of the top name's own scenes (the card's count and "All N"); null when not read. */
  readonly topTotal: number | null;
}

// =====================================================================================================================
// Reads (S1, S3)
// =====================================================================================================================

/** What a scene read may add: `withTotal` reads CountScenes too; `sort` is the page's Sort pick (default newest first); `perPage` the
 *  page size (default SEARCH_PAGE_SIZE; the watch page's Up next reads its own size). */
export type SearchSceneReadOptions = RequestOptions & { readonly withTotal?: boolean; readonly sort?: SearchSortPick; readonly perPage?: number };

export interface SearchSource {
  /** FindScenesCards with q (page from 1, SEARCH_PAGE_SIZE, newest first unless `sort`); `withTotal` also reads CountScenes. */
  scenes(q: string, page: number, opts?: SearchSceneReadOptions): Promise<Result<SearchPage>>;
  /** The name's own scenes ("Scenes with X", search_rank.dart searchScenesWith): the scenes linked to `entity` only (`q` is not used: the text
   *  matches are the `scenes` read), newest first unless `sort`. */
  scenesOf(q: string, entity: SearchEntity, page: number, opts?: SearchSceneReadOptions): Promise<Result<SearchPage>>;
  /** NEW in SR-01: up to 8 names of one kind matching q (the server's q), most scenes first. */
  entities(kind: SearchEntityKind, q: string, opts?: RequestOptions): Promise<Result<ReadonlyArray<SearchEntity>>>;
}
/** Built (source.ts): createSearchSource(stash: StashData): SearchSource. */
export { createSearchSource } from "./source";

// =====================================================================================================================
// The controller
// =====================================================================================================================

export interface SearchController {
  state(): SearchState;
  subscribe(listener: (s: SearchState) => void): Unsubscribe;
  /** The field's Enter: navigates to searchHref({ q: text.trim() }) (a history entry); an empty text does nothing. A text
   *  shorter than the minimum still navigates: the page then shows `tooShort` (the address stays the truth). */
  submit(text: string): void;
  /** The address changed (submit, Back, reload, a link): the state follows the route and the first page is read. Resolves when
   *  the first answer is shown (or the search was replaced). The same words again keep what is shown unless it failed, or unless
   *  `fresh` (the arrival is a NEW search: Enter, a link): then the words are read again. Back / Forward are not fresh. */
  applyRoute(route: SearchRoute, opts?: { readonly fresh?: boolean }): Promise<void>;
  /** The list reached its end. */
  loadMore(): Promise<void>;
  /** The error block's Retry (or the load-more failure's). CHANGED in SR-01: with a `kind`, retries only that read; without,
   *  everything that failed. */
  retry(kind?: SearchReadKind): Promise<void>;
  /** The results page is left: aborts the running reads, drops the Online subscription (applyRoute starts it again), keeps a
   *  shown list for Back. Words whose read was aborted are forgotten (a return reads them again). */
  pause(): void;
  /** Aborts reads, unsubscribes from Online. */
  dispose(): void;
}
/** Built (controller.ts): createSearchController(deps: { platform: Platform; source: SearchSource; online: Online;
 *  navigate: (href: string) => void }): SearchController. SEARCH_IDLE_STATE is the state before any search. */
export type SearchControllerDeps = { readonly platform: Platform; readonly source: SearchSource; readonly online: Online;
  readonly navigate: (href: string) => void };
export { createSearchController, SEARCH_IDLE_STATE } from "./controller";
