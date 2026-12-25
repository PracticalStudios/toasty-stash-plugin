/**
 * HM-08: the Home screen, thin version (PLAN row HM-08). Glue only: the Home logic (controller.ts, lists.ts), the chip bar
 * and switcher (HM-02), the row lists and cards (HM-03), the For you list and shelves (HM-04, placed by shelfLayout.ts) and
 * the state looks (HM-05) joined on the real data layer, store, library copy and For you service of
 * src/shell/screenServices.ts (one set per page load, shared with the Feed and Reels).
 *
 * Shown at "/" (the front-page patch, src/shell/frontPage.ts) and at /plugins/toasty/home (src/screens/Home.tsx): the
 * same component, the same state.
 *
 * Kept for the page load (the place on Back): the controller and its lists live as long as the page, not the mount
 * (Stash's single-page app unmounts Home when a card opens Stash's page); a row list's place is saved by the windowed
 * list itself (createListRestore, id "home:<chip id>"); For you's first card in view is kept here and given back as
 * `restoreIndex` once, on the next mount.
 *
 * Joined by HM-08L: the customize-rows editor (HM-06, ConnectedFrontPageEditor; the Customize chip opens it), the card
 * menus (HM-07 menus.ts) with the For you actions on the surface "home" and the never-show chooser (src/home/menuGlue.ts),
 * the For you quick window (C-H42, from the For you chip's right click, the Menu key or a press on the chosen chip) and the
 * learning-paused line. The quiet retry is the page-wide one of screenServices.ts.
 *
 * Pressing Home again while Home is shown (event `toasty:home-again`) and the Reshuffle chip (random-sorted rows only) are the desktop forms of the app's pull to refresh
 * (home_chip_list.dart _refresh) and Reshuffle chip (home_chip_bar.dart 318-328).
 *
 * Not built (later pieces; their props stay unset or no-op): hover-preview tuning. "Save to": on hold.
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { ToastyError } from "../core/api";
import type { FoldSurface } from "../foryou/api";
import { isConnectivityError } from "../core/errors";
import { watchIndexChanged } from "../core/indexChanged";
import type { BrowseItem, BrowseKind, ForYouRow, HomeChip, HomeRowSpec, HomeState,
  ItemOpenTarget } from "./api";
import { HOME_PAGE_SIZE } from "./constants";
import { createHomeController, homeWarmCount } from "./controller";
import { HomeRowForYouListImpl, HomeRowListImpl } from "./lists";
import { allowsForYouSort } from "./foryouSort";
import type { HomeListBase, HomeListStateFull } from "./lists";
import { DEFAULT_SORT_OF_KIND, HOME_FOR_YOU_CHIP, isRandomSort } from "./rows";
import { HomeSortControl } from "./SortControl";
import { sortKeyWire } from "../filters/api";
import { gridColumnsFor, layoutForYou, shelfBandFor } from "./shelfLayout";
import type { ForYouShelfBand } from "./api";
import { itemHref, itemOpenTarget, stashHref } from "./itemOpen";
import { WATCH_LIST } from "../watch/address";
import { watchOpenState } from "../watch/shape";
import { rowGridOf } from "./Grid";
import { ChipBar } from "./ChipBar";
import { stashListHref } from "./stashList";
import { ConnectedFrontPageEditor } from "./FrontPageEditor";
import { homeCardMenuForRightClick, homeCardMenuItems, HOME_QUICK_WINDOW_CLOSED, homeQuickWindowProps, quickWindowOpenedAt }
  from "./menus";
import type { HomeMenuDeps, HomeQuickWindowState } from "./menus";
import { createHomeActions, homeFoldLookup } from "./menuGlue";
import type { HomeActions } from "./menuGlue";
import { ChipSwitcher } from "./ChipSwitcher";
import { ChipList } from "./ChipList";
import { ForYouList } from "./ForYouList";
import { ForYouEmpty, ForYouLoading, QuietLine } from "./HomeStates";
import type { ChipListProps, ListEndProps, MenuItemSpec, PressInfo, Text } from "../ui/props";
import { Menu } from "../ui/Menu";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { usePaneKey } from "../ui/usePaneKey";
import { keepFocusClear } from "../ui/keepFocusClear";
import { useNeverChooser } from "../foryou/NeverPicker";
import type { ChooseNever } from "../foryou/NeverPicker";
import { ForYouLearningPausedLine, ForYouQuickWindow } from "../foryou/QuickWindow";
import { shellOverlayHistory } from "../shell/Drawer";
import { TOASTY_ROUTES } from "../shell/routeTable";
import type { StringKey } from "../core/strings";
import { resolveText, text } from "../ui/text";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import { useOnline } from "../ui/useOnline";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenToast } from "../shell/ScreenToast";
import { ScreenFrame } from "../shell/ScreenFrame";
import { scrollPageToTop } from "../feed/BackToTop";
import { listsToTop } from "../ui/VirtualList";
import { USE_PLUGIN_VIEWER } from "../viewer/flag";
import type { ViewerOrigin } from "../viewer/open";
import { startPreloadGate } from "./preloadGate";
import { rowViewOf } from "./RowCard";
import { listWasRead } from "../ui/listsRead";
import { holdImages, warmImages, imagesSettled } from "../ui/warmImages";
import { openGalleryInViewer, pressedCard, rectOf, reportListRestored } from "./viewerOpen";
import { useChipHistory } from "./chipHistory";

/** Home pressed again within this many ms of the last refresh's end is part of the same burst: it only goes to the top. */
const HOME_AGAIN_ABSORB_MS = 1000;

// =====================================================================================================================
// The page-load state of Home
// =====================================================================================================================

interface HomeSession {
  readonly services: ScreenServices;
  readonly controller: ReturnType<typeof createHomeController>;
  /** For you's first position in view when Home was left (given back once as restoreIndex). */
  forYouPlace: number | null;
  /** The For you card actions on the surface "home" and the entity Never show row (menuGlue.ts), kept for the page load. */
  readonly actions: HomeActions;
  /** The never-show chooser of the mounted screen (set by the screen; the actions call it). */
  chooseNever: ChooseNever;
}

let session: HomeSession | null = null;

// At "/" the front-page patch draws this module without the screens stylesheet (SH-01 gap): add it as soon as Home loads.
ensureScreensStylesheet();

/** The longest the Feed peek waits for Home's picture wishes. */
const HOME_PEEK_WAIT_MS = 30000;
/** The Feed's first screen is warmed once per session (home/feedPeek.ts). */
let feedPeek: "idle" | "running" | "done" = "idle";

function homeSession(): HomeSession {
  if (session !== null) return session;
  const s = screenServices();
  const controller = createHomeController({
    platform: s.platform, online: s.online, stash: s.stash, store: s.store, index: s.index, forYou: s.forYou,
    likes: s.likes, folds: s.folds, settings: s.forYouSettings,
  });
  const created: HomeSession = {
    services: s, controller, forYouPlace: null,
    chooseNever: () => Promise.resolve(null),
    actions: null as unknown as HomeActions,
  };
  (created as { actions: HomeActions }).actions = createHomeActions({
    platform: s.platform, likes: s.likes, feedback: s.feedback, folds: s.folds, stash: s.stash, toasts: s.toasts, settings: s.forYouSettings,
    chooseNever: () => (post, choices) => created.chooseNever(post, choices),
  });
  session = created;
  return session;
}

// =====================================================================================================================
// Small helpers (texts, addresses)
// =====================================================================================================================

const KIND_PLURAL = {
  scene: "browseKindScenes", gallery: "browseKindGalleries", image: "browseKindImages", performer: "browseKindPerformers",
  studio: "browseKindStudios", tag: "browseKindTags", group: "browseKindGroups", marker: "browseKindMarkers",
};

/** home_strings.dart rowTitle: built-in rows in sentence case, a saved filter's or custom row's own name otherwise. */
function rowLabel(row: HomeRowSpec): string {
  const plural = resolveText(textOfKey(KIND_PLURAL[row.query.kind]));
  if (row.message === "recentlyAdded") return resolveText(text("homeRowRecentlyAdded", { objects: plural.toLowerCase() }));
  if (row.message === "recentlyReleased") return resolveText(text("homeRowRecentlyReleased", { objects: plural.toLowerCase() }));
  return row.name ?? plural;
}

function chipLabel(chip: HomeChip): Text | string {
  if (chip.kind === "row") return rowLabel(chip.row);
  return chip.kind === "foryou" ? text("forYouLabel") : text("homeCustomizeButton");
}

/** The router path of a link of Stash's page (links carry the page's base path; the router's paths do not). */
function routerPath(href: string): string {
  const u = new URL(href, document.baseURI);
  const base = new URL(document.baseURI).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}

/** A failure the "Couldn't refresh Home" toast leaves out (HM-01: offline, timeout and cancelled stay quiet). */
function quietFailure(e: ToastyError): boolean {
  return isConnectivityError(e) || e.kind === "cancelled";
}

function listPhase(st: HomeListStateFull): ChipListProps["phase"] {
  if (st.phase === "error" && st.failure !== null && isConnectivityError(st.failure)) return "offline";
  return st.phase;
}

function footerOf(st: HomeListStateFull): ListEndProps["state"] {
  if (st.loadingMore || st.freshReading === true) return "loadingMore";
  if (st.moreFailure !== null) return "moreFailed";
  return st.exhausted ? "exhausted" : "idle";
}

const noop = (): void => undefined;

/** A strings key held as plain text (CardFold.textKey) as a Text. */
function textOfKey(key: string): Text {
  return (text as unknown as (k: string) => Text)(key);
}

// =====================================================================================================================
// Hooks
// =====================================================================================================================

function useController(h: HomeSession): HomeState {
  const [st, setSt] = React.useState<HomeState>(() => h.controller.state());
  React.useEffect(() => {
    setSt(h.controller.state());
    return h.controller.subscribe(setSt);
  }, [h]);
  return st;
}

/** The list's current state; a change of the list's state redraws. The state is read from the list itself, so a new
 *  list is never drawn with the old one's state. */
function useListState(list: HomeListBase | null): HomeListStateFull | null {
  const [, bump] = React.useState(0);
  React.useEffect(() => {
    if (!list) return undefined;
    const off = list.subscribe(() => bump((n) => n + 1));
    list.start();
    bump((n) => n + 1);
    return off;
  }, [list]);
  return list ? list.state() : null;
}

/** The content width the For you grid has (the element's width less its two gutters) and the window height. */
function useContentBox(ref: React.RefObject<HTMLElement>): { width: number; height: number } | null {
  const [box, setBox] = React.useState<{ width: number; height: number } | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = (): void => {
      // The page gutter is the roomy one from 600 px of window width (the stylesheet's media query), the compact one below.
      const gutterName = window.innerWidth >= 600 ? "--ts-gutter-roomy" : "--ts-gutter";
      const gutter = parseFloat(window.getComputedStyle(el).getPropertyValue(gutterName)) || 0;
      const width = Math.max(0, Math.round(el.clientWidth - 2 * gutter));
      const height = window.innerHeight;
      setBox((b) => (b !== null && b.width === width && b.height === height ? b : { width, height }));
    };
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref]);
  return box;
}

/** Folds of the For you surface as the cards draw them (the fold's text from its strings key). */
function useFolds(h: HomeSession): ChipListProps["folds"] {
  const [, bump] = React.useState(0);
  React.useEffect(() => h.services.folds.subscribe(() => bump((n) => n + 1)), [h]);
  return React.useCallback((key: string) => homeFoldLookup(h.services.folds, key), [h]);
}

// =====================================================================================================================
// For you layout (foryou_list.dart _layout, D145: appending never regroups the saved page's tail)
// =====================================================================================================================

function forYouRows(st: HomeListStateFull, columns: number, band: ForYouShelfBand): ReadonlyArray<ForYouRow> {
  const length = st.head + st.items.length;
  const kinds = st.kinds.length > length ? st.kinds.slice(0, length) : st.kinds;
  const layout = (part: ReadonlyArray<BrowseKind>, complete: boolean, firstPage: number = HOME_PAGE_SIZE) =>
    layoutForYou({ kinds: part, columns, firstPage, complete, band });
  const saved = st.savedPrefix;
  if (saved === 0 || saved > kinds.length) return layout(kinds, st.exhausted);
  const rows: ForYouRow[] = layout(kinds.slice(0, saved), true).slice();
  let hasShelf = rows.some((r) => r.type === "shelf");
  for (const r of layout(kinds.slice(saved), st.exhausted, Math.max(1, st.savedAppendPageSize))) {
    const positions = r.positions.map((p) => p + saved);
    if (r.type === "shelf") {
      rows.push({ type: "shelf", positions, first: !hasShelf });
      hasShelf = true;
    } else {
      rows.push({ type: "cards", positions });
    }
  }
  return rows;
}

// =====================================================================================================================
// Opening items (rule H6)
// =====================================================================================================================

type LightboxHook = (id: string, chapters?: ReadonlyArray<unknown>) => (index?: number) => void;

function galleryLightboxHook(): LightboxHook | null {
  try {
    const hooks = (PluginApi as unknown as { hooks?: { useGalleryLightbox?: unknown } }).hooks;
    return hooks && typeof hooks.useGalleryLightbox === "function" ? (hooks.useGalleryLightbox as LightboxHook) : null;
  } catch {
    return null;
  }
}

/** Opens Stash's lightbox on one gallery (PluginApi.hooks.useGalleryLightbox). Stays mounted (drawing nothing) after the
 *  open: Stash's hook fills the lightbox from its own query once the answer comes. */
function GalleryLightbox(props: { readonly id: string; readonly hook: LightboxHook; readonly onFail: () => void }):
  React.ReactElement | null {
  const show = props.hook(props.id, []);
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    try {
      show(0);
    } catch (e) {
      console.error("[toasty] Stash's lightbox did not open; the gallery's page is opened instead", e);
      props.onFail();
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// =====================================================================================================================
// The screen
// =====================================================================================================================

export default function Home(): React.ReactElement {
  const h = React.useMemo(homeSession, []);
  const s = h.services;
  const router = useHistory();
  const st = useController(h);
  const folds = useFolds(h);
  const overlays = React.useMemo(shellOverlayHistory, []);
  const never = useNeverChooser({ overlays });
  h.chooseNever = never.choose;
  const [editorOpen, setEditorOpen] = React.useState(false);
  // Settings > Home > Home rows opens this page with ?customize: read once on mount, the editor opens and the flag leaves the address.
  React.useEffect(() => {
    const loc = router.location;
    const q = new URLSearchParams(loc.search);
    if (!q.has("customize")) return;
    q.delete("customize");
    const search = q.toString();
    setEditorOpen(true);
    router.replace({ pathname: loc.pathname, search: search === "" ? "" : "?" + search, hash: loc.hash, state: loc.state });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [quick, setQuick] = React.useState<HomeQuickWindowState>(HOME_QUICK_WINDOW_CLOSED);
  const [menu,setMenu] = React.useState<{ readonly item: BrowseItem; readonly anchor: HTMLElement | { x: number; y: number } | null;
    readonly rightClick: boolean } | null>(null);
  const rightClick = React.useRef(false);

  // The Refresh button and the Reshuffle chip (the app's pull and Reshuffle chip): one runs at a time, the list stays shown with the
  // spinner above it until the new one replaces it, and a second press meanwhile does nothing.
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshBusy = React.useRef(false);
  /** When the last refresh ended (Date.now), and whether Home or its shown list is still on its first load: a Home press never queues
   *  work (see the home-again listener). */
  const lastRefreshEnd = React.useRef(-1e9);
  const homeLoading = React.useRef(false);
  /** When the last Home press arrived (Date.now), absorbed or not. */
  const lastPress = React.useRef(-1e9);
  const alive = React.useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);
  const runRefresh = React.useCallback((work: () => Promise<void>): void => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    setRefreshing(true);
    void work().finally(() => {
      refreshBusy.current = false;
      lastRefreshEnd.current = Date.now();
      if (alive.current) setRefreshing(false);
    });
  }, []);

  // M-034: a re-tap of the chosen chip rides to the top over durPush (420 ms) on easeSheet (home_chip_list.dart:112-113); from
  // far down it first jumps to one screen from the start, so the ride is short (auto_hide_bars.dart:422-433).
  const stopTop = React.useRef<(() => void) | null>(null);
  const toTop = React.useCallback((): void => {
    if (stopTop.current !== null) stopTop.current();
    if (window.scrollY > 3 * window.innerHeight) window.scrollTo(0, window.innerHeight);
    stopTop.current = scrollPageToTop();
  }, []);
  React.useEffect(() => () => { if (stopTop.current !== null) stopTop.current(); }, []);

  // Home pressed again while Home is shown (the shell's Home item, the rail's Home item or the logo dispatch `toasty:home-again`):
  // Home refreshes as the removed Refresh button did (rows, then the selected list; one run at a time; the same failure toast)
  // and the page goes to its top at once, through the list's own handle (listsToTop: the list's engine drops its held place, takes the
  // first item as its anchor, writes the scroll to 0 itself and keeps the top through the layout change of a closing panel; a wheel, key,
  // touch or scrollbar drag after the press is the reader's and wins). No loop of Home's own fights the list. A second press while a
  // refresh runs is one refresh still (runRefresh).
  React.useEffect(() => {
    // The panel has no history entry (it closes with no pop), so no browser scroll restore comes after the write and nothing asks again.
    const again = (): void => {
      if (stopTop.current !== null) { stopTop.current(); stopTop.current = null; }
      if (!listsToTop()) window.scrollTo(0, 0);
      // A press never queues work: none while a refresh runs (runRefresh), none while the first load runs (a refresh would restart it),
      // and none within HOME_AGAIN_ABSORB_MS of the last refresh's end or of the last press (a burst is one refresh).
      // The window slides: a press within HOME_AGAIN_ABSORB_MS of the last press (absorbed or not) is part of the same burst.
      const now = Date.now();
      const sincePress = now - lastPress.current;
      lastPress.current = now;
      if (homeLoading.current || sincePress < HOME_AGAIN_ABSORB_MS || now - lastRefreshEnd.current < HOME_AGAIN_ABSORB_MS) return;
      runRefresh(() => h.controller.refresh());
    };
    window.addEventListener("toasty:home-again", again);
    return () => {
      window.removeEventListener("toasty:home-again", again);
    };
  }, [h, runRefresh]);

  // Screen open: the library copy is started or updated when due (B-BACKGROUND).
  React.useEffect(() => {
    s.index.refresh("page_open");
  }, [s]);
  // The first build ended while For you shows plain picks, or an update took in other videos (a Stash scan): the shown list is read again,
  // keeping the place (HomeController.indexChanged), so a second page load is not needed.
  React.useEffect(() => watchIndexChanged(s.index, (kind) => h.controller.indexChanged(kind)), [s, h]);

  // "Couldn't refresh Home": the rows are shown and a refresh failed (HM-01; offline, timeout and cancelled stay quiet).
  const toasted = React.useRef<ToastyError | null>(st.failure);
  React.useEffect(() => {
    if (st.phase === "ready" && st.failure !== null && st.failure !== toasted.current && !quietFailure(st.failure)) {
      s.toasts.show({ text: text("homeRefreshFailed") });
    }
    toasted.current = st.failure;
  }, [st.phase, st.failure, s]);

  // ---- the chosen chip and its list ----
  const chosen = st.selectedChip;
  const chooseChip = useChipHistory(router, chosen, (id) => h.controller.selectChip(id)); // each chip pressed is one history entry (REFINE-A 1)
  // The controller's lists are HomeListBase (controller.ts); the intersection type of createHomeController picks the
  // interface's HomeList overload, so the built type is restored here.
  // Home chip sort: sortRev changes when a press burst of the Sort control settled on a different sort; the chip's list is then a new one.
  const sortRev = st.sortRev ?? 0;
  const list = React.useMemo(() => h.controller.list(chosen) as HomeListBase | null, [h, chosen, sortRev]); // eslint-disable-line react-hooks/exhaustive-deps
  const listState = useListState(list);
  // IV-18 (the viewer's host, H3): a reload on a viewer address opens the viewer once the list has taken its saved place. The list
  // takes it when it mounts (a layout effect of the windowed list); this is a NORMAL effect, which runs after it. Until it runs the host
  // waits (at most 1500 ms).
  const listShown = list !== null && listState !== null && listPhase(listState) !== "loading";
  homeLoading.current = st.phase !== "ready" || (list !== null && !listShown);
  // Chip prefetch: once Home has painted its first content and the browser is idle, the row chips' first pages are read in advance
  // (controller.startPrefetch). It ends when Home is left: nothing is started after that. It goes on while a pressed chip loads (that
  // read goes first), so `painted` starts it once and does not end it.
  const painted = st.phase === "ready" && listShown;
  const [preload, setPreload] = React.useState(false);
  React.useEffect(() => { if (painted) setPreload(true); }, [painted]);
  React.useEffect(() => {
    if (!preload) return undefined;
    // The first cards' pictures of the chips nearby are asked for too (warmImages), so a chip's first press shows its pictures.
    holdImages("home-chips", true); // until the first quiet moment
    h.controller.setWarmSink((chipId, items, urgent) => {
      const urls = items.map((i) => rowViewOf(i, null).cover);
      if (urgent) void warmImages("home-point", urls);
      return warmImages("home-chips:" + chipId, urls);
    });
    // When no chip is left to read and Home's picture wishes have settled (in a quiet moment; HOME_PEEK_WAIT_MS at most), the Feed's first
    // screen is warmed once per session (read-only; home/feedPeek.ts), loaded on demand.
    let stopPeek: (() => void) | null = null;
    let active = true;
    let chipsRead = false;
    let calm = false;
    let waitingPictures = false;
    const peek = (): void => {
      if (!chipsRead || !calm || waitingPictures || feedPeek !== "idle" || listWasRead("feed")) return;
      waitingPictures = true;
      void imagesSettled("home-", HOME_PEEK_WAIT_MS).then(() => {
        waitingPictures = false;
        if (active && calm) startPeek(); // input since: the next quiet moment asks again
      });
    };
    const startPeek = (): void => {
      if (feedPeek !== "idle" || listWasRead("feed")) return;
      feedPeek = "running";
      void import("./feedPeek").then((m) => {
        if (!active) { feedPeek = "idle"; return; }
        stopPeek = m.startFeedPeek({ kv: h.services.platform.kv, clock: h.services.platform.clock, stash: h.services.stash,
          mediaUrl: (u) => h.services.stash.mediaUrl(u), feedState: () => h.services.store.feedState(), storeReadFailed: () => h.services.store.status().phase === "read_failed", storeLoading: () => h.services.store.status().phase === "loading",
          onStoreChange: (l) => h.services.store.subscribe(() => l()), width: window.innerWidth, height: window.innerHeight },
          () => { feedPeek = "done"; });
      }, () => { feedPeek = "idle"; });
    };
    h.controller.setIdleSink(() => { chipsRead = true; peek(); });
    const cancelIdle = startPreloadGate({ start: () => h.controller.startPrefetch(), stop: () => h.controller.stopPrefetch(),
      pictures: (quiet) => { calm = quiet; holdImages("home-chips", !quiet); if (quiet) peek(); } });
    return () => {
      active = false;
      if (stopPeek !== null) stopPeek();
      cancelIdle(); h.controller.stopPrefetch(); h.controller.setWarmSink(null); h.controller.setIdleSink(null);
      void warmImages("home-point", []);
      holdImages("home-chips", false);
    };
  }, [h, preload]);
  React.useEffect(() => {
    if (listShown) reportListRestored(router.location.pathname);
  }, [listShown, router]);
  // D85.5 / home_chip_list.dart:156 (_refresh): a new list (a refresh) takes the placeholders of the old one with it. Not at the
  // screen's mount: the folds a card made stay while Home is left and entered again (the Feed or Stash's pages in between).
  const generations = React.useRef(new Map<string, number>());
  const generation = listState !== null ? listState.generation : null;
  React.useEffect(() => {
    if (generation === null) return;
    const before = generations.current.get(chosen);
    generations.current.set(chosen, generation);
    if (before !== undefined && before !== generation) {
      try {
        s.folds.surfaceReset("home" as FoldSurface);
      } catch (e) {
        s.platform.log.warn("[toasty] home: folds could not be reset", e);
      }
    }
  }, [chosen, generation, s]);
  const chipIndex = (id: string): number => st.chips.findIndex((c) => c.id === id);
  const lastChosen = React.useRef(chosen);
  const fromSide: "start" | "end" = chipIndex(chosen) < chipIndex(lastChosen.current) ? "start" : "end";
  React.useEffect(() => {
    lastChosen.current = chosen;
  }, [chosen]);
  const chosenChip = st.chips.find((c) => c.id === chosen) ?? null;
  // The row the shown list was built from: the chip's own row, or that row with the sort picked in the Sort control (settled).
  const rowSpec: HomeRowSpec | null = list instanceof HomeRowListImpl ? list.spec : chosenChip !== null && chosenChip.kind === "row" ? chosenChip.row : null;
  // A sort change starts the list at the top (the owner's decision page: the first 20 cards of the new order). Not at mount.
  const seenSortRev = React.useRef(sortRev);
  React.useEffect(() => {
    if (seenSortRev.current === sortRev) return;
    seenSortRev.current = sortRev;
    if (stopTop.current !== null) { stopTop.current(); stopTop.current = null; }
    if (!listsToTop()) window.scrollTo(0, 0);
  }, [sortRev]);

  // ---- opening ----
  const navigate = React.useCallback((href: string) => router.push(routerPath(href)), [router]);
  // Where a card opened from here was (src/watch/address.ts WATCH_LIST): the Up next group reads it from the watch address.
  const watchList = chosen === HOME_FOR_YOU_CHIP ? WATCH_LIST.forYou : WATCH_LIST.home(chosen);
  const lightboxHook = React.useMemo(galleryLightboxHook, []);
  const [lightbox, setLightbox] = React.useState<{ readonly id: string; readonly n: number } | null>(null);
  /** Stash's own lightbox on a gallery (USE_PLUGIN_VIEWER false, or the plugin's viewer could not start). */
  const openStashLightbox = React.useCallback((galleryId: string, item: BrowseItem) => {
    if (lightboxHook !== null) {
      setLightbox((l) => ({ id: galleryId, n: l === null ? 1 : l.n + 1 }));
      return;
    }
    navigate(itemHref(item));
  }, [lightboxHook, navigate]);
  const openTarget = React.useCallback((target: ItemOpenTarget, item: BrowseItem, from: ViewerOrigin | null = null) => {
    if (target.kind === "lightbox") {
      if (target.galleryId !== null && USE_PLUGIN_VIEWER) {
        // IV-18: the plugin's viewer, from the card's rectangle, at image 1 (grid mode is not built: single). The click waits for the
        // viewer's host if it is not attached yet, so the first click opens. Nothing is written to Stash.
        const galleryId = target.galleryId;
        void openGalleryInViewer({ galleryId, index: 0, imageId: null, origin: from, grid: false, title: null }).then((r) => {
          if (r === "unavailable") openStashLightbox(galleryId, item);
        });
        return;
      }
      if (target.galleryId !== null) {
        openStashLightbox(target.galleryId, item);
        return;
      }
      navigate(itemHref(item));
      return;
    }
    if (target.kind === "watch_page") {
      // The watch page: the card's picture goes along in the location state (the poster shows at once); `list` is added when the target has none.
      const href = target.href.includes("list=") ? target.href
        : target.href + (target.href.includes("?") ? "&" : "?") + "list=" + encodeURIComponent(watchList);
      router.push(routerPath(href), watchOpenState(target.poster));
      return;
    }
    navigate(target.href);
  }, [navigate, openStashLightbox, router, watchList]);
  const open = React.useCallback((item: BrowseItem, info: PressInfo) => {
    // The card's rectangle (the viewer's open flight starts from it), read at the press: a row card, a photo set or a For you card.
    const from = USE_PLUGIN_VIEWER && item.kind === "gallery" ? rectOf(pressedCard(info.at, ".ts-card, .ts-tile")) : null;
    openTarget(itemOpenTarget(item, "home"), item, from);
  }, [openTarget]);

  // ---- the card menu (HM-07): the button, the Menu key and a right click; a right click also offers "Open in new tab" ----
  const onMenu = React.useCallback((item: BrowseItem, info: PressInfo) => {
    const rc = rightClick.current;
    rightClick.current = false;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ item, anchor: info.at ?? active, rightClick: rc });
  }, []);
  // The flag is raised only by a right click on a card (the card's own handler reads it in the same event) and is lowered when
  // that event is over, so a right click on empty space (the browser's own menu) leaves nothing behind for the next menu.
  const onBodyContextMenu = React.useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target instanceof Element ? e.target : null;
    rightClick.current = target !== null && target.closest(".ts-card, .ts-tile") !== null;
    window.setTimeout(() => { rightClick.current = false; }, 0);
  }, []);
  const isOnline = useOnline(screenServices().online);
  const menuItems = React.useMemo<MenuItemSpec[]>(() => {
    if (menu === null) return [];
    const deps: HomeMenuDeps = {
      navigate: (t) => openTarget(t, menu.item), feedback: h.actions.feedback, forYou: true, neverHidden: h.actions.neverHidden, favorite: h.actions.favorite, watchList,
      offline: () => !isOnline,
    };
    return menu.rightClick ? homeCardMenuForRightClick(menu.item, deps) : homeCardMenuItems(menu.item, deps);
  }, [menu, h, openTarget, watchList, isOnline]);
  React.useEffect(() => {
    // An item with no rows (a group or marker card) opens no menu.
    if (menu !== null && menuItems.length === 0) setMenu(null);
  }, [menu, menuItems]);
  const openPerformer = React.useCallback((id: string) => navigate(stashHref("performer", id)), [navigate]);
  const hrefOf = React.useCallback((item: BrowseItem) => itemHref(item, undefined, watchList), [watchList]);

  // ---- For you ----
  const bodyRef = React.useRef<HTMLDivElement>(null);
  // The chip bar stays under the top strip while the list scrolls (the app keeps it in a column above its
  // list, home_root_screen.dart 360-430). Its height (two lines at large text) goes to the screen as
  // --ts-home-pin-h, which the cards' scroll-margin-top reads so a Tab-focused card is never left under the bar (hm-02.css).
  const pinRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const pin = pinRef.current;
    const root = pin === null ? null : pin.parentElement;
    if (pin === null || root === null) return undefined;
    const write = (): void => root.style.setProperty("--ts-home-pin-h", Math.ceil(pin.getBoundingClientRect().height) + "px");
    write();
    // Firefox leaves a keyboard-focused control that is inside the window but under the pinned bar where it is: scroll it clear (src/ui/keepFocusClear.ts).
    const stopFocus = keepFocusClear(root, () => pin.getBoundingClientRect().bottom, (el) => pin.contains(el));
    if (typeof ResizeObserver !== "function") return () => { stopFocus(); root.style.removeProperty("--ts-home-pin-h"); };
    const ro = new ResizeObserver(write);
    ro.observe(pin);
    return () => {
      stopFocus();
      ro.disconnect();
      root.style.removeProperty("--ts-home-pin-h");
    };
  }, []);
  const box = useContentBox(bodyRef);
  const [forYouRestore] = React.useState<number | null>(() => h.forYouPlace);
  const onForYouIndex = React.useCallback((index: number) => {
    h.forYouPlace = index;
  }, [h]);

  const forYouKey = usePaneKey(list !== null && listState !== null && chosen === HOME_FOR_YOU_CHIP ? listPhase(listState) : "none");
  let body: React.ReactNode = null;
  if (list !== null && listState !== null) {
    const phase = listPhase(listState);
    if (chosen === HOME_FOR_YOU_CHIP) {
      if (phase === "loading") body = <ForYouLoading />;
      else if (phase === "empty") body = <ForYouEmpty />;
      else if (phase === "ready" && box === null) body = null; // the list mounts once the width is known: its first draw has its real column count
      else {
        const columns = box !== null ? gridColumnsFor(box.width) : 1;
        const band = shelfBandFor(box !== null ? box.width : 1280, box !== null ? box.height : 800);
        const layout = phase === "ready" ? forYouRows(listState, columns, band) : null;
        body = (
          <ForYouList componentId="C-H16" phase={phase} items={listState.items} layout={layout} head={listState.head}
              columns={columns} grid="forYou" total={null} footer={footerOf(listState)} refreshing={refreshing}
              restoreIndex={forYouRestore} empty={null} failure={listState.failure} folds={folds}
              onEndReached={() => void list.loadMore()} onRetry={() => void list.retry()}
              onRetryMore={() => void list.retry()} onOpen={open} onMenu={onMenu} onScrollIndex={onForYouIndex}
              hrefOf={hrefOf} onOpenPerformer={openPerformer} generation={listState.generation}
              restore={{ store: s.restore, listId: "home:" + chosen }} />
        );
      }
      body = <PaneCrossfade contentKey={forYouKey}>{body}</PaneCrossfade>; // loading / empty / error / list: one 150 ms crossfade (D182 Q2 A)
    } else if (chosenChip !== null && chosenChip.kind === "row") {
      const row = chosenChip.row;
      const name = rowLabel(row);
      // The sort the shown list has (the Sort control's settled pick, else the row's own). A picked sort keeps its own place under its own id,
      // so the saved place of the row's own order is never given to another order.
      const shownSort = (rowSpec ?? row).query.find.sort;
      // A row sorted by For you keeps its own place under its own id too (its order is a draw, never the row's stored order).
      const restoreSortSuffix = list instanceof HomeRowForYouListImpl ? ":foryou"
        : rowSpec !== null && rowSpec !== row && shownSort ? ":" + sortKeyWire(shownSort) + "." + shownSort.direction : "";
      body = (
        <ChipList componentId="C-H15" phase={phase} items={listState.items} layout={null} head={listState.head}
          columns={4} grid={rowGridOf(row.query.kind)} total={listState.total} footer={footerOf(listState)} refreshing={refreshing}
          restoreIndex={null} empty={{ title: text("homeRowEmptyTitle", { row: name }), body: text("homeRowEmptyBody") }}
          failure={listState.failure} folds={folds} onEndReached={() => void list.loadMore()}
          onRetry={() => void list.retry()} onRetryMore={() => void list.loadMore()} onOpen={open} onMenu={onMenu}
          onScrollIndex={noop} hrefOf={hrefOf} onOpenPerformer={openPerformer} generation={listState.generation}
          rowName={name} sortKey={shownSort && !(list instanceof HomeRowForYouListImpl) ? shownSort.key : null}
          restore={{ store: s.restore, listId: "home:" + chosen + restoreSortSuffix }} onReviveHead={() => void list.reviveHead()} />
      );
    }
  }

  // first_load_line_view.dart ForYouNotPersonalizedLine: shown while Home's page is a plain pick. It stays through the end of the
  // library copy's build and goes only when the list is read again (a refresh); nothing re-reads the list by itself.
  // INDEX-PROGRESS-DESIGN 5: if the list turns not-plain while it is not restarted (the build ended and a next page came), the
  // line keeps its box (the text is hidden, the 40 px stay) so nothing in Home changes height; the space is given back when the
  // list is read again (a refresh: the list's generation changes) or another list is shown.
  const lineSeen = React.useRef<{ readonly list: unknown; readonly generation: number } | null>(null);
  const notPersonalized = chosen === HOME_FOR_YOU_CHIP && listState !== null && listState.phase === "ready" && listState.plain;
  let lineHeld = false;
  if (notPersonalized && listState !== null) lineSeen.current = { list, generation: listState.generation };
  else if (lineSeen.current !== null) {
    if (chosen === HOME_FOR_YOU_CHIP && listState !== null && listState.phase === "ready" && lineSeen.current.list === list
      && lineSeen.current.generation === listState.generation) lineHeld = true;
    else lineSeen.current = null;
  }
  const chipState: "loading" | "ready" | "retry" = st.phase === "loading" ? "loading"
    : st.phase === "error" && st.failure !== null && !isConnectivityError(st.failure) ? "retry" : "ready";
  // D66.3 (home_root_screen.dart:293-299): a shown random-sorted row offers Reshuffle; it reads that row again (a new seed) and the
  // list starts at its top. For you and the other rows have none.
  const reshuffle = chosenChip !== null && chosenChip.kind === "row" && list !== null && !(list instanceof HomeRowForYouListImpl)
    && isRandomSort((rowSpec ?? chosenChip.row).query.find.sort ?? DEFAULT_SORT_OF_KIND[chosenChip.row.query.kind])
    ? () => runRefresh(() => list.refresh()) : undefined;

  // Home chip sort (Q1 A): the Sort chip is pinned at the end of the bar on every row chip, never on For you or while the rows are not read.
  const sortRow = chosenChip !== null && chosenChip.kind === "row" ? chosenChip.row : null;
  const sortDefault = sortRow === null ? null : sortRow.query.find.sort ?? DEFAULT_SORT_OF_KIND[sortRow.query.kind];
  const sortPick = sortRow === null ? undefined : st.sortPicks?.get(chosen);
  // D257: a hold on a row chip opens Stash's own list of its kind (its filter, the sort it shows), in this tab, through the router like a card's link.
  const holdChip = React.useCallback((id: string, chip: HTMLElement) => {
    if (id === HOME_FOR_YOU_CHIP) { setQuick(quickWindowOpenedAt(chip)); return; }
    const spec = h.controller.openSpec(id);
    if (spec !== null) navigate(stashListHref(spec));
  }, [h, navigate]);
  const sortNode = sortRow !== null && sortDefault !== null ? (
    <HomeSortControl kind={sortRow.query.kind} changed={sortPick !== undefined} overlays={overlays}
      pick={sortPick ?? { key: sortDefault.key, direction: sortDefault.direction }}
      onPick={(p) => h.controller.setSort(chosen, p)} onReset={() => h.controller.setSort(chosen, null)} onCustomize={() => setEditorOpen(true)}
      allowsForYou={allowsForYouSort(sortRow.query)} />
  ) : null;

  return (
    <ScreenFrame screen="home" className="ts-home">
      <div ref={pinRef} className="ts-home__pin">
      <ChipBar chips={st.chips} labelOf={chipLabel} selectedId={chosen} state={chipState} customizeDisabled={false}
        joiningIds={EMPTY_IDS} onSelect={chooseChip} onReselect={toTop} onHoldChip={holdChip}
        onHintChips={(ids, pointed) => h.controller.hint(ids, pointed)}
        onForYouMenu={(chip) => setQuick(quickWindowOpenedAt(chip))} onCustomize={() => setEditorOpen(true)}
        onRetry={() => void h.controller.load()} onReshuffle={reshuffle} sortNode={sortNode} />
      </div>
      {chosen === HOME_FOR_YOU_CHIP ? <ForYouLearningPausedLine settings={s.forYouSettings} toasts={s.toasts} /> : null}
      {notPersonalized || lineHeld ? <QuietLine componentId="C-H08" text={text("homeForYouNotPersonalized")} collapsing={lineHeld} /> : null}
      <div ref={bodyRef} className="ts-home__body" onContextMenuCapture={onBodyContextMenu}>
        <ChipSwitcher activeKey={chosen} fromSide={fromSide}>{body}</ChipSwitcher>
      </div>
      {lightbox !== null && lightboxHook !== null ? (
        <GalleryLightbox key={lightbox.n} id={lightbox.id} hook={lightboxHook}
          onFail={() => navigate(stashHref("gallery", lightbox.id))} />
      ) : null}
      {never.element}
      <Menu open={menu !== null && menuItems.length > 0} anchor={menu !== null ? menu.anchor : null} items={menuItems}
        onDismiss={() => setMenu(null)} />
      <ForYouQuickWindow {...homeQuickWindowProps({ settings: s.forYouSettings, toasts: s.toasts,
        onAll: () => navigate(TOASTY_ROUTES.forYou.path) }, quick, () => setQuick(HOME_QUICK_WINDOW_CLOSED))} overlays={overlays} />
      <ConnectedFrontPageEditor controller={h.controller} toast={s.toasts} overlays={overlays} open={editorOpen}
        onClose={() => setEditorOpen(false)} />
      <ScreenToast host={s.toasts} />
    </ScreenFrame>
  );
}

const EMPTY_IDS: ReadonlySet<string> = new Set<string>();
