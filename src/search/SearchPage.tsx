/**
 * SR-03 / SR-04: the search results page (G-SHELL-002, 007, 008, 009, 010, 011, 016, 017, 020, 023). Scope correction 1 item 10:
 * the scenes whose title (or whose matched name) has the words, as Home's scene cards in Home's grid, and a row of links to
 * Stash's own list pages of the other kinds with the words, and (stage 2) the top result card and the names band above the scenes (src/search/TopResult.tsx).
 * No chips or per-kind sections yet. The page with no words (or too few)
 * is the app's before-typing page (Discover.tsx).
 *
 * Glue only: the query is src/search/controller.ts (SR-01), the cards, the grid with its footer-spinner paging and its place
 * are Home's (src/home/ChipList.tsx -> Grid.tsx -> RowCard.tsx), the card's address and click are src/home/itemOpen.ts, the
 * menus are src/home/menus.ts. This file adds the frame (heading, links row, top line), the waiting / empty / error looks and
 * the reveal.
 *
 * The words come from the ADDRESS (/plugins/toasty/search?q=...): the page calls applyRoute on mount and on every address
 * change. ONE controller lives for the page load, but only a RETURN uses what it kept: an arrival by Back / Forward (history
 * action POP) finds the same list and the list's own saved place (createListRestore, id "search:<words>") puts the scroll
 * back (G-SHELL-016); an arrival by a NEW navigation (PUSH: Enter in the field, a link; REPLACE: the same words entered again)
 * is a new search: it reads again, drops the saved place and starts at the top (the app's new search screen starts empty).
 * Leaving the page pauses the controller (reads aborted, Online subscription dropped). A reload reads (the controller is new).
 *
 * Reveal (search_state.dart:22,26; search_results.dart:537-600): nothing of the answer is drawn until the controller has the
 * deciding reads (it holds all of them back, so there is no flash of text results that then change); then the data region
 * fades in over 200 ms (instant under reduced motion). The skeleton before it has the final shape: the heading and the links
 * row are real (they need no data), the cards are placeholders.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import type { SearchController, SearchEntity, SearchReadKind, SearchState } from "./api";
import { createSearchController, createSearchSource, SEARCH_LINK_KINDS, SEARCH_MIN_CHARS, searchHref, searchRouteOf, stashListHref } from "./api";
import Discover from "./Discover";
import { noteUserSearch } from "./suggest/intent";
import { ScreenToast } from "../shell/ScreenToast";
import type { PageView } from "./pageRules";
import { failedKindKey, isPlainClick, linkKindKey, pageViewOf, routerPathOf, SEARCH_TOP_PHONE_CARDS, searchSectionCap, sortLabelKey, topLineKey } from "./pageRules";
import { rowGridColumns } from "../home/Grid";
import type { SearchSortPick } from "./sort";
import { isDefaultSearchSort, sameSearchSort, SEARCH_DEFAULT_SORT, searchSortOf, setSearchSortParams, settledSearchSort } from "./sort";
import { HomeSortControl } from "../home/SortControl";
import { shellOverlayHistory } from "../shell/Drawer";
import { addressHistoryOf } from "../core/history";
import { NamesBand, ScenesHeading, TextScenesHeading, TopCard } from "./TopResult";
import { Button } from "../ui/Button";
import { pictureOf } from "./suggest/rules";
import { searchIdsKey, searchListHrefOf } from "../watch/searchList";
import { isConnectivityError } from "../core/errors";
import { watchSearchState } from "./suggest/session";
import type { BrowseItem, ItemOpenTarget } from "../home/api";
import { Center, ChipList } from "../home/ChipList";
import type { IconName, ListEndProps, MenuItemSpec, PressInfo, Text } from "../ui/props";
import type { StringKey } from "../core/strings";
import { itemHref, itemOpenTarget, stashHref } from "../home/itemOpen";
import { homeCardMenuForRightClick, homeCardMenuItems } from "../home/menus";
import type { HomeMenuDeps } from "../home/menus";
import { WATCH_LIST } from "../watch/address";
import { watchOpenState } from "../watch/shape";
import { Menu } from "../ui/Menu";
import { keepFocusClear } from "../ui/keepFocusClear";
import { QuietLine } from "../ui/QuietLine";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { usePaneKey } from "../ui/usePaneKey";
import { Skeleton } from "../ui/Skeleton";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text, webText } from "../ui/text";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import { useOnline } from "../ui/useOnline";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";

// ---------------------------------------------------------------------------------------------------------------------
// The page load's one controller
// ---------------------------------------------------------------------------------------------------------------------

interface SearchSession {
  readonly services: ScreenServices;
  readonly controller: SearchController;
}

let session: SearchSession | null = null;
const UNSEEN: unique symbol = Symbol("unseen");

ensureScreensStylesheet();

function searchSession(): SearchSession {
  if (session !== null) return session;
  const s = screenServices();
  // `navigate` is the field's Enter (submit); this page never submits, so it has nothing to do here.
  const controller = createSearchController({ platform: s.platform, source: createSearchSource(s.stash), online: s.online,
    navigate: () => undefined });
  session = { services: s, controller };
  watchSearchState(controller); // SG-01: stores a search that found something (reads the state only)
  return session;
}

/** The saved-place id of a results list: the words, and the Sort pick when it is not newest first (another order is another list). */
function listIdOf(q: string, sort: SearchSortPick): string {
  return "search:" + q + (isDefaultSearchSort(sort) ? "" : "|" + sort.key + "|" + sort.direction + "|" + String(sort.seed));
}

/** The columns of the media grid at this window (measured on a hidden probe that has the list body's padding, as ChipList measures its own body); 4 until measured. */
function useGridColumns(ref: React.RefObject<HTMLElement>, active: boolean): number {
  const [cols, setCols] = React.useState(4);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || !active) return undefined;
    const read = (): void => {
      const cs = window.getComputedStyle(el);
      const w = el.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (w > 0) setCols(rowGridColumns("media", w));
    };
    read();
    if (typeof ResizeObserver === "undefined") { window.addEventListener("resize", read); return () => window.removeEventListener("resize", read); }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, active]);
  return cols;
}

function useSearchState(c: SearchController): SearchState {
  const [st, setSt] = React.useState<SearchState>(() => c.state());
  React.useEffect(() => {
    setSt(c.state());
    return c.subscribe(setSt);
  }, [c]);
  return st;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small drawings
// ---------------------------------------------------------------------------------------------------------------------

const noop = (): void => undefined;
/** The no-results icon (the app's search_off): the kit's "search-off". */
const SEARCH_OFF: IconName = "search-off";

/** A strings key held as plain text (a key with no parameters) as a Text (Home's textOfKey). */
function textOfKey(key: StringKey): Text {
  return (text as unknown as (k: string) => Text)(key);
}

function footerOf(st: SearchState): ListEndProps["state"] {
  if (st.loadingMore) return "loadingMore";
  if (st.moreFailure !== null) return "moreFailed";
  return st.exhausted ? "exhausted" : "idle";
}

/** A link of Stash's (or our) page: a real anchor; a plain click moves inside the single-page app, a middle or Ctrl click is
 *  the browser's (a new tab). */
function PageLink(props: { readonly href: string; readonly className?: string; readonly onGo: (href: string) => void;
  readonly ariaLabel?: string; readonly children: React.ReactNode }): React.ReactElement {
  const { href, onGo } = props;
  return (
    <a className={props.className} href={href} aria-label={props.ariaLabel}
      onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); onGo(href); }}>
      {props.children}
    </a>
  );
}

/** C-W18: one plain text link per kind to Stash's own list page with the words (G-SHELL-010, 011). */
function LinksRow(props: { readonly q: string; readonly onGo: (href: string) => void }): React.ReactElement {
  return (
    <div className="ts-search-links" data-component="C-W18">
      <span className="ts-search-links__lead">{resolveText(text("searchInTitle"))}</span>
      <ul className="ts-search-links__list">
        {SEARCH_LINK_KINDS.map((kind) => {
          const label = resolveText(textOfKey(linkKindKey(kind)));
          const sentence = resolveText(webText("webSearchSeeAllInStash", { kind: label.toLowerCase() }));
          return (
            <li key={kind} className="ts-search-links__item">
              <PageLink className="ts-search-links__link" href={stashListHref(kind, props.q)} onGo={props.onGo}
                ariaLabel={sentence}>
                {label}
              </PageLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The row above the scenes: the heading "Scenes with X" when a name is the top result (stage 2; search_top_result.dart searchScenesOfTitle) and the
 *  Sort pill (stage 1; search_kind_list.dart). Play all is on the top result card (the app has it nowhere else). */
function SortBar(props: { readonly heading: React.ReactNode; readonly all?: React.ReactNode; readonly pick: SearchSortPick;
  readonly onPick: (p: SearchSortPick) => void; readonly overlays: ReturnType<typeof shellOverlayHistory>; readonly noSort?: boolean }): React.ReactElement {
  const { pick, onPick } = props;
  return (
    <div className="ts-search-bar" data-component="C-SE50">
      {props.heading}
      {props.all ?? null}
      {props.noSort === true ? null : (
        <HomeSortControl kind="scene" pick={{ key: pick.key, direction: pick.direction }} changed={!isDefaultSearchSort(pick)} overlays={props.overlays}
          chipText={textOfKey(sortLabelKey(pick))} onPick={(p) => onPick(settledSearchSort(p))} onReset={() => onPick(SEARCH_DEFAULT_SORT)} />
      )}
    </div>
  );
}

/** A name read that failed keeps its own quiet retry line (G-SHELL-009, search_results.dart:98-125, 400). */
function FailedLine(props: { readonly kind: SearchReadKind; readonly onRetry: () => void }): React.ReactElement {
  return (
    <QuietLine componentId="C-SE40" icon="error" text={text("searchGroupFailed", { kind: resolveText(textOfKey(failedKindKey(props.kind))) })}
      action={{ text: text("browseRetry"), onPress: props.onRetry }} />
  );
}

/** C-SE38: the skeleton's cards (Home's card skeleton rules: .ts-grid, .ts-card); announced as "Searching". */
function SearchLoading(props: { readonly dim: boolean }): React.ReactElement {
  const cards: React.ReactElement[] = [];
  for (let i = 0; i < 6; i++) {
    cards.push(
      <div key={i} className="ts-card" aria-hidden="true">
        <Skeleton shape="media" />
        <div className="ts-card__meta">
          <span className="ts-card__avatar"><Skeleton shape="circle" /></span>
          <div className="ts-card__text">
            <div className="ts-home-skel-title"><Skeleton shape="text" /></div>
            <div className="ts-home-skel-sub"><Skeleton shape="text" /></div>
          </div>
        </div>
      </div>,
    );
  }
  return (
    <div className={props.dim ? "ts-grid ts-search-loading is-dim" : "ts-grid ts-search-loading"} data-component="C-SE38"
      role="status" aria-label={resolveText(text("searchLoading"))} aria-busy="true">
      {cards}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------------------

export default function Search(): React.ReactElement {
  const h = React.useMemo(searchSession, []);
  const s = h.services;
  const c = h.controller;
  const router = useHistory();
  const location = useLocation();
  const route = searchRouteOf(location.search);
  const q = route.q;
  const st = useSearchState(c);
  /** The "history cleared" toast is drawn once the Clear button of the before-typing page was pressed. */
  const [toastOn, setToastOn] = React.useState(false);

  // The address is the truth: every change of the words starts (or keeps) that search. An arrival that is not Back / Forward is
  // a NEW search (`fresh`): it reads again, forgets the saved place and starts at the top. `arrived` is the navigation (its
  // key) already handled; until then the page waits (never a flash of the old list at its old place).
  const arrived = React.useRef<unknown>(UNSEEN);
  const freshArrival = arrived.current !== location.key && router.action !== "POP";
  // Stage 1 Sort: the pick rides in the address (`sort`, `dir`, `seed`), so Back, a reload and a copied link keep it; an address without it (a new
  // search) is newest first. A pick made on this page is written into the address with replaceState (the router is not told: the page keeps its
  // place and the names are not read again) and held here for this entry.
  const addrSort = React.useMemo(() => searchSortOf(location.search) ?? SEARCH_DEFAULT_SORT, [location.search]);
  const [picked, setPicked] = React.useState<{ readonly key: unknown; readonly pick: SearchSortPick } | null>(null);
  const sortPick = picked !== null && picked.key === location.key ? picked.pick : addrSort;
  const addrSortNow = React.useRef(addrSort);
  addrSortNow.current = addrSort;
  React.useEffect(() => {
    const fresh = arrived.current !== location.key && router.action !== "POP";
    arrived.current = location.key;
    if (fresh) {
      s.restore.take(listIdOf(q, addrSortNow.current));
      window.scrollTo(0, 0);
    }
    void c.applyRoute({ q, sort: addrSortNow.current }, { fresh });
  }, [c, s, router, q, location.key]); // the address's sort is read on ARRIVAL only: the router's `search` lags the picks written with replaceState
  const overlays = React.useMemo(shellOverlayHistory, []);
  // The pick is written into the address once the Sort window is closed and its history entry is gone: the window is an overlay entry on the history
  // stack, and an address written onto it would be popped with it (src/core/history.ts). `wanted` is the pick the address must carry.
  const wanted = React.useRef<{ readonly path: string; readonly pick: SearchSortPick } | null>(null);
  const writeAddress = React.useCallback((): void => {
    const w = wanted.current;
    if (w === null || overlays.depth() > 0) return;
    const settled = addressHistoryOf(overlays)?.whenSettled() ?? Promise.resolve();
    void settled.then(() => {
      const cur = wanted.current;
      if (cur === null || overlays.depth() > 0) return;
      wanted.current = null;
      try {
        const u = new URL(window.location.href);
        if (u.pathname !== cur.path) return; // the reader moved elsewhere meanwhile: nothing of ours is written there
        setSearchSortParams(u.searchParams, cur.pick);
        window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
      } catch { /* an address that cannot be written: the pick still applies for this visit */ }
    });
  }, [overlays]);
  React.useEffect(() => overlays.subscribe((depth) => { if (depth === 0) window.setTimeout(writeAddress, 0); }), [overlays, writeAddress]);
  const onSort = React.useCallback((next: SearchSortPick) => {
    if (sameSearchSort(next, sortPick)) return;
    setPicked({ key: location.key, pick: next });
    wanted.current = { path: window.location.pathname, pick: next };
    window.setTimeout(writeAddress, 0); // after the window's own close (the pick closes it right after this call)
    s.restore.take(listIdOf(q, next)); // a new order is a new list (its own saved place) and starts at the top
    try { window.scrollTo(0, 0); } catch { /* no scrolling in this environment */ }
    void c.applyRoute({ q, sort: next }, { fresh: false });
  }, [c, s, q, sortPick, location.key, writeAddress]);
  // Leaving the page: abort the reads still running and drop the Online subscription (the shown list stays for Back).
  React.useEffect(() => () => c.pause(), [c]);

  // Arriving on an empty search page puts the caret in the field (the page exists to type into; the app's search screen autofocuses its field).
  // At the narrow width the field is folded into the strip's magnifier: that button opens it, and the strip focuses it. Tried for about a second
  // (the strip may not be drawn yet); never takes the focus from another text field the reader is already in.
  React.useEffect(() => {
    if (q !== "") return undefined;
    let tries = 0;
    let timer = 0;
    const attempt = (): void => {
      const input = document.querySelector<HTMLInputElement>(".ts-search__input");
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active !== input) return;
      if (input !== null) {
        // The focus is the page's, not the reader's: the suggestion panel stays shut for it (it would cover the page's own "Recent searches"); a click opens it.
        input.dataset.tsAuto = String(Date.now());
        if (input.getClientRects().length > 0) { if (active !== input) input.focus(); return; }
        const find = input.closest<HTMLElement>("[data-toasty-strip]")?.querySelector<HTMLElement>(".ts-strip__find");
        if (find) { find.click(); return; }
      }
      if (++tries < 20) timer = window.setTimeout(attempt, 50);
    };
    attempt();
    return () => window.clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The strip's field emptied (the text deleted, or its clear X pressed): the page goes back to the address without `?q=` (the app's discover
  // view returns when the text is cleared). The field is the strip's (start-up code), so this page listens to it from outside.
  const wordsNow = React.useRef(q);
  wordsNow.current = q;
  React.useEffect(() => {
    const emptied = (): void => { if (wordsNow.current !== "") router.replace(routerPathOf(searchHref({ q: "" }), document.baseURI)); };
    const onInput = (e: Event): void => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.classList.contains("ts-search__input") && t.value === "") emptied();
    };
    const onClick = (e: MouseEvent): void => {
      if (e.target instanceof Element && e.target.closest(".ts-search__clear") !== null) emptied();
    };
    document.addEventListener("input", onInput, true);
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("input", onInput, true); document.removeEventListener("click", onClick, true); };
  }, [router]);

  const read = pageViewOf(q, st, (x) => x.failure !== null && isConnectivityError(x.failure));
  const view: PageView = freshArrival && read.kind !== "idle" && read.kind !== "tooShort" ? { kind: "waiting", stalled: false } : read;

  // One fade: the data region's own 220 ms reveal is off; a change of what the region shows (waiting / error / empty / results / the before-typing page)
  // crossfades 150 ms through PaneCrossfade (a Back to a list already there appears at once, a first render never animates).
  const regionKey = usePaneKey(view.kind === "idle" || view.kind === "tooShort" ? "discover" : view.kind);

  // ---- opening (rule H6, as Home does it) ----
  const go = React.useCallback((href: string) => router.push(routerPathOf(href, document.baseURI)), [router]);
  const watchList = WATCH_LIST.search(q);
  const openTarget = React.useCallback((target: ItemOpenTarget, _item: BrowseItem) => {
    if (target.kind === "watch_page") {
      const href = target.href.includes("list=") ? target.href
        : target.href + (target.href.includes("?") ? "&" : "?") + "list=" + encodeURIComponent(watchList);
      router.push(routerPathOf(href, document.baseURI), watchOpenState(target.poster));
      return;
    }
    if ("href" in target) go(target.href);
  }, [go, router, watchList]);
  const open = React.useCallback((item: BrowseItem, _info: PressInfo) => openTarget(itemOpenTarget(item, "search"), item), [openTarget]);
  const hrefOf = React.useCallback((item: BrowseItem) => itemHref(item, undefined, watchList), [watchList]);

  const probeRef = React.useRef<HTMLDivElement>(null);
  const columns = useGridColumns(probeRef, view.kind === "ready" || view.kind === "empty");
  /** "Scenes with X": whole rows of the grid, as the app caps it (searchSectionCap(columns, 4)). */
  const topItems = React.useMemo(() => st.topScenes.slice(0, searchSectionCap(columns, SEARCH_TOP_PHONE_CARDS)), [st.topScenes, columns]);

  // The text matches under "Scenes" leave out the scenes already shown under "Scenes with X" (search_results.dart `shown`).
  const textItems = React.useMemo(() => {
    if (topItems.length === 0) return st.items;
    const shown = new Set(topItems.map((i) => i.id));
    return st.items.filter((i) => !shown.has(i.id));
  }, [st.items, topItems]);
  // ---- Play all (stage 1; on the top result card since stage 2):the first shown scene on the watch page as a list: the results in the shown order are its Up next ----
  const playList = React.useCallback((item: BrowseItem | undefined, top: SearchEntity | null, pos: number, skip?: ReadonlyArray<string>) => {
    if (item === undefined || st.reordering) return;
    const target = itemOpenTarget(item, "search");
    if (target.kind !== "watch_page") return;
    const list = { q, sort: st.sort, top: top === null ? null : { kind: top.kind, id: top.id, name: top.name }, skip };
    try { sessionStorage.removeItem(searchIdsKey(list)); } catch { /* no storage */ }
    const href = searchListHrefOf(target.href, list, pos);
    router.push(routerPathOf(href, document.baseURI), watchOpenState(target.poster));
  }, [st.reordering, st.sort, q, router]);
  // The top name's OWN scenes are the queue (the app's top.scenesQuery): the first of them starts it; none = nothing to play.
  const playAll = React.useCallback(() => { if (st.top !== null) playList(st.topScenes[0], st.top, 0); }, [st.top, st.topScenes, playList]);

  // ---- the card menu (row 017): the button, the Menu key and a right click (which also offers "Open in new tab") ----
  const [menu, setMenu] = React.useState<{ readonly item: BrowseItem; readonly anchor: HTMLElement | { x: number; y: number } | null;
    readonly rightClick: boolean } | null>(null);
  const rightClick = React.useRef(false);
  const onMenu = React.useCallback((item: BrowseItem, info: PressInfo) => {
    const rc = rightClick.current;
    rightClick.current = false;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ item, anchor: info.at ?? active, rightClick: rc });
    if (item.kind === "scene") setToastOn(true); // the "O-counter +1" row answers with a toast (and its Undo)
  }, []);
  const onBodyContextMenu = React.useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target instanceof Element ? e.target : null;
    rightClick.current = target !== null && target.closest(".ts-card, .ts-tile") !== null;
    window.setTimeout(() => { rightClick.current = false; }, 0);
  }, []);
  const isOnline = useOnline(screenServices().online);
  const menuItems = React.useMemo<MenuItemSpec[]>(() => {
    if (menu === null) return [];
    // Search has no For you rows (the app's search card menu is Details only): forYou false, no feedback.
    // "Play from here": the section the card stands in, as shown ("Scenes with X", else "Scenes", which leaves out the ones above), from that card.
    const same = (i: BrowseItem): boolean => i.id === menu.item.id;
    const ofTop = st.top !== null && topItems.some(same);
    const list = ofTop ? st.topScenes : textItems;
    const at = list.findIndex(same);
    const playFromHere = menu.item.kind === "scene" && at >= 0 && !st.reordering ? () => playList(list[at], ofTop ? st.top : null, at, ofTop ? undefined : topItems.map((i) => i.id)) : undefined;
    const deps: HomeMenuDeps = { navigate: (t) => openTarget(t, menu.item), forYou: false, watchList, offline: () => !isOnline, playFromHere };
    return menu.rightClick ? homeCardMenuForRightClick(menu.item, deps) : homeCardMenuItems(menu.item, deps);
  }, [menu, openTarget, watchList, isOnline, st.top, st.topScenes, st.reordering, textItems, topItems, playList]);
  React.useEffect(() => {
    if (menu !== null && menuItems.length === 0) setMenu(null);
  }, [menu, menuItems]);

  // ---- retry: the first page again, a failed name's read, the stalled line's Retry (search_controller.dart retryAll) ----
  // retry() works in every phase: the first page again (error), the running reads again (loading), a failed load-more.
  const retryAll = React.useCallback(() => { void c.retry(); }, [c]);

  const folds = React.useCallback(() => null, []);
  const browseAllScenes = React.useCallback(() => go(new URL("scenes", document.baseURI).pathname), [go]);

  /** An entity's picture address (the name read's path through the server's media rule; Stash's generated default is none). */
  const entityPicture = React.useCallback((e: { readonly imagePath?: string | null }) => pictureOf(s.stash.mediaUrl(e.imagePath ?? null)), [s]);

  const topCard = React.useMemo(() => (st.top === null ? null : st.topTotal === null ? st.top : { ...st.top, sceneCount: st.topTotal }), [st.top, st.topTotal]);

  // ---- the data region ----
  let region: React.ReactNode = null;
  const fadeClass = "ts-search-page__data";
  if (view.kind === "waiting") {
    region = (
      <div key="waiting" className="ts-search-page__data">
        {view.stalled ? (
          <QuietLine componentId="C-SE39" icon="error" text={text("searchStalled")}
            action={{ text: text("browseRetry"), onPress: retryAll }} />
        ) : null}
        <SearchLoading dim={view.stalled} />
      </div>
    );
  } else if (view.kind === "error") {
    region = (
      <div key={"error:" + q} className={fadeClass}>
        <Center>
          <StateBlock componentId="C-SE40" kind="error" title={text("searchFailed")}
            action={{ text: text("browseRetry"), onPress: retryAll, icon: "refresh" }} />
        </Center>
      </div>
    );
  } else if (view.kind === "empty" || view.kind === "ready") {
    const textFailed = st.failedKinds.includes("text");
    const failed = st.failedKinds.filter((k) => k !== "text").map((k) => <FailedLine key={k} kind={k} onRetry={() => void c.retry(k)} />);
    const hasBand = st.names.performers.length > 0 || st.names.others.length > 0;
    const topHref = st.top === null ? "" : stashHref(st.top.kind, st.top.id);
    const listClass = st.reordering ? "ts-search-page__list is-reordering" : "ts-search-page__list";
    const topShown = topItems.length;
    // The Sort pill sits once, at the start of the first scene section: the name's own scenes ("Scenes with X") come first, then the text matches ("Scenes").
    const topAll = st.top !== null && st.topTotal !== null && st.topTotal > topShown ? (
      <Button variant="text" size="sm" text={text("searchAllCount", { count: st.topTotal.toLocaleString() })} href={topHref} onPress={() => go(topHref)}
        ariaLabel={text("searchAllSemantic", { kind: resolveText(text(topLineKey(st.top.kind), { name: st.top.name })) })} />
    ) : undefined;
    region = (
      <div key={"data:" + q} className={fadeClass}>
        <div ref={probeRef} className="ts-home-list__body" aria-hidden="true" style={{ height: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden", visibility: "hidden" }} />
        {failed}
        {view.kind === "ready" && (st.top !== null || hasBand) ? (
          <div className={st.top !== null && hasBand ? "ts-search-lead has-band" : "ts-search-lead"}>
            {topCard !== null ? (
              <TopCard top={topCard} pictureOf={entityPicture} href={topHref} onOpen={() => go(topHref)} onPlayAll={topShown > 0 ? playAll : null} />
            ) : null}
            <NamesBand names={st.names} pictureOf={entityPicture} hrefOf={(e) => stashHref(e.kind, e.id)} onOpen={(e) => go(stashHref(e.kind, e.id))}
              allHref={stashListHref("performers", q)} onAll={() => go(stashListHref("performers", q))} />
          </div>
        ) : null}
        {view.kind === "ready" && st.top !== null && topShown > 0 ? (
          <React.Fragment>
            <SortBar heading={<ScenesHeading top={st.top} />} all={topAll} pick={sortPick} onPick={onSort} overlays={overlays} />
            <div className={listClass + " ts-search-page__list--top"} onContextMenuCapture={onBodyContextMenu}>
              <ChipList key={"top:" + listIdOf(q, st.sort)} componentId="C-H23" phase="ready" items={topItems} layout={null} head={0} columns={4} grid="media"
                total={null} footer="exhausted" refreshing={false} restoreIndex={null} empty={null} failure={null} folds={folds}
                onEndReached={noop} onRetry={retryAll} onRetryMore={noop} onOpen={open}
                onMenu={onMenu} onScrollIndex={noop} hrefOf={hrefOf} generation={undefined} pinVar="--ts-search-pin-h" />
            </div>
          </React.Fragment>
        ) : null}
        {view.kind === "ready" && textFailed ? <FailedLine kind="text" onRetry={() => void c.retry("text")} /> : null}
        {view.kind === "ready" && textItems.length > 0 ? (
          <SortBar heading={st.top !== null ? <TextScenesHeading /> : null} pick={sortPick} onPick={onSort} overlays={overlays}
            all={<Button variant="text" size="sm" icon="play-rounded" text={text("browsePlayAll")} onPress={() => playList(textItems[0], null, 0, topItems.map((i) => i.id))} />}
            noSort={st.top !== null && topShown > 0} />
        ) : null}
        {view.kind === "empty" ? (
          <div className="ts-search-page__block">
            <StateBlock componentId="C-SE41" kind="empty" icon={SEARCH_OFF} title={text("searchNoResults", { query: q })}
              action={{ text: text("searchBrowseAllScenes"), onPress: browseAllScenes }} />
          </div>
        ) : textItems.length > 0 ? (
          <div className={listClass} onContextMenuCapture={onBodyContextMenu}>
            <ChipList key={listIdOf(q, st.sort)} componentId="C-H23" phase="ready" items={textItems} layout={null} head={0} columns={4} grid="media"
              total={null} footer={footerOf(st)} refreshing={false} restoreIndex={null} empty={null} failure={null} folds={folds}
              onEndReached={() => void c.loadMore()} onRetry={retryAll} onRetryMore={() => void c.loadMore()} onOpen={open}
              onMenu={onMenu} onScrollIndex={noop} hrefOf={hrefOf} generation={undefined}
              restore={{ store: s.restore, listId: listIdOf(q, st.sort) }} pinVar="--ts-search-pin-h" />
          </div>
        ) : null}
      </div>
    );
  } else {
    // idle: nothing searched; tooShort: the words are shorter than the minimum (the app's own sentence for it, on top). Both show the
    // app's before-typing page: recent searches, "Search in", your performers, top tags (Discover.tsx).
    region = (
      <div key="discover" className="ts-search-page__discover">
        {view.kind === "tooShort" ? <QuietLine componentId="C-SE15" icon="search" text={text("searchMinChars", { count: SEARCH_MIN_CHARS })} /> : null}
        <Discover stash={s.stash} linksRow={<LinksRow q="" onGo={go} />} onSearch={(w) => { noteUserSearch(w); go(searchHref({ q: w })); }}
          onGo={go} onCleared={() => { setToastOn(true); s.toasts.show({ text: text("searchHistoryCleared") }); }} />
        {toastOn ? <ScreenToast host={s.toasts} /> : null}
      </div>
    );
  }

  const showFrame = view.kind !== "idle" && view.kind !== "tooShort";
  // The "Search in" row stays under the top strip while the results scroll (the app keeps its row above the list,
  // search_screen.dart 230-247). Its height goes to the screen as --ts-search-pin-h (the error block centres in the room under
  // it); the cards' scroll-margin-top (sr-03.css) reads it too, so a card, or a link or button inside a card, focused by Tab is
  // never left under the row.
  const pinRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const pin = pinRef.current;
    const root = pin === null ? null : pin.parentElement;
    if (pin === null || root === null) return undefined;
    // U10 (the Feed's rule, G1; DL-09's guard): a row that would take more than a quarter of the window's height, or that with the strip
    // takes more than a third of it, or a window under 480 px high, does not pin the row: it scrolls with the list.
    const write = (): void => {
      const h = Math.ceil(pin.getBoundingClientRect().height);
      // X7 / U10: the strip and the row TOGETHER may cover about a third of the window (at 1024x600 and 200 % text they covered 40 %).
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      const off = h > window.innerHeight * 0.25 || strip + h > window.innerHeight * 0.33 || window.innerHeight < 480;
      if (off) root.setAttribute("data-search-pin", "off"); else root.removeAttribute("data-search-pin");
      root.style.setProperty("--ts-search-pin-h", (off ? 0 : h) + "px");
    };
    const clear = (): void => { root.style.removeProperty("--ts-search-pin-h"); root.removeAttribute("data-search-pin"); };
    write();
    // U2: Firefox leaves a keyboard-focused control that is inside the window but under the strip or the pinned row where it is:
    // scroll it clear (src/ui/keepFocusClear.ts; keyboard focus only, never a mouse press).
    const stopFocus = keepFocusClear(root, () => {
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      return root.hasAttribute("data-search-pin") ? strip : Math.max(strip, pin.getBoundingClientRect().bottom);
    }, (el) => pin.contains(el));
    window.addEventListener("resize", write);
    if (typeof ResizeObserver !== "function") return () => { stopFocus(); window.removeEventListener("resize", write); clear(); };
    const ro = new ResizeObserver(write);
    ro.observe(pin);
    return () => {
      stopFocus();
      window.removeEventListener("resize", write);
      clear();
      ro.disconnect();
    };
  }, [showFrame]);
  return (
    <ScreenFrame screen="search" className="ts-search-page">
      {showFrame ? (
        <header ref={pinRef} className="ts-search-page__head">
          <h1 className="ts-search-page__title ts-search-page__hidden" data-component="C-SE03">{resolveText(text("searchFor", { query: q }))}</h1>
          <LinksRow q={q} onGo={go} />
        </header>
      ) : null}
      <PaneCrossfade contentKey={regionKey}>{region}</PaneCrossfade>
      {toastOn && showFrame ? <ScreenToast host={s.toasts} /> : null}
      <Menu open={menu !== null && menuItems.length > 0} anchor={menu !== null ? menu.anchor : null} items={menuItems}
        onDismiss={() => setMenu(null)} />
    </ScreenFrame>
  );
}
