/**
 * Interface file of Home (W0-TYPES-B): rows as chips from Stash's front-page configuration, the controller and the
 * per-chip lists, the saved page (snapshot), the first-load line, the For you shelf placement (a pure function with its
 * own types), the customize editor's operations, and where a click on an item leads. Types and signatures only; every
 * body throws `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   HM-01 (built, re-exported; interface batch 5): src/home/rows.ts (FrontPageRow parsing, resolveHomeRows, frontPageContentOf, uiWithFrontPageContent, the
 *           editor operations, PREMADE_ROWS, defaultFrontPageContent), controller.ts (createHomeController),
 *           lists.ts (HomeList, createHomeRowList, createHomeForYouList), snapshot.ts (HomeSnapshotStore).
 *   HM-04A (built, re-exported): src/home/shelfLayout.ts (layoutForYou, shelfBandFor, shelfTakeCount, shelfEveryFor,
 *          gridColumnsFor, FOR_YOU_SHELF_BANDS, FOR_YOU_SHELF_RULES).
 *   HM-03:  src/home/itemOpen.ts (itemOpenTarget, itemHref).
 *   HM-05:  first-load line view (reads FirstLoadLine; computed by firstLoadLineOf, HM-01's controller.ts).
 *   HM-06:  src/home/FrontPageEditor.tsx (calls the editor operations and HomeController.saveRows).
 *   HM-07:  src/home/menus.ts (homeCardMenu: the rows of the card menus; no "Play next" / "Add to queue": not built).
 *   IN-03:  src/home/urlState.ts (?chip=<row>).
 * Called by: HM-02..HM-08L, SR-02 (the search results page shows scenes with Home's scene card and itemOpenTarget),
 *   IN-02 (re-tap to top), T-HM-*.
 * Mirrors: app lib/features/home/domain/home_rows.dart, foryou_shelves.dart; home/state/home_controller.dart,
 *   home_lists.dart, home_snapshot.dart, first_load_line.dart, home_retap.dart; home/ui/item_open.dart;
 *   browse/domain/front_page.dart (FrontPageParser); research inv-home.md; DATA-CONTRACT rule 2 (the ui map is read,
 *   changed and written whole); BACKEND-CONTRACT 6.0 (home_prefs.last_chip; the saved page stays in the browser).
 *
 * RULES (binding; a type cannot say them):
 * H1  Rows are Stash's own `configuration.ui.frontPageContent` (any letter case of the key). Saving the editor is
 *     StashData.updateUiMap(ui => uiWithFrontPageContent(ui, content)): read whole, change the copy, write whole
 *     (core rule R6). Unknown row types are kept and written back unchanged (never dropped).
 * H2  For you is always the first chip ("foryou", not a stored row); then one chip per resolved row, in stored order;
 *     then Customize once the rows are read (C-H09). A row whose saved filter is gone is not shown, and the editor
 *     drops it only when the user saves (editableContent).
 * H3  The selected chip is home_prefs.last_chip (a PrefsEditEntry); the address ?chip= wins when present (IN-03).
 * H4  The saved page (24 cards of For you, home_snapshot.dart) is a per-device paint cache in Platform.kv, never a
 *     store document (BACKEND-CONTRACT 6.0).
 * H5  layoutForYou is pure and depends only on (kinds, columns, firstPage, complete, band): a longer list only adds
 *     rows at its end; cards dropped from memory are laid out from their kind alone. HM-04A's reference-style test
 *     compares it with recorded results of the app's foryou_shelves.dart.
 * H6  One opening rule (PLAN A5, B16): a scene on Home opens Stash's scene page (a real link: middle click opens a new
 *     tab); a gallery opens Stash's lightbox in place; a performer, studio, tag, group or marker opens Stash's page of
 *     it. Only the Feed opens the plugin's pager (feed/api.ts).
 * H7  Controller and list methods resolve void and put a failure into their state (core S2); only saveRows resolves a
 *     Result, because the editor needs the content the server now holds.
 * H8  Rule R9: the controller subscribes to `online`; when it turns online while the rows or the selected list are in
 *     "error", it retries them once. Home holds no PlayTracker (previews only), so it does not subscribe to
 *     Platform.lifecycle; the preview pool stops on "hidden" itself (PL-02).
 * H9  Data actions are Stash tasks (scope correction 1 item 6): Home starts none; it reads IndexView for the first-load
 *     line (firstLoadLineOf) and shows only the in-screen notices of shell/api.ts ScreenNotice.
 */

import type { FeedItem, ItemKey, LibraryIndex, Platform, PrefsEditEntry, RequestOptions, Result, SharedLikes,
  StashData, ToastyError, Unsubscribe, UserStore, IndexView, Online, BackendErrorCode, HomePrefsDoc } from "../core/api";
import type { JsonMap, SceneCardFields, GalleryCardFields, ImageCardFields, PerformerCardFields, StudioCardFields,
  TagCardFields, GroupCardFields, SceneMarkerCardFields } from "../core/contract";
import type { ForYouFolds, ForYouService, ForYouSettings } from "../foryou/api";
import type { FilterEntity, FindFilter, ObjectFilter, SavedFilter, SortSpec } from "../filters/api";
import type { HomeSortPick } from "./sortCatalog";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Items (what Home rows and search list): one union, one card per kind
// =====================================================================================================================

/** browse/model/browse_kind.dart BrowseKind. */
export type BrowseKind = "scene" | "gallery" | "image" | "performer" | "studio" | "tag" | "group" | "marker";
export type BrowseItem =
  | { readonly kind: "scene"; readonly id: string; readonly card: SceneCardFields }
  | { readonly kind: "gallery"; readonly id: string; readonly card: GalleryCardFields }
  | { readonly kind: "image"; readonly id: string; readonly card: ImageCardFields }
  | { readonly kind: "performer"; readonly id: string; readonly card: PerformerCardFields }
  | { readonly kind: "studio"; readonly id: string; readonly card: StudioCardFields }
  | { readonly kind: "tag"; readonly id: string; readonly card: TagCardFields }
  | { readonly kind: "group"; readonly id: string; readonly card: GroupCardFields }
  | { readonly kind: "marker"; readonly id: string; readonly card: SceneMarkerCardFields };
/** Built (HM-01 lists.ts; interface batch 5 item 1):
 *  browseItemKey(item: BrowseItem): string, the "scene-12" style key of an item (same form as ItemKey for scenes and
 *    galleries);
 *  browseItemOfFeedItem(item: FeedItem): BrowseItem, a For you item (scene or gallery) as a BrowseItem. */
export { browseItemKey, browseItemOfFeedItem } from "./lists";

/** Where a click on an item leads (H6). */
export type ItemOpenTarget =
  /** Stash's own page; `href` is a real link under the page's base (DATA-CONTRACT rule 1). */
  | { readonly kind: "stash_page"; readonly href: string }
  /** The plugin's watch page (src/watch/address.ts): a scene card or a marker card of ours. `poster`: the card's picture
   *  (passed in the location state so the poster shows at once), or null. */
  | { readonly kind: "watch_page"; readonly href: string; readonly poster: string | null }
  /** Stash's lightbox in place (PluginApi.hooks.useGalleryLightbox / useLightbox). */
  | { readonly kind: "lightbox"; readonly galleryId: string | null; readonly imageId: string | null }
  /** Only from the Feed (feed/api.ts openFeedPager). */
  | { readonly kind: "plugin_pager"; readonly href: string };
export type OpenOrigin = "home" | "search" | "reels_details" | "feed";
/** Built (HM-03 itemOpen.ts; re-exported by HM-08): itemOpenTarget(item: BrowseItem, origin: OpenOrigin, baseHref?):
 *  ItemOpenTarget, where a click on `item` leads (H6); stashHref(kind: BrowseKind, id: string, baseHref?): string,
 *  Stash's page address of an entity (performer, studio, tag, group, scene, gallery, image; a marker gives Stash's
 *  markers list). `baseHref` defaults to document.baseURI. */
export { itemOpenTarget, stashHref } from "./itemOpen";

// =====================================================================================================================
// Rows from the front-page configuration (front_page.dart, home_rows.dart)
// =====================================================================================================================

export type HomeRowMessage = "recentlyAdded" | "recentlyReleased" | "other";
/** front_page.dart FrontPageRow; `raw` is the stored JSON (kept, H1). */
export type FrontPageRow =
  | { readonly type: "custom"; readonly raw: JsonMap; readonly messageId: string; readonly objectsLabel: string;
      readonly entity: FilterEntity; readonly sort: SortSpec }
  | { readonly type: "saved"; readonly raw: JsonMap; readonly savedFilterId: string }
  | { readonly type: "unsupported"; readonly raw: JsonMap; readonly reason: string }
  | { readonly type: "invalid"; readonly raw: JsonMap; readonly reason: string };
/** Built (HM-01 rows.ts):
 *  parseFrontPageContent(content: ReadonlyArray<unknown>, kit?): ReadonlyArray<FrontPageRow>;
 *  frontPageContentOf(ui: JsonMap): ReadonlyArray<JsonMap>, the stored rows of the ui map (copies); the default content
 *    when the key is absent;
 *  uiWithFrontPageContent(ui: JsonMap, content): JsonMap, a copy of the whole ui map with frontPageContent replaced (any
 *    existing letter case of the key replaced). H1.
 *  The optional trailing `kit` (rows.ts HomeFilterKit) of these and of resolveHomeRows, editorRowsOf,
 *  createHomeController and createHomeRowList is the seam to the filter functions; callers omit it. */
export { parseFrontPageContent, frontPageContentOf, uiWithFrontPageContent } from "./rows";

/** What one row lists (the Browse query of the app). */
export interface HomeRowQuery {
  readonly kind: BrowseKind;
  readonly filter: ObjectFilter | null;
  readonly find: FindFilter;
}
/** home_rows.dart HomeRowSpec. */
export interface HomeRowSpec {
  /** Position in frontPageContent. */
  readonly index: number;
  readonly query: HomeRowQuery;
  readonly message: HomeRowMessage;
  /** Saved filter name or a custom row's own title; null: the chip label comes from message and kind. */
  readonly name: string | null;
  /** Identity of the row's content: kind, criteria, text and sort (a random sort's seed included). */
  readonly key: string;
}
/** Built (HM-01 rows.ts): resolveHomeRows(content, savedFilters, nextSeed: (limit: number) => number, kit?):
 *  ReadonlyArray<HomeRowSpec>, the rows that can be listed, in order; a random sort gets a seed from nextSeed. */
export { resolveHomeRows } from "./rows";

/** A chip of the chip row (H2). Labels are made by the chip bar from these fields (strings table). */
export type HomeChip =
  | { readonly kind: "foryou"; readonly id: "foryou" }
  | { readonly kind: "row"; readonly id: string; readonly row: HomeRowSpec }
  | { readonly kind: "customize"; readonly id: "customize" };
/** Built (HM-01 rows.ts): homeChipsOf(rows: ReadonlyArray<HomeRowSpec>, rowsReady: boolean): ReadonlyArray<HomeChip>. */
export { homeChipsOf } from "./rows";

// ---- the customize editor's operations (HM-06 calls; HM-01 rows.ts implements). All return new arrays. ------------

export type PremadeRow = { readonly kind: BrowseKind; readonly message: "recentlyAdded" | "recentlyReleased" };
/** Built (HM-01 rows.ts):
 *  PREMADE_ROWS: ReadonlyArray<PremadeRow>, the 10 built-in rows of "Add a row" (home_rows.dart premadeRows, in order);
 *  defaultFrontPageContent(): ReadonlyArray<JsonMap>;
 *  premadeRowJson(row: PremadeRow): JsonMap;
 *  savedFilterRowJson(savedFilterId: string): JsonMap, `{__typename: "SavedFilter", savedFilterId}` (the id as a number
 *    when it is one, as Stash writes it);
 *  savedFilterIdOfRow(row: JsonMap): string | null;
 *  editableContent(content, savedFilters): ReadonlyArray<JsonMap>, the content the editor opens with: rows whose saved
 *    filter is gone are left out (H2);
 *  moveRow(content, from, to), removeRow(content, index), appendRow(content, row): ReadonlyArray<JsonMap>;
 *  sameContent(a, b): boolean, jsonEncode equality (Save is disabled while unchanged). */
export { PREMADE_ROWS, defaultFrontPageContent, premadeRowJson, savedFilterRowJson, savedFilterIdOfRow, editableContent,
  moveRow, removeRow, appendRow, sameContent } from "./rows";
/** One editor row as C-H34 shows it (title text decided by the editor from these fields). */
export interface EditorRowView {
  readonly index: number;
  readonly variant: "builtIn" | "savedFilter" | "customTitle" | "unsupported";
  readonly kind: BrowseKind | null;
  readonly name: string | null;
  readonly message: HomeRowMessage | null;
}
/** Built (HM-01 rows.ts): editorRowsOf(content, savedFilters, kit?): ReadonlyArray<EditorRowView>. */
export { editorRowsOf } from "./rows";

// =====================================================================================================================
// Controller and lists (home_controller.dart, home_lists.dart)
// =====================================================================================================================

export type HomePhase = "loading" | "ready" | "error";
export interface HomeState {
  readonly phase: HomePhase;
  /** frontPageContent as stored (unknown row types kept). */
  readonly content: ReadonlyArray<JsonMap>;
  readonly savedFilters: ReadonlyArray<SavedFilter>;
  readonly rows: ReadonlyArray<HomeRowSpec>;
  readonly chips: ReadonlyArray<HomeChip>;
  readonly selectedChip: string;
  readonly failure: ToastyError | null;
  /** The editor's save is running. */
  readonly saving: boolean;
  /** Home chip sort (decision page 2026-11-17): the picks the Sort control shows, by chip id (a chip with no pick uses its row's
   *  stored sort). Present on every state the controller makes. */
  readonly sortPicks?: ReadonlyMap<string, HomeSortPick>;
  /** The picks the shown lists were built from (they follow sortPicks after the press burst settles, HOME_SORT_SETTLE_MS). */
  readonly sortApplied?: ReadonlyMap<string, HomeSortPick>;
  /** Counts the settles that changed a list's sort; a screen that keeps a list in a memo reads the controller's list again when it changes. */
  readonly sortRev?: number;
}
export interface HomeController {
  state(): HomeState;
  subscribe(listener: (s: HomeState) => void): Unsubscribe;
  /** Rows and saved filters (FrontPageUi, FindSavedFilters). H7: a failure goes into state().failure. */
  load(opts?: RequestOptions): Promise<void>;
  /** The Refresh button (C-W11): rows again, and the selected list. H7. */
  refresh(opts?: RequestOptions): Promise<void>;
  /** The editor's Save (H1). Resolves with the content as the server now holds it (the Undo toast keeps the old). */
  saveRows(content: ReadonlyArray<JsonMap>, opts?: RequestOptions): Promise<Result<ReadonlyArray<JsonMap>>>;
  /** H3: home_prefs.last_chip. */
  selectChip(id: string): void;
  /** The list of a chip (created on first use, kept while Home is shown). */
  list(chipId: string): HomeList | null;
  /** Re-tap of the current navigation item: back to the top (home_retap.dart). */
  retap(): void;
  subscribeRetap(listener: () => void): Unsubscribe;
  /** Also unsubscribes from Online (H8). */
  dispose(): void;
}
export interface HomeControllerDeps {
  readonly platform: Platform;
  /** H8 (rule R9). */
  readonly online: Online;
  readonly stash: StashData;
  readonly store: UserStore;
  readonly index: LibraryIndex;
  readonly forYou: ForYouService;
  readonly likes: SharedLikes;
  readonly folds: ForYouFolds;
  /** For you re-ranks when its settings change (H-121; ForYouSettings.subscribe, `revision`). Optional only until
   *  FY-01 is built and the assembly passes it; without it the re-rank on a settings change is not wired (batch 5
   *  item 4). */
  readonly settings?: ForYouSettings;
}
/** Built (HM-01 controller.ts): createHomeController(deps: HomeControllerDeps, kit?): HomeController. */
export { createHomeController } from "./controller";
/** Review B-5: the one resolver of home_prefs (every key resolved; nobody picks their own default). */
export interface HomePrefs {
  /** The last selected chip id; null = For you. */
  readonly lastChip: string | null;
}
/** Built (HM-01 controller.ts): readHomePrefs(doc: HomePrefsDoc): HomePrefs; homeChipEdit(chipId, ids: { id; at }):
 *  PrefsEditEntry & { doc: "home_prefs" }, the edit that stores the selected chip (H3). */
export { readHomePrefs, homeChipEdit } from "./controller";

/** HOME_PAGE_SIZE: cards per Home page (home_lists.dart homePageSize, 20; For you asks ForYouService for this many).
 *  HOME_SNAPSHOT_CARDS: cards of the saved page (24, H4). Declared in the leaf ./constants (seam S1, batch 5 item 5). */
export { HOME_PAGE_SIZE, HOME_SNAPSHOT_CARDS } from "./constants";
export type HomeListPhase = "loading" | "ready" | "empty" | "error";
/** home_lists.dart HomeListState. */
export interface HomeListState {
  readonly phase: HomeListPhase;
  /** Cards in memory: positions head .. head + items.length - 1. */
  readonly items: ReadonlyArray<BrowseItem>;
  /** Positions before items whose cards were dropped (B2-4). */
  readonly head: number;
  /** Kind at every position, dropped ones included (the shelf layout's input, H5). */
  readonly kinds: ReadonlyArray<BrowseKind>;
  /** Saved positions laid out as a finished page. */
  readonly savedPrefix: number;
  /** Server total (row lists; the position counter C-H30); null for For you. */
  readonly total: number | null;
  readonly query: HomeRowQuery | null;
  readonly failure: ToastyError | null;
  readonly loadingMore: boolean;
  readonly moreFailure: ToastyError | null;
  readonly exhausted: boolean;
  readonly generation: number;
  readonly keepScroll: boolean;
  /** For you: the latest page was a plain pick (C-H08 "not personalized yet"). */
  readonly plain: boolean;
  /** D145 (home_lists.dart:94-97): the buffered ranking can append fewer cards than a page; this size is frozen so
   *  later pages cannot regroup the saved prefix's shelves. The For you layout's `firstPage` for the part after the
   *  saved prefix (C-H16 "saved prefix kept in place"). Row lists: HOME_PAGE_SIZE. */
  readonly savedAppendPageSize: number;
  /** For you, still loading: the device was checked and holds no saved page (the cold-start loading look). */
  readonly savedChecked: boolean;
}
export interface HomeList {
  state(): HomeListState;
  subscribe(listener: (s: HomeListState) => void): Unsubscribe;
  /** First page (For you: the saved page painted first, H4). */
  start(): void;
  loadMore(): Promise<void>;
  retry(): Promise<void>;
  /** H7: a failure goes into state().failure (or moreFailure). */
  refresh(opts?: { keepPosition?: boolean }): Promise<void>;
  /** Item keys shown so far (For you: what the session records as shown; the `avoid` filter itself is pager-only). */
  shownKeys(): ReadonlySet<string>;
  /** Reads a dropped page again when a placeholder of the dropped head scrolls into view (C-H16 "dropped slot"; a row
   *  list reads it from the server, For you lays dropped positions out from their kind, H5). H7. */
  reviveHead(): Promise<void>;
  dispose(): void;
}
/** Built (HM-01 lists.ts): createHomeRowList(row: HomeRowSpec, deps: HomeControllerDeps, kit?): HomeList;
 *  createHomeForYouList(deps: HomeControllerDeps, snapshot: HomeSnapshotStore): HomeList. */
export { createHomeRowList, createHomeForYouList } from "./lists";

/** home_snapshot.dart: the per-device saved page of For you (H4). */
export interface HomeSnapshot {
  readonly savedAt: number;
  readonly items: ReadonlyArray<BrowseItem>;
}
export interface HomeSnapshotStore {
  read(): HomeSnapshot | null;
  write(items: ReadonlyArray<BrowseItem>): void;
  clear(): void;
}
/** Built (HM-01 snapshot.ts): createHomeSnapshotStore(platform: Platform): HomeSnapshotStore (browser storage key
 *  `toasty.home.foryou`). HOME_SNAPSHOT_CARDS: see HOME_PAGE_SIZE above. */
export { createHomeSnapshotStore } from "./snapshot";

// ---- first-load line (first_load_line.dart; C-H07) ------------------------------------------------------------------

/** first_load_line.dart (C-H07), from IndexView. One state; when several hold, the first of this order wins:
 *  building (status.phase "building", or the lease held during a build: true information, also for a Tasks-page build),
 *  queued (buildRun "queued"), notBuilt (index empty, and buildRun is "result" with ok false, "ended_without_result" or
 *  "stopped", or status.build_error_code is set), ready (the 5 s after the copy became complete), hidden.
 *  `failed` is worded from `code` (never from a raw `message` or `build_error`). Automatic building starts again at the
 *  next opening of a screen. */
import type { FirstLoadLine } from "../core/firstLoadLine";
export type { FirstLoadLine };
/** Built (HM-01 controller.ts): firstLoadLineOf(view: IndexView, previous: FirstLoadLine | null): FirstLoadLine. */
export { firstLoadLineOf } from "./controller";

// =====================================================================================================================
// The For you shelf placement (HM-04A shelfLayout.ts; foryou_shelves.dart, D45.2, D203, D208). Pure (H5).
// =====================================================================================================================

/** One entry of the For you list: a row of cards or a Photo sets shelf; `positions` index the list. */
export type ForYouRow =
  | { readonly type: "cards"; readonly positions: ReadonlyArray<number> }
  | { readonly type: "shelf"; readonly positions: ReadonlyArray<number>; readonly first: boolean };
/** ForYouShelfBand: sets per shelf, min..max. */
export interface ForYouShelfBand {
  readonly min: number;
  readonly max: number;
}
/** Built (HM-04A shelfLayout.ts; one copy of the constants there):
 *  FOR_YOU_SHELF_BANDS, the app's bands: phone 3-6, tablet portrait 4-7, tablet landscape 5-9;
 *  FOR_YOU_SHELF_RULES, the ForYouShelfRules constants;
 *  shelfBandFor(widthPx, heightPx): ForYouShelfBand, the band for the content area's size (desktop: HM-04A states which
 *    of the app's bands each width takes, with the card grid's 320 px minimum width (token --ts-grid-min-card) and 5
 *    columns at most, round-4 ruling "Grid");
 *  shelfTakeCount(band, queued): number, ForYouShelfBand.takeCount: sets of `queued` that go into the next shelf;
 *  shelfEveryFor(columns): number, ForYouShelfRules.everyFor: scenes between shelves for a grid of `columns`;
 *  layoutForYou(input: ForYouLayoutInput): ReadonlyArray<ForYouRow>;
 *  gridColumnsFor(contentWidthPx): number, the card grid's columns for a content width: 320 px minimum card width
 *    (token --ts-grid-min-card), at most 5 (round-4 ruling "Grid"). */
export { FOR_YOU_SHELF_BANDS, FOR_YOU_SHELF_RULES, shelfBandFor, shelfTakeCount, shelfEveryFor, layoutForYou, gridColumnsFor } from "./shelfLayout";
export interface ForYouLayoutInput {
  /** Kind of every position; "gallery" goes to shelves, everything else to card rows. */
  readonly kinds: ReadonlyArray<BrowseKind>;
  readonly columns: number;
  /** Size of the list's first page. */
  readonly firstPage: number;
  /** The list ended: what is still queued is shown. */
  readonly complete: boolean;
  readonly band: ForYouShelfBand;
}

// =====================================================================================================================
// Card menus (HM-07 menus.ts; C-H39). "Play next" and "Add to queue" are not built (settled decision).
// =====================================================================================================================

export type HomeMenuAction =
  | "openPage" | "details" | "moreLikeThis" | "lessLikeThis" | "neverShow";
// ON HOLD: owner decision, scope correction 1 item 12 ("save", "saveTo")
export function homeCardMenu(item: BrowseItem, opts: { readonly forYou: boolean }): ReadonlyArray<HomeMenuAction> {
  return notBuilt("HM-07");
}

/** IN-03 urlState.ts: Home's address state (`/` and /plugins/toasty/home, both with ?chip=<row id>; review ruling Q-B4). */
export interface HomeRouteState {
  readonly chip: string | null;
}

