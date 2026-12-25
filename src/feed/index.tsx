/**
 * FD-14: the Feed screen, thin version (PLAN row FD-14). Glue only: the Feed logic (FD-01 controller.ts), the toolbar
 * (FD-02), the list (FD-03), the scene card's text parts (FD-04) and media frame (FD-05), the previews (FD-06 on the
 * PL-02 pool and the PL-03 sound state), the gallery card (FD-07 / FD-08), the info sheet (FD-09), the sort and settings
 * sheets (FD-10), the state looks (FD-12) and the card actions (FD-13), joined on the per-page-load objects of
 * src/shell/screenServices.ts (the data layer, store, likes, library copy, For you service and the one toast host).
 *
 * Kept for the page load (as Home): the controller (its list and place), the preview pool and the sound state, the gallery
 * caches and the card actions. The Feed's place has ONE store, the controller's saved place (FeedPlace, Platform.kv); the
 * windowed list reads and writes it through an adapter (Back, reload, close-reopen alike).
 *
 * Not in the thin version (later pieces; their props stay unset): the filter window and saved filters (FD-11, FD-14L: the
 * filter button only logs), the Never show window (FY-06: its menu row is left out), the full-screen pager (IN-01: a click
 * on a video opens the watch page for now, through the one seam src/home/itemOpen.ts feedVideoTarget), the Refresh button (IN-04). "Save to" is on hold.
 *
 * Adapters (a piece lacks something; the smallest stand-in, listed in the hand-back):
 *  - GalleryLightbox: the opener of Stash's lightbox, a copy of src/home/index.tsx's (not exported there).
 *  - The gallery card's reactions bar (C-F25) is drawn here from FD-04's NotForMeButton and the kit's LikeButton (FD-04
 *    exports only the whole footer row, which the gallery card draws itself).
 *  - The info sheet's rows (labels and formats from FD-09) are built here: no piece builds them.
 *  - The sound state (PL-03) is made here for the Feed's previews (muted at start, volume saved through setPlayback).
 *  - A page is shown up to its first gallery that is not hydrated and prepared yet (prepareFeedGalleriesWithin: at most 2.5 s on
 *    every page; a light gallery is held at most 2.5 s), so a gallery card has its final box on its first draw (FD-08's note).
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { FeedItem, ItemKey } from "../core/api";
import { galleryDisplayTitle } from "../core/galleryTitle";
import { isConnectivityError } from "../core/errors";
import { ForYouLearning, learningOf } from "../engine/api";
import type { FeedFilterMode } from "../engine/api";
import type { FoldSurface } from "../foryou/api";
import { useNeverChooser } from "../foryou/NeverPicker";
import type { ChooseNever } from "../foryou/NeverPicker";
import { createPreviewPool } from "../player/pool";
import { directStreamUrlOf } from "../player/streams";
import { bindUserGesture, createSoundState } from "../player/sound";
import type { PreviewPool, SoundState } from "../player/api";
import { feedVideoTarget, stashHref } from "../home/itemOpen";
import { noteFeedPagerOpened, PAGER_FROM_FEED_STATE, PAGER_FROM_POINT_STATE, registerFeedPagerSource, takeFeedFocusBack } from "./pagerBridge";
import type { FeedPagerSource } from "./pagerBridge";
import { WATCH_POSTER_STATE } from "../watch/address";
import { feedSortValue } from "./sortValue";
import { withOpenInNewTab } from "../ui/cardMenus";
import { Menu } from "../ui/Menu";
import { LikeButton } from "../ui/LikeButton";
import { useSaveSlot } from "../ui/useSaveSlot";
import { Fold } from "../ui/Fold";
import type { InfoSheetProps, LinkChipsProps, ListEndProps, MenuItemSpec, PressInfo } from "../ui/props";
import { resolveText, text } from "../ui/text";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenToast } from "../shell/ScreenToast";
import { ScreenFrame } from "../shell/ScreenFrame";
import { TOASTY_ROUTES } from "../shell/routeTable";
import type { FeedController, FeedPlace, FeedViewState } from "./api";
import { FEED_SORTS } from "./api";
import { createFeedController, feedPlaceTailOk, feedViewSort } from "./controller";
import { createFeedActions, feedCardMenu, feedFoldStateOf } from "./actions";
import type { FeedActions } from "./api";
import { useFeedPreviews } from "./previews";
import { FEED_WIDTH_STEPS_PX, FeedList, FeedListHold, createFeedCardElements, feedCardWidth, useFeedColumns } from "./FeedList";
import type { FeedCardElements, FeedCardSlotContext } from "./FeedList";
import { FeedToolbar } from "./Toolbar";
import { keepFocusClear } from "../ui/keepFocusClear";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { usePaneKey } from "../ui/usePaneKey";
import { FeedEmptyBlock, FeedErrorBlock, FeedFirstLoadSkeleton, FeedOfflineBlock, FeedSlowBlock } from "./FeedStates";
import { SceneCard } from "./SceneCard";
import { CardHeaderRow, NotForMeButton, metaOf } from "./CardParts";
import type { SceneHeaderProps } from "./CardParts";
import { SceneMedia, sceneMediaState } from "./SceneMedia";
import { GalleryCard, useGalleryPictures } from "./GalleryCard";
import {
  createCollageCache, createPreparedGalleries, GALLERY_PREP_CAP_MS, galleryPicturesFor, prepGalleryOf, prepareFeedGalleriesWithin,
} from "./galleryPrep";
import { FEED_SLOW_WAIT_MS } from "./constants";
import type { CollageCache, PrepGallery, PreparedGalleries, PreparedPicture, ReadGalleryImages } from "./galleryPrep";
import { effectiveBatchSize, feedGridSizes, galleryBadgeCount, resolvedGridSize } from "./albumLayout";
import type { FeedCardShape } from "./cardHeight";
import type { WindowSize } from "./api";
import { InfoSheet } from "./InfoSheet";
import { SortSheet } from "./SortSheet";
import { FeedSettingsSheet, type FeedWidthStep } from "./SettingsSheet";
import { formatBitrate, formatBytes, formatDimensions, formatDurationLong, formatFps, formatModified } from "./infoFormat";
import type { InfoWording } from "./infoFormat";
import { shellOverlayHistory } from "../shell/Drawer";
import { createNameSource } from "../filters/names";
import type { NameKind } from "../filters/api";
import type { NameSearch } from "../ui/props";
import { FeedFilterWindow } from "./filter/Window";
import { FeedSavedFilters } from "./filter/SavedFilters";
import { feedSavedServer } from "./filter/savedHost";
import { initialPanelState, panelReducer } from "../filters/ui/panelState";
import { feedEditorOf, valueTextOf } from "../filters/ui/editors";
import { feedNamesPicker } from "../filters/ui/IdPicker";
import { feedFiltersBadgeCount, feedFiltersConstrained } from "./api";
import { USE_PLUGIN_VIEWER } from "../viewer/flag";
import { isViewerCovering, onViewerCovering } from "../viewer";
import { setGridContext } from "../viewer/gridContext";
import { markListRead } from "../ui/listsRead";
import { viewerController } from "../viewer/open";
import type { ViewerOrigin } from "../viewer/open";
import { openGalleryInViewer, rectOf, reportListRestored } from "../home/viewerOpen";

/** F-181: a second gallery open within this many ms of the last one is ignored. */
const GALLERY_OPEN_GATE_MS = 450;

// =====================================================================================================================
// The page-load state of the Feed
// =====================================================================================================================

interface FeedSession {
  readonly services: ScreenServices;
  readonly controller: FeedController;
  readonly actions: FeedActions;
  readonly sound: SoundState;
  readonly pool: PreviewPool;
  readonly elements: FeedCardElements;
  readonly prepared: PreparedGalleries;
  readonly collages: CollageCache;
  readonly readImages: ReadGalleryImages;
  /** Gallery keys whose preparation ended (or timed out): shown from now on. */
  readonly admitted: Set<ItemKey>;
  /** Gallery keys being prepared. */
  readonly preparing: Set<ItemKey>;
  /** A3 (review engine 5, F5 / F8): what each drawn gallery card shows (feedGalleryPictures): its pictures and cover size, and the batch
   *  size they were taken for. Set after every draw of the card, removed when the card leaves the page. */
  readonly shownGalleries: Map<ItemKey, ShownGallery>;
  /** The keys of the cards at least partly in view (the list's onKeysInView), and who wants to hear when the set changes. */
  inView: ReadonlySet<ItemKey>;
  readonly inViewListeners: Set<(was: ReadonlySet<ItemKey>, now: ReadonlySet<ItemKey>) => void>;
  /** Bound by the mounted screen (the router and the info sheet live in it). */
  nav: { navigate: (href: string) => void; showInfo: (item: FeedItem) => void };
  /** Bound by the mounted screen (the Never show picker lives in it). */
  chooseNever: ChooseNever;
  started: boolean;
}

let session: FeedSession | null = null;

ensureScreensStylesheet();

function feedSession(): FeedSession {
  if (session !== null) return session;
  markListRead("feed");
  const s = screenServices();
  const controller = createFeedController({
    platform: s.platform, online: s.online, stash: s.stash, backend: s.backend, index: s.index, store: s.store,
    likes: s.likes, forYou: s.forYou, feedback: s.feedback, folds: s.folds,
  });
  const nav = {
    navigate: (href: string): void => window.location.assign(href),
    showInfo: (_item: FeedItem): void => s.platform.log.warn("[toasty] feed: no Info sheet mounted"),
  };
  const sound = createSoundState({
    platform: s.platform,
    initial: { muted: true, volume: controller.view().settings.volume },
    persist: (v) => controller.setPlayback({ volume: v.volume }),
  });
  bindUserGesture(document, sound);
  const pool = createPreviewPool({ platform: s.platform, sound, createVideo: () => document.createElement("video") }, 3);
  const created: FeedSession = {
    services: s, controller, sound, pool,
    actions: null as unknown as FeedActions,
    elements: createFeedCardElements(),
    prepared: createPreparedGalleries(),
    collages: createCollageCache(),
    readImages: (ids, n) => s.stash.galleryImages(ids, n),
    admitted: new Set<ItemKey>(),
    preparing: new Set<ItemKey>(),
    shownGalleries: new Map<ItemKey, ShownGallery>(),
    inView: new Set<ItemKey>(),
    inViewListeners: new Set(),
    nav,
    chooseNever: () => Promise.resolve(null),
    started: false,
  };
  (created as { actions: FeedActions }).actions = createFeedActions({
    controller, likes: s.likes, feedback: s.feedback, folds: s.folds, platform: s.platform, toasts: s.toasts,
    settings: s.forYouSettings,
    chooseNever: (post, choices) => created.chooseNever(post, choices),
    showInfo: (item) => created.nav.showInfo(item),
    navigate: (href) => created.nav.navigate(href),
  });
  session = created;
  registerFeedPagerSource(pagerSourceOf(created));
  return session;
}

/** The Feed's list id for its saved place: the one definition (the screen and the pager both use it). */
export function feedListIdOf(v: FeedViewState): string {
  return "feed:" + feedViewSort(v) + "|" + v.settings.filterMode;
}

function pagerSourceOf(h: FeedSession): FeedPagerSource {
  return {
    controller: h.controller, actions: h.actions, restore: h.services.restore, forYou: h.services.forYou, listIdOf: feedListIdOf,
    startOnce: () => { if (!h.started) { h.started = true; h.controller.start(); } },
  };
}

/** The Feed's full-screen pager asks for the session on a direct load of its address (no Feed screen was shown yet). */
export function feedPagerSource(): FeedPagerSource {
  return pagerSourceOf(feedSession());
}

// =====================================================================================================================
// Small helpers
// =====================================================================================================================

/** The router path of a link of Stash's page (links carry the page's base path; the router's paths do not). */
function routerPath(href: string): string {
  const u = new URL(href, document.baseURI);
  const base = new URL(document.baseURI).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}

function titleOf(item: FeedItem): string {
  if (item.scene !== null) {
    const t = item.scene.title;
    if (t !== null && t !== "") return t;
    return item.scene.files.length > 0 ? item.scene.files[0].basename : item.post.title;
  }
  if (item.gallery !== null) {
    return galleryDisplayTitle(item.gallery);
  }
  return item.post.title;
}

function hrefOfItem(item: FeedItem): string {
  return stashHref(item.post.type === "scene" ? "scene" : "gallery", item.post.id);
}

/** Where a click on a VIDEO card leads, through the seam (home/itemOpen.ts feedVideoTarget); the card's picture is the poster. */
function videoTargetOf(item: FeedItem): ReturnType<typeof feedVideoTarget> {
  return feedVideoTarget(item.post.id, { poster: item.scene ? item.scene.paths.screenshot : item.post.screenshotUrl });
}

/** True once the Feed has either its list on screen or a state with no list to restore (an empty or failed Feed). */
function phase0Done(v: FeedViewState, shown: number): boolean {
  if (shown > 0) return true;
  return v.phase === "error" || v.phase === "empty" || (v.phase === "ready" && v.exhausted);
}

function endOf(v: FeedViewState, held: boolean): ListEndProps["state"] {
  if (held || v.loadingMore) return "loadingMore";
  if (v.moreFailure !== null) return isConnectivityError(v.moreFailure) ? "offline" : "moreFailed";
  // A filtered Feed ends with "No more matches" (feed_states.dart:470, constrained ? feedEndFiltered : feedEnd).
  if (v.exhausted) return feedFiltersConstrained(v.filters) ? "exhaustedFiltered" : "exhausted";
  return "idle";
}

// =====================================================================================================================
// Hooks
// =====================================================================================================================

function useView(c: FeedController): FeedViewState {
  const [v, setV] = React.useState<FeedViewState>(() => c.view());
  React.useEffect(() => {
    setV(c.view());
    return c.subscribe(setV);
  }, [c]);
  return v;
}

function useWindowSize(): WindowSize {
  const read = (): WindowSize => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = React.useState<WindowSize>(read);
  React.useEffect(() => {
    const on = (): void => setSize((s) => (s.width === window.innerWidth && s.height === window.innerHeight ? s : read()));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

/** The fixed top strip's height (the shell puts it in the body's top padding). */
function topInsetPx(): number {
  try {
    return parseFloat(getComputedStyle(document.body).paddingTop) || 0;
  } catch {
    return 0;
  }
}

// =====================================================================================================================
// Opening a gallery: Stash's lightbox (copy of src/home/index.tsx's opener; see the file comment)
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

function GalleryLightbox(props: { readonly id: string; readonly index: number; readonly hook: LightboxHook; readonly onFail: () => void }):
  React.ReactElement | null {
  const show = props.hook(props.id, []);
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    try {
      show(props.index);
    } catch (e) {
      console.error("[toasty] Stash's lightbox did not open; the gallery's page is opened instead", e);
      props.onFail();
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// =====================================================================================================================
// Info sheet rows (FD-09's labels and formats; see the file comment)
// =====================================================================================================================

const WORDING: InfoWording = {
  mbps: (value) => resolveText(text("sceneFileBitRateValue", { mbps: value })),
  fps: (value) => resolveText(text("sceneFileFrameRateValue", { fps: value })),
};

interface InfoState {
  readonly item: FeedItem;
  readonly state: InfoSheetProps["state"];
  readonly rows: InfoSheetProps["rows"];
}

function galleryInfoRows(item: FeedItem): InfoSheetProps["rows"] {
  const g = item.gallery;
  return [
    { label: text("feedInfoPath"), value: g && g.folder ? g.folder.path : null },
    { label: text("feedInfoImages"), value: g ? String(g.image_count) : item.post.imageCount !== null ? String(item.post.imageCount) : null },
    { label: text("feedInfoSize"), value: null },
    { label: text("feedInfoDate"), value: g && g.date ? g.date : null },
    { label: text("feedInfoPhotographer"), value: g && g.photographer ? g.photographer : null },
    { label: text("feedInfoModified"), value: g ? formatModified(new Date(g.updated_at)) : null },
  ];
}

function chipsOf(item: FeedItem, onOpen: (kind: "studio" | "performer" | "tag", id: string) => void): LinkChipsProps {
  const p = item.post;
  return {
    studio: p.studio ? { id: p.studio.id, name: p.studio.name } : null,
    performers: p.performers.map((r) => ({ id: r.id, name: r.name })),
    tags: p.tags.map((r) => ({ id: r.id, name: r.name })),
    hrefOf: (kind, id) => stashHref(kind, id),
    onOpen,
  };
}

// =====================================================================================================================
// Cards
// =====================================================================================================================

/** A3: what a drawn gallery card shows (FeedSession.shownGalleries). */
interface ShownGallery {
  readonly pictures: ReadonlyArray<PreparedPicture>;
  readonly need: number;
  readonly coverWidth: number | null;
  readonly coverHeight: number | null;
}
const NO_PICTURES: ReadonlyArray<PreparedPicture> = [];

/**
 * A3 (review engine 5, F5 and F8): the pictures and cover size a gallery card is drawn from, for the card AND for the list's estimate of it
 * (one function, so the two cannot differ). Normally the store's (galleryPicturesFor: the batch the need is met by, else the pictures read
 * earlier). But a card in view keeps what it drew while the batch size it needs is the same: pictures that arrive late (a slow server: the
 * page admitted the gallery at the 2.5 s cap as the waiting placeholder; the larger batch after a grid change) and the cover size of a light
 * gallery that is read later change the card's height, and no card changes height in view without the reader's input. The card takes them
 * when it leaves the view (its height then changes outside the view: the list keeps every card in view still) or at the next input that
 * changes its batch size (grid, window or card width), together with that input's own change.
 */
function feedGalleryPictures(h: FeedSession, g: PrepGallery, need: number): ShownGallery {
  const shown = h.shownGalleries.get(g.key);
  if (shown !== undefined && shown.need === need && h.inView.has(g.key)) return shown;
  const pictures = galleryPicturesFor(h.prepared, g, need).pictures ?? NO_PICTURES;
  return { pictures, need, coverWidth: g.coverWidth, coverHeight: g.coverHeight };
}

interface CardDeps {
  readonly h: FeedSession;
  readonly previews: ReturnType<typeof useFeedPreviews>;
  readonly view: FeedViewState;
  readonly win: WindowSize;
  readonly gridSize: number;
  readonly navigate: (href: string) => void;
  /** Opens a video card's video (the seam's target: the watch page, with the card's picture as the poster). */
  readonly openVideo: (item: FeedItem) => void;
  readonly openMenu: (item: FeedItem, index: number, info: PressInfo, rightClick: boolean) => void;
  /** Opens a gallery post's viewer: `index` and `imageId` for a cell, `whole` for the frame, header and count badge (grid mode). */
  readonly openGallery: (item: FeedItem, index: number, how?: GalleryOpenHow) => void;
}

/** How a gallery card was opened (IV-18): the post as a whole (grid mode) or one cell (single mode at its index). */
interface GalleryOpenHow {
  readonly imageId: string | null;
  readonly whole: boolean;
}

/** The card's rectangle for the viewer's open flight: the collage frame, or its cell `cell` (the picture opened). */
function collageRectOf(key: string, cell: number | null): ViewerOrigin | null {
  try {
    const card = document.querySelector('[data-feed-key="' + CSS.escape(key) + '"]');
    if (card === null) return null;
    const frame = card.querySelector(".ts-feed-collage");
    if (cell !== null) {
      const cells = card.querySelectorAll(".ts-feed-collage__cellbox");
      const one = cells.item(cell);
      const r = rectOf(one);
      if (r !== null) return r;
    }
    return rectOf(frame);
  } catch {
    return null;
  }
}

/** The share of the card's preview watched so far, for the like's strength (the app: tracker.watched(key),
 *  feed_controller.dart:762 / feed_controller_actions.dart:327; scenes only, null for a gallery). */
function watchedOf(h: FeedSession, item: FeedItem): number | null {
  if (item.post.type !== "scene") return null;
  const c = h.controller as FeedController & { watchedFraction?: (key: ItemKey) => number | null };
  return c.watchedFraction ? c.watchedFraction(item.post.key) : null;
}

/** The header row's data of a post (FD-04's CardHeaderRow). */
/** The slot's right-click flag (as Home's onBodyContextMenu): raised only by a right click on a card (the card's own onMenu reads it in
 *  the same event) and lowered when that event is over, so a right click on empty space leaves nothing behind for the next menu. */
function rightClickFlag(flag: React.MutableRefObject<boolean>): (e: React.MouseEvent<HTMLElement>) => void {
  return (e) => {
    const target = e.target instanceof Element ? e.target : null;
    flag.current = target !== null && target.closest(".ts-feed-card") !== null;
    window.setTimeout(() => { flag.current = false; }, 0);
  };
}

function headerOf(item: FeedItem, index: number, d: CardDeps, rightClick: React.MutableRefObject<boolean>): SceneHeaderProps {
  const post = item.post;
  const performers = item.scene ? item.scene.performers : item.gallery ? item.gallery.performers : [];
  const first = performers.length > 0 ? performers[0] : null;
  const studio = post.studio ? post.studio.name : null;
  const isScene = post.type === "scene";
  return {
    title: titleOf(item),
    // A video: the seam's address (watch page). A gallery: Stash's page of it (a plain click opens the lightbox: GallerySlot).
    href: isScene ? videoTargetOf(item).href : hrefOfItem(item),
    performers: performers.map((p) => ({ id: p.id, name: p.name })),
    studio,
    sortValue: feedSortValue(item, feedViewSort(d.view)),
    avatar: first !== null ? {
      name: first.name, imageUrl: d.h.services.stash.mediaUrl(first.image_path), size: "md",
      // Stash's own page of the performer (owner's ruling): a real link.
      href: stashHref("performer", first.id),
      onPress: () => d.navigate(stashHref("performer", first.id)),
    } : null,
    onOpen: () => (isScene ? d.openVideo(item) : d.navigate(hrefOfItem(item))),
    onMenu: (info) => {
      const rc = rightClick.current;
      rightClick.current = false;
      d.openMenu(item, index, info, rc);
    },
  };
}

/** The card inside its For you fold (C-F54): after Never show or Less like this the card is replaced by its fold line with
 *  Undo, or (a card of the same performer, studio or tag) collapses away. Reads the fold lookup of foryou_card_feedback.dart
 *  forYouFoldsFor (feedFoldStateOf) and redraws when the folds change. */
function FoldedCard(props: { readonly h: FeedSession; readonly item: FeedItem; readonly children: React.ReactNode }): React.ReactElement {
  const folds = props.h.services.folds;
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => folds.subscribe(() => bump()), [folds]);
  const st = feedFoldStateOf(folds, props.item.post);
  if (st.collapsing) return <Fold componentId="C-F54" fold={null} collapsing>{props.children}</Fold>;
  return <Fold componentId="C-F54" fold={st.fold}>{props.children}</Fold>;
}

/** The playing strip's numbers (app: _PlayingStrip, feed_scene_overlays.dart): the playing card's own video element, its position over its length
 *  (the real file's, V5), read at the element's timeupdate (about 4 a second) while the card plays. Null when the card does not play or the length is unknown. */
function usePlayingProgress(containerFor: () => HTMLElement | null, playing: boolean): { fraction: number; leftSec: number; markers: ReadonlyArray<number> } | null {
  const [p, setP] = React.useState<{ fraction: number; leftSec: number; markers: ReadonlyArray<number> } | null>(null);
  React.useEffect(() => {
    if (!playing) { setP(null); return undefined; }
    const v = containerFor()?.querySelector("video") ?? null;
    if (v === null) return undefined;
    const read = (): void => {
      const d = v.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      const t = Math.min(d, Math.max(0, v.currentTime));
      setP((prev) => (prev !== null && Math.abs(prev.fraction - t / d) < 0.001 ? prev : { fraction: t / d, leftSec: d - t, markers: [] }));
    };
    v.addEventListener("timeupdate", read);
    read();
    return () => v.removeEventListener("timeupdate", read);
  }, [containerFor, playing]);
  return playing ? p : null;
}

function SceneSlot(props: { readonly item: FeedItem; readonly ctx: FeedCardSlotContext; readonly d: CardDeps }): React.ReactElement {
  const { item, ctx, d } = props;
  const key = item.post.key;
  const previews = d.previews;
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const offPool = d.h.pool.subscribe((e) => {
      if (e.key === key) bump();
    });
    const offPlaying = previews.subscribe(() => bump());
    return () => {
      offPool();
      offPlaying();
    };
  }, [d.h, previews, key]);
  const rightClick = React.useRef(false);
  const card = previews.stateOf(key);
  const muted = card !== null ? card.muted : true;
  const containerOf = React.useCallback(() => d.h.elements.containerFor(key), [d.h, key]);
  const progress = usePlayingProgress(containerOf, sceneMediaState(card) === "playing");
  const scene = item.scene;
  // P5b: the Save button (video cards only: this slot is a scene's). The card's own group links tell it the saved state before the server is asked.
  const save = useSaveSlot(item.post.id, (scene as { groups?: ReadonlyArray<{ group: { id: string } }> } | null | undefined)?.groups?.map((g) => g.group.id) ?? []);
  const file = scene && scene.files.length > 0 ? scene.files[0] : null;
  const media = (
    <SceneMedia
      state={sceneMediaState(card)}
      posterUrl={d.h.services.stash.mediaUrl(scene ? scene.paths.screenshot : item.post.screenshotUrl)}
      studio={item.post.studio ? item.post.studio.name : null}
      studioId={item.post.studio ? item.post.studio.id : null}
      resolution={file !== null && file.height > 0 ? file.height + "p" : null}
      durationSec={file !== null ? file.duration : item.post.duration}
      progress={progress}
      muted={muted}
      soundBlocked={d.h.sound.view().blocked}
      containerRef={ctx.mediaRef}
      href={videoTargetOf(item).href}
      onOpen={() => d.openVideo(item)}
      onToggleMute={() => previews.setMuted(!muted)}
    />
  );
  return (
    <div className="ts-feed-slot" onContextMenuCapture={rightClickFlag(rightClick)}>
      <FoldedCard h={d.h} item={item}>
      <SceneCard
        header={headerOf(item, ctx.index, d, rightClick)}
        media={media}
        liked={d.view.liked.has(key)}
        meh={d.view.meh.has(key)}
        onLike={() => d.h.actions.toggleLike(item, watchedOf(d.h, item))}
        onMeh={() => d.h.actions.toggleMeh(item)}
        save={save}
      />
      </FoldedCard>
    </div>
  );
}

function GallerySlot(props: { readonly item: FeedItem; readonly ctx: FeedCardSlotContext; readonly d: CardDeps }): React.ReactElement | null {
  const { item, ctx, d } = props;
  const gallery = prepGalleryOf(item) as PrepGallery;
  const stash = d.h.services.stash;
  // The card's own read of its pictures (and a new draw when it arrives); what the card draws comes from feedGalleryPictures (A3).
  useGalleryPictures({
    prepared: d.h.prepared, readImages: d.h.readImages, gallery, gridSize: d.gridSize, cardWidth: ctx.cardWidthPx,
    window: d.win, mediaUrl: stash.mediaUrl,
  });
  const rightClick = React.useRef(false);
  const key = item.post.key;
  const shown = feedGalleryPictures(d.h, gallery, effectiveBatchSize(d.gridSize, ctx.cardWidthPx, d.win));
  const pictures = shown.pictures;
  // A3: the card drew `shown`; leaving the view it is drawn again and takes what the store has by then.
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const shownRef = React.useRef(shown);
  shownRef.current = shown;
  React.useLayoutEffect(() => { d.h.shownGalleries.set(key, shown); });
  React.useEffect(() => {
    const h = d.h;
    const on = (was: ReadonlySet<ItemKey>, now: ReadonlySet<ItemKey>): void => { if (was.has(key) && !now.has(key)) redraw(); };
    h.inViewListeners.add(on);
    return () => {
      h.inViewListeners.delete(on);
      if (h.shownGalleries.get(key) === shownRef.current) h.shownGalleries.delete(key);
    };
  }, [d.h, key]);
  const header = headerOf(item, ctx.index, d, rightClick);
  const openGallery = (): void => d.openGallery(item, 0, { imageId: null, whole: true });
  const galleryHeader: SceneHeaderProps = { ...header, onOpen: openGallery };
  const reactions = (
    <div className="ts-feed-card__reactions" data-component="C-F25">
      <NotForMeButton on={d.view.meh.has(key)} onToggle={() => d.h.actions.toggleMeh(item)} />
      <LikeButton componentId="C-F27" liked={d.view.liked.has(key)} onToggle={() => d.h.actions.toggleLike(item, watchedOf(d.h, item))} />
    </div>
  );
  return (
    <div className="ts-feed-slot" onContextMenuCapture={rightClickFlag(rightClick)}>
      <FoldedCard h={d.h} item={item}>
      <GalleryCard
        itemKey={key}
        title={header.title}
        studio={item.post.studio ? item.post.studio.name : null}
        studioId={item.post.studio ? item.post.studio.id : null}
        galleryCount={gallery.galleryCount}
        postCount={gallery.postCount}
        hydrated={gallery.hydrated}
        pictures={pictures}
        coverWidth={shown.coverWidth}
        coverHeight={shown.coverHeight}
        cardWidth={ctx.cardWidthPx}
        gridSize={d.gridSize}
        window={d.win}
        header={<CardHeaderRow header={galleryHeader} />}
        reactions={reactions}
        frameHref={stashHref("gallery", item.post.id)}
        cellHref={(id) => stashHref("image", id)}
        onOpen={openGallery}
        onOpenImage={(id, index) => d.openGallery(item, Math.max(0, index), { imageId: id, whole: false })}
        onMenu={(info) => d.openMenu(item, ctx.index, info, true)}
        collages={d.h.collages}
        scheduler={d.h.services.platform.scheduler}
      />
      </FoldedCard>
    </div>
  );
}

// =====================================================================================================================
// The screen
// =====================================================================================================================

interface MenuState {
  readonly item: FeedItem;
  readonly index: number;
  readonly anchor: HTMLElement | { readonly x: number; readonly y: number } | null;
  readonly rightClick: boolean;
}

/** The page's scroll position when the Feed was left, per list id (this page load). */
const LEFT_AT = new Map<string, number>();
/** "At the top": the page scrolled this many pixels or fewer. */
const AT_TOP_PX = 4;
/** The saved place the list is given at its mount: none when there is none, and none for a place at index 0 that is AT THE TOP
 *  (leftAtPx: the page's scroll when the Feed was left, 0 when unknown; at most AT_TOP_PX px counts as the top). */
export function feedPlaceToTake(p: FeedPlace | null, leftAtPx: number): FeedPlace | null {
  if (p === null) return null;
  return p.index > 0 || leftAtPx > AT_TOP_PX ? p : null;
}

const COLUMNS_KEY = "toasty.feed.columns";
function readColumnsChoice(kv: { getString(k: string): string | null }): 1 | 2 {
  try { return kv.getString(COLUMNS_KEY) === "2" ? 2 : 1; } catch { return 1; }
}
function writeColumnsChoice(kv: { setString(k: string, v: string): unknown }, n: 1 | 2): void {
  try { kv.setString(COLUMNS_KEY, String(n)); } catch { /* a courtesy: the choice then lasts until reload */ }
}

const WIDTH_KEY = "toasty.feed.width";
function readWidthChoice(kv: { getString(k: string): string | null }): FeedWidthStep {
  try {
    const v = kv.getString(WIDTH_KEY);
    return v === "1" ? 1 : v === "3" ? 3 : v === "4" ? 4 : 2;
  } catch { return 2; }
}
function writeWidthChoice(kv: { setString(k: string, v: string): unknown }, n: FeedWidthStep): void {
  try { kv.setString(WIDTH_KEY, String(n)); } catch { /* a courtesy: the choice then lasts until reload */ }
}

export default function Feed(): React.ReactElement {
  const h = React.useMemo(feedSession, []);
  const s = h.services;
  const c = h.controller;
  const router = useHistory();
  const view = useView(c);
  const win = useWindowSize();
  // The Refresh button (C-W11; the app's pull, feed_list_layout.dart:63-76): the list goes to its top and a new run is read
  // (c.refresh: a new session order, the library copy asked to update, saved place cleared); the button shows its busy look
  // until the first page is in, and a second press meanwhile does nothing.
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshBusy = React.useRef(false);
  const alive = React.useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);
  const onRefresh = React.useCallback(() => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    setRefreshing(true);
    window.scrollTo({ top: 0 });
    void c.refresh().finally(() => {
      refreshBusy.current = false;
      if (alive.current) setRefreshing(false);
    });
  }, [c]);
  // The columns the reader chose (a Feed screen preference kept per device in Platform.kv; default 1, owner 2026-11-14).
  const [columnsChoice, setColumnsChoice] = React.useState<1 | 2>(() => readColumnsChoice(s.platform.kv));
  const { ref: boxRef, columns, widthPx } = useFeedColumns<HTMLDivElement>(columnsChoice);
  // The Feed width (a card's largest width, in steps; default step 2 = the token's own 760 px, so nothing is set for it). The choice goes to
  // the Feed's box as the token --ts-feed-card-max, which the list, the toolbar, the states and the cards all read; the list's box then
  // resizes and VirtualList keeps the reader's card through it (its resize hold), as for a window resize.
  const [widthStep, setWidthStep] = React.useState<FeedWidthStep>(() => readWidthChoice(s.platform.kv));
  const maxCardPx = widthStep === 2 ? undefined : FEED_WIDTH_STEPS_PX[widthStep];
  // M4: a step is drawn disabled when its card is no wider than the step below it in this window and column count (it would change
  // nothing); a stored choice that is disabled now shows the highest enabled step below it, and the stored value is not touched.
  const widthEnabled = React.useMemo((): ReadonlyArray<boolean> => {
    const w = (n: 1 | 2 | 3 | 4): number => Math.floor(feedCardWidth(widthPx, columns, undefined, FEED_WIDTH_STEPS_PX[n]));
    return [true, w(2) > w(1), w(3) > w(2), w(4) > w(3)];
  }, [widthPx, columns]);
  let widthShown: FeedWidthStep = widthStep;
  while (widthShown > 1 && !widthEnabled[widthShown - 1]) widthShown = (widthShown - 1) as FeedWidthStep;
  const boxStyle = React.useMemo(() => (maxCardPx === undefined ? undefined : ({ "--ts-feed-card-max": maxCardPx + "px" } as React.CSSProperties)), [maxCardPx]);
  // The pinned toolbar's height (it grows at large text) goes to the screen as --ts-feed-pin-h, which the cards' scroll-margin-top reads
  // so a Tab-focused card is not left under it (fd-02.css).
  React.useLayoutEffect(() => {
    const box = boxRef.current;
    const bar = box === null ? null : box.querySelector<HTMLElement>(".ts-feed-toolbar");
    const root = box === null ? null : box.parentElement;
    if (bar === null || root === null) return undefined;
    // G1 / H4: what stays on the screen is the top strip (the body's top padding) plus the pinned toolbar; when together they take more than a third of the
    // window's height the toolbar is not pinned (it would cover too much of the list) and scrolls with the page. At 100 % and 200 % text 1440x900 (19 % at 200 %)
    // and 1024x600 (29 % at 200 %) stay pinned; 800x400 (44 %) and 1024x300 (58 %) at 200 % do not.
    const write = (): void => {
      const h = Math.ceil(bar.getBoundingClientRect().height);
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      const off = strip + h > window.innerHeight / 3;
      if (off) root.setAttribute("data-feed-pin", "off"); else root.removeAttribute("data-feed-pin");
      root.style.setProperty("--ts-feed-pin-h", (off ? 0 : h) + "px");
    };
    write();
    // G2: Firefox leaves a keyboard-focused control that is inside the window but under the pinned toolbar where it is: scroll it clear (src/ui/keepFocusClear.ts).
    const stopFocus = keepFocusClear(root, () => {
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      return root.hasAttribute("data-feed-pin") ? strip : Math.max(strip, bar.getBoundingClientRect().bottom);
    }, (el) => bar.contains(el));
    window.addEventListener("resize", write);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(write) : null;
    if (ro !== null) ro.observe(bar);
    return () => {
      stopFocus();
      window.removeEventListener("resize", write);
      if (ro !== null) ro.disconnect();
      root.style.removeProperty("--ts-feed-pin-h");
      root.removeAttribute("data-feed-pin");
    };
  }, [boxRef]);
  const [screenSettings, setScreenSettings] = React.useState(() => s.screenSettings.get());
  const overlays = React.useMemo(shellOverlayHistory, []);

  // ---- the filter window (FD-11a..d joined; FD-14L): the pure panel state holds the draft, the applied filters and the
  // saved-filter picks; the controller holds what the list shows. Apply and Clear filters grow `appliedSerial`: then the
  // controller is told (the app calls setFilters each time, feed_sheets.dart:246-266).
  const [panel, panelDispatch] = React.useReducer(panelReducer, undefined, () => initialPanelState(c.view().filters, c.view().settings.filterMode));
  const filterPress = React.useRef<(() => void) | null>(null);
  const filterPhase = view.phase;
  React.useEffect(() => {
    if (filterPhase === "idle" || filterPhase === "starting" || filterPress.current === null) return;
    const open = filterPress.current;
    filterPress.current = null;
    open();
  }, [filterPhase]);
  const lastSerial = React.useRef(panel.appliedSerial);
  React.useEffect(() => {
    if (panel.appliedSerial === lastSerial.current) return;
    lastSerial.current = panel.appliedSerial;
    c.setFilters(panel.applied);
  }, [panel.appliedSerial, panel.applied, c]);
  // The saved-filters sheet (FD-11e) opens from the panel's Saved chip; it fires and listens to "toasty:saved-filters-changed" itself.
  const [savedOpen, setSavedOpen] = React.useState(false);
  const savedServer = React.useMemo(() => feedSavedServer(s.gql), [s]);
  const nameSource = React.useMemo(() => createNameSource(s.gql), [s]);
  // The Browse picker asks for names only, no counts (criterion_id_picker.dart:327; FD-11d's note), in the name order.
  const renderEditor = React.useMemo(() => feedEditorOf({
    overlays,
    namesPicker: feedNamesPicker({
      searchOf: (kind: NameKind): NameSearch => (q, opts) =>
        nameSource.search({ kind, text: q.text, page: q.page, perPage: q.perPage, withCounts: false }, opts),
    }),
  }), [overlays, nameSource]);

  // ---- open and leave ----
  React.useEffect(() => {
    if (!h.started) {
      h.started = true;
      c.start(); // first page, instant cache, the library copy's "page_open"
    } else {
      s.index.refresh("page_open");
    }
    c.setVisible(true);
    try {
      s.folds.surfaceReset("feed" as FoldSurface);
    } catch (e) {
      s.platform.log.warn("[toasty] feed: folds could not be reset", e);
    }
    void s.screenSettings.load().then(setScreenSettings);
    const offSettings = s.screenSettings.subscribe(setScreenSettings);
    // No answer from the server: the page-wide quiet retry (screenServices().quietRetry) sends the cheap requests; the controller reloads.
    return () => {
      offSettings();
      c.setVisible(false);
      h.pool.releaseAll();
    };
  }, [h, c, s]);

  // ---- navigation and the info sheet (bound for this mount) ----
  const navigate = React.useCallback((href: string) => router.push(routerPath(href)), [router]);
  const openVideo = React.useCallback((item: FeedItem) => {
    const t = videoTargetOf(item);
    // The card's picture: the pager's open motion scales in about its middle (app: PageOpenStyle.pop, 100 ms, origin = the tapped card).
    noteFeedPagerOpened(item.post.key);
    const media = document.querySelector('[data-feed-key="' + CSS.escape(item.post.key) + '"] .ts-feed-media');
    const box = media !== null ? media.getBoundingClientRect() : null;
    router.push(routerPath(t.href), {
      ...(t.poster !== null ? { [WATCH_POSTER_STATE]: t.poster } : {}), [PAGER_FROM_FEED_STATE]: true,
      ...(box !== null && box.width > 0 ? { [PAGER_FROM_POINT_STATE]: { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) } } : {}),
    });
  }, [router]);
  const [info, setInfo] = React.useState<InfoState | null>(null);
  const mountedRef = React.useRef(true);
  React.useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const showInfo = React.useCallback((item: FeedItem) => {
    if (item.post.type !== "scene") {
      setInfo({ item, state: "content", rows: galleryInfoRows(item) });
      return;
    }
    setInfo({ item, state: "loading", rows: [] });
    void s.stash.sceneDetail(item.post.id).then((r) => {
      if (!mountedRef.current) return;
      setInfo((cur) => {
        if (cur === null || cur.item.post.key !== item.post.key) return cur;
        if (!r.ok || r.value === null) {
          if (!r.ok) s.platform.log.warn("[toasty] feed: the info sheet's read failed", r.error.kind);
          return { item, state: "error", rows: [] };
        }
        const f = r.value.files.length > 0 ? r.value.files[0] : null;
        return {
          item, state: "content", rows: [
            { label: text("feedInfoPath"), value: f ? f.path : null },
            { label: text("feedInfoSize"), value: f ? formatBytes(f.size) : null },
            { label: text("feedInfoDuration"), value: f ? formatDurationLong(f.duration) : null },
            { label: text("feedInfoResolution"), value: f ? formatDimensions(f.width, f.height) : null },
            { label: text("feedInfoFrameRate"), value: f ? formatFps(f.frame_rate, WORDING) : null },
            { label: text("feedInfoBitRate"), value: f ? formatBitrate(f.bit_rate, WORDING) : null },
            { label: text("feedInfoVideoCodec"), value: f && f.video_codec ? f.video_codec : null },
            { label: text("feedInfoAudioCodec"), value: f && f.audio_codec ? f.audio_codec : null },
            { label: text("feedInfoModified"), value: f ? formatModified(new Date(f.mod_time)) : null },
          ],
        };
      });
    });
  }, [s]);
  h.nav = { navigate, showInfo };

  // ---- previews (FD-06) ----
  const [keysInView, setKeysInView] = React.useState<ReadonlyArray<ItemKey>>([]);
  // A3: the session knows the cards in view (feedGalleryPictures); a gallery card that leaves the view is drawn again (its listener).
  const onKeysInView = React.useCallback((keys: ReadonlyArray<ItemKey>): void => {
    const was = h.inView;
    const now = new Set(keys);
    h.inView = now;
    for (const l of Array.from(h.inViewListeners)) l(was, now);
    setKeysInView(keys);
  }, [h]);
  React.useEffect(() => () => { h.inView = new Set<ItemKey>(); }, [h]);
  // F6 / G8: back from the pager (it left less than 1.5 s before this mount), focus returns to the card it was opened from: once, within 3 s, only
  // while nothing else has taken focus and the user has not scrolled, pressed or typed (then the request is dropped), and without scrolling.
  const focusBackRef = React.useRef<string | null>(null);
  React.useState(() => { focusBackRef.current = takeFeedFocusBack(1500); });
  React.useEffect(() => {
    if (focusBackRef.current === null) return undefined;
    const drop = (): void => { focusBackRef.current = null; };
    const t = window.setTimeout(drop, 3000);
    const evs = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const e of evs) window.addEventListener(e, drop, { capture: true, passive: true });
    return () => { window.clearTimeout(t); for (const e of evs) window.removeEventListener(e, drop, true); };
  }, []);
  React.useEffect(() => {
    const key = focusBackRef.current;
    if (key === null || !keysInView.includes(key as ItemKey)) return;
    const hit = document.querySelector<HTMLElement>('[data-feed-key="' + CSS.escape(key) + '"] .ts-feed-media__hit');
    if (hit === null) return;
    focusBackRef.current = null;
    const ae = document.activeElement;
    if (ae !== null && ae !== document.body && ae !== document.documentElement) return; // focus is somewhere on purpose
    hit.focus({ preventScroll: true });
  }, [keysInView]);
  const itemsByKey = React.useMemo(() => {
    const m = new Map<ItemKey, FeedItem>();
    for (const it of view.items) m.set(it.post.key, it);
    return m;
  }, [view.items]);
  const sceneKeys = React.useMemo(() => view.items.filter((i) => i.post.type === "scene").map((i) => i.post.key), [view.items]);
  const itemsRef = React.useRef(itemsByKey);
  itemsRef.current = itemsByKey;
  const previews = useFeedPreviews({
    deps: {
      pool: h.pool, platform: s.platform, maxPlayers: 3, preloadNext: screenSettings.preloadNext,
      mediaFor: (key) => {
        const it = itemsRef.current.get(key);
        if (it === undefined || it.post.type !== "scene") return null;
        // Owner 2026-12-08, as the app (feed_previews.dart: _source = originalSource): the card plays the scene's ORIGINAL file, muted and
        // looping, from the start; never Stash's preview clip and never a converted stream (no fallback address; previews.ts, rule V5).
        // The card holds no sceneStreams list, so the Direct stream's address is made from the card's own addresses (directStreamUrlOf).
        const shot = s.stash.mediaUrl(it.scene ? it.scene.paths.screenshot : it.post.screenshotUrl);
        const src = s.stash.mediaUrl(it.post.streamUrl)
          ?? directStreamUrlOf(shot ?? s.stash.mediaUrl(it.scene ? it.scene.paths.preview : it.post.previewUrl));
        if (src === null) return null;
        return { src, fallbackSrc: null, startSec: 0 };
      },
      containerFor: (key) => h.elements.containerFor(key),
      onPlayed: (key) => c.cardPlayed(key),
      // Watch progress as the app reads it: the preview player's position over its own length (feed_previews.dart:424-436).
      durationFor: (key) => {
        const v = h.elements.containerFor(key)?.querySelector("video");
        return v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
      },
      onProgress: (key, fraction) => c.watchProgress(key, fraction),
    },
    scrollRoot: null,
    topInsetPx: topInsetPx(),
    keysInView,
    isScene: (key) => itemsRef.current.get(key)?.post.type === "scene",
    sceneKeys,
    generation: view.generation,
    columns,
    previewsOn: screenSettings.homePreviews,
    speed: view.settings.playbackSpeed,
    preloadNext: screenSettings.preloadNext,
  });

  // ---- galleries: a page shows up to its first gallery not prepared yet (FD-08's note) ----
  const gridSize = view.settings.gridSize;
  const cardWidth = Math.floor(feedCardWidth(widthPx, columns, undefined, maxCardPx));
  const [, bumpAdmit] = React.useReducer((n: number) => n + 1, 0);
  // A gallery is admitted to the list only when it is hydrated and its pictures are prepared, so its estimate and its drawn height are the final
  // ones from the first draw (a card drawn as the waiting placeholder and then as the collage changes height by hundreds of px). Two safety
  // releases keep a slow or failing server from holding the list: a gallery that stays light (not hydrated) is admitted after GALLERY_PREP_CAP_MS,
  // and one whose pictures are not prepared is admitted after the preparation's cap (GALLERY_PREP_CAP_MS, 2.5 s, on every page). Such a card is
  // drawn as the waiting placeholder and keeps that height while it is in view; it takes its collage when it leaves the view (feedGalleryPictures).
  const [lightOpenGen, openLight] = React.useReducer((_: number, g: number) => g, -1);
  const lightOpen = lightOpenGen === view.generation;
  let cut = view.items.length;
  let light = false;
  const waiting: PrepGallery[] = [];
  view.items.forEach((it, i) => {
    if (it.post.type !== "gallery" || h.admitted.has(it.post.key)) return;
    if (cut === view.items.length) cut = i;
    const g = prepGalleryOf(it);
    if (g === null) return;
    if (!g.hydrated && !lightOpen) { light = true; return; }
    if (!h.preparing.has(g.key)) waiting.push(g);
  });
  const waitingKey = waiting.map((g) => g.key).join(",");
  React.useEffect(() => {
    if (!light) return undefined;
    const t = s.platform.scheduler.setTimeout(() => { if (mountedRef.current) openLight(view.generation); }, GALLERY_PREP_CAP_MS);
    return () => s.platform.scheduler.clearTimeout(t);
  }, [light, view.generation]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (waiting.length === 0 || widthPx === 0) return;
    for (const g of waiting) h.preparing.add(g.key);
    void prepareFeedGalleriesWithin({
      readImages: h.readImages, prepared: h.prepared, collages: h.collages, items: waiting, gridSize,
      geometry: { cardWidth, window: win }, scheduler: s.platform.scheduler, mediaUrl: s.stash.mediaUrl,
    }, GALLERY_PREP_CAP_MS).then(() => {
      for (const g of waiting) {
        h.preparing.delete(g.key);
        h.admitted.add(g.key);
      }
      if (mountedRef.current) bumpAdmit();
    });
  }, [waitingKey, widthPx]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownItems = React.useMemo(() => (cut === view.items.length ? view.items : view.items.slice(0, cut)), [view.items, cut]);
  const listItems = React.useMemo(() => shownItems.map((it) => ({ key: it.post.key, isScene: it.post.type === "scene" })), [shownItems]);
  const held = cut < view.items.length;
  // The controller's restore index goes to the list only when enough of the SHOWN list (it can be cut at a gallery card still being prepared)
  // follows that card to put it at the top: else the page is too short, the browser clamps the scroll and the card stays low when the rest arrives.
  const listRestoreIndex = view.restoreIndex !== null && !feedPlaceTailOk(shownItems.length, view.restoreIndex, view.exhausted && !held) ? null : view.restoreIndex;
  // The keys the list holds now (a part of the controller's list while a gallery card is still being prepared): a saved place is brought back by the list only when its card is one of these.
  const withheldRef = React.useRef(false);
  withheldRef.current = view.restoreIndex !== null && listRestoreIndex === null;
  const listKeysRef = React.useRef(listItems);
  listKeysRef.current = listItems;

  const galleryMediaHeightPx = React.useCallback((key: ItemKey, cardW: number): number | null => {
    const it = itemsRef.current.get(key);
    const g = it ? prepGalleryOf(it) : null;
    if (g === null) return null;
    // The card's own source (feedGalleryPictures: the store's pictures, or what a card in view drew, A3; no hydration test of its own: nothing
    // is stored for a gallery that was not read hydrated).
    const shown = feedGalleryPictures(h, g, effectiveBatchSize(gridSize, cardW, win));
    const lay = h.collages.layoutFor({
      itemKey: g.key, pictures: shown.pictures, galleryCount: g.galleryCount, postCount: g.postCount, hydrated: g.hydrated,
      cardWidth: cardW, gridSize, window: win, coverWidth: shown.coverWidth, coverHeight: shown.coverHeight,
    });
    // The collage is drawn with an aspect ratio (its layout's whole-pixel width : its height), so at the cell width cardW it is that height
    // times cardW / floor(cardW). The waiting placeholder is the cover's shape at cardW itself.
    return lay.shown > 0 && cardW >= 1 ? lay.frameHeight * (cardW / Math.floor(cardW)) : lay.frameHeight;
  }, [h, gridSize, win]);
  // The list's estimates also read the folds (a folded card is its fold line) and the grid size and window of the gallery batch: a change of
  // any of them is a new estimateKey, so the list reads its estimates again (they reach it one render after its own measure).
  const [foldVersion, bumpFolds] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => h.services.folds.subscribe(() => bumpFolds()), [h]);
  // The card's shape for the estimate, from the data the card draws (headerOf, GallerySlot, FoldedCard).
  const viewRef = React.useRef(view);
  viewRef.current = view;
  const cardShapeOf = React.useCallback((key: ItemKey): FeedCardShape | null => {
    const it = itemsRef.current.get(key);
    if (it === undefined) return null;
    const performers = it.scene ? it.scene.performers : it.gallery ? it.gallery.performers : [];
    const meta = metaOf(performers.map((p) => ({ id: p.id, name: p.name })), it.post.studio ? it.post.studio.name : null);
    const sv = feedSortValue(it, feedViewSort(viewRef.current));
    const st = feedFoldStateOf(h.services.folds, it.post);
    let badge = true;
    let hidden = false;
    if (it.post.type !== "scene") {
      const g = prepGalleryOf(it);
      if (g !== null) {
        badge = galleryBadgeCount(g.galleryCount, g.postCount) > 0;
        hidden = !badge && g.hydrated;
      }
    }
    return {
      title: titleOf(it),
      meta: meta.lead !== "" || meta.more > 0 || (sv !== undefined && sv !== null && sv !== ""),
      avatar: performers.length > 0,
      badge,
      fold: st.collapsing ? "collapsing" : st.fold !== null ? "folded" : hidden ? "hidden" : "none",
    };
  }, [h]);
  const estimateKey = gridSize + "|" + win.width + "x" + win.height + "|" + foldVersion + "|" + feedViewSort(view);

  // ---- overlays: previews stop while a sheet or the menu is open ----
  const [sortOpen, setSortOpen] = React.useState(false);
  const [sortAnchor, setSortAnchor] = React.useState<HTMLElement | null>(null); // DL-02: the sort button the menu hangs from
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsAnchor, setSettingsAnchor] = React.useState<HTMLElement | null>(null); // DL-05: the settings button the window hangs from
  const [gridDraft, setGridDraft] = React.useState<number | null>(null);
  const [menu, setMenu] = React.useState<MenuState | null>(null);
  const never = useNeverChooser({
    overlays,
    anchorOf: (post) => document.querySelector<HTMLElement>('[data-feed-key="' + CSS.escape(post.key) + '"] .ts-feed-card__more'),
  });
  h.chooseNever = never.choose;
  const overlayOpen = sortOpen || settingsOpen || menu !== null || info !== null || panel.open || savedOpen;
  React.useEffect(() => {
    if (!overlayOpen) return undefined;
    previews.suspend("overlay");
    return () => previews.resume();
  }, [overlayOpen, previews]);

  // ---- the gallery lightbox ----
  const lightboxHook = React.useMemo(galleryLightboxHook, []);
  const [lightbox, setLightbox] = React.useState<{ readonly id: string; readonly index: number; readonly n: number } | null>(null);
  const openStashLightbox = React.useCallback((item: FeedItem, index: number) => {
    if (lightboxHook === null) {
      navigate(hrefOfItem(item));
      return;
    }
    setLightbox((l) => ({ id: item.post.id, index, n: l === null ? 1 : l.n + 1 }));
  }, [lightboxHook, navigate]);
  // IV-18: the open gate (F-181): a second open within 450 ms of the last one is ignored.
  const lastOpenAt = React.useRef(-Infinity);
  // Open requests to the viewer that are waiting or whose session is not over: while there is one, the Feed's own keys (M, L) do nothing,
  // from the click on, not only once the viewer's layer (loaded on demand) reports that it covers the Feed. A request that is refused
  // ("busy", "unavailable") gives its count back at once; an accepted one when its session ends.
  const askedRef = React.useRef(0);
  const openGallery = React.useCallback((item: FeedItem, index: number, how?: GalleryOpenHow) => {
    if (!USE_PLUGIN_VIEWER) {
      c.galleryOpened(item);
      openStashLightbox(item, index);
      return;
    }
    const now = Date.now();
    if (now - lastOpenAt.current < GALLERY_OPEN_GATE_MS) return;
    lastOpenAt.current = now;
    const cellId = how !== undefined && !how.whole ? how.imageId : null;
    askedRef.current += 1;
    let released = false;
    const giveBack = (): void => {
      if (released) return;
      released = true;
      askedRef.current = Math.max(0, askedRef.current - 1);
    };
    // F-081: no setting; Grid is the constant. The post's frame, header and count badge open the viewer in GRID mode; a collage cell opens SINGLE mode
    // at that image. What the grid needs from the Feed goes with the open (viewer/gridContext.ts): the saved grid size and full-resolution switch,
    // the way to save the Options window's choices, the gallery's count and the card's prepared pictures (they seed the grid's first page).
    const grid = cellId === null;
    const prep = prepGalleryOf(item);
    const settings = c.view().settings;
    setGridContext({
      galleryId: item.post.id,
      gridSize: settings.gridSize,
      fullRes: settings.theaterFullRes,
      count: prep !== null ? prep.count : 0,
      pictures: h.prepared.latest(item.post.id),
      save: (key, value) => c.applySettings({ [key]: value }),
    });
    // Any failure (a rejection, or a throw before the promise exists) gives the key count back, once (giveBack is once-only).
    try {
      void openGalleryInViewer({
        galleryId: item.post.id, index, imageId: cellId, grid, title: titleOf(item),
        origin: collageRectOf(item.post.key, cellId !== null ? index : null),
        onOpened: () => c.galleryOpened(item), // one lightboxOpened per open
        onClosed: (browsed) => { giveBack(); c.galleryBrowsed(item, browsed); }, // one lightboxClosed(browsed, imageCount) per open
      }).then((r) => {
        if (r !== "opened") {
          giveBack();
          setGridContext(null);
        }
        if (r === "unavailable") {
          c.galleryOpened(item);
          openStashLightbox(item, index);
        }
      }).catch(() => {
        giveBack();
        setGridContext(null);
      });
    } catch {
      giveBack();
      setGridContext(null);
    }
  }, [c, h, openStashLightbox]);
  // IV-F08 / IV-F09: while the plugin's viewer covers the Feed, its own keys do nothing and the playing card is paused and muted;
  // it resumes when the viewer closes (the previews' suspend / resume, the way a sheet does it).
  const [covered, setCovered] = React.useState(() => USE_PLUGIN_VIEWER && isViewerCovering());
  React.useEffect(() => {
    if (!USE_PLUGIN_VIEWER) return undefined;
    setCovered(isViewerCovering());
    return onViewerCovering(setCovered);
  }, []);
  const coveredRef = React.useRef(covered);
  coveredRef.current = covered;
  React.useEffect(() => {
    if (!covered) return undefined;
    // suspend gives every preview element back (nothing plays, no sound); the user's own sound choice is left as it was.
    previews.suspend("overlay");
    return () => previews.resume();
  }, [covered, previews]);

  // ---- keys M and L (PLAN B18, "Home, the Feed and other plugin screens": M mutes the Feed's playing card, L likes it) ----
  // LOCAL key handler until WEB-01's key layer exists (the same stop-gap as src/reels/Pager.tsx). B18's rules: a focused control
  // wins (nothing fires with a button, link, field or menu item focused), no key fires in a text field, never with a window
  // open, no modifier keys. L toggles the like exactly as the card's heart does.
  const keysRef = React.useRef({ overlayOpen, lightbox: lightbox !== null });
  // IV-F08: also not while the plugin's viewer is open or covers the Feed (the state is read by the handler, not stopped at the layer).
  keysRef.current = { overlayOpen, lightbox: lightbox !== null || covered || (USE_PLUGIN_VIEWER && viewerController().isOpen()) };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k !== "m" && k !== "l") return;
      if (keysRef.current.overlayOpen || keysRef.current.lightbox || askedRef.current > 0) return;
      const el = e.target instanceof Element ? e.target : document.activeElement;
      if (el !== null && el !== document.body && el !== document.documentElement
        && el.closest("a[href], button, input, textarea, select, summary, [contenteditable], [role=\"button\"], [role=\"menuitem\"], [role=\"slider\"], [role=\"dialog\"], [tabindex]") !== null) return;
      const key = previews.playingKey();
      if (key === null) return;
      e.preventDefault();
      if (k === "m") {
        previews.setMuted(!previews.muted());
        return;
      }
      const it = itemsRef.current.get(key);
      if (it !== undefined) h.actions.toggleLike(it, watchedOf(h, it));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [previews, h]);

  // ---- the gallery lightbox: its opener, declared above (the keys read `lightbox`) ----

  // ---- the card menu ----
  const openMenu = React.useCallback((item: FeedItem, index: number, info_: PressInfo, rightClick: boolean) => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ item, index, anchor: info_.at ?? active, rightClick });
  }, []);
  // The greyed rows follow a change of the connection while the menu is open.
  const [isOnline, setIsOnline] = React.useState<boolean>(() => s.online.isOnline());
  React.useEffect(() => {
    setIsOnline(s.online.isOnline());
    return s.online.subscribe((on) => setIsOnline(on));
  }, [s.online]);
  const menuItems = React.useMemo<MenuItemSpec[]>(() => {
    if (menu === null) return [];
    const rows = feedCardMenu(h.actions, menu.item, menu.index, !isOnline);
    return menu.rightClick ? withOpenInNewTab(rows, new URL(hrefOfItem(menu.item), document.baseURI).toString()) : rows;
  }, [menu, h, isOnline]);

  // ---- the place: the controller's (a reload) and the windowed list's (Back) ----
  const sort = feedViewSort(view);
  const mode = view.settings.filterMode;
  // A saved place at index 0 that is AT THE TOP (the page was scrolled at most a few pixels) is not restored: restoring it
  // scrolled the page under the bar (the Home follow-up's rule). A place at index 0 with the page scrolled further into the
  // first card is restored like any other (one column: a card is 544 to 1066 px tall). The list keeps the offset inside the
  // row in memory but does not give it out (VirtualList's OFFSETS; ListPlace has no offset), so the page's own scroll
  // position at the moment of leaving is kept here (the app's guard, feed_controller.dart:403, is by index only).
  const listId = feedListIdOf(view);
  const listIdRef = React.useRef(listId);
  listIdRef.current = listId;
  // A layout effect: its cleanup runs before the page's content is taken out, so the scroll position is still the reader's
  // (a passive effect's cleanup runs after the page shrank and the browser moved the scroll to the top).
  React.useLayoutEffect(() => () => { LEFT_AT.set(listIdRef.current, window.scrollY); }, []);
  // ONE place store: the controller's (Platform.kv, written by onPlace as the reader scrolls, and by the list on leaving). The windowed
  // list's own store (toasty.listPlace.feed:...) is not used by the Feed: this adapter hands the list the controller's place at its mount
  // and holds the controller's saves until the list has brought it back (a first paint at the top must not overwrite it).
  const placeSpoke = React.useRef(false);
  const restore = React.useMemo(() => ({
    store: {
      // The list's own save (on leaving and at pagehide) names the list's anchor card, which can be the card ABOVE the reader's (the anchor
      // of a card a few px below the bar is the row before it), and it would overwrite the card onPlace stored as the reader scrolled (the
      // first card in view). Once onPlace has spoken in this mount it is the one writer.
      save: (_id: string, p: { index: number; key: string | null }) => {
        if (placeSpoke.current) return;
        c.saveScrollIndex({ index: p.index + c.view().droppedHead, key: p.key });
      },
      take: (id: string) => {
        c.releasePlace(); // a hold of an earlier mount that was never released
        const p = feedPlaceToTake(c.savedPlace(), LEFT_AT.get(id) ?? 0);
        if (p === null) return null;
        // A card that is not in the list yet (the first paint is a part of the list, and the list itself is cut at a gallery card that is still
        // being prepared): the list is not told an index (it would put the reader on whatever card sits there); the controller waits for the
        // card, then tells the list to scroll to it.
        // Also a card with fewer than FEED_PLACE_TAIL cards after it: the page is too short to put it at the top and the browser's clamp would
        // leave it low for good, so the list is told once more cards are read.
        const at = p.key === null ? 0 : listKeysRef.current.findIndex((i) => i.key === p.key);
        const v = c.view();
        const ended = v.exhausted && listKeysRef.current.length >= v.items.length; // the list on screen is the whole list
        if (p.key !== null && (at < 0 || !feedPlaceTailOk(listKeysRef.current.length, at, ended)) && !ended) {
          c.awaitPlace(p);
          return null;
        }
        c.holdPlace();
        return p;
      },
    },
    listId,
  }), [c, listId]);
  // IV-18 (the viewer's host, H3): a reload on a viewer address opens the viewer once the list has taken its saved place. The windowed
  // list takes it in a layout effect when it mounts; this is a NORMAL effect, which runs after it. Also reported when the Feed shows a
  // state instead of a list (nothing to restore), so the host never waits its 1500 ms for it.
  const listDrawn = phase0Done(view, shownItems.length);
  React.useEffect(() => {
    if (listDrawn) reportListRestored(router.location.pathname);
  }, [listDrawn, router]);
  // The reader's own input ends a wait for a saved place (never moved by a place coming late).
  React.useEffect(() => {
    // An index the Feed is withholding from a cut or short list is dropped with the wait: a later growth must not jump a reader who has moved.
    const end = (): void => c.releasePlace(withheldRef.current);
    window.addEventListener("wheel", end, { passive: true });
    window.addEventListener("keydown", end);
    window.addEventListener("mousedown", end);
    window.addEventListener("pointerdown", end); // touch and pen presses (a mouse press fires both: releasing twice is harmless)
    window.addEventListener("touchstart", end, { passive: true });
    return () => {
      window.removeEventListener("wheel", end);
      window.removeEventListener("keydown", end);
      window.removeEventListener("mousedown", end);
      window.removeEventListener("pointerdown", end);
      window.removeEventListener("touchstart", end);
    };
  }, [c]);
  const onPlace = React.useCallback((index: number, key: ItemKey | null) => {
    placeSpoke.current = true;
    c.saveScrollIndex({ index: index + c.view().droppedHead, key });
  }, [c]);

  // ---- the cards ----
  const cardDeps: CardDeps = { h, previews, view, win, gridSize, navigate, openVideo, openMenu, openGallery };
  const depsRef = React.useRef(cardDeps);
  depsRef.current = cardDeps;
  const slots = React.useMemo(() => ({
    scene: (ctx: FeedCardSlotContext): React.ReactNode => {
      const it = itemsRef.current.get(ctx.itemKey);
      return it ? <SceneSlot item={it} ctx={ctx} d={depsRef.current} /> : null;
    },
    gallery: (ctx: FeedCardSlotContext): React.ReactNode => {
      const it = itemsRef.current.get(ctx.itemKey);
      return it ? <GallerySlot item={it} ctx={ctx} d={depsRef.current} /> : null;
    },
  }), []);

  // The empty block's Clear filters (feed_list_layout.dart:26-31): the saved picks and the filters are cleared. The window is
  // closed here: opening and clearing in one step runs the panel's own Clear filters rule.
  const clearFilters = (): void => {
    panelDispatch({ type: "open", applied: c.view().filters, mode: c.view().settings.filterMode });
    panelDispatch({ type: "clearAll" });
  };

  // ---- the body: states or the list ----
  const phase = view.phase;
  const offline = view.failure !== null && isConnectivityError(view.failure);
  // Only placeholders for 8 s: the words and a Retry replace the skeleton (the cards replace them whenever they come).
  const waitingFirst = (phase === "starting" || phase === "loading" || phase === "building") && view.items.length === 0;
  const [slowWait, setSlowWait] = React.useState(false);
  React.useEffect(() => {
    if (!waitingFirst) { setSlowWait(false); return undefined; }
    const t = s.platform.scheduler.setTimeout(() => setSlowWait(true), FEED_SLOW_WAIT_MS);
    return () => s.platform.scheduler.clearTimeout(t);
  }, [waitingFirst, s]);
  let body: React.ReactNode;
  let bodyKey = "content"; // the state shown: a change crossfades (PaneCrossfade, 150 ms); more cards or a refresh of the same list never do
  if (waitingFirst && slowWait) {
    bodyKey = "slow";
    body = <FeedListHold><FeedSlowBlock onRetry={() => void c.refresh()} /></FeedListHold>;
  } else if ((phase === "idle" || phase === "starting" || phase === "loading" || phase === "building") && view.items.length === 0
    || (phase === "ready" && shownItems.length === 0 && held)) {
    bodyKey = "loading";
    body = <FeedFirstLoadSkeleton columns={columns} />;
  } else if (phase === "error" && view.items.length === 0) {
    bodyKey = "error";
    body = <FeedListHold>{offline ? <FeedOfflineBlock /> : <FeedErrorBlock failure={view.failure} onReload={() => void c.retry()} />}</FeedListHold>;
  } else if (phase === "empty" || (phase === "ready" && view.items.length === 0 && view.exhausted)) {
    bodyKey = "empty";
    body = (
      <FeedListHold>
        <FeedEmptyBlock constrained={feedFiltersConstrained(view.filters)} onClearFilters={clearFilters} />
      </FeedListHold>
    );
  } else {
    body = (
      <FeedList
        items={listItems}
        columns={columns}
        maxCardPx={maxCardPx}
        generation={view.generation}
        restoreIndex={listRestoreIndex}
        droppedHead={view.droppedHead}
        end={endOf(view, held)}
        renderCard={() => null}
        // M1: a failed "load more" is asked again ONLY by Retry (onRetryMore), by the connection coming back (controller onOnline, one retry per
        // online event) or by a refresh / control change (reset clears moreFailure); never by the list's end being reached again, and the key
        // is false while the failure shows, so the failure itself can never flip the key back to "loadable" and make the list ask.
        onEndReached={() => { if (view.moreFailure === null) void c.loadMore(); }}
        moreKey={view.dbState !== null && !view.exhausted && !view.loadingMore && view.moreFailure === null}
        onRetryMore={() => void c.loadMore()}
        onRestored={() => c.restored()}
        onPlace={onPlace}
        onVisibility={(cards) => c.visibility(cards)}
        slots={slots}
        elements={h.elements}
        galleryMediaHeightPx={galleryMediaHeightPx}
        estimateKey={estimateKey}
        cardShapeOf={cardShapeOf}
        onKeysInView={onKeysInView}
        reloading={phase === "loading" && view.items.length > 0}
        restore={restore}
      />
    );
  }

  const paneKey = usePaneKey(bodyKey);
  const paused = sort === "smart" && learningOf(view.settings) === ForYouLearning.paused;

  return (
    <ScreenFrame screen="feed" className="ts-feed">
      <div ref={boxRef} className="ts-feed__body" style={boxStyle}>
        <FeedToolbar
          mode={mode}
          sort={sort}
          sortForm={widthPx >= 600 || widthPx === 0 ? "labelled" : "icon"}
          badge={feedFiltersBadgeCount(view.filters)}
          disabled={phase === "idle" || phase === "starting"}
          refreshDisabled={phase === "idle"}
          paused={paused}
          onMode={(m: FeedFilterMode) => c.setMode(m)}
          onSort={() => { setSortAnchor(document.querySelector<HTMLElement>('.ts-feed-toolbar [data-component="C-F05"]')); setSortOpen(true); }}
          onFilter={() => {
            const open = (): void => panelDispatch({ type: "open", applied: c.view().filters, mode: c.view().settings.filterMode });
            // A press before the saved state is read (the phase is idle or starting) is kept: the window opens on the read mode and filters.
            if (phase === "idle" || phase === "starting") filterPress.current = open; else open();
          }}
          onSettings={() => {
            setGridDraft(null);
            setSettingsAnchor(document.querySelector<HTMLElement>('.ts-feed-toolbar [data-component="C-F07"]'));
            setSettingsOpen(true);
            c.settingsSheetOpen(true);
          }}
          onResume={() => s.forYouSettings.setPaused(false)}
          onRefresh={onRefresh}
          refreshing={refreshing}
        />
        <PaneCrossfade contentKey={paneKey}>{body}</PaneCrossfade>
      </div>
      <SortSheet open={sortOpen} sorts={FEED_SORTS} current={sort} onSelect={(x) => c.setSort(x)}
        onDismiss={() => setSortOpen(false)} overlays={overlays} anchor={sortAnchor}
        align={widthPx >= 600 || widthPx === 0 ? "start" : "end"} />
      <FeedSettingsSheet
        open={settingsOpen}
        gridSize={gridDraft ?? resolvedGridSize(gridSize, win)}
        gridSizes={feedGridSizes}
        onGridSize={(n) => setGridDraft(n)}
        anchor={settingsAnchor}
        columns={columnsChoice}
        onColumns={(n) => {
          // DL-05: the columns change live while the window is open (the same saved choice, written at once instead of on close)
          if (n === columnsChoice) return;
          setColumnsChoice(n);
          writeColumnsChoice(s.platform.kv, n);
        }}
        widthStep={widthShown}
        widthEnabled={widthEnabled}
        onWidth={(n) => {
          // Live while the window is open, like the columns; the list keeps the reader's card through the resize.
          if (n === widthStep) return;
          setWidthStep(n);
          writeWidthChoice(s.platform.kv, n);
        }}
        verify={{ row: view.verify, onVerify: () => c.verifyIndex() }}
        onForYou={() => navigate(TOASTY_ROUTES.forYou.path + "?from=feed")}
        onDismiss={() => {
          setSettingsOpen(false);
          c.settingsSheetOpen(false);
          if (gridDraft !== null && gridDraft !== gridSize) c.applySettings({ gridSize: gridDraft });
        }}
        overlays={overlays}
      />
      <FeedFilterWindow
        state={panel}
        dispatch={panelDispatch}
        valueTextOf={valueTextOf}
        renderEditor={renderEditor}
        onSaved={() => setSavedOpen(true)}
        overlays={overlays}
      />
      <FeedSavedFilters state={panel} dispatch={panelDispatch} server={savedServer} toasts={s.toasts} overlays={overlays}
        open={savedOpen} onClose={() => setSavedOpen(false)} serverKey={s.platform.baseUrl} />
      {info !== null ? (
        <InfoSheet open title={titleOf(info.item)} state={info.state} rows={info.rows}
          chips={chipsOf(info.item, (kind, id) => {
            setInfo(null);
            navigate(stashHref(kind, id));
          })}
          onDismiss={() => setInfo(null)} overlays={overlays} />
      ) : null}
      {never.element}
      <Menu open={menu !== null} anchor={menu !== null ? menu.anchor : null} items={menuItems} onDismiss={() => setMenu(null)} />
      {lightbox !== null && lightboxHook !== null ? (
        <GalleryLightbox key={lightbox.n} id={lightbox.id} index={lightbox.index} hook={lightboxHook}
          onFail={() => navigate(stashHref("gallery", lightbox.id))} />
      ) : null}
      <ScreenToast host={s.toasts} />
    </ScreenFrame>
  );
}

