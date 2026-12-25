/**
 * Interface file of the shell (W0-TYPES-B; review ruling Q-B3: moved here from src/ui/props.ts): the typed route table,
 * the navigation model, the frame's props, the screen notices, the overlay history and list restore (RT-01), the error
 * boundary contract, the key layer and the theme choice. Types and signatures; what is built is re-exported (SH-01
 * routes, SH-02 nav, SH-04's title, RT-01); the rest throw `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   SH-01 (built): src/shell/routeTable.ts (TOASTY_ROUTES, a leaf), routes.ts (routeHref, matchRoute; the build
 *          registers the routes from the screen files, and a unit test compares the build's manifest with
 *          TOASTY_ROUTES), frontPage.ts (Home at "/").
 *   SH-02 (built): src/shell/nav.ts (TOASTY_NAV_ITEMS, readStashNav, navModel; stashSectionLabel not yet), SideNav.tsx,
 *          Drawer.tsx.
 *   SH-04 (built): src/shell/TopStrip.tsx (pageTitleFor, re-exported as pageTitleOf), Logo.tsx, Gear.tsx.
 *   SH-INT: the frame; createScreenNoticeHost's one instance per screen mount.
 *   RT-01 (built): src/core/history.ts (createOverlayHistory), restore.ts (createListRestore): re-exported (seam S1).
 *   IN-04: src/web/ (ScreenBoundary, CrashPage).
 *   WEB-01: src/core/keys.ts (KEY_MAP, keyActionAllowed, createKeyLayer, KEY_RULE_TABLE's checks), mediaSession.ts.
 *   TH-01: src/theme/ (readThemeChoice; the ten looks).
 * Called by: every screen file (routes, notices, history), SH-INT, IN-01, IN-03, UI-04, UI-05, UI-09, RL-04, RL-10..RL-16,
 *   HM-08, FD-14, SR-INT, T-SH-*, T-WEB-*.
 *
 * RULES (binding; a type cannot say them):
 * SH1 Scope (scope correction 1 items 1-9, 11, 14). The plugin draws Home, Feed, Reels (with the Feed's pager), the For
 *     you tuning reached from them, and the search results page. Everything else is Stash's own page with the theme
 *     applied: Settings, the list pages, Stash's Tasks page. Also the plugin's own settings screen (owner 2026-11-19; it
 *     supersedes scope correction 1 items 1, 3 and 4). No "Browse" heading, rail item or sheet.
 * SH2 Navigation (items 7, 8, 11): Home, Reels, Feed (our labels and icons), then Stash's own sections, then Stash's own
 *     entries (Settings, Statistics, Help, Donate, Sign out). Stash's items carry Stash's OWN label and icon, read at
 *     run time from Stash (its message ids through its react-intl and its FontAwesome icons, via PluginApi); never a
 *     key of our strings tables, never an icon of ours. Which items show follows Stash's interface.menuItems ("Menu
 *     items"), in Stash's order; the utility entries keep Stash's order, and Help, Donate and Log out behave exactly as
 *     Stash's own (their targets are Stash's). The side list has two states, open and minimized (minimized leaves
 *     nothing of it on the page; the menu button and the logo stay in the strip); there is no icon rail and no "More"
 *     menu (item 17 and the prototype's review).
 * SH3 Notices (item 14): a notice of ours is shown ONLY inside Home, the Feed (and its pager), Reels and the search
 *     results page. The frame (which also wraps Stash's own pages) has no notice slot; a notice host exists only for a
 *     NoticeScreen (createScreenNoticeHost), so no code path can put one on a Stash page.
 * SH4 Data actions are Stash tasks (item 6): no screen starts a build, verify, import or delete. Screens read the
 *     backend's `status` (lease, last result; core LibraryIndex / IndexView) and show only the notices of ScreenNotice.
 *     The jobs this browser started are found by the identifier descriptions `toasty-stash:<action>` of BACKEND-CONTRACT
 *     1.1 (data layer); nothing in the shell matches job text.
 * SH5 One history entry per overlay (rule B-BACK, RT-01): a sheet, window, menu or the narrow details overlay pushes an
 *     entry when it opens; Back and Escape close the top one only; closing it any other way (X, click outside, a
 *     choice) pops its entry, so Back never re-opens or skips. Focus returns to the element that opened it (or to the
 *     Reels / pager stage).
 */

import type * as React from "react";
import type { Platform, StoreNotice, Unsubscribe } from "../core/api";
import type { JsonMap } from "../core/contract";
import type { FeedFilterMode } from "../engine/api";
import type { FeedSort } from "../feed/api";
import type { ReelsInputAction } from "../reels/types";
import type { ComponentPropsById, IconName, NoticeProps, PressableProps, Text } from "../ui/props";
import type { WebStringKey } from "../core/stringsWeb";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Routes (PLAN B11; review ruling Q-B4)
// =====================================================================================================================

/** The plugin's addresses (SH-01 routeTable.ts, a leaf). Home is Stash's front page "/" (replaced by a patch, SH-01
 *  frontPage.ts, not a registered route) AND the registered /plugins/toasty/home (the same screen). Every other path is
 *  under /plugins/toasty/ (Stash answers /plugin/... with 404). The settings screen is the last two rows (owner 2026-11-19; reverses scope correction 1 item 1). */
export { TOASTY_ROUTES } from "./routeTable";
import type { TOASTY_ROUTES } from "./routeTable";
export type RouteName = keyof typeof TOASTY_ROUTES;
/** A path the build registers (src/screens/<Name>.tsx). A screen file declares its routes as
 *  `export const routes = ["/plugins/toasty/feed"] satisfies ReadonlyArray<ToastyRoutePath>;` : the build's regex reads
 *  the literal array (CONVENTIONS "Screens"), the type check refuses a path that is not in this table. */
export type ToastyRoutePath = Extract<(typeof TOASTY_ROUTES)[RouteName], { registered: true }>["path"];
/** The screen file names (src/screens/<Name>.tsx), one per screen. */
export type ScreenName = NonNullable<(typeof TOASTY_ROUTES)[RouteName]["screen"]>;
/** Query parameters per route (B11), typed. */
export interface RouteQuery {
  readonly home: { readonly chip?: string };
  readonly homePage: { readonly chip?: string };
  readonly feed: { readonly mode?: FeedFilterMode; readonly sort?: FeedSort; readonly filter?: string };
  readonly reels: { readonly sort?: string; readonly filter?: string; readonly at?: string };
  readonly watch: { readonly t?: number; readonly resume?: string; readonly list?: string };
  readonly feedPlay: Record<string, never>;
  readonly forYou: Record<string, never>;
  readonly forYouStyle: Record<string, never>;
  readonly neverShow: Record<string, never>;
  readonly search: { readonly q?: string };
  readonly gallery: { readonly sort?: string; readonly image?: string; readonly list?: string };
  readonly saved: Record<string, never>;
  readonly savedList: Record<string, never>;
  readonly settings: Record<string, never>;
  readonly settingsSection: Record<string, never>;
}
export interface RouteParams {
  readonly home: Record<string, never>;
  readonly homePage: Record<string, never>;
  readonly feed: Record<string, never>;
  readonly reels: Record<string, never>;
  readonly watch: { readonly sceneId: string };
  readonly feedPlay: { readonly sceneId: string };
  readonly forYou: Record<string, never>;
  readonly forYouStyle: { readonly id: string };
  readonly neverShow: Record<string, never>;
  readonly search: Record<string, never>;
  readonly gallery: { readonly galleryId: string };
  readonly saved: Record<string, never>;
  readonly savedList: { readonly id: string };
  readonly settings: Record<string, never>;
  readonly settingsSection: { readonly section: string };
}
/** Built (SH-01 routes.ts). routeHref(name, params, query?): string, the address of a route (under the page's base,
 *  DATA-CONTRACT rule 1); matchRoute(pathname): { name, params } | null, which route a location is (null: a page of
 *  Stash). */
export { routeHref, matchRoute } from "./routes";

// =====================================================================================================================
// Navigation (SH2; C-N02, C-N03, C-N05, C-N06, C-N10, C-N11). No icon rail (C-N04) and no "More" menu: not built.
// =====================================================================================================================

/** The three ported screens, in this order (item 8). */
export type ToastyNavId = "home" | "reels" | "feed" | "saved";
export interface ToastyNavItem {
  readonly kind: "toasty";
  readonly id: ToastyNavId;
  readonly label: Text;
  readonly icon: { readonly filled: IconName; readonly outline: IconName };
  readonly route: "home" | "reels" | "feed" | "saved";
}
/** Built (SH-02 nav.ts): TOASTY_NAV_ITEMS, Home, Reels, Feed with the app's labels and icons. */
export { TOASTY_NAV_ITEMS } from "./nav";
/** Stash's icon as Stash draws it (its FontAwesome icon element), read at run time; never one of ours (item 11). */
export interface StashIcon {
  readonly render: () => React.ReactNode;
}
/** One of Stash's own sections (Scenes, Images, Groups, Markers, Galleries, Performers, Studios, Tags, and any other
 *  Stash shows) or entries (Settings, Statistics, Help, Donate, Sign out), as Stash itself names and orders them. */
export interface StashNavItem {
  readonly kind: "stash";
  /** Stash's own key (its menu item id, e.g. "scenes"; "settings", "stats", "help", "donate", "logout"). */
  readonly id: string;
  readonly group: "section" | "entry";
  /** Stash's own label, in Stash's language, from Stash's own message (SH2): plain text, not a Text of ours. */
  readonly label: string;
  readonly icon: StashIcon;
  /** Stash's own page (a real link under the page's base) or, for Sign out, Stash's own action. */
  readonly target: { readonly href: string } | { readonly onPress: () => void };
}
/** Built (SH-02 nav.ts): readStashNav(stash: unknown, menuItems: ReadonlyArray<string> | null):
 *  ReadonlyArray<StashNavItem>, Stash's sections and entries in Stash's order, hidden ones (interface.menuItems) left
 *  out (`stash` is what SH-02 needs of the page, typed by SH-02 as StashNavEnv); navModel(stash): ReadonlyArray<NavItem>,
 *  ours first, then Stash's sections, then Stash's entries (SH2). */
export { readStashNav, navModel } from "./nav";
export type NavItem = ToastyNavItem | StashNavItem;
/** SH-02 nav.ts: Stash's own label of one of its sections by its id ("performers", "studios", "tags", "galleries",
 *  "images", "groups"), read the same way as the side list's labels, whether or not Menu items shows the section. */
export function stashSectionLabel(stash: unknown, id: string): string {
  return notBuilt("SH-02");
}
/** The side list's two states (item 17): "open" (docked from 1312 px; below it the drawer C-N05 opens over the page) or
 *  "minimized" (nothing of it on the page; the content uses the full width). */
export type SideListState = "open" | "minimized";
/** C-N01 (SH-INT draws the frame; SH-02 the list and the drawer). No notice slot (SH3): the frame also wraps Stash's own
 *  pages. `docked` = window width >= NAV_FORM_DESKTOP_FROM (1312 px, src/core/breakpoints.ts).
 *  Docked: `side` "open" draws the list beside the content, "minimized" draws nothing of it (the content uses the full
 *  width). Not docked: the list is never beside the content and `side` is ignored; `drawerOpen` draws it as the drawer
 *  C-N05 over the page. `side` keeps the last docked choice across a resize (default "open"); `drawerOpen` is false
 *  whenever `docked` is true. The menu button's aria-expanded is `docked ? side === "open" : drawerOpen`. */
export interface ShellFrameProps {
  readonly side: SideListState;
  readonly docked: boolean;
  readonly drawerOpen: boolean;
  readonly items: ReadonlyArray<NavItem>;
  readonly currentId: string | null;
  readonly onMenu: () => void;
  readonly onCloseDrawer: () => void;
  /** Re-press of the current item: back to the top (C-N02, IN-02). Only ours react; Stash's items are links. */
  readonly onReselect: (id: ToastyNavId) => void;
  readonly children: React.ReactNode;
}
/** C-N02 (SH-02): one row of the side list or the drawer (one form: there is no rail). */
export interface NavItemProps extends PressableProps {
  readonly item: NavItem;
  readonly current: boolean;
}
/** The top strip's form (C-N06): "narrow" when the room left for the search field falls below what the field needs,
 *  measured by SH-04 (a state, not a window width); the gear (C-N10) stays in both. */
export type TopStripForm = "full" | "narrow";
/** C-N06, C-N08, C-N10, C-N11 (SH-04): top strip (menu button in the corner, logo right after it), search field,
 *  Stash's utility items, other plugins' entries. No "More" menu. */
export interface TopStripProps {
  readonly form: TopStripForm;
  /** The menu button (C-N06 start): its aria-expanded (ShellFrameProps rule) and aria-controls (SH-02's list id). */
  readonly menu: { readonly expanded: boolean; readonly controls: string };
  /** The logo (C-N08; rows H-005..H-010): a real link to Home; a plain click while Home is shown calls onReselect
   *  (Home's list to its top) instead of navigating. */
  readonly home: { readonly href: string; readonly current: boolean; readonly onReselect: () => void };
  /** The search field (SR-02). Full form: drawn in the strip (`overlay` false). Narrow form: SH-04 draws the search
   *  icon button (C-SE02); its press draws the field across the strip (`overlay` true) until `onLeave` (Escape, the
   *  back arrow, a submit). */
  readonly search: (mode: { readonly overlay: boolean; readonly onLeave: () => void }) => React.ReactNode;
  /** Stash's own New on Stash's list pages only. */
  readonly newButton: { readonly href: string } | null;
  readonly pluginEntries: ReadonlyArray<React.ReactNode>;
  /** C-N10. */
  readonly utility: UtilityItemsProps;
  /** The menu button: opens or minimizes the side list (from 1312 px) or opens the drawer (below). */
  readonly onMenu: () => void;
}
/** C-N10 (SH-04): Stash's own utility items at the end of the strip, as Stash shows them: Stash's entries (StashNavItem
 *  group "entry", Stash's labels, icons, order and targets; Help, Donate and Log out behave as Stash's own), with
 *  Stash's Settings gear spinning while Stash has jobs. */
export interface UtilityItemsProps {
  readonly items: ReadonlyArray<StashNavItem>;
  /** Stash's own job queue is not empty (read as Stash's own bar reads it): the gear spins. */
  readonly jobsRunning: boolean;
  readonly form: TopStripForm;
}
/** Built (SH-04 TopStrip.tsx pageTitleFor). C-N12: pageTitleOf(route: RouteName | null, screen: string | null):
 *  Text | null, the tab title of one of our screens ("<screen> - Toasty Stash"; `screen` is the screen's own name, which
 *  the caller has); null: Stash's own page keeps Stash's title. */
export { pageTitleFor as pageTitleOf } from "./TopStrip";

// =====================================================================================================================
// Screen notices (SH3; C-N13, C-W10 and the in-screen notices of DATA-CONTRACT "Failures and skips")
// =====================================================================================================================

/** The only places a notice of ours can appear. */
export type NoticeScreen = "Home" | "Feed" | "Watch" | "Reels" | "Search";
/** What a screen may tell the user (BACKEND-CONTRACT 5.7 (c), 1.5, 6.5; DATA-CONTRACT "Failures and skips"). */
export type ScreenNotice =
  /** The backend did not answer (BackendState "unavailable"). */
  | { readonly kind: "backend_unavailable" }
  /** The backend is too old for this code (BackendState "old"). */
  | { readonly kind: "backend_old" }
  /** Stash is older than the supported version. */
  | { readonly kind: "stash_too_old"; readonly found: string; readonly minimum: string }
  /** The session ended (401, SessionWatch): reload brings Stash's own login. */
  | { readonly kind: "session_ended" }
  /** A store notice (core StoreNotice: data deleted or reset, moved, newer document or user file, storage full,
   *  changes waiting at 200 user-intent edits, changes not stored (browser storage failed), queue full at 1,000, old changes dropped). The host shows
   *  StoreStatus.notices[0]. Text: STORE_NOTICE_TEXT. */
  | { readonly kind: "store"; readonly notice: StoreNotice }
  /** C-W-DROPPED (BACKEND-CONTRACT 6.7 N4): one per dropped entry (core StoreStatus.dropped); dismissing it calls
   *  UserStore.dismissDropped(editId). Meaning: "one change could not be saved". Text: ENTRY_DROPPED_TEXT. */
  | { readonly kind: "entry_dropped"; readonly editId: string }
  /** The plugin was updated while the tab was open (C-W10). Also the unknown-edit-kind case of BACKEND-CONTRACT 6.7
   *  ("plugin updated, reload"): that is this notice, raised from core StoreStatus.unknownKindWaiting, not a store notice. */
  | { readonly kind: "updated" };
/** Wording keys of the store's notices, referenced only through WebStringKey (a renamed key fails the type check). */
export const STORE_NOTICE_TEXT: { readonly [N in StoreNotice]: WebStringKey } = {
  deleted_elsewhere: "webNoticeDeletedElsewhere",
  changes_not_stored: "webNoticeQueueNotStored",
  data_reset: "webNoticeDataReset",
  moved_to_backend: "webNoticeMoved",
  newer_document: "webNoticeNewerDocument",
  newer_user_file: "webNoticeNewerPlugin",
  storage_full: "webNoticeStorageFull",
  changes_waiting: "webNoticeQueueWaiting",
  queue_full: "webNoticeQueueFull",
  old_changes_dropped: "webNoticeOldChanges",
};
/** C-W-DROPPED's wording key (BACKEND-CONTRACT 6.7: "one change could not be saved"). */
export const ENTRY_DROPPED_TEXT: WebStringKey = "webNoticeDropped";
/** One per screen mount, made by SH-INT for a NoticeScreen only; the screen draws `current()` with NoticeProps. */
export interface ScreenNoticeHost {
  readonly screen: NoticeScreen;
  current(): ScreenNotice | null;
  subscribe(listener: (n: ScreenNotice | null) => void): Unsubscribe;
  dismiss(): void;
  dispose(): void;
}
/** Collects the notices from SessionWatch, BackendState, StoreStatus and the update check (SH-INT wires the sources). */
export function createScreenNoticeHost(screen: NoticeScreen, sources: {
  readonly subscribe: (listener: (n: ScreenNotice | null) => void) => Unsubscribe }): ScreenNoticeHost {
  return notBuilt("SH-INT");
}
/** What a screen draws: the notice's props with its text (the screen gets the host, never a free text). */
export interface ScreenNoticeProps {
  readonly host: ScreenNoticeHost;
  readonly render: (p: NoticeProps) => React.ReactNode;
}

// =====================================================================================================================
// Overlay history and list restore (RT-01; review B-7; SH5)
// =====================================================================================================================

/** The browser's history as RT-01 uses it (window.history and popstate in the product, a fake in tests). */
export interface HistoryPort {
  push(state: unknown): void;
  back(): void;
  onPop(listener: (state: unknown) => void): Unsubscribe;
}
export interface OverlayHandle {
  /** Close by the overlay's own action (X, click outside, a choice): pops its entry without calling onClose again. */
  close(): void;
  readonly open: boolean;
}
export interface OverlayHistory {
  /** An overlay opened: one history entry. `onClose` runs when Back or Escape closes it. */
  push(onClose: () => void, opts?: { readonly returnFocus?: HTMLElement | null }): OverlayHandle;
  /** Escape (the key layer's "closeLayer"): closes the top overlay; false when none is open. */
  closeTop(): boolean;
  depth(): number;
  subscribe(listener: (depth: number) => void): Unsubscribe;
}
/** Built (RT-01 src/core/history.ts): createOverlayHistory(history: HistoryPort): OverlayHistory. */
export { createOverlayHistory } from "../core/history";
/** A list's place to return to (Back to a list, a reload): per device in Platform.kv. */
export interface ListPlace {
  readonly index: number;
  readonly key: string | null;
}
export interface ListRestore {
  save(listId: string, place: ListPlace): void;
  /** The saved place, removed on read; null when none. */
  take(listId: string): ListPlace | null;
}
/** Built (RT-01 src/core/restore.ts): createListRestore(kv: Platform["kv"]): ListRestore. */
export { createListRestore } from "../core/restore";

// =====================================================================================================================
// Error boundary (FAST-START "Not lighter": our failure never blanks Stash)
// =====================================================================================================================

/** Two layers:
 *  1. The skeleton's SafeBoundary (src/stash/SafeBoundary.tsx) wraps every route and patch: on an error it removes
 *     body.toasty-active and draws nothing (Stash's own top bar returns). Skeleton-owned, unchanged.
 *  2. Inside it, ScreenBoundary (IN-04, src/web/) wraps one screen's content: on an error it draws the crash page
 *     (C-W06) with Reload while the navigation keeps working; if the crash page itself throws, layer 1 catches.
 *  Errors in effects and promises are not render errors: logic pieces resolve Result (core R3); a rejected promise
 *  of ours is logged by the shell's unhandledrejection listener, never rethrown into Stash. */
export interface ScreenBoundaryProps {
  readonly screen: ScreenName;
  readonly onError?: (error: unknown) => void;
  readonly children: React.ReactNode;
}
/** C-W06 (IN-04). */
export interface CrashPageProps {
  readonly onReload: () => void;
  readonly details: string;
}

// =====================================================================================================================
// The key layer (WEB-01 src/core/keys.ts; rule B-KEYS, B15, B18)
// =====================================================================================================================

export type KeyScope = "reels" | "pager" | "list" | "global";
/** Actions of list screens (Home, Feed): Home = top of the list; the Feed's playing card for mute / like.
 *  ON HOLD: owner decision, scope correction 1 item 12 ("save", "saveTo"). */
export type ListKeyAction = "top" | "mute" | "like";
/** "closeLayer": Escape with a layer open (OverlayHistory.closeTop). "toStage": Escape with a control focused and no
 *  layer open: focus returns to the bound stage (review B-2). "focusSearch": "/". */
export type GlobalKeyAction = "focusSearch" | "closeLayer" | "toStage";
export type KeyActionOf<S extends KeyScope> = S extends "reels" | "pager" ? ReelsInputAction
  : S extends "list" ? ListKeyAction : GlobalKeyAction;
/** Mousetrap combo strings ("down", "pagedown", "space", "k", "shift+.", "/", "escape"). */
export type KeyCombo = string;
/** The single key map (B18): ONE table, WEB-01's. A component never binds a key of this map itself (U5). */
export interface KeyMap {
  readonly reels: Readonly<Record<ReelsInputAction, ReadonlyArray<KeyCombo>>>;
  readonly list: Readonly<Record<ListKeyAction, ReadonlyArray<KeyCombo>>>;
  readonly global: Readonly<Record<GlobalKeyAction, ReadonlyArray<KeyCombo>>>;
}
export const KEY_MAP: KeyMap = new Proxy({} as KeyMap, { get: () => notBuilt("WEB-01") });
/**
 * Where keyboard focus is, as the key layer reads it (rule B-KEYS / B18 point 2; review B-2). Computed from
 * document.activeElement and the elements registered below; never from a component's own state.
 *   "text"    a text field, select or editable element: NO key of the map fires (not even Escape: the field's own).
 *   "layer"   focus inside a registered window, menu, sheet or open details panel: no playback or list key; Escape
 *             ("closeLayer") closes the topmost layer and focus returns to what opened it, or to the stage.
 *   "control" any other focusable control (button, chip, card, slider, the scrub bar), inside a stage or not: NO
 *             playback key; it gets Enter and Space itself, a slider its arrows (U5); Escape ("toStage") moves focus to
 *             the bound stage.
 *   "stage"   the Reels or pager stage element itself (tabindex 0) has focus: playback keys fire.
 *   "none"    nothing interactive focused (document.body): playback keys of the bound stage fire.
 */
export type KeyFocus = "text" | "layer" | "control" | "stage" | "none";
export interface KeyFocusState {
  readonly focus: KeyFocus;
  /** The bound stage (the last bound reels / pager scope), or null. */
  readonly stage: "reels" | "pager" | null;
}
/** Pure decision used by the key layer (WEB-01) and its tests: does `action` of `scope` fire for this focus and key?
 *  Menus open by the Menu key, Shift + F10 or right-click (the browser's contextmenu event, not this map). */
export function keyActionAllowed<S extends KeyScope>(scope: S, action: KeyActionOf<S>, focus: KeyFocusState,
  combo: KeyCombo): boolean {
  return notBuilt("WEB-01");
}
/** The rule as data, one case per focus kind and edge (review B-2): WEB-01's unit test runs keyActionAllowed over every
 *  row and expects `fires`. */
export const KEY_RULE_TABLE: ReadonlyArray<{
  readonly scope: KeyScope; readonly action: string; readonly combo: KeyCombo; readonly focus: KeyFocusState;
  readonly fires: boolean; readonly why: string;
}> = [
  { scope: "reels", action: "playPause", combo: "space", focus: { focus: "stage", stage: "reels" }, fires: true,
    why: "stage element focused: playback keys fire" },
  { scope: "reels", action: "next", combo: "down", focus: { focus: "none", stage: "reels" }, fires: true,
    why: "nothing focused: the bound stage's keys fire" },
  { scope: "reels", action: "next", combo: "down", focus: { focus: "none", stage: null }, fires: false,
    why: "nothing focused and no stage bound" },
  { scope: "reels", action: "playPause", combo: "space", focus: { focus: "control", stage: "reels" }, fires: false,
    why: "a focused control takes Space itself, inside the stage too" },
  { scope: "reels", action: "skipForward", combo: "right", focus: { focus: "control", stage: "reels" }, fires: false,
    why: "no playback key on a control (a slider keeps its arrows)" },
  { scope: "global", action: "toStage", combo: "escape", focus: { focus: "control", stage: "reels" }, fires: true,
    why: "Escape on a control returns focus to the stage" },
  { scope: "reels", action: "playPause", combo: "k", focus: { focus: "layer", stage: "reels" }, fires: false,
    why: "no playback key inside a layer" },
  { scope: "global", action: "closeLayer", combo: "escape", focus: { focus: "layer", stage: "reels" }, fires: true,
    why: "Escape closes the topmost layer" },
  { scope: "global", action: "focusSearch", combo: "/", focus: { focus: "text", stage: null }, fires: false,
    why: "nothing fires in a text field" },
  { scope: "list", action: "like", combo: "l", focus: { focus: "text", stage: null }, fires: false,
    why: "nothing fires in a text field" },
];
/**
 * Binding: through Stash's own key library (PluginApi.libraries.Mousetrap), only on the plugin's screens.
 * Rules: keyActionAllowed decides every press; while a "reels" or "pager" stage is registered and bound, Stash's own
 * bindings are paused (MousetrapPause, A-38) and resumed when it unbinds; "global" binds on every plugin screen; a
 * scope bound twice replaces the older handlers (the newest screen wins). Space, K: a short press only.
 */
export interface KeyLayer {
  bind<S extends KeyScope>(scope: S, handlers: Partial<Record<KeyActionOf<S>, () => void>>): () => void;
  /** RL-04 / IN-01 register their stage element (focusable, tabindex 0); returns the unregister function. */
  registerStage(kind: "reels" | "pager", el: HTMLElement): () => void;
  /** UI-04 / UI-05 / UI-09 / RL-10 register an open window, menu, sheet or details panel while it is open (with its
   *  OverlayHistory entry). */
  registerLayer(el: HTMLElement): () => void;
  focusState(): KeyFocusState;
  subscribeFocus(listener: (s: KeyFocusState) => void): () => void;
  /** Pauses Stash's bindings; returns the resume function. Used by bind for reels / pager. */
  pauseStash(): () => void;
}
export function createKeyLayer(mousetrap: unknown, overlays: OverlayHistory): KeyLayer {
  return notBuilt("WEB-01");
}
/** Media Session (B15; WEB-01 mediaSession.ts): play, pause, next, previous on the playing reel or pager video. */
export interface MediaSessionBinding {
  setMetadata(meta: { readonly title: string; readonly artist: string | null; readonly artworkUrl: string | null } | null): void;
  setHandlers(h: Partial<Record<"play" | "pause" | "nexttrack" | "previoustrack", () => void>>): () => void;
}

// =====================================================================================================================
// Theme choice (scope correction 1 items 3, 13). Only what Stash's own setting rows can carry; pending the experiment
// of item 3 (the plugin's block under Settings > Plugins, or Stash's Interface page). No slider, no color picker.
// =====================================================================================================================

/** One of the ten looks (TH-01 owns the list and their ids; Toasty is the default). */
export type ThemeLookId = string;
/** The row types a plugin's manifest `settings:` can declare, which Stash draws with its own rows. */
export type StashSettingRowType = "BOOLEAN" | "STRING" | "NUMBER";
/** The theme's settings as read from the plugin's settings map (StashData.readPluginSettings). */
export interface ThemeChoice {
  readonly look: ThemeLookId;
  /** Look options Stash's rows can show as switches (which ones: TH-01 after the experiment). */
  readonly switches: Readonly<Record<string, boolean>>;
}
/** A missing or unknown look is the default; never throws. */
export function readThemeChoice(pluginSettings: JsonMap): ThemeChoice {
  return notBuilt("TH-01");
}

// =====================================================================================================================
// The shell's component ids (UI-COMPONENTS.md C-N, C-W06) and the map of every built id
// =====================================================================================================================

export interface ShellComponentPropsById {
  "C-N01": ShellFrameProps; "C-N02": NavItemProps;
  /** Stash's sections listed directly in the side panel (no "Browse" heading, item 7). */
  "C-N03": { readonly items: ReadonlyArray<StashNavItem> };
  "C-N05": { readonly open: boolean; readonly items: ReadonlyArray<NavItem>; readonly onDismiss: () => void };
  "C-N06": TopStripProps; "C-N08": PressableProps & { readonly withName: boolean }; "C-N10": UtilityItemsProps;
  "C-N11": { readonly entries: ReadonlyArray<React.ReactNode> }; "C-N12": { readonly route: RouteName | null };
  /** Drawn only by a NoticeScreen through its ScreenNoticeHost (SH3). */
  "C-N13": ScreenNoticeProps;
  "C-W06": CrashPageProps;
}
/** Every built component id of UI-COMPONENTS.md and its props type. */
export type AllComponentPropsById = ComponentPropsById & ShellComponentPropsById;
export type BuiltComponentId = keyof AllComponentPropsById;
export type PropsOf<I extends BuiltComponentId> = AllComponentPropsById[I];
